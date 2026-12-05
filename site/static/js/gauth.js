/* MAMBA accounts, without a database. Identity comes from Google; every record a learner makes is a file in that
   learner's own Google Drive. This module is the one place that talks to Google: it holds the access token, finds the
   "MAMBA notebook" folder, and makes authorised Drive calls. progress.js, nbdrive.js, account.js and dashboard.js all
   go through it. Needs a Google OAuth client id in course.yaml; with none, the site runs signed-out and progress stays
   in the browser.

   Scopes. Learners get drive.file only: the site can see the files it made and nothing else in their Drive. Staff
   pages additionally ask for drive.readonly, because reading a learner's submitted file is impossible otherwise —
   drive.file never reaches a file another person's browser created. Only staff are asked for the wider scope, and
   only on the dashboard. */
(function () {
  "use strict";
  const CLIENT = window.MAMBA_GOOGLE || "";
  const M = window.MAMBA || {};
  const API = "https://www.googleapis.com/drive/v3";
  const UP = "https://www.googleapis.com/upload/drive/v3";
  const FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
  const READ_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
  const ID_SCOPES = "openid email profile";
  const FOLDER = "application/vnd.google-apps.folder";
  const SESSKEY = "mamba-g-session";          // who was signed in, so a reload knows before Google answers
  const TOKKEY = "mamba-g-token";
  const FOLDKEY = "mamba-g-folder";

  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const ss = {
    get(k, d) { try { const v = sessionStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) {} }
  };

  /* Staff are listed in course.yaml by email. This decides what the site shows, not what Google allows: the only
     records a staff account can actually read are the files learners have chosen to share with it. */
  const STAFF = (M.staff || []).map(s => String(s).trim().toLowerCase()).filter(Boolean);
  const roleOf = email => STAFF.includes(String(email || "").toLowerCase()) ? "instructor" : "learner";

  let user = ls.get(SESSKEY, null);           // {email, name, picture} — remembered so the top bar paints at once
  let tok = (() => { const t = ss.get(TOKKEY, null); return t && t.exp > Date.now() + 60000 ? t : null; })();
  let wide = !!(tok && tok.wide);
  let client = null, clientWide = null, pending = null, ready = false;
  const listeners = [];

  function announce() { ready = true; listeners.forEach(f => { try { f(user, user ? { full_name: user.name, email: user.email, role: roleOf(user.email) } : null); } catch (e) { console.warn(e); } }); }

  /* ---------- Google Identity Services ---------- */
  function gis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (gis.p) return gis.p;
    return (gis.p = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.onload = res;
      s.onerror = () => { gis.p = null; rej(new Error("Google sign-in could not load. Check your connection and reload.")); };
      document.head.appendChild(s);
    }));
  }
  function makeClient(scopes) {
    return google.accounts.oauth2.initTokenClient({
      client_id: CLIENT,
      scope: scopes,
      callback: r => {
        const p = pending; pending = null;
        if (!p) return;
        if (r.error || !r.access_token) { p.rej(new Error(r.error === "access_denied" ? "Google access was not given." : (r.error_description || r.error || "Google sign-in did not finish."))); return; }
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, FILE_SCOPE)) { p.rej(new Error("MAMBA needs permission to keep your files in your Drive.")); return; }
        tok = { v: r.access_token, exp: Date.now() + (Math.max(60, (+r.expires_in || 3600)) - 60) * 1000, wide: google.accounts.oauth2.hasGrantedAllScopes(r, READ_SCOPE) };
        wide = tok.wide;
        ss.set(TOKKEY, tok);
        p.res(tok.v);
      },
      error_callback: e => {
        const p = pending; pending = null;
        if (!p) return;
        p.rej(new Error(e && e.type === "popup_closed" ? "The Google window was closed before sign-in finished." : "Google sign-in did not finish."));
      }
    });
  }
  /** Ask Google for a token. Must be called from a click or key press the first time in each hour: it may open a window. */
  async function askToken(opts) {
    opts = opts || {};
    if (!CLIENT) throw new Error("This site has no Google client id, so accounts are switched off.");
    await gis();
    const needWide = !!opts.wide;
    const scopes = ID_SCOPES + " " + FILE_SCOPE + (needWide ? " " + READ_SCOPE : "");
    if (needWide) { if (!clientWide) clientWide = makeClient(scopes); } else if (!client) client = makeClient(scopes);
    const c = needWide ? clientWide : client;
    if (pending) throw new Error("A Google sign-in window is already open.");
    return new Promise((res, rej) => {
      pending = { res, rej };
      try { c.requestAccessToken({ prompt: opts.consent ? "consent" : "", login_hint: (user && user.email) || undefined, hint: (user && user.email) || undefined }); }
      catch (err) { pending = null; rej(err); }
    });
  }
  const valid = () => !!(tok && tok.exp > Date.now());
  const validWide = () => valid() && wide;

  /* ---------- authorised Drive calls ---------- */
  function needToken() { const e = new Error("reconnect"); e.reconnect = true; return e; }
  async function call(url, opts) {
    if (!valid()) throw needToken();
    const r = await fetch(url, Object.assign({}, opts, {
      headers: Object.assign({ Authorization: "Bearer " + tok.v }, (opts && opts.headers) || {})
    }));
    if (r.status === 401) { tok = null; ss.del(TOKKEY); throw needToken(); }
    if (r.status === 403) {
      let m = "";
      try { m = (await r.json()).error.message; } catch (e) {}
      if (/insufficient|scope|permission/i.test(m)) { const e = new Error(m || "Google refused: not enough permission."); e.scope = true; throw e; }
      throw new Error(m || "Google refused that request.");
    }
    if (!r.ok) { let m = r.status + ""; try { m = (await r.json()).error.message; } catch (e) {} throw new Error(m); }
    return r.status === 204 ? null : r.json();
  }
  function multipart(meta, blob) {
    const fd = new FormData();
    fd.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
    fd.append("file", blob);
    return fd;
  }
  const q = s => encodeURIComponent(s);

  /** The one "MAMBA notebook" folder in this learner's Drive. Found by its app property, so it survives a rename. */
  let folderPromise = null;
  function folder() {
    if (folderPromise) return folderPromise;
    folderPromise = (async () => {
      const cached = ls.get(FOLDKEY, null);
      if (cached) {
        try { const f = await call(`${API}/files/${cached}?fields=id,trashed`); if (!f.trashed) return cached; } catch (e) { if (e.reconnect) { folderPromise = null; throw e; } }
      }
      const found = await call(`${API}/files?q=${q(`mimeType='${FOLDER}' and appProperties has { key='mamba' and value='notebook' } and trashed=false`)}&fields=files(id)&spaces=drive`);
      const id = found.files[0] ? found.files[0].id : (await call(`${API}/files?fields=id`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "MAMBA notebook", mimeType: FOLDER, appProperties: { mamba: "notebook" },
          description: "Your notes and progress from MAMBA: Mathematical Sciences for Brain Data. Updated automatically by the course website."
        })
      })).id;
      ls.set(FOLDKEY, id);
      return id;
    })();
    folderPromise.catch(() => { folderPromise = null; });
    return folderPromise;
  }

  /** Read a JSON file this app made in the folder, by its app property. Returns {id, data} or null. */
  async function readJson(prop) {
    const fid = await folder();
    const found = await call(`${API}/files?q=${q(`'${fid}' in parents and appProperties has { key='mambaFile' and value='${prop}' } and trashed=false`)}&fields=files(id,modifiedTime)&spaces=drive`);
    if (!found.files.length) return null;
    const id = found.files[0].id;
    if (!valid()) throw needToken();
    const r = await fetch(`${API}/files/${id}?alt=media`, { headers: { Authorization: "Bearer " + tok.v } });
    if (r.status === 401) { tok = null; ss.del(TOKKEY); throw needToken(); }
    if (!r.ok) throw new Error("That file could not be read from Drive (" + r.status + ").");
    let data = null;
    try { data = await r.json(); } catch (e) { data = null; }
    return { id, data, modified: found.files[0].modifiedTime };
  }
  /** Write a JSON file this app owns in the folder, creating it the first time. Returns the file id. */
  async function writeJson(prop, name, data, existingId) {
    const fid = await folder();
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
    if (existingId) {
      try { return (await call(`${UP}/files/${existingId}?uploadType=multipart&fields=id`, { method: "PATCH", body: multipart({ name }, blob) })).id; }
      catch (e) { if (e.reconnect) throw e; /* gone: fall through and make a new one */ }
    }
    return (await call(`${UP}/files?uploadType=multipart&fields=id`, {
      method: "POST",
      body: multipart({ name, parents: [fid], mimeType: "application/json", appProperties: { mamba: "notebook", mambaFile: prop } }, blob)
    })).id;
  }

  /* ---------- signing in and out ---------- */
  async function whoami() {
    const me = await call(`${API}/about?fields=user(emailAddress,displayName,photoLink)`);
    return { email: me.user.emailAddress, name: me.user.displayName || me.user.emailAddress, picture: me.user.photoLink || "" };
  }
  async function signIn(opts) {
    await askToken(Object.assign({ consent: !user }, opts));
    user = await whoami();
    ls.set(SESSKEY, user);
    announce();
    return user;
  }
  /** Renew a lapsed hour without a window, if Google will allow it. */
  async function renew(opts) {
    await askToken(opts);
    if (!user) { user = await whoami(); ls.set(SESSKEY, user); }
    announce();
    return tok.v;
  }
  function signOut() {
    if (tok && window.google && google.accounts && google.accounts.oauth2) { try { google.accounts.oauth2.revoke(tok.v, () => {}); } catch (e) {} }
    tok = null; wide = false; user = null; folderPromise = null;
    ss.del(TOKKEY); ls.del(SESSKEY); ls.del(FOLDKEY);
    announce();
  }

  /* ---------- the account area in the top bar ---------- */
  const area = document.getElementById("account");
  function paintArea() {
    if (!area) return;
    if (!CLIENT) { area.hidden = true; return; }
    if (!user) {
      area.innerHTML = `<button class="acct-signin" type="button">Sign in</button>`;
      area.querySelector("button").addEventListener("click", () => signIn().catch(err => alertSignIn(err)));
      return;
    }
    const initials = String(user.name || user.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
    const staff = roleOf(user.email) !== "learner";
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    area.innerHTML = `<button class="acct-btn" type="button" aria-haspopup="true" aria-expanded="false"><span class="acct-avatar">${esc(initials)}</span><span class="sr">Account menu</span></button>
      <div class="acct-menu" hidden><p class="acct-name">${esc(user.name)}</p><p class="acct-email">${esc(user.email)}</p>
      <a href="${M.root}account.html">My progress and scores</a><a href="${M.root}notebook.html">My notebook</a>
      <a href="#" data-install${standalone ? " hidden" : ""}>Install the app</a>${staff ? `<a href="${M.root}dashboard.html">Instructor dashboard</a>` : ""}
      <button type="button" class="acct-out">Sign out</button></div>`;
    const btn = area.querySelector(".acct-btn"), menu = area.querySelector(".acct-menu");
    btn.addEventListener("click", e => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute("aria-expanded", String(!menu.hidden)); });
    document.addEventListener("click", e => { if (!area.contains(e.target)) { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); } });
    area.querySelector(".acct-out").addEventListener("click", () => { signOut(); location.reload(); });
  }
  function alertSignIn(err) {
    const t = window.MAMBA_notebook && window.MAMBA_notebook.toast;
    if (t) t(err.message); else console.warn(err.message);
  }
  listeners.push(paintArea);
  document.addEventListener("click", e => { const a = e.target.closest("[data-signin]"); if (a) { e.preventDefault(); signIn().catch(alertSignIn); } });

  /* ---------- start ---------- */
  /* A remembered sign-in paints at once. The token itself lasts an hour, so on a later visit the first tap or key
     press quietly renews it; nothing is lost in the meantime because every module keeps a local copy. */
  if (CLIENT && user && !valid()) {
    gis().catch(() => {});
    const renewOnce = () => {
      document.removeEventListener("pointerdown", renewOnce, true);
      document.removeEventListener("keydown", renewOnce, true);
      if (!valid()) renew().catch(() => {});
    };
    document.addEventListener("pointerdown", renewOnce, true);
    document.addEventListener("keydown", renewOnce, true);
  }
  setTimeout(announce, 0);

  window.MAMBA_AUTH = {
    get user() { return user; },
    get email() { return user && user.email; },
    role: () => user ? roleOf(user.email) : null,
    isStaff: () => !!user && roleOf(user.email) !== "learner",
    onUser(f) { listeners.push(f); if (ready) f(user, user ? { full_name: user.name, email: user.email, role: roleOf(user.email) } : null); },
    open: signIn, signIn, signOut, renew, askToken,
    valid, validWide, call, folder, readJson, writeJson, multipart,
    token: () => tok && tok.v, API, UP, esc, enabled: !!CLIENT
  };
})();
