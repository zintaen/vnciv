// The unified search's pure part (B7, ext/timeseek/index.js wires it into the one search box): what a typed intent
// asks for ("ăn gì ở Huế", "lễ hội tháng này", "làng nghề ở Hà Nội", their English forms; accents optional) and the
// rows of the atlas's own files that answer it. No DOM; node-tested in find.test.mjs.
import { lunarDateIn, vnParts } from "../../core/clock.js";

/** "Ăn gì ở Huế" → "an gi o hue" (app/search.js norm, repeated here so this file stays DOM-free). */
export const norm = (s) => String(s || "").replace(/[đĐ]/g, "d").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// intent → its leading words (normalised); "where" is the rest after an optional "ở / tại / in / at"
const INTENTS = [
  ["food", ["an gi", "an gi ngon", "mon an", "mon ngon", "dac san", "what to eat", "food", "dishes", "eat"]],
  ["craft", ["lang nghe", "nghe truyen thong", "craft villages", "craft village", "crafts"]],
  ["festival", ["le hoi", "festivals", "festival"]],
];
const WHERE = /^(?:o|tai|in|at|of)\s+/;
/** raw → {kind: "food" | "craft" | "festival", where?: text, month?: 1–12 | "this"} or null. */
export function parseIntent(raw) {
  const q = norm(raw);
  if (!q) return null;
  for (const [kind, heads] of INTENTS) {
    const h = heads.slice().sort((a, b) => b.length - a.length).find((x) => q === x || q.startsWith(x + " "));
    if (!h) continue;
    let rest = q.slice(h.length).trim();
    if (kind === "festival") {
      const m = /^(?:(?:trong|in)\s+)?(?:thang|month)\s+(nay|\d{1,2})$|^this month$|^in (\d{1,2})$/.exec(rest);
      if (m) {
        const v = m[1] && m[1] !== "nay" ? +m[1] : m[2] ? +m[2] : "this";
        if (v === "this" || (v >= 1 && v <= 12)) return { kind, month: v };
      }
    }
    rest = rest.replace(WHERE, "");
    if (!rest) return kind === "festival" ? { kind, month: "this" } : { kind };
    return { kind, where: rest };
  }
  return null;
}

/** The provinces a place name can mean: [{abbr, name}] from 2025 names and former province names (normalised; "tỉnh",
 *  "thành phố", "TP." dropped). states: [{abbr, name, former?: [names]}]. */
export function provinceFinder(states) {
  const strip = (s) => norm(s).replace(/^(tinh|thanh pho|tp)\s+/, "");
  const names = [];
  for (const s of states || []) {
    if (!s?.abbr) continue;
    names.push([strip(s.name), s]);
    for (const f of s.former || []) names.push([strip(f), s]);
  }
  names.sort((a, b) => b[0].length - a[0].length);
  /** text → the province ({abbr, name}) whose name it is (or starts with), else null. */
  return (text) => {
    const q = strip(text);
    if (!q) return null;
    const hit = names.find(([n]) => n === q) || names.find(([n]) => n.startsWith(q) && q.length >= 3) || names.find(([n]) => (q + " ").startsWith(n + " "));
    return hit ? hit[1] : null;
  };
}

/** The Vietnam date "YYYY-MM-DD" of a festival in Gregorian year y's lunar year (its published solar table first). */
const festDate = (f, y) => f.solar?.[y] || ((f.cal ?? "lunar") === "lunar" && f.month && f.day ? lunarDateIn(y, f.month, f.day) : null);
/** Festivals (game/culture.json festivals) falling in month m of year y (solar): [{f, date}], by date. A lunar-year
 *  festival of late lunar year y − 1 can fall in January of y: both lunar years are looked at. */
export function festivalsIn(fests, y, m) {
  const key = `${y}-${String(m).padStart(2, "0")}`, out = [];
  for (const f of fests || []) {
    const d = [festDate(f, y - 1), festDate(f, y)].find((x) => x && x.startsWith(key));
    if (d) out.push({ f, date: d });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
/** The next date (on or after the Vietnam day of ms) of a festival, or null. */
export function nextDate(f, ms) {
  const c = vnParts(ms), today = `${c.y}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;
  return [festDate(f, c.y - 1), festDate(f, c.y), festDate(f, c.y + 1)].filter((d) => d && d >= today).sort()[0] || null;
}
/** {y, m} the intent's month means at time ms ("this" = the clock's month: the time machine's when set). */
export function monthOf(intent, ms) {
  const c = vnParts(ms);
  return { y: c.y, m: intent.month === "this" || intent.month == null ? c.m : intent.month };
}
