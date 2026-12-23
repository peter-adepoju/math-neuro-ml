/* Life OS, from the MAMBA site.

   There is no course database, so nothing outside this browser can ask the site how a learner is getting on, and
   nothing can reach in and change it. What can happen is this: while the site is open it tells Life OS where the
   learner has got to, and takes away anything Life OS has been asked to pass on. At the moment that is one thing,
   ticking a lesson as complete, which runs through the same path as the button on the lesson page and so lands in
   the learner's own Drive copy like any other tick.

   The token is kept in this browser rather than in "MAMBA progress.json". That file is the learner's record and a
   tutor may hold a shared copy of it; a token to another service has no business travelling with marks. The cost is
   that the token is pasted once per device, which is the right trade. */
(function () {
  "use strict";
  const ENDPOINT = "https://peter-life-os.vercel.app/api/bridge";
  const TOKEN = "mamba-lifeos-token-v1";

  const M = window.MAMBA || {};
  const ls = {
    get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } },
    set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} }
  };

  const token = () => ls.get(TOKEN).trim();
  function setToken(v) {
    ls.set(TOKEN, (v || "").trim());
    window.dispatchEvent(new CustomEvent("mamba:lifeos-token"));
  }

  /* ---------- what the site says about itself ---------- */
  /* Pure, so it can be reasoned about on its own: everything it needs is handed to it. */
  function summarise(s) {
    const ready = s.ready.length;
    const done = s.done.filter(slug => s.ready.indexOf(slug) !== -1).length;
    const next = s.ready.filter(slug => s.done.indexOf(slug) === -1)[0] || null;
    const marks = s.marks || [];

    const headline = !s.signedIn
      ? "not signed in on this device"
      : next
        ? "next up: " + ((M.titles || {})[next] || next)
        : ready && done >= ready ? "every lesson so far is complete" : "nothing started yet";

    const things = marks.slice(-10).map(function (m) {
      return { id: "mark:" + m.item, title: m.item + ": " + m.score + " of " + m.max_score, when: String(m.at).slice(0, 10) };
    });

    return {
      headline: headline,
      counts: {
        "lessons done": done,
        "lessons out": ready,
        "self-check right first time": s.rightFirst,
        "self-check questions": s.totalQuestions,
        "marks recorded": marks.length
      },
      things: things,
      note: s.signedIn
        ? (s.submitted ? null : "Progress has not been sent to the tutor.")
        : "Sign in on this device for the course to report anything to Life OS."
    };
  }

  function readState() {
    const P = window.MAMBA_PROGRESS, A = window.MAMBA_AUTH;
    const signedIn = !!(A && A.user && P);
    const doc = signedIn ? P.doc : { lessons: {}, answers: {}, marks: [], submitted: null };
    const quizCounts = M.quizCounts || {};
    return {
      signedIn: signedIn,
      ready: (M.ready || []).slice(),
      done: Object.keys(doc.lessons || {}).filter(function (s) { return doc.lessons[s] && doc.lessons[s].done; }),
      rightFirst: Object.keys(doc.answers || {}).filter(function (q) { return doc.answers[q] && doc.answers[q].first; }).length,
      totalQuestions: Object.keys(quizCounts).reduce(function (a, k) { return a + (quizCounts[k] || 0); }, 0),
      marks: (doc.marks || []).slice(),
      submitted: !!doc.submitted
    };
  }

  /* ---------- which lesson a request means ---------- */
  /* A lesson is named by its slug, with or without a "lesson:" in front. Nothing is guessed from a title: two
     lessons can share most of a name and the wrong tick is worse than no tick. */
  function findLesson(detail, ready) {
    const raw = String((detail && (detail.id || detail.lesson)) || "").trim();
    const slug = raw.replace(/^lesson:/, "");
    if (!slug) return { refused: "This needs the lesson's name, as it appears in its web address." };
    if (ready.indexOf(slug) === -1) return { refused: 'There is no lesson called "' + slug + '" out yet.' };
    return { slug: slug };
  }

  async function carryOut(ask) {
    const refused = function (why) { return { id: ask.id, ok: false, result: { why: why } }; };
    const P = window.MAMBA_PROGRESS, A = window.MAMBA_AUTH;
    const detail = ask.detail || {};

    if (ask.what === "close") {
      if (!window.MAMBA_backend || !P || !(A && A.user)) {
        return refused("Nobody is signed in on this device, so there is no progress file to write to.");
      }
      const found = findLesson(detail, (M.ready || []));
      if (found.refused) return refused(found.refused);
      const already = P.doc.lessons[found.slug] && P.doc.lessons[found.slug].done;
      if (already) return { id: ask.id, ok: true, result: { already: true, lesson: found.slug } };
      await window.MAMBA_backend.saveProgress(found.slug, true);
      if (window.MAMBA_setDone) window.MAMBA_setDone(P.doneList());
      try { await P.sync(); } catch (e) { /* held locally and written on the next renewal */ }
      return { id: ask.id, ok: true, result: { done: found.slug } };
    }

    if (ask.what === "add") return refused("The lessons are written for the course; they cannot be added from outside.");
    if (ask.what === "note") return refused("Notes belong on the notebook page, in the learner's own Drive, and are not written from outside.");
    if (ask.what === "update") return refused("A score or a mark is a record of what happened and is not changed from outside.");
    return refused('The course does not know how to "' + ask.what + '".');
  }

  /* ---------- the conversation ---------- */
  async function say(body) {
    const r = await fetch(ENDPOINT, {
      method: "POST",
      headers: { authorization: "Bearer " + token(), "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!r.ok) throw new Error("Life OS said " + r.status);
    return await r.json();
  }

  async function talk() {
    if (!token() || !navigator.onLine) return { said: false, carried: 0 };
    const first = await say({ state: summarise(readState()) });
    const asks = (first && first.requests) || [];
    if (!asks.length) return { said: true, carried: 0 };
    const done = [];
    for (const ask of asks) {
      try { done.push(await carryOut(ask)); }
      catch (e) { done.push({ id: ask.id, ok: false, result: { why: e.message } }); }
    }
    await say({ state: summarise(readState()), done: done });
    return { said: true, carried: done.length };
  }


  /* ---------- the token field, on "My progress" ---------- */
  function paint() {
    const root = document.getElementById("lifeos-root");
    if (!root) return;
    root.hidden = false;
    if (token()) {
      root.innerHTML = '<h2>Life OS</h2>' +
        '<p>Life OS can see how many lessons you have completed, how many self-check questions you got right first ' +
        'time and how many marks are recorded. It can ask the course to tick a lesson as complete, and nothing else: ' +
        'it cannot change a score, a mark or a note.</p>' +
        '<p class="acct-share-acts"><button class="link-btn danger" type="button" id="lifeos-off">Disconnect Life OS</button>' +
        '<span class="form-msg" role="status"></span></p>';
      root.querySelector("#lifeos-off").addEventListener("click", function () {
        setToken("");
        paint();
      });
      return;
    }
    root.innerHTML = '<h2>Life OS</h2>' +
      '<p>Life OS keeps the rest of your week: deadlines, applications, what is owed. Paste the token from its ' +
      '"Your apps" page and this course will tell it where you have got to, and pick up a lesson you have ticked ' +
      'off over there. The token stays in this browser, not in your progress file, so it never travels to your ' +
      'tutor with your marks.</p>' +
      '<form class="auth-form" id="lifeos-form"><label for="lifeos-token">Token from Life OS' +
      '<input id="lifeos-token" type="password" autocomplete="off" spellcheck="false" placeholder="los_..."></label>' +
      '<button class="btn btn-primary btn-small" type="submit">Connect</button>' +
      '<span class="form-msg" role="status"></span></form>';
    root.querySelector("#lifeos-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const msg = root.querySelector(".form-msg");
      const value = root.querySelector("#lifeos-token").value.trim();
      if (!value) return;
      msg.textContent = "Connecting…";
      setToken(value);
      let out = null;
      try { out = await talk(); } catch (err) { out = null; }
      paint();
      const after = document.querySelector("#lifeos-root .form-msg");
      if (after) after.textContent = out && out.said ? "Life OS has heard from the course." : "Saved. Life OS did not answer just now, so the course will try again.";
    });
  }

  let last = 0;
  function go() {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - last < 60000) return;
    last = Date.now();
    talk().catch(function () { /* Life OS being down is not the course's problem */ });
  }

  function start() {
    paint();
    document.addEventListener("visibilitychange", go);
    window.addEventListener("online", go);
    setInterval(go, 5 * 60000);
    go();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();

  window.MAMBA_LIFEOS = { token: token, setToken: setToken, talk: talk, summarise: summarise, readState: readState, findLesson: findLesson };
})();
