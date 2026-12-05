/* Course project page. The project text is a Google Doc the instructor owns, not content in this repository and not a
   row in a database. Google decides who may open it: the instructor shares the Doc with a learner to release it, and
   removes them to close it again. That is a real gate — a static site cannot hide text from the browser that fetched
   it, so any gate written in JavaScript here would only look like one. */
(function () {
  "use strict";
  const root = document.getElementById("project-root");
  if (!root) return;
  const M = window.MAMBA || {};
  const url = M.projectDoc || "";

  function start() {
    const A = window.MAMBA_AUTH;
    const esc = A ? A.esc : (s => String(s ?? ""));
    if (!url) {
      root.innerHTML = `<div class="empty-state"><p>The course project opens later in the course. Your tutor will tell you when.</p></div>`;
      return;
    }
    const panel = staff => `<p>The project brief, the starter notebooks and the marking scheme are in a Google Doc kept by the course instructor.</p>
      <p><a class="btn btn-primary" href="${esc(url)}" target="_blank" rel="noopener">Open the course project</a></p>
      <p class="muted">If Google says you do not have access, the project has not been released to you yet. Use <strong>Request access</strong> on that page, or ask your tutor.</p>
      ${staff ? `<p class="muted">You are signed in as staff: release the project by sharing that Doc with a learner in Drive, and close it again by removing them.</p>` : ""}`;

    if (!A || !A.enabled) { root.innerHTML = panel(false); return; }
    A.onUser(user => { root.innerHTML = panel(!!user && A.isStaff()); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
