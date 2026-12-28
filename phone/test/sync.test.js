"use strict";
const test = require("node:test"), assert = require("node:assert");
const Sync = require("../sync.js"), Reading = require("../reading.js");
const D = "2026-12-28", T = 1e6;
const file = () => ({ v: 1, at: 1, tasks: [{ id: "a", text: "Essay", days: null, date: D, done: false }, { id: "g", text: "Gym", days: [1], date: null }], weekly: [],
  books: [{ id: "b", title: "B", read: 50, total: 300, current: true, status: "reading", u: 5 }], days: { [D]: { pages: 10, byBook: { b: 10 }, readAt: 5 } },
  grades: [{ id: "m", name: "Module" }], later: { unknown: true }, "cfg.name": "x", _mt: { tasks: 5, grades: 5 }, _del: { old: 3 }, _cl: {} });
const op = (o) => ({ id: "op" + Math.random(), t: T, ...o });
const send = (doc, q, now = Date.now()) => { const r = Sync.settle(doc, q, now); for (const o of q) if (r.send.includes(o.id)) o.sent = now; return r; };

test("changes touch only their own parts and are marked for the computers", () => {
  const doc = file(), was = file(), now = Date.now();
  send(doc, [op({ kind: "set", list: "tasks", item: "a", to: { done: true, doneOn: D } }), op({ kind: "del", list: "tasks", item: "g" }), op({ kind: "add", list: "weekly", item: { id: "w", text: "W", week: D, done: false } })], now);
  assert.equal(doc.tasks.length, 1); assert.equal(doc.tasks[0].done, true); assert.equal(doc.tasks[0].u, now);
  assert.equal(doc._del.g, now); assert.equal(doc._del.old, 3); assert.equal(doc.weekly[0].id, "w");
  assert.ok(doc._mt.tasks >= now); assert.equal(doc._mt.grades, 5); assert.equal(doc._mt.books, undefined);
  for (const k of ["grades", "later", "cfg.name", "books", "days"]) assert.deepEqual(doc[k], was[k]);
});
test("a change that's in is not made twice, and is forgotten once it has settled", () => {
  const doc = file(), q = [op({ kind: "pages", book: "b", n: 20, date: D })], now = Date.now();
  send(doc, q, now); assert.equal(doc.books[0].read, 70); assert.equal(doc.days[D].pages, 30);
  assert.deepEqual(send(doc, q, now + 1000), { send: [], drop: [] }); assert.equal(doc.books[0].read, 70);
  assert.deepEqual(send(doc, q, now + Sync.SETTLE + 1).drop, [q[0].id]);
});
test("a change overwritten by an older copy is made again", () => {
  const q = [op({ kind: "pages", book: "b", n: 20, date: D }), op({ kind: "repeat", item: "g", date: D, on: true }), op({ kind: "add", list: "tasks", item: { id: "n", text: "N" } })];
  send(file(), q); const doc = file(); assert.equal(send(doc, q, Date.now() + 9e3).send.length, 3);
  assert.equal(doc.books[0].read, 70); assert.equal(doc.days[D].tasks.g, true); assert.equal(doc.tasks.length, 3);
});
test("a tick taken off on a computer stays off", () => {
  const doc = file(), q = [op({ kind: "repeat", item: "g", date: D, on: true })];
  send(doc, q); doc.days[D].tasks.g = false; send(doc, q, Date.now() + 6e4); assert.equal(doc.days[D].tasks.g, false);
});
test("reaching a page counts what was read; going back takes back only that day's", () => {
  const doc = file(); send(doc, [op({ kind: "page", book: "b", to: 80, date: D })]);
  assert.equal(doc.books[0].read, 80); assert.equal(doc.days[D].pages, 40);
  send(doc, [op({ kind: "page", book: "b", to: 20, date: D })]); assert.equal(doc.books[0].read, 20); assert.equal(doc.days[D].pages, 0); assert.equal(doc.days[D].at.b, 20);
});
test("a Kindle location moves the book and counts pages", () => {
  const doc = file(); send(doc, [op({ kind: "size", book: "b", to: [["kindle", true], ["locs", 6000]], date: D })]);
  assert.equal(doc.books[0].loc, 1000); send(doc, [op({ kind: "loc", book: "b", to: 1200, date: D })]);
  assert.equal(doc.books[0].read, 60); assert.equal(doc.days[D].pages, 20); assert.equal(doc.days[D].loc.b, 1200);
});
test("undoing the last pages of a book brings it back as it was", () => {
  const doc = file(), was = { read: 50, status: "reading", current: true };
  send(doc, [op({ kind: "pages", book: "b", n: 250, date: D })]); assert.equal(doc.books[0].status, "done");
  send(doc, [op({ kind: "back", book: "b", date: D, n: 250, was })]);
  const b = doc.books[0]; assert.deepEqual([b.read, b.status, b.current, b.finished, doc.days[D].pages], [50, "reading", true, undefined, 10]);
});
test("showing changes never alters the stored copy, and odd files are refused", () => {
  const doc = file(), was = file(); assert.equal(Sync.view(doc, [op({ kind: "del", list: "tasks", item: "a" })], T).tasks.length, 1); assert.deepEqual(doc, was);
  for (const x of [null, [], {}, { v: 2, _mt: {} }, { v: 1 }, "x"]) assert.equal(Sync.usable(x), false);
  assert.equal(Sync.usable(file()), true);
});
