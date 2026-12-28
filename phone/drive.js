// Signing in to Google, and reading and writing the dashboard's one hidden sync file.
// The sign-in is Google's redirect for pages with no server: it gives a pass that lasts an hour and
// can only open this app's own hidden folder. When it runs out, a quick trip to Google renews it.
"use strict";
const Drive = (() => {
  // Not a secret: it only works from the addresses listed for it in Google Cloud.
  const CLIENT_ID = "";
  const SCOPE = "https://www.googleapis.com/auth/drive.appdata", FILE = "daily-dashboard-sync.json";
  const API = "https://www.googleapis.com/drive/v3", UP = "https://www.googleapis.com/upload/drive/v3";
  const get = (k) => { try { return JSON.parse(localStorage.getItem("dd-phone-" + k)); } catch { return null; } };
  const put = (k, v) => (v == null ? localStorage.removeItem("dd-phone-" + k) : localStorage.setItem("dd-phone-" + k, JSON.stringify(v)));
  const fail = (code) => Object.assign(new Error(code), { code });

  const clientId = () => CLIENT_ID || get("client") || "";
  const setClientId = (v) => { if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(v)) return false; put("client", v); return true; };
  const signedIn = () => { const t = get("token"); return !!t && t.until > Date.now() + 60e3; };
  const known = () => !!get("known"); // has signed in on this phone before
  const email = () => get("email") || "";

  // how: "" the first time, "quiet" to renew without any screens, "choose" to pick another account
  function signIn(how = "") {
    const state = crypto.randomUUID();
    put("state", { state, quiet: how === "quiet" });
    const q = new URLSearchParams({ client_id: clientId(), redirect_uri: location.origin + location.pathname.replace(/index\.html$/, ""), response_type: "token", scope: SCOPE, state });
    if (how === "quiet") q.set("prompt", "none");
    if (how === "choose") q.set("prompt", "select_account"); else if (email()) q.set("login_hint", email());
    location.assign("https://accounts.google.com/o/oauth2/v2/auth?" + q);
  }
  // Reads Google's answer out of the address, if there is one. Returns "", "ok", or what went wrong.
  function returned() {
    const h = new URLSearchParams(location.hash.slice(1)); if (!h.has("state")) return "";
    history.replaceState(null, "", location.pathname);
    const was = get("state"); put("state", null);
    if (!was || h.get("state") !== was.state) return "failed";
    if (h.get("error")) { if (was.quiet) put("tap", true); return was.quiet ? "tap" : h.get("error") === "access_denied" ? "denied" : "failed"; }
    if (!h.get("access_token")) return "failed";
    if (!(h.get("scope") || "").split(" ").includes(SCOPE)) return "no_permission";
    put("token", { value: h.get("access_token"), until: Date.now() + (+h.get("expires_in") || 3600) * 1000 });
    put("known", true); put("tap", null);
    return "ok";
  }
  const mayRenew = () => !!clientId() && known() && !get("tap"); // a renewal that failed waits for a tap
  function signOut() {
    const t = get("token");
    // ends this pass only by forgetting it: revoking it at Google would sign the computers out too
    for (const k of ["token", "known", "email", "tap", "state"]) put(k, null);
    return !!t;
  }

  async function call(url, opts = {}) {
    if (!signedIn()) throw fail("expired");
    let r;
    try { r = await fetch(url, { ...opts, cache: "no-store", signal: AbortSignal.timeout(20e3), headers: { Authorization: "Bearer " + get("token").value, ...opts.headers } }); }
    catch { throw fail("offline"); }
    if (r.ok) return r;
    const msg = (await r.json().catch(() => null))?.error?.message || "";
    if (r.status === 401) { put("token", null); throw fail("expired"); }
    throw Object.assign(fail(/has not been used|is disabled/i.test(msg) ? "api_off" : r.status === 403 ? "no_permission" : "refused"), { answered: true });
  }
  // The newest file, or an error. A file that's missing or unreadable is never replaced: only a computer starts one.
  async function pull() {
    const q = new URLSearchParams({ spaces: "appDataFolder", q: `name='${FILE}'`, fields: "files(id)", orderBy: "modifiedTime desc" });
    const f = (await (await call(`${API}/files?${q}`)).json()).files?.[0];
    if (!f) {
      if (!email()) await call(`${API}/about?fields=user(emailAddress)`).then((r) => r.json()).then((r) => put("email", r.user?.emailAddress)).catch(() => {});
      throw fail("no_file");
    }
    if (!email()) call(`${API}/about?fields=user(emailAddress)`).then((r) => r.json()).then((r) => put("email", r.user?.emailAddress)).catch(() => {});
    let doc;
    try { doc = await (await call(`${API}/files/${encodeURIComponent(f.id)}?alt=media`)).json(); } catch (e) { throw typeof e.code === "string" ? e : fail(e instanceof SyntaxError ? "bad_file" : "offline"); }
    if (!PhoneSync.usable(doc)) throw fail("bad_file");
    return { id: f.id, doc };
  }
  const push = (id, doc) => call(`${UP}/files/${encodeURIComponent(id)}?uploadType=media`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) });

  return { get, put, clientId, setClientId, signedIn, known, email, signIn, returned, mayRenew, signOut, pull, push };
})();
