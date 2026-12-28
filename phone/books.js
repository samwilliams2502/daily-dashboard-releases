// Reading: log pages, a page reached or a Kindle location. The sums are the dashboard's own (reading.js).
"use strict";
const BooksSection = (() => {
  let ctx = null;
  const S = () => ctx.state();
  const find = (id) => S().books.find((b) => b.id === id);
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const pct = (b) => Math.round(Reading.percent(b)) + "%";
  const whole = (el, min, max = 99999) => { const n = Math.floor(+el.value); return el.value.trim() !== "" && n >= min && n <= max ? n : null; };
  const was = (b) => ({ read: b.read, loc: b.loc, status: b.status, started: b.started, finished: b.finished, current: !!b.current });

  function mount(el, c) {
    ctx = c;
    el.innerHTML = `<section class="card book" id="bk-now"></section><section class="card" id="bk-more"></section>`;
    el.onclick = (e) => {
      const t = e.target.closest("[data-act]"); if (!t) return;
      const b = find(t.dataset.id);
      if (t.dataset.act === "new") add(); else if (!b) return;
      else if (t.dataset.act === "plus") log(b, { kind: "pages", n: +t.dataset.n });
      else if (t.dataset.act === "open") open(b);
    };
    el.onsubmit = (e) => {
      e.preventDefault();
      const b = find(e.target.dataset.id), f = $("input", e.target); if (!b) return;
      const n = whole(f, 0, (b.kindle ? b.locs : b.total) || 99999);
      if (n == null) return ctx.toast(`Enter a number up to ${(b.kindle ? b.locs : b.total) || 99999}.`);
      f.value = ""; f.blur();
      log(b, { kind: b.kindle ? "loc" : "page", to: n });
    };
  }
  function log(b, op) {
    const date = ymd(), before = was(b), had = S().days[date]?.byBook?.[b.id] || 0;
    ctx.act({ ...op, book: b.id, date });
    const now = find(b.id), n = (S().days[date]?.byBook?.[b.id] || 0) - had;
    ctx.toast(now.status === "done" && before.status !== "done" ? `Finished ${b.title}.` : `${b.title}: ${Reading.sized(now) ? pct(now) : `page ${now.read}`}${n > 0 ? `, ${now.est ? "about " : ""}${plural(n, "page")} added to today` : ""}.`,
      () => ctx.act({ kind: "back", book: b.id, date, n, was: before }));
  }
  function render() {
    const b = Reading.currentBook(S().books), today = S().days[ymd()]?.pages || 0, el = $("#bk-now");
    // a number half typed survives a redraw
    const old = $("form input", el), half = old && old.form.dataset.id === b?.id ? { v: old.value, on: document.activeElement === old } : null;
    const head = `<h2>${today} of ${+S()["cfg.readTarget"] || 20} pages today</h2>`;
    if (!b) el.innerHTML = `${head}<p>Nothing on the go. Pick a book below or add one.</p>`;
    else {
      const at = (b.kindle ? b.loc : b.read) || 0, of = b.kindle ? b.locs : b.total, id = esc(b.id);
      el.innerHTML = `${head}<b>${esc(b.title)}</b>${b.author ? `<span class="mute">${esc(b.author)}</span>` : ""}
        <div class="big">${at}<small> / ${of || "?"} ${b.kindle ? "loc" : "pages"}</small></div><progress max="100" value="${Math.round(Reading.percent(b))}" aria-label="Progress"></progress>
        ${b.kindle && !b.locs ? `<button class="pri" data-act="open" data-id="${id}">Add its total locations</button>` : `${b.kindle ? "" : `<div class="chips">${[5, 10, 20].map((n) => `<button data-act="plus" data-n="${n}" data-id="${id}">+${n}</button>`).join("")}</div>`}
        <form class="row" data-id="${id}"><input class="grow" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="${b.kindle ? "Kindle location you're at" : "Or the page you're on"}" aria-label="${b.kindle ? "Kindle location" : "Page"} you've reached"><button class="pri" type="submit">Update</button></form>`}
        <button class="gap" data-act="open" data-id="${id}">Book details</button>`;
      const f = $("form input", el); if (f && half) { f.value = half.v; if (half.on) f.focus(); }
    }
    const pick = (x) => `<button class="pick" data-act="open" data-id="${esc(x.id)}"><span>${esc(x.title)}${x.author ? `<small>${esc(x.author)}</small>` : ""}</span>${x.status === "reading" ? `<em>${Reading.sized(x) ? pct(x) : ""}</em>` : ""}</button>`;
    const on = S().books.filter((x) => x.status === "reading" && x !== b), want = S().books.filter((x) => x.status === "want");
    $("#bk-more").innerHTML = `${on.length ? `<h2>Also reading</h2>${on.map(pick).join("")}` : ""}${want.length ? `<h2>Want to read</h2>${want.map(pick).join("")}` : ""}<button data-act="new">Add a book</button>`;
  }
  const fields = (b) => `<label class="row"><input type="checkbox" id="bk-kindle" ${b.kindle ? "checked" : ""}> I'm reading it on Kindle</label>
    <label id="bk-lt">Total locations<input id="bk-locs" type="text" inputmode="numeric" value="${b.locs || ""}" autocomplete="off"></label>
    <label id="bk-pt">Total pages<input id="bk-total" type="text" inputmode="numeric" value="${b.est ? "" : b.total || ""}" autocomplete="off"></label>`;
  function wire() {
    const k = $("#bk-kindle"), show = () => { $("#bk-lt").hidden = !k.checked; $("#bk-pt").firstChild.data = k.checked ? "Pages in print, if you know it" : "Total pages"; };
    k.onchange = show; show();
  }
  // null when something typed isn't a number
  function sizes() {
    const k = $("#bk-kindle").checked, get = (id) => ($(id).value.trim() === "" ? 0 : whole($(id), 1)), locs = k ? get("#bk-locs") : 0, total = get("#bk-total");
    if (locs == null || total == null) { ctx.toast("Those need to be whole numbers."); return null; }
    return { k, locs, total };
  }
  function open(b) {
    const d = ctx.sheet(`<h2>${esc(b.title)}</h2><form id="bk-form">${fields(b)}<button class="pri" type="submit">Save</button></form>
      <div class="stack">${b.current ? "" : `<button data-do="current">${b.status === "want" ? "Start reading" : "Make this the current book"}</button>`}${b.status === "reading" ? `<button data-do="finish">Mark as finished</button>` : ""}<button data-do="close">Close</button></div>`);
    wire();
    $("#bk-form").onsubmit = (e) => {
      e.preventDefault(); const s = sizes(); if (!s) return;
      const to = [];
      if (!!b.kindle !== s.k) to.push(["kindle", s.k]);
      if (s.k && s.locs && s.locs !== (b.locs || 0)) to.push(["locs", s.locs]);
      if (s.total && (s.total !== b.total || b.est)) to.push(["total", s.total]);
      d.close(); if (to.length) ctx.act({ kind: "size", book: b.id, to, date: ymd() });
    };
    d.onclick = (e) => {
      const go = e.target.closest("[data-do]")?.dataset.do; if (!go) return;
      d.close();
      if (go === "current") ctx.act({ kind: "current", book: b.id });
      if (go === "finish") log(b, { kind: "finish" });
    };
  }
  function add() {
    const d = ctx.sheet(`<h2>Add a book</h2><form id="bk-form"><label>Title<input id="bk-title" maxlength="200" autocomplete="off" required></label><label>Author<input id="bk-author" maxlength="100" autocomplete="off"></label>${fields({})}
      <label class="row"><input type="checkbox" id="bk-now-on" checked> Start reading it now</label><div class="stack"><button class="pri" type="submit">Add book</button><button type="button" data-do="close">Close</button></div></form>`);
    wire();
    d.onclick = (e) => { if (e.target.closest("[data-do]")) d.close(); };
    $("#bk-form").onsubmit = (e) => {
      e.preventDefault(); const title = $("#bk-title").value.trim(), s = sizes(); if (!title || !s) return;
      const id = uid(), to = [["total", s.total]]; if (s.k) to.push(["kindle", true]); if (s.locs) to.push(["locs", s.locs]);
      const now = $("#bk-now-on").checked;
      ctx.act({ kind: "add", list: "books", item: { id, title, author: $("#bk-author").value.trim(), read: 0, total: 0, current: false, status: "want" } });
      if (s.total || s.k) ctx.act({ kind: "size", book: id, to, date: ymd() });
      if (now) ctx.act({ kind: "current", book: id });
      d.close();
    };
  }
  return { id: "reading", title: "Reading", icon: '<path d="M4 5.500A2.500 2.500 0 0 1 6.500 3H20v15H6.500A2.500 2.500 0 0 0 4 20.500zM4 20.500A2.500 2.500 0 0 0 6.500 23H20"/>', mount, render };
})();
