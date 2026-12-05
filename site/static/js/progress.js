/* MAMBA progress, kept in the learner's own Google Drive. One file, "MAMBA progress.json", in the same
   "MAMBA notebook" folder as the notebook pages. There is no course database: the learner owns the only copy, and a
   tutor sees it only if the learner shares it from the "My progress" page.

   The browser keeps a mirror in localStorage and that mirror is what the page reads. Drive is brought up to date a
   few seconds after a change, and merged on sign-in. A Google token lasts an hour, so a tick made after it lapses is
   held locally and written on the next renewal: nothing is lost, it just arrives late. Merge rules, so two devices
   can never undo each other by accident: a completed lesson is the union of both sides unless it was explicitly
   un-ticked later (each lesson carries the time it was last changed), and a question keeps its FIRST attempt for
   ever, which is the score that counts. */
(function () {
  "use strict";
  const M = window.MAMBA || {};
  const A = window.MAMBA_AUTH;
  const PROP = "progress", NAME = "MAMBA progress.json";
  const MIRROR = "mamba-progress-doc-v1";     // the signed-in copy, merged with Drive
  const ANON = "mamba-progress-v1";           // the signed-out copy site.js keeps on its own
  const now = () => new Date().toISOString();

  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  /* ---------- the document ---------- */
  /* submittedAt is the time the sharing decision itself last changed, not the time it was shared. Without it a
     merge can never clear "submitted": the other copy still carries a date, and a date always beats a null. */
  const blank = () => ({ v: 1, lessons: {}, answers: {}, marks: [], submitted: null, submittedAt: null, updated: now() });
  function load() {
    const d = ls.get(MIRROR, null);
    if (!d || typeof d !== "object") return blank();
    return Object.assign(blank(), d, { lessons: d.lessons || {}, answers: d.answers || {}, marks: d.marks || [] });
  }
  let doc = load(), fileId = ls.get(MIRROR + "-id", null);
  const save = () => { doc.updated = now(); ls.set(MIRROR, doc); };

  const doneList = d => Object.keys(d.lessons).filter(s => d.lessons[s] && d.lessons[s].done);
  const rightFirst = d => Object.values(d.answers).filter(a => a && a.first).length;

  /** Merge two copies of the document. Neither side wins outright: each lesson and each question merges on its own. */
  function merge(a, b) {
    const out = blank();
    const keys = new Set([...Object.keys(a.lessons || {}), ...Object.keys(b.lessons || {})]);
    keys.forEach(k => {
      const x = (a.lessons || {})[k], y = (b.lessons || {})[k];
      if (!x) { out.lessons[k] = y; return; }
      if (!y) { out.lessons[k] = x; return; }
      out.lessons[k] = new Date(y.at || 0) > new Date(x.at || 0) ? y : x;   // the later decision stands, tick or un-tick
    });
    const qs = new Set([...Object.keys(a.answers || {}), ...Object.keys(b.answers || {})]);
    qs.forEach(k => {
      const x = (a.answers || {})[k], y = (b.answers || {})[k];
      if (!x || !y) { out.answers[k] = x || y; return; }
      const firstOne = new Date(x.firstAt || 0) <= new Date(y.firstAt || 0) ? x : y;   // the earliest attempt is the real first
      const lastOne = new Date(x.lastAt || 0) >= new Date(y.lastAt || 0) ? x : y;
      out.answers[k] = { lesson: firstOne.lesson || lastOne.lesson, first: firstOne.first, firstAt: firstOne.firstAt,
        last: lastOne.last, lastAt: lastOne.lastAt, n: Math.max(x.n || 1, y.n || 1) };
    });
    /* Marks are only ever written by a tutor, into the file itself. b is the copy from Drive, so it is the one to
       believe — including when a tutor has deleted a mark and the list has got shorter. */
    out.marks = Array.isArray(b.marks) ? b.marks : (a.marks || []);
    const later = new Date(b.submittedAt || 0) >= new Date(a.submittedAt || 0) ? b : a;   // the later decision stands, share or stop
    out.submitted = later.submitted || null;
    out.submittedAt = later.submittedAt || null;
    out.updated = now();
    return out;
  }

  /** Everything except the bookkeeping, in a fixed shape, so "did this actually change?" is not answered by the
      clock or by the order the fields happen to sit in. Without the fixed order an untouched document compares as
      changed — merge() rebuilds its objects in its own order — and every page load would rewrite the file. */
  function compare(d) {
    const lessons = {}, answers = {};
    Object.keys(d.lessons || {}).sort().forEach(k => { const l = d.lessons[k] || {}; lessons[k] = [!!l.done, l.at || null]; });
    Object.keys(d.answers || {}).sort().forEach(k => {
      const a = d.answers[k] || {};
      answers[k] = [a.lesson || null, !!a.first, a.firstAt || null, !!a.last, a.lastAt || null, a.n || 1];
    });
    const marks = (d.marks || []).map(m => [m.item, m.score, m.max_score, m.comment || null, m.at || null, m.by || null]);
    return JSON.stringify([lessons, answers, marks, d.submitted || null, d.submittedAt || null]);
  }

  /* ---------- Drive ---------- */
  let pushTimer = null, running = null, dirty = false, state = "local";
  const stateListeners = [];
  function setState(s) { if (s === state) return; state = s; stateListeners.forEach(f => { try { f(s); } catch (e) {} }); }

  function schedule(ms) { dirty = true; clearTimeout(pushTimer); pushTimer = setTimeout(() => sync(), ms == null ? 4000 : ms); }

  async function sync() {
    if (!A || !A.enabled || !A.user) return;
    if (running) return running;
    if (!A.valid()) { setState("paused"); return; }     // the hour has lapsed: the next tap renews and we come back
    running = (async () => {
      setState("saving");
      try {
        const remote = await A.readJson(PROP);
        if (remote) fileId = remote.id;
        const had = dirty;
        let same = false;
        if (remote && remote.data && typeof remote.data === "object") {
          const was = compare(remote.data);
          doc = merge(doc, remote.data);
          same = compare(doc) === was;          // the merge added nothing the file does not already have
        }
        save(); ls.set(MIRROR + "-id", fileId);
        if (had || !same || !fileId) {            // nothing to add and nothing changed: leave the file alone
          fileId = await A.writeJson(PROP, NAME, doc, fileId);
          ls.set(MIRROR + "-id", fileId);
        }
        dirty = false;
        setState("saved");
        paint();
      } catch (e) {
        if (e.reconnect) setState("paused");
        else { console.warn("progress not saved to Drive", e && e.message); setState("error"); }
      } finally { running = null; }
    })();
    return running;
  }

  /* ---------- what site.js calls ---------- */
  const backend = {
    async saveProgress(slug, done) {
      doc.lessons[slug] = { done: !!done, at: now() };
      save(); schedule();
    },
    async recordQuiz(qid, slug, correct) {
      const prev = doc.answers[qid];
      if (prev) doc.answers[qid] = Object.assign({}, prev, { last: !!correct, lastAt: now(), n: (prev.n || 1) + 1 });
      else doc.answers[qid] = { lesson: slug, first: !!correct, firstAt: now(), last: !!correct, lastAt: now(), n: 1 };
      save(); schedule();
      paintScore();
    }
  };

  function paintScore() {
    const box = document.querySelector("[data-quiz-score]");
    const slug = (document.querySelector("main.lesson") || {}).dataset && document.querySelector("main.lesson").dataset.slug;
    if (!box || !slug || !A || !A.user) return;
    const mine = Object.values(doc.answers).filter(a => a && a.lesson === slug);
    const n = (M.quizCounts || {})[slug] || 0;
    box.hidden = false;
    box.textContent = `Your self-check score: ${mine.filter(a => a.first).length} of ${n} (first attempts; ${mine.length} of ${n} answered).`;
  }
  function paint() {
    if (window.MAMBA_setDone) window.MAMBA_setDone(A && A.user ? doneList(doc) : null);
    paintScore();
  }

  /* ---------- sharing the file with a tutor ---------- */
  /* The only moment anything leaves the learner's Drive, and they press the button themselves. The tutor is given
     write access to this one file so marks can be written back; no other file is touched, and access can be taken
     away again from the same page or from Drive. */
  async function submit(email) {
    const to = String(email || (M.tutorEmail || "")).trim();
    if (!to) throw new Error("No tutor address is set for this course.");
    if (!A.valid()) await A.renew();
    await sync();
    if (!fileId) throw new Error("There is nothing to send yet. Mark a lesson complete first.");
    await A.call(`${A.API}/files/${fileId}/permissions?fields=id&sendNotificationEmail=false`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "writer", type: "user", emailAddress: to })
    });
    doc.submitted = now(); doc.submittedAt = now(); save();
    await sync();
    return doc.submitted;
  }
  async function unsubmit(email) {
    const to = String(email || (M.tutorEmail || "")).trim().toLowerCase();
    if (!A.valid()) await A.renew();
    if (!fileId) return;
    const list = await A.call(`${A.API}/files/${fileId}/permissions?fields=permissions(id,emailAddress,role,type)`);
    for (const p of (list.permissions || [])) {
      if (p.type === "user" && String(p.emailAddress || "").toLowerCase() === to) {
        await A.call(`${A.API}/files/${fileId}/permissions/${p.id}`, { method: "DELETE" });
      }
    }
    doc.submitted = null; doc.submittedAt = now(); save();
    await sync();
  }

  /* ---------- start ---------- */
  function begin() {
    if (!A || !A.enabled) return;
    A.onUser(u => {
      if (u) {
        window.MAMBA_backend = backend;
        // lessons ticked before signing in come along, once
        const pre = ls.get(ANON, []);
        if (Array.isArray(pre) && pre.length) {
          pre.forEach(s => { if (!doc.lessons[s]) doc.lessons[s] = { done: true, at: now() }; });
          save(); ls.del(ANON); dirty = true;
        }
        document.querySelectorAll("[data-auth-note]").forEach(n => {
          n.textContent = "Mark it complete to tick it off in the course outline. Your progress and self-check answers are saved to your own Google Drive.";
        });
        paint();
        sync();
      } else {
        window.MAMBA_backend = null;
        if (window.MAMBA_setDone) window.MAMBA_setDone(null);
      }
    });
    window.addEventListener("online", () => { if (dirty) sync(); });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && dirty) sync(); });
    // the first tap of a new hour renews the token in gauth.js; push anything held back once it has
    setInterval(() => { if (dirty && A.user && A.valid()) sync(); }, 20000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", begin); else begin();

  window.MAMBA_PROGRESS = {
    get doc() { return doc; },
    get fileId() { return fileId; },
    doneList: () => doneList(doc), rightFirst: () => rightFirst(doc),
    sync, submit, unsubmit, merge,
    get state() { return state; },
    onState: f => { stateListeners.push(f); f(state); }
  };
})();
