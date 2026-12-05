/* "My progress and scores": a learner's own completion, self-check scores and marks, read from the copy in their own
   Google Drive. Nothing here comes from a course database, because there isn't one. This page is also where a learner
   chooses to share that one file with their tutor, and where they can take the sharing away again. */
(function () {
  "use strict";
  const root = document.getElementById("account-root");
  if (!root) return;
  const M = window.MAMBA || {};

  function start() {
    const A = window.MAMBA_AUTH, P = window.MAMBA_PROGRESS;
    if (!A || !A.enabled || !P) {
      root.innerHTML = `<div class="empty-state"><p>Accounts are not switched on for this course. The lessons you mark as complete are kept in this browser.</p></div>`;
      return;
    }
    const esc = A.esc, META = window.MAMBA_META || [];
    const totalQ = META.reduce((a, l) => a + l.quiz, 0);
    const tutor = M.tutorEmail || "";

    A.onUser(async user => {
      if (!user) {
        root.innerHTML = `<div class="empty-state"><p>Sign in with Google to keep the lessons you complete, your self-check answers and your notebook in <strong>your own Google Drive</strong>, so they follow you to any device.</p>
          <p class="muted">The course keeps no copy and no database. Your tutor sees your progress only if you choose to send it from this page.</p>
          <button class="btn btn-primary" type="button" data-signin>Sign in with Google</button></div>`;
        return;
      }
      root.innerHTML = `<p class="muted">Reading your progress from your Drive…</p>`;
      try { await P.sync(); } catch (e) { /* the local copy is still shown below */ }
      paint(user);
    });

    function paint(user) {
      const doc = P.doc;
      const done = new Map(Object.keys(doc.lessons).filter(s => doc.lessons[s] && doc.lessons[s].done).map(s => [s, doc.lessons[s].at]));
      const quiz = {};
      Object.values(doc.answers).forEach(a => {
        if (!a || !a.lesson) return;
        const q = quiz[a.lesson] = quiz[a.lesson] || { right: 0, n: 0 };
        q.n++; if (a.first) q.right++;
      });
      const right = Object.values(doc.answers).filter(a => a && a.first).length;
      const marks = doc.marks || [];

      let rows = "", part = "";
      META.forEach(l => {
        if (l.part !== part) { part = l.part; rows += `<tr class="part-row"><th colspan="3">${esc(part)}</th></tr>`; }
        const d = done.get(l.slug), q = quiz[l.slug];
        rows += `<tr><td>${l.ready ? `<a href="${M.root}${l.url}">${l.n}. ${esc(l.title)}</a>` : `${l.n}. ${esc(l.title)} <em class="muted">coming soon</em>`}</td>
          <td>${d ? `<span class="pill ok">Completed</span> <span class="muted">${new Date(d).toLocaleDateString()}</span>` : `<span class="muted">Not yet</span>`}</td>
          <td>${l.quiz ? (q ? `${q.right} of ${l.quiz}` + (q.n < l.quiz ? ` <span class="muted">(${q.n} answered)</span>` : "") : `<span class="muted">0 of ${l.quiz}</span>`) : "–"}</td></tr>`;
      });

      const marksTable = marks.length
        ? `<table class="data-table"><thead><tr><th>Item</th><th>Mark</th><th>Comment</th><th>Date</th></tr></thead><tbody>${marks.map(m =>
            `<tr><td>${esc(m.item)}</td><td><b>${+m.score}</b> / ${+m.max_score}</td><td>${esc(m.comment || "")}</td><td class="muted">${new Date(m.at).toLocaleDateString()}</td></tr>`).join("")}</tbody></table>`
        : `<p class="muted">No marks have been recorded yet. Once you send your progress to your tutor, the marks they enter appear here.</p>`;

      const sent = doc.submitted;
      const share = !tutor
        ? `<p class="muted">No tutor address is set for this course, so there is nothing to send.</p>`
        : sent
          ? `<p><span class="pill ok">Sent</span> Your tutor (<code>${esc(tutor)}</code>) can read this one file and write marks into it. Sent ${new Date(sent).toLocaleDateString()}.</p>
             <p class="acct-share-acts"><button class="btn btn-small" type="button" id="resend">Send the latest version</button>
             <button class="link-btn danger" type="button" id="unsend">Stop sharing with my tutor</button><span class="form-msg" role="status"></span></p>`
          : `<p>Your records are in your Drive and nobody else can see them. To be marked, send this one file to your tutor (<code>${esc(tutor)}</code>). They get read and write access to it alone — not to anything else in your Drive — and you can stop sharing at any time.</p>
             <p class="acct-share-acts"><button class="btn btn-primary btn-small" type="button" id="send">Send my progress to my tutor</button><span class="form-msg" role="status"></span></p>`;

      root.innerHTML = `<p>Signed in as <b>${esc(user.name || user.email)}</b> (${esc(user.email)}).</p>
        <div class="stat-row"><div class="stat"><strong>${done.size}</strong> of ${META.length} lessons completed</div>
        <div class="stat"><strong>${right}</strong> of ${totalQ} self-check questions right first time</div>
        <div class="stat"><strong>${marks.length}</strong> marks recorded</div></div>
        <section class="dash-sec"><h2>Where this is kept</h2>
          <p>In <strong>your own Google Drive</strong>, in a folder called “MAMBA notebook”, in a file called “MAMBA progress.json”. The course has no database and keeps no copy. Delete the file or the folder and the record is gone.</p>
          <p class="muted" id="acct-state"></p></section>
        <section class="dash-sec"><h2>Sending your progress to your tutor</h2>${share}</section>
        <h2>Lessons</h2><table class="data-table"><thead><tr><th>Lesson</th><th>Status</th><th>Self-check (first attempts)</th></tr></thead><tbody>${rows}</tbody></table>
        <h2>Marks</h2>${marksTable}`;

      const stateLine = s => ({ local: "Not yet written to Drive.", saving: "Saving to your Drive…", saved: "Up to date in your Drive.",
        paused: "Waiting for Google to confirm this hour's access. Click anywhere to continue.", error: "The last write to Drive did not work; your records are safe in this browser." }[s] || "");
      const sEl = root.querySelector("#acct-state");
      if (sEl) { sEl.textContent = stateLine(P.state); P.onState(s => { if (sEl.isConnected) sEl.textContent = stateLine(s); }); }

      const msgOf = () => root.querySelector(".form-msg");
      const act = async (fn, working, ok) => {
        const msg = msgOf();
        root.querySelectorAll(".acct-share-acts button").forEach(b => { b.disabled = true; });
        if (msg) { msg.textContent = working; msg.className = "form-msg"; }
        try { await fn(); paint(user); }
        catch (e) {
          root.querySelectorAll(".acct-share-acts button").forEach(b => { b.disabled = false; });
          const m = msgOf();
          if (m) { m.textContent = (e && e.message) || String(e); m.className = "form-msg bad"; }
        }
      };
      const send = root.querySelector("#send") || root.querySelector("#resend");
      if (send) send.addEventListener("click", () => act(() => P.submit(tutor), "Sending…"));
      const un = root.querySelector("#unsend");
      if (un) un.addEventListener("click", () => act(() => P.unsubmit(tutor), "Stopping…"));
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
