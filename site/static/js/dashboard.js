/* Instructor dashboard, without a database.

   There is nothing central to read, so this page reads what learners have sent. Each learner's "My progress" page
   shares one file — "MAMBA progress.json" in their own Drive — with the tutor's Google account. This page lists the
   files shared with the signed-in tutor and reads them.

   That needs a wider Google permission than learners give: drive.file only ever reaches files the site itself created
   in the signed-in person's own Drive, never a file another person's browser made. So staff are asked once for
   drive.readonly, which lets this page list and read what has been shared with them. Learners are never asked for it.

   Marks are written back into the learner's own file, which is the only copy. A learner can in principle edit a file
   they own, so this page also keeps the tutor's own record in "MAMBA marks.json" in the tutor's Drive, and that copy
   is the one to trust if they ever disagree. */
(function () {
  "use strict";
  const root = document.getElementById("dash-root");
  if (!root) return;
  const M = window.MAMBA || {};

  function start() {
    const A = window.MAMBA_AUTH;
    if (!A || !A.enabled) { root.innerHTML = `<p>Accounts are not switched on for this course.</p>`; return; }
    const esc = A.esc, META = window.MAMBA_META || [];
    const totalQ = META.reduce((a, l) => a + l.quiz, 0);
    const q = s => encodeURIComponent(s);
    let rows = [];              // one per submitted file: {fileId, owner, email, name, doc, modified}
    let ledger = { v: 1, marks: [] }, ledgerId = null;

    function csv(name, header, data) {
      const cell = v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const text = [header, ...data].map(r => r.map(cell).join(",")).join("\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
      a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }

    /* ---------- reading what has been shared ---------- */
    async function readShared() {
      const out = [];
      let page = "";
      do {
        const r = await A.call(`${A.API}/files?q=${q("sharedWithMe=true and name='MAMBA progress.json' and trashed=false")}` +
          `&fields=nextPageToken,files(id,name,modifiedTime,owners(emailAddress,displayName))&pageSize=200${page ? "&pageToken=" + page : ""}`);
        for (const f of (r.files || [])) {
          const owner = (f.owners && f.owners[0]) || {};
          let doc = null;
          try {
            const resp = await fetch(`${A.API}/files/${f.id}?alt=media`, { headers: { Authorization: "Bearer " + A.token() } });
            if (resp.ok) doc = await resp.json();
          } catch (e) { /* listed but unreadable: shown as an error row below */ }
          out.push({ fileId: f.id, email: (owner.emailAddress || "").toLowerCase(), name: owner.displayName || owner.emailAddress || "(unknown)",
            modified: f.modifiedTime, doc: doc, ok: !!doc });
        }
        page = r.nextPageToken || "";
      } while (page);
      out.sort((a, b) => a.name.localeCompare(b.name));
      return out;
    }
    async function readLedger() {
      try {
        const r = await A.readJson("marks");
        if (r) { ledgerId = r.id; if (r.data && Array.isArray(r.data.marks)) ledger = r.data; }
      } catch (e) { if (!e.reconnect) console.warn("marks record not read", e.message); }
    }
    async function writeLedger() {
      ledgerId = await A.writeJson("marks", "MAMBA marks.json", ledger, ledgerId);
    }

    const stat = r => {
      const d = r.doc || { lessons: {}, answers: {}, marks: [] };
      const done = new Set(Object.keys(d.lessons || {}).filter(s => d.lessons[s] && d.lessons[s].done));
      const answers = Object.values(d.answers || {}).filter(Boolean);
      const quiz = {};
      answers.forEach(a => { if (!a.lesson) return; const x = quiz[a.lesson] = quiz[a.lesson] || { right: 0, n: 0 }; x.n++; if (a.first) x.right++; });
      let last = r.modified;
      Object.values(d.lessons || {}).forEach(l => { if (l && l.at && l.at > last) last = l.at; });
      answers.forEach(a => { if (a.lastAt && a.lastAt > last) last = a.lastAt; });
      return { done, answers, quiz, right: answers.filter(a => a.first).length, answered: answers.length, marks: d.marks || [], last };
    };

    /* ---------- the page ---------- */
    A.onUser(async user => {
      if (!user) {
        root.innerHTML = `<div class="empty-state"><p>Sign in with the Google account your learners send their progress to.</p>
          <button class="btn btn-primary" type="button" data-signin>Sign in with Google</button></div>`;
        return;
      }
      if (!A.isStaff()) {
        root.innerHTML = `<p>This page is for tutors and the instructor. Your account is not listed as staff for this course; <a href="${M.root}account.html">see your own progress</a>.</p>`;
        return;
      }
      if (!A.validWide()) { askWide(); return; }
      await load();
    });

    function askWide() {
      root.innerHTML = `<div class="empty-state"><h2>One extra permission</h2>
        <p>Learners keep their records in their own Drive and share one file with you. To list and read those files, this page needs Google's
        <strong>read-only Drive</strong> permission for <em>your</em> account. Learners are never asked for it — they grant the site access only to the files it makes for them.</p>
        <p class="muted">Nothing is uploaded anywhere: the files are read straight from Drive into this page.</p>
        <button class="btn btn-primary" type="button" id="grant">Allow and open the dashboard</button><span class="form-msg" role="status"></span></div>`;
      root.querySelector("#grant").addEventListener("click", async e => {
        const msg = root.querySelector(".form-msg");
        e.target.disabled = true; msg.textContent = "Asking Google…"; msg.className = "form-msg";
        try { await A.renew({ wide: true, consent: true }); await load(); }
        catch (err) { e.target.disabled = false; msg.textContent = err.message; msg.className = "form-msg bad"; }
      });
    }

    async function load() {
      root.innerHTML = `<p class="muted">Reading the files your learners have shared with you…</p>`;
      try {
        [rows] = await Promise.all([readShared(), readLedger()]);
      } catch (e) {
        if (e.reconnect) { askWide(); return; }
        if (e.scope) { askWide(); return; }
        root.innerHTML = `<p class="ix-msg no">The shared files could not be read: ${esc(e.message)}.</p>`;
        return;
      }
      paint();
    }

    function paint() {
      const stats = new Map(rows.map(r => [r.email, stat(r)]));
      const n = rows.length;
      const avg = f => n ? rows.reduce((a, r) => a + f(stats.get(r.email)), 0) / n : 0;

      root.innerHTML = `
        <div class="stat-row">
          <div class="stat"><strong>${n}</strong> learner${n === 1 ? " has" : "s have"} sent their progress</div>
          <div class="stat"><strong>${avg(s => s.done.size).toFixed(1)}</strong> lessons completed on average</div>
          <div class="stat"><strong>${(100 * avg(s => s.answered ? s.right / s.answered : 0)).toFixed(0)}%</strong> self-check questions right first time</div>
          <div class="stat"><strong id="mark-count">${(ledger.marks || []).length}</strong> marks entered</div>
        </div>
        <section class="dash-sec"><h2>How this works now</h2>
          <p>There is no course database. Each learner's record lives in their own Google Drive, and this page shows only the learners who have pressed
          <strong>Send my progress to my tutor</strong> on their “My progress” page. A learner who has not sent theirs does not appear here, and one who stops sharing disappears again.</p>
          <p class="muted">Marks you enter are written into the learner's own file so they can see them, and kept in your own “MAMBA marks.json” as the record to trust.
          <button class="link-btn" type="button" id="refresh">Check for new submissions</button></p></section>
        <section class="dash-sec"><h2>Course project</h2>
          <p>The project text is a Google Doc you own. Release it by sharing that Doc with a learner in Drive, and close it again by removing them.
          ${M.projectDoc ? `<a href="${esc(M.projectDoc)}" target="_blank" rel="noopener">Open the project Doc</a>` : `<em class="muted">No project Doc is set in course.yaml yet.</em>`}</p></section>
        <section class="dash-sec"><div class="dash-head"><h2>Learners</h2>
          <div class="dash-tools"><input type="search" id="flt" placeholder="Filter by name or email">
            <button class="btn btn-small" id="csv-learners" type="button">Download learners (CSV)</button>
            <button class="btn btn-small" id="csv-answers" type="button">Download all answers (CSV)</button></div></div>
          <div class="table-scroll"><table class="data-table" id="ltable"><thead><tr><th>Name</th><th>Email</th><th>Lessons completed</th><th>Self-check, first attempts</th><th>Marks</th><th>Last active</th></tr></thead><tbody></tbody></table></div>
          <div id="detail"></div></section>
        <section class="dash-sec"><h2>Enter a mark</h2>
          ${n ? `<form id="mark-form" class="mark-form">
            <label>Learner<select name="learner" required><option value="">Choose a learner</option>${rows.map(r => `<option value="${esc(r.email)}">${esc(r.name)} (${esc(r.email)})</option>`).join("")}</select></label>
            <label>Item<input name="item" list="items" required placeholder="e.g. Lesson 1 exercises"></label>
            <datalist id="items">${META.map(l => `<option value="Lesson ${l.n} exercises">`).join("")}<option value="Project"><option value="Project peer reviews"></datalist>
            <label>Score<input name="score" type="number" step="any" min="0" required></label>
            <label>Out of<input name="max" type="number" step="any" min="1" value="100" required></label>
            <label class="wide">Comment (optional)<input name="comment"></label>
            <button class="btn btn-primary" type="submit">Save mark</button><span class="form-msg" role="status"></span>
          </form>` : `<p class="muted">No learner has sent their progress yet, so there is nobody to mark.</p>`}</section>
        <section class="dash-sec"><div class="dash-head"><h2>Marks</h2><div class="dash-tools"><button class="btn btn-small" id="csv-marks" type="button">Download marks (CSV)</button></div></div>
          <div class="table-scroll"><table class="data-table"><thead><tr><th>Learner</th><th>Item</th><th>Mark</th><th>Comment</th><th>Date</th><th></th></tr></thead><tbody id="mtable"></tbody></table></div></section>`;

      const tbody = root.querySelector("#ltable tbody");
      function paintLearners() {
        const f = root.querySelector("#flt").value.trim().toLowerCase();
        tbody.innerHTML = rows.filter(r => !f || r.name.toLowerCase().includes(f) || r.email.includes(f)).map(r => {
          const s = stats.get(r.email);
          if (!r.ok) return `<tr><td>${esc(r.name)}</td><td>${esc(r.email)}</td><td colspan="4" class="ix-msg no">This shared file could not be read.</td></tr>`;
          return `<tr data-id="${esc(r.email)}"><td><button class="link-btn" data-show="${esc(r.email)}">${esc(r.name)}</button></td><td>${esc(r.email)}</td>
            <td>${s.done.size} of ${META.length}</td><td>${s.right} of ${totalQ}${s.answered < totalQ ? ` <span class="muted">(${s.answered} answered)</span>` : ""}</td>
            <td>${s.marks.length}</td><td class="muted">${new Date(s.last).toLocaleDateString()}</td></tr>`;
        }).join("") || `<tr><td colspan="6" class="muted">${rows.length ? "No one matches that filter." : "Nobody has sent their progress yet."}</td></tr>`;
      }
      function showDetail(email) {
        const r = rows.find(x => x.email === email), s = stats.get(email);
        root.querySelector("#detail").innerHTML = `<div class="detail-box"><h3>${esc(r.name)}</h3>
          <table class="data-table"><thead><tr><th>Lesson</th><th>Completed</th><th>Self-check</th></tr></thead><tbody>${META.map(l => {
            const x = s.quiz[l.slug];
            return `<tr><td>${l.n}. ${esc(l.title)}</td><td>${s.done.has(l.slug) ? '<span class="pill ok">Yes</span>' : '<span class="muted">No</span>'}</td><td>${l.quiz ? (x ? `${x.right} of ${l.quiz}` : `<span class="muted">not started</span>`) : "–"}</td></tr>`;
          }).join("")}</tbody></table></div>`;
        root.querySelector("#detail").scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      const nameOf = email => { const r = rows.find(x => x.email === email); return r ? r.name : email; };
      function paintMarks() {
        const tile = root.querySelector("#mark-count");
        if (tile) tile.textContent = (ledger.marks || []).length;
        root.querySelector("#mtable").innerHTML = (ledger.marks || []).slice().reverse().map(m =>
          `<tr><td>${esc(nameOf(m.email))}</td><td>${esc(m.item)}</td><td><b>${+m.score}</b> / ${+m.max_score}</td>
           <td>${esc(m.comment || "")}</td><td class="muted">${new Date(m.at).toLocaleDateString()}</td>
           <td><button class="link-btn danger" data-del="${esc(m.id)}">Delete</button></td></tr>`).join("")
          || `<tr><td colspan="6" class="muted">No marks yet. Use the form above to enter the first one.</td></tr>`;
      }
      paintLearners(); paintMarks();
      root.querySelector("#flt").addEventListener("input", paintLearners);
      root.querySelector("#refresh").addEventListener("click", () => load());

      /** write the learner's marks back into their own file, then record our own copy */
      async function pushMarks(email) {
        const r = rows.find(x => x.email === email);
        if (!r) throw new Error("That learner's file is no longer shared with you.");
        const mine = (ledger.marks || []).filter(m => m.email === email)
          .map(m => ({ item: m.item, score: m.score, max_score: m.max_score, comment: m.comment, at: m.at, by: m.by }));
        const fresh = await fetch(`${A.API}/files/${r.fileId}?alt=media`, { headers: { Authorization: "Bearer " + A.token() } });
        if (!fresh.ok) throw new Error("That learner's file could not be read (" + fresh.status + ").");
        const doc = await fresh.json();
        doc.marks = mine;
        const body = new Blob([JSON.stringify(doc, null, 1)], { type: "application/json" });
        const put = await fetch(`${A.UP}/files/${r.fileId}?uploadType=media&fields=id`, {
          method: "PATCH", headers: { Authorization: "Bearer " + A.token(), "Content-Type": "application/json" }, body
        });
        if (!put.ok) {
          let m = put.status + "";
          try { m = (await put.json()).error.message; } catch (e) {}
          throw new Error("The mark was saved in your own record, but could not be written into the learner's file: " + m);
        }
        r.doc = doc;
      }

      root.addEventListener("click", async e => {
        const show = e.target.closest("[data-show]"); if (show) showDetail(show.dataset.show);
        const del = e.target.closest("[data-del]");
        if (del) {
          if (!del.dataset.armed) {                       // two clicks, no pop-up
            del.dataset.armed = "1"; del.textContent = "Click again to delete";
            setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = "Delete"; } }, 4000);
            return;
          }
          const m = (ledger.marks || []).find(x => String(x.id) === del.dataset.del);
          if (!m) return;
          ledger.marks = ledger.marks.filter(x => String(x.id) !== del.dataset.del);
          try { await writeLedger(); await pushMarks(m.email); } catch (err) { console.warn(err.message); }
          stats.set(m.email, stat(rows.find(x => x.email === m.email) || {}));
          paintMarks(); paintLearners();
        }
      });

      const form = root.querySelector("#mark-form");
      if (form) form.addEventListener("submit", async e => {
        e.preventDefault();
        const f = e.target, msg = f.querySelector(".form-msg");
        const email = f.learner.value, item = f.item.value.trim();
        const score = +f.score.value, max = +f.max.value;
        if (!email || !item) { msg.textContent = "Choose a learner and name the item."; msg.className = "form-msg bad"; return; }
        if (score > max) { msg.textContent = "The score is larger than the maximum."; msg.className = "form-msg bad"; return; }
        const btn = f.querySelector('button[type="submit"]'); btn.disabled = true;
        msg.textContent = "Saving…"; msg.className = "form-msg";
        const mark = { id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())), email, item, score, max_score: max,
          comment: f.comment.value.trim() || null, at: new Date().toISOString(), by: A.email };
        ledger.marks = (ledger.marks || []).concat([mark]);
        try {
          await writeLedger();
          await pushMarks(email);
          msg.textContent = `Saved: ${nameOf(email)}, ${item}, ${score} / ${max}.`; msg.className = "form-msg ok";
        } catch (err) {
          msg.textContent = err.message; msg.className = "form-msg bad";
        }
        btn.disabled = false;
        stats.set(email, stat(rows.find(x => x.email === email)));
        paintMarks(); paintLearners();
        f.score.value = ""; f.comment.value = "";
      });

      root.querySelector("#csv-learners").addEventListener("click", () => csv("mamba_learners.csv",
        ["name", "email", "lessons_completed", ...META.map(l => `L${l.n}_completed`), "selfcheck_right_first", "selfcheck_answered", ...META.filter(l => l.quiz).map(l => `L${l.n}_selfcheck`)],
        rows.map(r => { const s = stats.get(r.email); return [r.name, r.email, s.done.size, ...META.map(l => s.done.has(l.slug) ? 1 : 0), s.right, s.answered,
          ...META.filter(l => l.quiz).map(l => (s.quiz[l.slug] || { right: "" }).right)]; })));
      root.querySelector("#csv-answers").addEventListener("click", () => csv("mamba_selfcheck_answers.csv",
        ["name", "email", "lesson", "question", "first_attempt_correct", "last_attempt_correct", "attempts", "last_answered"],
        rows.flatMap(r => Object.keys((r.doc || {}).answers || {}).map(qid => {
          const a = r.doc.answers[qid];
          return [r.name, r.email, a.lesson, qid, a.first ? 1 : 0, a.last ? 1 : 0, a.n || 1, a.lastAt];
        }))));
      root.querySelector("#csv-marks").addEventListener("click", () => csv("mamba_marks.csv",
        ["name", "email", "item", "score", "max_score", "comment", "entered_by", "entered_at"],
        (ledger.marks || []).map(m => [nameOf(m.email), m.email, m.item, m.score, m.max_score, m.comment, m.by, m.at])));
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
