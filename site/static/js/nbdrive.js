/* MAMBA notebook: a copy of every page in the learner's own Google Drive, as a Google Doc and a Word file, in the
   "MAMBA notebook" folder. Saved automatically a minute after typing stops. Identity, the access token and the folder
   all come from gauth.js, which asks for the drive.file scope only: the site can see the files it made and nothing
   else in the learner's Drive. Mirroring to Docs is a choice, kept per device — a learner can be signed in for their
   progress without every page becoming a Google Doc. */
(function () {
  "use strict";
  const A = window.MAMBA_AUTH;
  const box = document.getElementById("nb-drive");
  if (!box) return;
  if (!A || !A.enabled) { box.hidden = true; return; }
  box.hidden = false;
  const GDOC = "application/vnd.google-apps.document";
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const KEY = "mamba-drive", MAPKEY = "mamba-drive-map";
  const NB = () => window.MAMBA_notebook, store = window.MAMBA_NB;
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  let cfg = ls.get(KEY, { on: false }), map = ls.get(MAPKEY, {});
  let busy = false, again = false, timer = null, state = "idle", lastDone = cfg.last || null, error = "";
  const esc = A.esc;
  const q = s => encodeURIComponent(s);

  function tellStore(s) { document.dispatchEvent(new CustomEvent("nb:drive-state", { detail: s })); }

  /** what is already in the folder (made on any device), so pages are updated rather than copied */
  async function known(fid) {
    const out = {}; let tokn = "";
    do {
      const r = await A.call(`${A.API}/files?q=${q(`'${fid}' in parents and trashed=false`)}&fields=nextPageToken,files(id,mimeType,appProperties)&pageSize=1000${tokn ? "&pageToken=" + tokn : ""}`);
      r.files.forEach(f => {
        const pid = f.appProperties && f.appProperties.mambaPage;
        if (!pid) return;
        out[pid] = out[pid] || {};
        out[pid][f.mimeType === GDOC ? "doc" : "word"] = f.id;
      });
      tokn = r.nextPageToken || "";
    } while (tokn);
    return out;
  }
  const safeName = t => (t || "Untitled page").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 120) || "Untitled page";

  async function upload(page, fid, ids) {
    const blob = await NB().docxBlob([page]);
    const name = safeName(page.title);
    const one = async (kind, id) => {
      const meta = { name: kind === "word" ? name + ".docx" : name };
      if (id) {
        try { return (await A.call(`${A.UP}/files/${id}?uploadType=multipart&fields=id`, { method: "PATCH", body: A.multipart(meta, blob) })).id; }
        catch (e) { if (e.reconnect) throw e; /* gone or not convertible: make a new one */ }
      }
      Object.assign(meta, { parents: [fid], mimeType: kind === "doc" ? GDOC : DOCX, appProperties: { mamba: "notebook", mambaPage: page.id, kind } });
      return (await A.call(`${A.UP}/files?uploadType=multipart&fields=id`, { method: "POST", body: A.multipart(meta, blob) })).id;
    };
    const doc = await one("doc", ids.doc), word = await one("word", ids.word);
    return { doc, word };
  }

  /** bring Drive up to date: every page whose latest version isn't there yet, and deleted pages to the bin */
  async function run() {
    if (!cfg.on || !A.user) return;
    if (busy) { again = true; return; }
    if (!A.valid()) { paint("reconnect"); return; }
    busy = true; paint("saving");
    try {
      await NB().saveNow();
      const all = await store.all(true);
      const todo = all.filter(p => !p.deleted && (!map[p.id] || map[p.id].saved !== p.updated));
      const gone = all.filter(p => p.deleted && map[p.id] && !map[p.id].trashed);
      if (todo.length || gone.length) {
        const fid = await A.folder();
        const there = await known(fid);
        for (const p of todo) {
          const ids = Object.assign({}, there[p.id] || {}, map[p.id] || {});
          const r = await upload(p, fid, ids);
          map[p.id] = { doc: r.doc, word: r.word, saved: p.updated }; ls.set(MAPKEY, map);
        }
        for (const p of gone) {
          for (const id of [map[p.id].doc, map[p.id].word].filter(Boolean)) {
            try { await A.call(`${A.API}/files/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) }); }
            catch (e) { if (e.reconnect) throw e; }
          }
          map[p.id].trashed = true; ls.set(MAPKEY, map);
        }
      }
      lastDone = new Date().toISOString(); cfg.last = lastDone; ls.set(KEY, cfg); error = "";
      paint("done");
    } catch (e) {
      if (e.reconnect) paint("reconnect");
      else { error = e.message || String(e); console.warn("Drive save failed", e); paint("error"); }
    }
    busy = false;
    if (again) { again = false; schedule(5000); }
  }
  function schedule(ms) { clearTimeout(timer); if (cfg.on) timer = setTimeout(run, ms == null ? 60000 : ms); }

  async function connect() {
    try {
      paint("connecting");
      if (!A.user) await A.signIn(); else if (!A.valid()) await A.renew();
      cfg = Object.assign(cfg, { on: true });
      ls.set(KEY, cfg);
      NB().toast("Your pages are being saved to your own Google Drive now.");
      run();
    } catch (e) {
      error = e.message; paint(cfg.on ? "reconnect" : "off");
      NB().toast(e.message || "Google Drive could not be connected.");
    }
  }
  async function reconnect() { try { await A.renew(); run(); } catch (e) { NB().toast(e.message); paint("reconnect"); } }
  function disconnect() {
    cfg = { on: false }; map = {}; ls.set(KEY, cfg); ls.set(MAPKEY, map);
    paint("off");
    NB().toast("Pages will no longer be copied to Drive. The files already there stay in your Drive.");
  }

  function ago(iso) {
    if (!iso) return "";
    const s = (Date.now() - new Date(iso)) / 1000;
    return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  const DRIVE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 3.5h7.6l6 10.4-3.8 6.6H6l-3.8-6.6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8.2 3.5l6 10.4M15.8 3.5l-6 10.4M2.2 13.9h19.6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
  function paint(s) {
    if (s) state = s;
    tellStore(cfg.on ? state : "local");
    if (!cfg.on && state !== "connecting") {
      box.innerHTML = `<p class="nbd-head">${DRIVE_ICON}Google Drive</p><p class="nbd-text">Keep a Google Doc and a Word copy of every page in your own Drive, saved as you write. Only you can see them.</p>
        <button type="button" class="btn btn-small nbd-connect" data-d="connect">Save to my Google Drive</button>`;
      return;
    }
    const fid = ls.get("mamba-g-folder", null);
    const folderLink = fid ? `<a href="https://drive.google.com/drive/folders/${esc(fid)}" target="_blank" rel="noopener">Open folder</a>` : "";
    const line = { connecting: "Connecting…", saving: "Saving to Drive…", done: `Saved ${ago(lastDone)}`,
      idle: lastDone ? `Saved ${ago(lastDone)}` : "Connected", reconnect: "Paused: Google needs you to confirm again",
      error: "Last save failed" }[state] || "";
    box.innerHTML = `<p class="nbd-head">${DRIVE_ICON}Google Drive <span class="nbd-state" data-s="${state}">${esc(line)}</span></p>
      ${A.user ? `<p class="nbd-text">${esc(A.user.email)}</p>` : ""}
      ${state === "error" ? `<p class="nbd-text nbd-err">${esc(error)}</p>` : ""}
      <p class="nbd-acts">${state === "reconnect" ? `<button type="button" class="btn btn-small" data-d="reconnect">Continue saving</button>` : `<button type="button" class="nbd-link" data-d="now">Save now</button>`}
      ${folderLink}<button type="button" class="nbd-link" data-d="off">Stop copying</button></p>`;
  }
  box.addEventListener("click", e => {
    const b = e.target.closest("[data-d]"); if (!b) return;
    ({ connect, reconnect, now: () => A.valid() ? run() : reconnect(), off: disconnect })[b.dataset.d]();
  });
  document.addEventListener("nb:saved", () => schedule());
  if (store) store.onChange(m => { if (m.from !== "editor") schedule(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && cfg.on && A.valid()) run(); });
  setInterval(() => { if (state === "done" || state === "idle") paint(); }, 60000);

  A.onUser(u => {
    if (!u) { paint("off"); return; }
    if (!cfg.on) { paint("off"); return; }
    paint(A.valid() ? "idle" : "reconnect");
    if (A.valid()) schedule(3000);
  });
  paint(cfg.on ? (A.valid() ? "idle" : "reconnect") : "off");

  window.MAMBA_drive = { run, schedule, get state() { return state; }, get map() { return map; } };
})();
