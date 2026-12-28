// Books and pages: how they're recorded and merged, and the graph of how far through each book you
// are, in the Reading box and page. The sums are kept free of the page so they can be tested with `npm test`.
//
// A day holds `pages` (the day's total, which Jarvis also reads), `byBook` ({ bookId: pages }),
// `at` ({ bookId: the page reached by the end of that day }) and `readAt` (when its reading last
// changed). Older days don't have `at`, and it's never guessed: a book's line starts where it's known.
//
// A Kindle book goes by locations: `kindle`, `loc` (where you are) and `locs` (the last one), with
// the days' locations in `loc` beside `at`. Its `read` and `total` are still pages, worked out from
// the locations, so the daily goal, the pace and Jarvis work the same for every book.
"use strict";
const Reading = (() => {
  const BOX = 3; // books on the dashboard at once
  // The first three are the dashboard's: blue, purple and pink, set apart in brightness too. No green, by request. The rest are for other books on the page, and the last is shared.
  const COLOURS = [["#3b9dff", "#4cc3ff", "#8fdcff"], ["#6d35e8", "#8444f0", "#a56bff"], ["#ff8fbd", "#ff5c9e", "#ff3d86"],
    ["#fb923c", "#f08a24", "#fb923c"], ["#f5d76e", "#ecc94b", "#f5d76e"], ["#e2e8f0", "#cbd5e1", "#e2e8f0"], ["#64748b", "#7c8aa0", "#64748b"]];
  const LOC_PAGE = 16; // locations to a printed page, roughly: a location is about 128 characters of the book's file
  const sum = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);

  function add(d, bookId, n, now = Date.now()) {
    d.pages = Math.max(0, (d.pages || 0) + n);
    d.byBook = { ...d.byBook, [bookId]: Math.max(0, (d.byBook?.[bookId] || 0) + n) };
    if (!d.byBook[bookId]) delete d.byBook[bookId];
    d.readAt = now;
  }

  const shift = (d, by) => { const [y, m, n] = d.split("-").map(Number), x = new Date(y, m - 1, n + by); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  // Notes the page a book has reached. from: the page it was on before today, kept as yesterday's
  // the first time, so the first day's reading already shows as a rise.
  function mark(S, b, date, from, fromLoc) {
    const put = (day, page, loc) => {
      const d = (S.days[day] ||= {});
      if (!b.est) d.at = { ...d.at, [b.id]: page }; // an estimated page isn't worth keeping
      if (b.kindle && b.locs) d.loc = { ...d.loc, [b.id]: loc || 0 };
      return d;
    };
    if (from != null && !Object.values(S.days).some((d) => known(d, b.id))) put(shift(date, -1), from, fromLoc);
    put(date, b.read || 0, b.loc).readAt = Date.now();
  }
  const known = (d, id) => d?.at?.[id] != null || d?.loc?.[id] != null;

  // ---------- pages and Kindle locations ----------
  const sized = (b) => (b.kindle ? b.locs > 0 : b.total > 0); // whether a percentage can be worked out
  const cap = (n) => Math.min(100, Math.max(0, n * 100));
  const percent = (b) => (!sized(b) ? 0 : cap(b.kindle ? (b.loc || 0) / b.locs : (b.read || 0) / b.total));
  // Works out a Kindle book's pages. `est` says the total is a rough one, because its print length isn't known.
  function fit(b) {
    if (!b.kindle) return b;
    if (b.est || !b.total) { if (b.locs) { b.total = Math.max(1, Math.round(b.locs / LOC_PAGE)); b.est = true; } else { b.total = 0; delete b.est; } }
    if (b.locs) { b.loc = Math.min(b.loc || 0, b.locs); b.read = b.loc >= b.locs ? b.total : Math.min(b.total - 1, Math.floor((b.loc / b.locs) * b.total)); }
    return b;
  }
  // Puts one of a book's numbers right by hand, or changes whether it goes by locations. How far
  // through it you are carries over. Nothing here counts as pages read.
  function set(S, b, k, v, date) {
    const was = [b.read || 0, b.loc || 0].join();
    if (k === "kindle") {
      if (!!b.kindle === !!v) return;
      if (v) { b.kindle = true; if (b.locs && b.total) b.loc = Math.round(((b.read || 0) / b.total) * b.locs); }
      else { delete b.kindle; if (b.est) { delete b.est; b.total = b.read = 0; } } // no real page count is known
    } else if (k === "locs") {
      if (!b.locs && !b.loc && b.read && b.total && !b.est) b.loc = Math.round((b.read / b.total) * v);
      b.locs = v;
    } else if (k === "total") {
      if (!b.kindle && !b.total && !b.read && b.loc && b.locs) b.read = Math.round((b.loc / b.locs) * v);
      b.total = v; delete b.est;
    } else b[k] = v;
    fit(b); touch(b);
    if (k === "read" || k === "loc" || (b.status === "reading" && was !== [b.read || 0, b.loc || 0].join())) mark(S, b, date);
  }

  // ---------- books ----------
  // A book is { id, title, author, read, total, current, status, started, finished, u }: status is
  // "want", "reading" or "done", one book being read is `current` (the one pages go to), and u is
  // when it last changed, so the later edit of each book wins when two computers sync.
  const touch = (b) => { b.u = Date.now(); return b; };
  // Fills in what older versions didn't record. Dates stay blank: they were never known.
  function tidy(books) {
    for (const b of books) {
      const finished = b.total > 0 && b.read >= b.total;
      if (!["want", "reading", "done"].includes(b.status)) b.status = finished ? "done" : b.current || b.read ? "reading" : "want";
      else if (b.current && b.status !== "reading") b.status = finished ? "done" : "reading"; // made current by an older version
      if (b.status !== "reading") b.current = false;
    }
    // two computers can each pick a current book before they sync: the later pick stays
    const cur = books.filter((b) => b.current).sort((a, b) => (b.u || 0) - (a.u || 0) || (a.id < b.id ? -1 : 1));
    cur.slice(1).forEach((b) => (b.current = false));
    if (!cur.length) { const next = books.find((b) => b.status === "reading"); if (next) next.current = true; }
    return books;
  }
  const currentBook = (books) => books.find((b) => b.current) || null;
  function setCurrent(books, id) {
    for (const b of books) {
      const on = b.id === id; if (!!b.current === on && (!on || b.status === "reading")) continue;
      b.current = on; if (on && b.status !== "reading") { b.status = "reading"; delete b.finished; }
      touch(b);
    }
  }
  function setStatus(books, id, status, date) {
    const b = books.find((x) => x.id === id); if (!b || b.status === status) return;
    if (status === "reading" && !currentBook(books)) return setCurrent(books, id);
    b.status = status;
    if (status === "done") { b.finished = date; if (b.total) b.read = b.total; if (b.kindle && b.locs) b.loc = b.locs; } else delete b.finished;
    if (status !== "reading") b.current = false;
    if (status === "want") delete b.box;
    touch(b);
    if (!currentBook(books)) { const next = books.find((x) => x.status === "reading"); if (next) { next.current = true; touch(next); } }
  }
  // Marks a book finished. Returns how to take it back, which says false if either book has changed since.
  function finish(S, id, date) {
    const books = S.books, it = books.find((b) => b.id === id), from = (it.read || 0) - (S.days[date]?.byBook?.[id] || 0), fromLoc = it.loc || 0, was = new Map(books.map((b) => [b.id, { ...b }])), plain = (b) => JSON.stringify({ ...b, u: 0 });
    setStatus(books, id, "done", date); mark(S, it, date, Math.max(0, from), fromLoc);
    const moved = books.filter((b) => plain(b) !== plain(was.get(b.id))).map((b) => [b.id, plain(b)]);
    return () => {
      if (!moved.every(([k, now]) => { const y = S.books.find((b) => b.id === k); return y && plain(y) === now; })) return false;
      for (const [k] of moved) { const y = S.books.find((b) => b.id === k); for (const f of Object.keys(y)) delete y[f]; Object.assign(y, was.get(k)); touch(y); if (k === id) mark(S, y, date); }
      return true;
    };
  }
  // Records reading up to a Kindle location. The pages it comes to count for the day, and going
  // back, after a typing mistake, takes back no more than that day's.
  const logTo = (S, b, loc, date) => log(S, b, 0, date, Math.min(loc, b.locs));
  // Records pages of one book, starting or finishing it along the way. Returns how to take it back.
  function log(S, b, n, date, to) {
    const byLoc = b.kindle && b.locs > 0, wasLoc = b.loc || 0, was = b.read || 0, d = (S.days[date] ||= {}), from = Math.max(0, was - (d.byBook?.[b.id] || 0)), before = { status: b.status, started: b.started, finished: b.finished, current: b.current };
    if (byLoc) { b.loc = Math.max(0, to ?? Math.round(wasLoc + (n * b.locs) / b.total)); fit(b); }
    else b.read = Math.max(0, Math.min(was + n, b.total || 99999));
    const moved = b.read - was, movedLoc = (b.loc || 0) - wasLoc;
    if (to != null) n = Math.max(moved, -(d.byBook?.[b.id] || 0));
    add(d, b.id, n);
    if (!was && !b.started) b.started = date;
    if (b.status === "want") { b.status = "reading"; if (!currentBook(S.books)) b.current = true; }
    const finished = sized(b) && (byLoc ? b.loc >= b.locs : b.read >= b.total) && b.status !== "done";
    if (finished) setStatus(S.books, b.id, "done", date);
    touch(b); mark(S, b, date, from, wasLoc);
    const after = { status: b.status, started: b.started, finished: b.finished, current: b.current }, next = finished && before.current ? currentBook(S.books)?.id : null;
    return { moved, pages: n, finished, undo() {
      add((S.days[date] ||= {}), b.id, -n);
      const y = S.books.find((x) => x.id === b.id); if (!y) return; // it's been removed since
      if (byLoc && y.kindle) { y.loc = Math.max(0, (y.loc || 0) - movedLoc); fit(y); }
      else y.read = Math.max(0, (y.read || 0) - moved);
      if (!Object.keys(after).some((k) => (y[k] || "") !== (after[k] || "")) && (!next || currentBook(S.books)?.id === next)) {
        for (const k in before) if (before[k] === undefined) delete y[k]; else y[k] = before[k];
        if (next) { const o = S.books.find((x) => x.id === next); if (o) { o.current = false; touch(o); } }
      }
      touch(y); mark(S, y, date);
    } };
  }
  // Days left at the pace of the last week, or null while there's too little to go on.
  function daysLeft(b, dates, days) {
    if (!b.total || b.read >= b.total) return null;
    const got = dates.map((d) => days[d]?.byBook?.[b.id] || 0), first = got.findIndex((n) => n > 0);
    if (got.filter((n) => n > 0).length < 2) return null;
    const span = got.length - first;
    return Math.ceil((b.total - b.read) / (sum(got) / span));
  }
  // Every word has to appear somewhere in the title, the author or one of its notes.
  function search(books, notes, q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return books.map((book) => ({ book, hits: [] }));
    return books.flatMap((book) => {
      const own = notes.filter((n) => n.book === book.id), head = `${book.title} ${book.author || ""}`.toLowerCase();
      if (!words.every((w) => head.includes(w) || own.some((n) => n.text.toLowerCase().includes(w)))) return [];
      return [{ book, hits: own.filter((n) => words.some((w) => n.text.toLowerCase().includes(w))) }];
    });
  }

  // One day from each computer. The total and its split always travel together, from whichever
  // computer recorded reading last, so ticking off a task on one can't undo pages from the other.
  function mergeDay(newer, older) {
    if (!newer || !older) return newer || older;
    const out = { ...older, ...newer };
    const from = older.pages == null ? newer : newer.pages == null ? older : (older.readAt || 0) > (newer.readAt || 0) ? older : newer;
    for (const k of ["pages", "byBook", "readAt"]) if (from[k] === undefined) delete out[k]; else out[k] = from[k];
    // the page or location each book reached is kept per book, from the later side where both have it
    for (const k of ["at", "loc"]) if (newer[k] || older[k]) out[k] = (older.readAt || 0) > (newer.readAt || 0) ? { ...newer[k], ...older[k] } : { ...older[k], ...newer[k] };
    return out;
  }
  function mergeDays(newer = {}, older = {}) {
    const out = {};
    for (const d of new Set([...Object.keys(older), ...Object.keys(newer)])) out[d] = mergeDay(newer[d], older[d]);
    return out;
  }

  // How far through each book you were at the end of each of these dates (the last one is today), in
  // percent. A null is a gap: before the first page that's really known, or after the book was finished.
  // Books without a page or location count can't have a percentage, so they come back in `missing`.
  function progress(dates, days, books, main = onDashboard(books, days, dates.at(-1))) {
    const last = dates.length - 1, all = Object.keys(days).filter((d) => days[d]?.at || days[d]?.loc).sort();
    const missing = books.filter((b) => b.status === "reading" && !sized(b)); // current or not
    const drawn = books.map((b, n) => {
      if (!sized(b) || b.status === "want" || (b.status === "done" && !b.finished)) return null;
      const byLoc = (loc) => ({ v: cap(loc / b.locs), where: `location ${loc}` }), byPage = (page) => ({ v: cap(page / b.total), where: `page ${page}` });
      // a paper book you've moved to the Kindle keeps its line: its earlier days go by pages
      const on = (d) => (b.kindle && d.loc?.[b.id] != null ? byLoc(d.loc[b.id]) : d.at?.[b.id] != null && b.total > 0 && !b.est ? byPage(d.at[b.id]) : null);
      const own = all.filter((d) => on(days[d])), values = [], end = b.kindle ? byLoc(b.locs) : byPage(b.total);
      let k = 0, was = null;
      for (let i = 0; i <= last; i++) {
        while (k < own.length && own[k] <= dates[i]) was = on(days[own[k++]]);
        if (b.status === "done") values.push(dates[i] > b.finished ? null : dates[i] === b.finished ? end : was);
        else values.push(i < last ? was : b.kindle ? byLoc(b.loc || 0) : byPage(b.read || 0));
      }
      if (values.every((v) => v == null)) return null;
      return { id: b.id, name: b.title, n, where: values.map((x) => x?.where), values: values.map((x) => (x ? x.v : null)) };
    }).filter(Boolean);
    const used = new Map(main.map((m) => [m.id, m.slot]));
    // the dashboard's books come first and keep its colours; the rest take the others in turn, then grey
    const lines = drawn.filter((l) => used.has(l.id)).map((l) => ({ ...l, main: true, slot: used.get(l.id) })).sort((a, b) => a.slot - b.slot);
    drawn.filter((l) => !used.has(l.id)).forEach((l, i) => lines.push({ ...l, slot: Math.min(BOX + i, COLOURS.length - 1) }));
    return { lines, missing };
  }

  // ---------- the books on the dashboard ----------
  // Up to three, each with its own colour (book.box, 1 to 3). With none picked it's the current book
  // and the ones read most recently. A finished one stays for a month.
  const canShow = (b, today) => sized(b) && (b.status === "reading" || (b.status === "done" && !!b.finished && b.finished > shift(today, -30)));
  function onDashboard(books, days, today) {
    const able = books.map((b, n) => ({ b, n })).filter((x) => canShow(x.b, today)), picked = able.filter((x) => x.b.box);
    const seen = (b) => (b.status === "done" ? b.finished : Object.keys(days).sort().findLast((d) => known(days[d], b.id)) || "");
    const list = picked.length ? picked.sort((x, y) => (y.b.u || 0) - (x.b.u || 0) || x.n - y.n)
      : able.map((x) => ({ ...x, seen: seen(x.b) })).sort((x, y) => !!y.b.current - !!x.b.current || y.seen.localeCompare(x.seen) || x.n - y.n);
    const used = new Set();
    const out = list.slice(0, BOX).sort((x, y) => x.n - y.n).map(({ b, n }) => {
      let slot = (b.box ? b.box - 1 : n) % BOX; while (used.has(slot)) slot = (slot + 1) % BOX;
      used.add(slot); return { id: b.id, slot };
    });
    return Object.assign(out, { auto: !picked.length });
  }
  // Puts a book on the dashboard or takes it off. Says "full" if there are three already, or "auto"
  // when the last pick is taken off, which goes back to choosing by itself.
  function togglePick(books, days, id, today) {
    const now = onDashboard(books, days, today), on = now.find((m) => m.id === id), b = books.find((x) => x.id === id);
    if (!on && now.length >= BOX) return "full";
    // what was showing by itself becomes the starting point, so only the one clicked changes
    for (const x of books) { const m = now.find((y) => y.id === x.id), to = m && m.id !== id ? m.slot + 1 : undefined; if (x.box !== to) { if (to) x.box = to; else delete x.box; touch(x); } }
    if (on) return now.length === 1 ? "auto" : "off";
    b.box = [1, 2, 3].find((n) => !now.some((m) => m.slot === n - 1)); touch(b);
    return "on";
  }
  // How many days to draw: back to the first known page of a book that would be shown, within limits.
  function span(today, days, books, max, min = 7) {
    const live = books.filter((b) => sized(b) && (b.status === "reading" || (b.status === "done" && b.finished)));
    const first = Object.keys(days).sort().find((d) => live.some((b) => known(days[d], b.id)));
    if (!first) return min;
    const t = (d) => { const [y, m, n] = d.split("-").map(Number); return Date.UTC(y, m - 1, n); };
    return Math.min(max, Math.max(min, Math.round((t(today) - t(first)) / 864e5) + 1));
  }

  // A smooth curve through every point that never goes above or below its two neighbours
  // (monotone cubic, Fritsch and Carlson), so it can't dip under zero or invent a peak.
  function curve(pts) {
    const n = pts.length; if (n < 2) return "";
    const h = [], s = [];
    for (let i = 0; i < n - 1; i++) { h[i] = pts[i + 1][0] - pts[i][0]; s[i] = (pts[i + 1][1] - pts[i][1]) / h[i]; }
    const m = pts.map((_, i) => {
      if (i === 0 || i === n - 1) return 0;
      if (s[i - 1] * s[i] <= 0) return 0;
      const a = 2 * h[i] + h[i - 1], b = h[i] + 2 * h[i - 1];
      return (a + b) / (a / s[i - 1] + b / s[i]);
    });
    const f = (v) => +v.toFixed(2);
    let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
    for (let i = 0; i < n - 1; i++) d += `C${f(pts[i][0] + h[i] / 3)} ${f(pts[i][1] + (m[i] * h[i]) / 3)} ${f(pts[i + 1][0] - h[i] / 3)} ${f(pts[i + 1][1] - (m[i + 1] * h[i]) / 3)} ${f(pts[i + 1][0])} ${f(pts[i + 1][1])}`;
    return d;
  }
  // stretches of a line without gaps, as lists of indexes
  const runs = (values) => values.reduce((r, v, i) => { if (v != null) { if (i && values[i - 1] != null) r.at(-1).push(i); else r.push([i]); } return r; }, []);

  // ---------- drawing ----------
  const colours = (l) => COLOURS[l.slot];
  let tip = null, count = 0;
  const charts = new Map(); // one per place it's shown: "card" and "page"

  const html = () => `<div class="rchart"><div class="rc-key"></div><div class="rc-plot"></div></div>`;

  const pct = (v) => (v > 99 && v < 100 ? 99 : Math.round(v)) + "%";
  const endOf = (l) => l.values.findLastIndex((v) => v != null);
  // A short name for the small box: no subtitle and no leading "The"
  const brief = (t) => t.split(/[:(]/)[0].trim().replace(/^(the|a|an) (?=\S)/i, "") || t;
  // opts: { dates, days, books, label(date), long(date), solo, box } where solo is the book already named
  // above the graph, and box draws only the books picked for the dashboard
  function mount(place, el, opts) {
    charts.get(place)?.watch.disconnect(); hideTip();
    const all = progress(opts.dates, opts.days, opts.books);
    const ls = opts.box ? all.lines.filter((l) => l.main) : all.lines, missing = opts.box ? all.missing.filter((b) => b.current) : all.missing;
    const view = { el, plot: el.querySelector(".rc-plot"), ls, missing, id: "rc" + ++count, ...opts };
    charts.set(place, view);
    const key = el.querySelector(".rc-key");
    key.hidden = !ls.length || (ls.length === 1 && !missing.length && ls[0].id === opts.solo);
    key.innerHTML = ls.map((l, i) => `<span data-l="${i}" class="${brief(l.name).length < 12 ? "rc-short" : ""}" title="${esc(l.name)}"><svg viewBox="-5 -13 10 14" aria-hidden="true"><circle cy="-6" r="${l.main ? 4 : 3.2}" fill="${colours(l)[1]}"/></svg><b>${esc(opts.box ? brief(l.name) : l.name)}</b><i>${pct(l.values[endOf(l)])}</i></span>`).join("")
      + missing.map((b) => `<span class="rc-miss" title="${esc(b.title)} needs a ${b.kindle ? "location" : "page"} count to have a line"><b>${esc(b.title)}</b><i>needs a ${b.kindle ? "location" : "page"} count</i></span>`).join("");
    // pointing at a name picks its line out from the rest
    key.onpointerover = (e) => { const i = e.target.closest("[data-l]")?.dataset.l; view.plot.classList.toggle("rc-focus", i != null); view.plot.querySelectorAll("[data-l]").forEach((x) => x.classList.toggle("on", x.dataset.l === i)); };
    key.onpointerleave = () => view.plot.classList.remove("rc-focus");
    draw(view);
    view.watch = new ResizeObserver(() => draw(view)); view.watch.observe(view.plot);
    view.plot.onpointermove = (e) => { const r = view.plot.getBoundingClientRect(); hover(view, Math.round((e.clientX - r.left - view.pad) / view.step), r); };
    view.plot.onpointerleave = hideTip;
  }

  function draw(view) {
    const { plot, ls, dates, label, id } = view, w = plot.clientWidth, h = plot.clientHeight;
    if (w < 40 || h < 24) { plot.innerHTML = ""; return; }
    const last = dates.length - 1, foot = 15, base = h - foot, pad = 16, step = (w - pad * 2) / last;
    const small = base < 45, top = small ? 6 : 9; // room for the dot on a finished book
    const X = (i) => pad + i * step, Y = (v) => base - 1.5 - (v / 100) * (base - 1.5 - top);
    Object.assign(view, { pad, step, X, Y, base });
    // the grid's rows are quarters of a book (halves in a short box), and its columns whole days or even parts of one
    const row = (base - top) / (small ? 2 : 4), want = Math.max(20, row), cell = step > want ? step / Math.round(step / want) : step * Math.round(want / step);
    const every = Math.ceil((dates.length > 7 ? 52 : 34) / step), defs = [], fills = [], strokes = [];
    ls.forEach((l, n) => {
      const c = colours(l), end = endOf(l), start = l.values.findIndex((v) => v != null), line = [];
      // the colours run along the line itself, so a short one still shows them all
      const x1 = X(start), x2 = Math.max(X(end), x1 + 1);
      defs.push(`<linearGradient id="${id}-g${n}" gradientUnits="userSpaceOnUse" x1="${x1}" x2="${x2}" y1="0" y2="0">${c.map((x, i) => `<stop offset="${i / 2}" stop-color="${x}"/>`).join("")}</linearGradient>`);
      for (const run of runs(l.values)) {
        const pts = run.map((i) => [X(i), Y(l.values[i])]);
        if (run.length === 1) continue; // just its dot
        const d = curve(pts);
        if (l.main) fills.push(`<path data-l="${n}" d="${d}L${pts.at(-1)[0]} ${base}L${pts[0][0]} ${base}Z" fill="url(#${id}-g${n})"/>`);
        line.push(`${l.main ? `<path class="rc-edge" d="${d}"/>` : ""}<path class="rc-line" d="${d}" stroke="url(#${id}-g${n})"/>`);
      }
      // a dot marks where the book is now; the dashboard's books are drawn on top
      strokes.unshift(`<g data-l="${n}" class="${l.main ? "" : "rc-rest"}">${line.join("")}<circle class="rc-dot" cx="${X(end)}" cy="${Y(l.values[end])}" r="${l.main ? (small ? 3.4 : 4.2) : 2.6}" fill="${c[1]}"/></g>`);
    });
    plot.innerHTML = `<svg width="${w}" height="${h}" role="img" aria-label="${esc(summary(view))}">
      <defs>${defs.join("")}
        <pattern id="${id}-grid" width="${cell}" height="${row}" patternUnits="userSpaceOnUse" x="${pad}" y="${base}"><path d="M0 0V${row}M0 0H${cell}"/></pattern>
        <linearGradient id="${id}-fade" x1="0" x2="0" y1="${top}" y2="${base}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity=".36"/><stop offset="1" stop-color="#fff" stop-opacity=".07"/></linearGradient>
        <mask id="${id}-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="url(#${id}-fade)"/></mask></defs>
      <rect y="${top - 0.5}" width="${w}" height="${base - top + 1}" fill="url(#${id}-grid)"/>
      <g class="rc-fills" mask="url(#${id}-mask)">${fills.join("")}</g>
      <g class="rc-hover"></g>${strokes.join("")}
      ${dates.map((d, i) => (last - i) % every ? "" : `<text x="${Math.min(Math.max(X(i), 1 + label(d).length * 2.9), w - 1 - label(d).length * 2.9)}" y="${h - 2}" class="${i === last ? "now" : ""}">${esc(label(d))}</text>`).join("")}</svg>
      ${ls.length ? "" : `<p class="rc-none">${view.missing.length ? `Add the book's ${view.missing.some((b) => !b.kindle) ? "page" : "location"} count to see how far through you are` : "Each book you read gets a line, from 0 to 100%"}</p>`}`;
  }
  const summary = (view) => view.ls.length ? "How far through each book you are. " + view.ls.map((l) => `${l.name}: ${pct(l.values[endOf(l)])}`).join(", ") : "No reading progress yet";

  function hover(view, i, r) {
    if (!view.X || i < 0 || i >= view.dates.length) return hideTip();
    const here = view.ls.filter((l) => l.values[i] != null), rows = here.slice(0, 8), g = view.plot.querySelector(".rc-hover"); if (!g) return;
    g.innerHTML = `<path d="M${view.X(i)} 0V${view.base}"/>` + rows.map((l) => `<circle cx="${view.X(i)}" cy="${view.Y(l.values[i])}" r="4.5" fill="${colours(l)[1]}"/>`).join("");
    if (!tip) { tip = document.createElement("div"); tip.className = "rc-tip"; document.body.append(tip); }
    const total = view.days[view.dates[i]]?.pages || 0;
    tip.innerHTML = `<b>${esc(view.long(view.dates[i]))}</b>` + rows.map((l) => `<span><i style="background:${colours(l)[1]}"></i><em>${esc(l.name)}</em>${pct(l.values[i])}<small>${l.where[i]}</small></span>`).join("") + (here.length > rows.length ? `<span class="t"><em>and ${here.length - rows.length} more</em></span>` : "") + `<span class="t"><em>${total ? `${total} page${total === 1 ? "" : "s"} read that day` : "No pages read that day"}</em></span>`;
    tip.hidden = false;
    const x = r.left + view.X(i), b = tip.getBoundingClientRect();
    tip.style.left = Math.min(Math.max(8, x - b.width / 2), innerWidth - b.width - 8) + "px";
    tip.style.top = Math.max(8, r.top - b.height - 6) + "px";
  }
  function hideTip() { if (tip) tip.hidden = true; for (const v of charts.values()) { const g = v.plot.querySelector(".rc-hover"); if (g) g.innerHTML = ""; } }

  return { add, touch, tidy, currentBook, setCurrent, setStatus, finish, log, logTo, set, sized, percent, daysLeft, search, mergeDays, onDashboard, togglePick, canShow, progress, span, curve, runs, html, mount, hideTip };
})();
if (typeof module !== "undefined") module.exports = Reading;
