// The phone version of the dashboard. Each section is { id, title, icon, mount(el, ctx), render() };
// to add one, write its file, list it here, and give sync.js any new kind of change it makes.
"use strict";
(() => {
  const SECTIONS = [TodoSection, BooksSection];
  const KEEP = 40; // days of history kept on the phone
  let doc = Drive.get("doc") || PhoneSync.trim({}, ""), queue = Drive.get("queue") || [], state = null;
  let here = SECTIONS.find((s) => s.id === Drive.get("tab")) || SECTIONS[0], busy = false, again = false, timer = null, problem = "", at = Drive.get("at") || 0;

  const refresh = () => { state = PhoneSync.view(doc, queue, Date.now()); };
  const ctx = {
    state: () => state,
    act(op) { queue.push({ id: uid(), t: Date.now(), ...op }); Drive.put("queue", queue); refresh(); here.render(); status(); later(700); },
    toast(msg, undo) {
      const t = $("#toast"); t.textContent = msg;
      if (undo) { const b = document.createElement("button"); b.textContent = "Undo"; b.onclick = () => { t.hidden = true; undo(); }; t.append(b); }
      t.hidden = false; clearTimeout(ctx.toast.t); ctx.toast.t = setTimeout(() => (t.hidden = true), undo ? 7000 : 3500);
    },
    sheet(html) { const d = $("#sheet"); d.onclick = null; d.innerHTML = html; if (!d.open) d.showModal(); const h = $("h2", d); h.tabIndex = -1; h.focus(); return d; },
  };

  const PROBLEM = {
    offline: "No connection. Changes are kept on this phone.",
    expired: "Tap to sign in again",
    tap: "Tap to sign in again",
    denied: "Google sign-in was cancelled. Tap to try again.",
    failed: "Google sign-in didn't finish. Tap to try again.",
    no_permission: "Google Drive access wasn't allowed. Tap to sign in and tick its box.",
    api_off: "The Google Drive API is off in your Google Cloud project.",
    no_file: "No dashboard found in this Google account. Tap for help.",
    bad_file: "The dashboard's sync file couldn't be read. Nothing was changed.",
    refused: "Google Drive didn't answer. Tap to try again.",
  };
  function status() {
    const n = queue.filter((o) => !o.sent).length, el = $("#status");
    const wait = n ? `${n} change${n === 1 ? "" : "s"} waiting. ` : "";
    el.className = problem || n ? "hot" : "";
    el.textContent = problem ? wait + PROBLEM[problem] : busy ? "Syncing" : n ? wait.trim() : at ? `Synced ${ago(at)}` : "";
  }
  const typing = () => { const a = document.activeElement; return $("#sheet").open || (a?.matches?.("input") && a.value); };
  function later(ms) { clearTimeout(timer); timer = setTimeout(sync, ms); }

  // Goes to Google and straight back for a new pass. First makes sure there's a connection, since
  // leaving the page without one would strand the app on an error.
  async function renew() {
    if (!Drive.mayRenew()) { problem = "tap"; return status(); }
    try { const r = await fetch("manifest.webmanifest", { cache: "no-store", signal: AbortSignal.timeout(6000) }); if (!r.ok) throw 0; } catch { problem = "offline"; return status(); }
    if (typing()) { problem = "expired"; return status(); }
    Drive.signIn("quiet");
  }
  async function sync() {
    if (busy) { again = true; return; }
    if (!Drive.clientId() || !Drive.known()) return;
    if (!Drive.signedIn()) return renew();
    busy = true; again = false; problem = ""; status();
    let sent = [];
    try {
      const got = await Drive.pull(), now = Date.now(), r = PhoneSync.settle(got.doc, queue, now);
      if (r.send.length) {
        sent = queue.filter((o) => r.send.includes(o.id)).map((o) => [o, o.sent]);
        for (const [o] of sent) o.sent = now;
        Drive.put("queue", queue); // noted first: if the answer is lost, the next file shows whether it got there
        await Drive.push(got.id, got.doc);
      }
      queue = queue.filter((o) => !r.drop.includes(o.id));
      doc = PhoneSync.trim(got.doc, ymd(addDays(new Date(), -KEEP))); at = Date.now();
      Drive.put("doc", doc); Drive.put("at", at);
      if (queue.some((o) => o.sent && Date.now() - o.sent <= PhoneSync.SETTLE)) later(PhoneSync.SETTLE + 3000);
    } catch (e) {
      problem = PROBLEM[e.code] ? e.code : "refused";
      // a clear "no" means none of it was saved; ticks are safe to repeat either way
      for (const [o, was] of sent) if (e.answered || e.code === "expired" || o.kind === "repeat") o.sent = was;
    }
    Drive.put("queue", queue);
    busy = false; refresh(); here.render(); status();
    if (again) later(300);
    if (problem === "expired") renew();
  }

  function go(s) {
    here = s; Drive.put("tab", s.id);
    $("#title").textContent = s.title;
    $("#nav").innerHTML = SECTIONS.map((x) => `<button data-s="${x.id}" ${x === s ? 'class="on" aria-current="page"' : ""}><svg viewBox="0 0 24 24" aria-hidden="true">${x.icon}</svg>${x.title}</button>`).join("");
    const el = document.createElement("div"); $("#main").replaceChildren(el); s.mount(el, ctx); s.render(); scrollTo(0, 0);
  }
  $("#nav").onclick = (e) => { const s = SECTIONS.find((x) => x.id === e.target.closest("[data-s]")?.dataset.s); if (s) go(s); };

  function welcome() {
    $("#title").textContent = "Daily Dashboard"; $("#nav").hidden = $("#gear").hidden = true;
    const id = Drive.clientId();
    $("#main").innerHTML = `<section class="card">${id ? `<p>Sign in with the Google account your dashboard syncs with. This page can only open the dashboard's own hidden file, nothing else in your Drive.</p><button class="pri" id="w-in">Sign in with Google</button>`
      : `<p>Paste the client ID you made in Google Cloud. It ends in <b>.apps.googleusercontent.com</b>.</p><form class="stack" id="w-form"><input id="w-id" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Google client ID"><button class="pri" type="submit">Continue</button></form>`}<p class="small mute gap">${problem ? esc(PROBLEM[problem]) : ""}</p></section>`;
    if (id) $("#w-in").onclick = () => Drive.signIn();
    else $("#w-form").onsubmit = (e) => { e.preventDefault(); if (Drive.setClientId($("#w-id").value.trim())) welcome(); else ctx.toast("That isn't a client ID. Copy the whole thing."); };
  }
  function account() {
    const n = queue.filter((o) => !o.sent).length;
    const d = ctx.sheet(`<h2>Account</h2><p>${Drive.email() ? `Signed in as ${esc(Drive.email())}.` : "Signed in with Google."}</p>
      ${problem === "no_file" ? `<p>There's no dashboard file for this account. Check it's the one shown in your dashboard's Setup, and that "Sync with my other computers" is on there. Nothing has been created or changed.</p>` : ""}
      <div class="stack"><button class="pri" data-do="sync">Sync now</button><button data-do="choose">Use another Google account</button><button class="warn" data-do="out">Sign out on this phone</button><button data-do="close">Close</button></div>
      ${n ? `<p class="small mute gap">Signing out loses ${n} change${n === 1 ? "" : "s"} not saved yet.</p>` : ""}`);
    d.onclick = (e) => {
      const go = e.target.closest("[data-do]")?.dataset.do; if (!go) return; d.close();
      if (go === "sync") { if (Drive.signedIn()) sync(); else Drive.signIn(); }
      if (go === "choose") { Drive.put("email", null); Drive.signIn("choose"); }
      if (go === "out") { Drive.signOut(); for (const k of ["doc", "queue", "at"]) Drive.put(k, null); queue = []; location.reload(); }
    };
  }
  $("#gear").onclick = account;
  $("#status").onclick = () => { if (["expired", "tap", "denied", "failed", "no_permission"].includes(problem)) Drive.signIn(); else if (problem === "no_file") account(); else sync(); };

  const back = Drive.returned();
  if (back && back !== "ok") problem = back;
  if (!Drive.known()) return welcome();
  refresh(); go(here); status();
  if (!problem) sync();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { refresh(); if (!typing()) here.render(); sync(); } });
  addEventListener("online", () => sync());
  setInterval(() => { status(); if (!document.hidden && Drive.signedIn()) sync(); }, 60e3);
})();
