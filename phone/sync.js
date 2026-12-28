// How a change made on the phone gets into the dashboard's sync file. No page or network code here,
// so it can be tested with `node --test "phone/test/*.test.js"`.
//
// The phone never uploads a copy it has been holding. Each change is kept as a small "op"; to save,
// the newest file is downloaded, the ops are applied to it, and it goes straight back. Everything
// the phone doesn't know about stays exactly as the computers wrote it.
//
// The marks left behind are the ones the desktop app merges by (stamp and mergeDocs in its app.js):
// _mt (when a part changed), _del (deleted ids), _cl (parts emptied on purpose), and `u` on an item
// (when that one item changed, so it beats a computer's older copy).
"use strict";
const PhoneSync = (() => {
  const Books = typeof Reading !== "undefined" ? Reading : require("./reading.js");
  const LISTS = ["tasks", "weekly", "books"];
  const SETTLE = 20e3; // a computer that was mid-sync could still put an older file over ours, so check again after this
  const usable = (doc) => !!doc && typeof doc === "object" && !Array.isArray(doc) && doc.v === 1 && !!doc._mt;
  const find = (doc, list, id) => doc[list].find((x) => x.id === id);
  const dayOf = (doc, date) => (doc.days[date] ||= {});
  function ready(doc) {
    for (const k of LISTS) if (!Array.isArray(doc[k])) doc[k] = [];
    doc.days ||= {}; doc._mt ||= {}; doc._del ||= {}; doc._cl ||= {};
    return doc;
  }

  // Moves a book to a page. Going back, after a typing mistake, takes back no more than that day's pages.
  function reach(doc, b, page, date) {
    const to = Math.max(0, Math.min(page, b.total || 99999)), n = to - (b.read || 0);
    if (n > 0) return Books.log(doc, b, n, date);
    const back = Math.min(-n, doc.days[date]?.byBook?.[b.id] || 0);
    if (back) Books.log(doc, b, -back, date);
    if (b.read !== to) Books.set(doc, b, "read", to, date);
  }
  const onBook = (fn) => (doc, op) => { const b = find(doc, "books", op.book); if (b) { fn(doc, b, op); Books.tidy(doc.books); if (find(doc, "books", op.book)) Books.touch(b); } };
  const bookDone = (doc, op) => { const b = find(doc, "books", op.book); return !b || (b.u || 0) >= op.sent; };
  const readDone = (doc, op) => !find(doc, "books", op.book) || (doc.days[op.date]?.readAt || 0) >= op.sent;

  // keys: the parts it changes. done: whether a file already has it, once it's been sent.
  const KINDS = {
    add: { keys: (op) => [op.list], done: (doc, op) => !!find(doc, op.list, op.item.id) || !!doc._del[op.item.id],
      apply(doc, op, now) { if (!KINDS.add.done(doc, op)) doc[op.list].push({ ...op.item, u: now }); } },
    set: { keys: (op) => [op.list], done: (doc, op) => { const x = find(doc, op.list, op.item); return !x || (x.u || 0) >= op.sent; },
      apply(doc, op, now) {
        const x = find(doc, op.list, op.item); if (!x) return;
        for (const [k, v] of Object.entries(op.to)) if (v === null) delete x[k]; else x[k] = v;
        x.u = Math.max(now, (x.u || 0) + 1);
      } },
    del: { keys: (op) => [op.list], done: (doc, op) => !!doc._del[op.item],
      apply(doc, op, now) { doc[op.list] = doc[op.list].filter((x) => x.id !== op.item); doc._del[op.item] = now; } },
    // A repeating to-do is ticked for one day. A computer that unticks it writes false, so a tick
    // that has vanished altogether was lost to an older copy rather than taken off.
    repeat: { keys: () => ["days"], done: (doc, op) => { const v = doc.days[op.date]?.tasks?.[op.item]; return op.on ? v !== undefined : !v; },
      apply(doc, op) { const d = dayOf(doc, op.date); d.tasks = { ...d.tasks, [op.item]: op.on }; } },
    pages: { keys: () => ["books", "days"], done: readDone, apply: onBook((doc, b, op) => Books.log(doc, b, op.n, op.date)) },
    page: { keys: () => ["books", "days"], done: readDone, apply: onBook((doc, b, op) => { reach(doc, b, op.to, op.date); dayOf(doc, op.date).readAt = Date.now(); }) },
    loc: { keys: () => ["books", "days"], done: readDone, apply: onBook((doc, b, op) => { if (b.kindle && b.locs) Books.logTo(doc, b, op.to, op.date); }) },
    finish: { keys: () => ["books", "days"], done: readDone, apply: onBook((doc, b, op) => { if (b.status !== "done") Books.finish(doc, b.id, op.date); }) },
    // takes back one of the above: where the book was, that day's pages, and whether it was the current one
    back: { keys: () => ["books", "days"], done: readDone, apply: onBook((doc, b, op) => {
      if (op.n) Books.add(dayOf(doc, op.date), b.id, -op.n);
      for (const k of ["read", "loc", "status", "started", "finished"]) if (op.was[k] === undefined) delete b[k]; else b[k] = op.was[k];
      if (op.was.current) Books.setCurrent(doc.books, b.id);
      Books.set(doc, b, b.kindle ? "loc" : "read", (b.kindle ? b.loc : b.read) || 0, op.date);
    }) },
    current: { keys: () => ["books"], done: bookDone, apply: onBook((doc, b) => Books.setCurrent(doc.books, b.id)) },
    size: { keys: () => ["books", "days"], done: bookDone, apply: onBook((doc, b, op) => { for (const [k, v] of op.to) Books.set(doc, b, k, v, op.date); }) },
  };

  function apply(doc, op, now) {
    const kind = KINDS[op.kind]; if (!kind) return;
    kind.apply(doc, op, now);
    for (const k of kind.keys(op)) {
      doc._mt[k] = Math.max(now, (doc._mt[k] || 0) + 1);
      if (Array.isArray(doc[k]) ? doc[k].length : Object.keys(doc[k]).length) delete doc._cl[k]; else doc._cl[k] = now;
    }
  }
  const landed = (doc, op) => !!op.sent && (KINDS[op.kind] ? KINDS[op.kind].done(doc, op) : true);

  // Puts what's waiting into a freshly downloaded file. Returns the ops to stamp as sent if it's
  // uploaded, and the ones that are safely in and can be forgotten.
  function settle(doc, queue, now) {
    ready(doc);
    const send = [], drop = [];
    for (const op of queue) {
      const old = op.sent && now - op.sent > SETTLE;
      if (landed(doc, op)) {
        // a tick is watched until the day is over (see `repeat`)
        if (old && !(op.kind === "repeat" && op.on && now - op.sent < 18 * 36e5)) drop.push(op.id);
      } else if (op.kind === "repeat" && !op.on && now - (op.sent || now) > 2 * 60e3) drop.push(op.id); // ticked again since
      else { apply(doc, op, now); send.push(op.id); }
    }
    return { send, drop };
  }
  // What to show: the last known file with everything that isn't in it yet.
  function view(doc, queue, now) {
    const out = ready(structuredClone(doc));
    for (const op of queue) if (!landed(out, op)) apply(out, op, now);
    Books.tidy(out.books);
    return out;
  }
  // The little that's kept on the phone between visits: only what these pages show.
  function trim(doc, from) {
    const d = ready({ ...doc });
    return { v: 1, tasks: d.tasks, weekly: d.weekly, books: d.books, "cfg.readTarget": d["cfg.readTarget"],
      days: Object.fromEntries(Object.entries(d.days).filter(([k]) => k >= from)), _mt: {}, _del: { ...d._del }, _cl: {} };
  }
  return { usable, settle, view, trim, SETTLE };
})();
if (typeof module !== "undefined") module.exports = PhoneSync;
