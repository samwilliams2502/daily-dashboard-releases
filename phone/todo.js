// To-dos: today, this week and what's planned. The rules match the dashboard's To-do page.
"use strict";
const TodoSection = (() => {
  let ctx = null, tab = "day";
  const S = () => ctx.state();
  const weekStart = (d = new Date()) => ymd(addDays(d, -((d.getDay() + 6) % 7)));
  const byTime = (a, b) => (a.time || "99").localeCompare(b.time || "99");
  const isDone = (x) => (x.days ? !!S().days[ymd()]?.tasks?.[x.id] : !!x.done);
  const dayName = (k) => { const n = dayDiff(new Date(), parseYmd(k)), d = parseYmd(k); return n === 0 ? "Today" : n === 1 ? "Tomorrow" : `${WDL[d.getDay()]} ${fmtShort(d)}`; };

  function todays() {
    const t = ymd(), wd = new Date().getDay();
    const late = S().tasks.filter((x) => !x.days && x.date < t && !x.done).map((x) => ({ x, note: `From ${fmtShort(parseYmd(x.date))}`, hot: true }));
    const own = S().tasks.filter((x) => (x.days ? x.days.includes(wd) : x.date === t)).map((x) => ({ x, note: x.days ? describeDays(x.days) : "" }));
    return [...late, ...own].sort((a, b) => byTime(a.x, b.x));
  }
  const weeks = () => { const wk = weekStart(); return [...S().weekly.filter((x) => x.week < wk && !x.done).map((x) => ({ x, note: "Carried over", hot: true })), ...S().weekly.filter((x) => x.week === wk).map((x) => ({ x }))]; };
  const row = ({ x, note, hot }, list) => {
    const sub = [x.time, note].filter(Boolean).join(", ");
    return `<li class="task ${isDone(x) ? "done" : ""}" data-id="${esc(x.id)}" data-list="${list}"><button class="tick" data-act="tick" aria-pressed="${isDone(x)}" aria-label="Done: ${esc(x.text)}"><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg></i></button>
      <button class="what" data-act="open">${esc(x.text)}${sub ? `<small class="${hot ? "hot" : ""}">${esc(sub)}</small>` : ""}</button></li>`;
  };
  function mount(el, c) {
    ctx = c;
    el.innerHTML = `<div class="seg"><button data-tab="day"></button><button data-tab="week"></button></div>
      <section class="card"><form id="td-add"><div class="row"><input class="grow" id="td-new" autocomplete="off" enterkeyhint="done" maxlength="200" aria-label="New to-do"><button class="pri" type="submit">Add</button></div><div class="prev" id="td-prev"></div></form><ul id="td-list"></ul></section>`;
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.tab) { tab = b.dataset.tab; preview(); return render(); }
      const li = b.closest("li"); if (!li) return;
      const x = S()[li.dataset.list].find((y) => y.id === li.dataset.id); if (!x) return;
      if (b.dataset.act === "tick") tick(li.dataset.list, x); else open(li.dataset.list, x);
    };
    $("#td-new").oninput = preview;
    $("#td-add").onsubmit = (e) => {
      e.preventDefault();
      const f = $("#td-new"), v = f.value.trim(); if (!v) return;
      f.value = ""; preview();
      if (tab === "week") return ctx.act({ kind: "add", list: "weekly", item: { id: uid(), text: v, week: weekStart(), done: false } });
      const p = parseTask(v);
      ctx.act({ kind: "add", list: "tasks", item: { id: uid(), ...p, done: false, created: ymd() } });
      if (p.days ? !p.days.includes(new Date().getDay()) : p.date !== ymd()) ctx.toast(`Added for ${p.days ? describeDays(p.days) : dayName(p.date).toLowerCase()}.`);
    };
    preview();
  }
  function preview() {
    const v = $("#td-new").value.trim(), p = v && tab === "day" ? parseTask(v) : null;
    $("#td-new").placeholder = tab === "week" ? "Something for this week" : "gym mon wed fri 7am";
    $("#td-prev").textContent = p ? [p.days ? describeDays(p.days) : dayName(p.date), p.time].filter(Boolean).join(", ") : "";
  }
  function render() {
    const day = todays(), wk = weeks(), t = ymd(), left = (l) => l.filter(({ x }) => !isDone(x)).length;
    const [a, b] = $$(".seg button"); a.textContent = `Today, ${left(day)} left`; b.textContent = `This week, ${left(wk)} left`;
    for (const x of [a, b]) { x.classList.toggle("on", x.dataset.tab === tab); x.setAttribute("aria-pressed", x.dataset.tab === tab); }
    if (tab === "day") { $("#td-list").innerHTML = day.map((x) => row(x, "tasks")).join("") || `<li class="none">Nothing for today.</li>`; return; }
    const dates = new Map();
    for (const x of S().tasks.filter((y) => !y.days && !y.done && y.date > t).sort((p, q) => p.date.localeCompare(q.date) || byTime(p, q))) (dates.get(x.date) || dates.set(x.date, []).get(x.date)).push(x);
    $("#td-list").innerHTML = (wk.length ? `<li class="lab">Any time this week</li>${wk.map((x) => row(x, "weekly")).join("")}` : `<li class="none">Nothing for this week yet.</li>`)
      + [...dates].map(([d, xs]) => `<li class="lab">${esc(dayName(d))}</li>${xs.map((x) => row({ x }, "tasks")).join("")}`).join("");
  }
  function tick(list, x) {
    if (x.days) return ctx.act({ kind: "repeat", item: x.id, date: ymd(), on: !isDone(x) });
    const on = !x.done;
    ctx.act({ kind: "set", list, item: x.id, to: { done: on, doneOn: on ? ymd() : null, ...(list === "weekly" && on && x.week < weekStart() ? { week: weekStart() } : {}) } });
  }
  function open(list, x) {
    const d = ctx.sheet(`<h2>${x.days ? "Repeating to-do" : "To-do"}</h2><form method="dialog" id="td-edit"><label>What<input id="td-text" value="${esc(x.text)}" maxlength="200" autocomplete="off"></label><button class="pri" type="submit">Save</button></form>
      ${x.days ? `<p class="small mute">Repeats ${esc(describeDays(x.days))}. Change the days on your computer.</p>` : `<p class="lab">Move to</p><div class="two"><button data-to="today">Today</button><button data-to="tomorrow">Tomorrow</button><button data-to="week">Any time this week</button><button data-to="next">Next Monday</button></div><label>Or pick a date<input type="date" id="td-date" min="${ymd()}" value="${esc(x.date || "")}"></label>`}
      <div class="stack"><button class="warn" data-to="del">${x.days ? "Stop repeating and delete" : "Delete"}</button><button data-to="close">Close</button></div>`);
    $("#td-edit").onsubmit = (e) => { e.preventDefault(); const v = $("#td-text").value.trim(); d.close(); if (v && v !== x.text) ctx.act({ kind: "set", list, item: x.id, to: { text: v } }); };
    const date = $("#td-date"); if (date) date.onchange = () => { if (date.value >= ymd()) { d.close(); move(list, x, date.value); } };
    d.onclick = (e) => {
      const to = e.target.closest("[data-to]")?.dataset.to; if (!to) return;
      d.close(); if (to === "close") return;
      if (to === "del") {
        ctx.act({ kind: "del", list, item: x.id });
        // back under a new id, because sync remembers the old one as deleted
        const { overdue, carried, ...was } = x, id = uid();
        return ctx.toast("Deleted.", () => { const on = x.days && isDone(x); ctx.act({ kind: "add", list, item: { ...was, id } }); if (on) ctx.act({ kind: "repeat", item: id, date: ymd(), on: true }); });
      }
      move(list, x, to === "today" ? ymd() : to === "tomorrow" ? ymd(addDays(new Date(), 1)) : to === "next" ? ymd(addDays(parseYmd(weekStart()), 7)) : "week");
    };
  }
  function move(list, x, to) {
    if (to === "week" ? list === "weekly" : list === "tasks") ctx.act({ kind: "set", list, item: x.id, to: to === "week" ? { week: weekStart() } : { date: to } });
    else {
      ctx.act({ kind: "add", list: to === "week" ? "weekly" : "tasks", item: to === "week" ? { id: uid(), text: x.text, week: weekStart(), done: false } : { id: uid(), text: x.text, days: null, date: to, time: null, done: false, created: ymd() } });
      ctx.act({ kind: "del", list, item: x.id });
    }
    ctx.toast(`Moved to ${to === "week" ? "this week" : dayName(to).replace(/^To/, "to")}.`);
  }
  return { id: "todo", title: "To-do", icon: '<circle cx="12" cy="12" r="8.500"/><path d="M8.200 12.300l2.600 2.600 5-5.400"/>', mount, render };
})();
