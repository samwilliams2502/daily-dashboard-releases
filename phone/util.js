// Small helpers shared by app.js and maps.js.
"use strict";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const safeUrl = (u) => (/^https:\/\//i.test(String(u || "").trim()) ? String(u).trim() : "");

// ---- dates (always local time, never UTC) ----
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const dayDiff = (a, b) => Math.round((parseYmd(ymd(b)) - parseYmd(ymd(a))) / 864e5); // b - a in days
const lastNDays = (n, end = new Date()) => Array.from({ length: n }, (_, i) => ymd(addDays(end, i - n + 1)));
const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WDL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmtShort = (d) => `${d.getDate()} ${MON[d.getMonth()]}`;
const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
};
const daysWord = (n) => (n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? `in ${n} days` : `${-n} days ago`);

// Parses the loose dates people type into spreadsheets: "Oct 16", "16 Oct", "16/10/26",
// "2027-01-31", "Jan 31 (closed)". Year-less dates take whichever year puts them closest to today.
function parseLooseDate(str, today = new Date()) {
  const s = String(str || "").trim().toLowerCase();
  if (!s || /^(-|n\/?a|unspecified|rolling|tbc|tbd|none|ongoing|asap)/.test(s)) return null;
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[2] - 1, +m[1]); }
  const mi = (w) => MON.findIndex((x) => w.startsWith(x.toLowerCase()));
  let day, mon, year = null;
  m = s.match(/([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
  if (m && mi(m[1]) >= 0) { mon = mi(m[1]); day = +m[2]; year = m[3] ? +m[3] : null; }
  else {
    m = s.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?(?:\s+(\d{4}))?/);
    if (m && mi(m[2]) >= 0) { mon = mi(m[2]); day = +m[1]; year = m[3] ? +m[3] : null; }
  }
  if (mon == null) return null;
  if (year) return new Date(year, mon, day);
  const y = today.getFullYear();
  const options = [y - 1, y, y + 1].map((yy) => new Date(yy, mon, day));
  options.sort((a, b) => Math.abs(a - today) - Math.abs(b - today));
  return options[0];
}

// Quick-add parser: "gym mon wed fri 7am", "walk every day 6pm", "call Mum sat 10am", "essay plan tomorrow".
const DAYWORDS = { sun: 0, sunday: 0, sundays: 0, mon: 1, monday: 1, mondays: 1, tue: 2, tues: 2, tuesday: 2, tuesdays: 2, wed: 3, weds: 3, wednesday: 3, wednesdays: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, thursdays: 4, fri: 5, friday: 5, fridays: 5, sat: 6, saturday: 6, saturdays: 6 };
function parseTask(text, now = new Date()) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  const rest = [];
  let days = [], every = false, time = null, date = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i], lc = w.toLowerCase().replace(/[,.]$/, "");
    if (lc in DAYWORDS) { days.push(DAYWORDS[lc]); if (lc.endsWith("s") && lc.length > 4 && !["tues", "thurs", "weds"].includes(lc)) every = true; continue; }
    if (lc === "every" || lc === "each") { every = true; continue; }
    if ((lc === "day" || lc === "night") && every) { days = [0, 1, 2, 3, 4, 5, 6]; continue; }
    if (lc === "daily" || lc === "everyday" || lc === "nightly") { every = true; days = [0, 1, 2, 3, 4, 5, 6]; continue; }
    if (lc === "weekdays") { every = true; days = [1, 2, 3, 4, 5]; continue; }
    if (lc === "weekends") { every = true; days = [0, 6]; continue; }
    if (lc === "today" || lc === "tonight") { date = ymd(now); continue; }
    if (lc === "tomorrow" || lc === "tmrw" || lc === "tmr") { date = ymd(addDays(now, 1)); continue; }
    if (lc === "at" || lc === "on") { continue; }
    const tm = lc.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)$/) || lc.match(/^(\d{1,2}):(\d{2})()$/);
    if (tm) {
      let h = +tm[1]; const mm = +(tm[2] || 0);
      if (tm[3] === "pm" && h < 12) h += 12;
      if (tm[3] === "am" && h === 12) h = 0;
      if (h < 24 && mm < 60) { time = `${pad(h)}:${pad(mm)}`; continue; }
    }
    rest.push(w);
  }
  days = [...new Set(days)].sort();
  const recurring = every || days.length > 1;
  if (!recurring && days.length === 1 && !date) {
    const diff = (days[0] - now.getDay() + 7) % 7;
    date = ymd(addDays(now, diff));
  }
  if (!recurring && !date) date = ymd(now);
  return { text: rest.join(" ") || String(text).trim(), days: recurring ? days : null, date: recurring ? null : date, time };
}
const describeDays = (days) => {
  if (!days) return "";
  const k = days.join("");
  if (k === "0123456") return "every day";
  if (k === "12345") return "weekdays";
  if (k === "06") return "weekends";
  return days.map((d) => WD[d]).join(" ");
};
if (typeof module !== "undefined") module.exports = { ymd, parseYmd, addDays, parseTask };
