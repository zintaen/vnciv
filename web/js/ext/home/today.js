// "Hôm nay ở quê bạn" (P1): what today is like in one province, from the world core's clock and the map's data. Pure
// (no DOM); home.test.mjs checks it in node. Every item carries its source; the weather is null when stale (core/clock
// weatherAt: the card then says so, it never guesses from the month).
import { vnParts, lunarDate, riceAt, festivalsOn, weatherAt } from "../../core/clock.js";

const DAY = 864e5;

/** Days from the Vietnam date of ms to the next mùng 1 and rằm (lunar day 1 and 15; 0 = today). */
export function moonDays(ms) {
  const out = { mung1: null, ram: null };
  for (let k = 0; k <= 31 && (out.mung1 == null || out.ram == null); k++) {
    const d = lunarDate(ms + k * DAY).day;
    if (d === 1 && out.mung1 == null) out.mung1 = k;
    if (d === 15 && out.ram == null) out.ram = k;
  }
  return out;
}

const nameKey = (s) => String(s || "").toLowerCase().normalize("NFC");

/**
 * Today (time ms) in province P = {p (states index), abbr, lat, lon, paddy (tonnes, states.json)}.
 * D = {living, seasons, weather (now.json), regions, home (home.json)}, each optional; ownerAt(x, y) → province index
 * of a map point. → {lunar {day, month, year, leap}, moon {mung1, ram}, weather (value | null), rice (stage | null),
 * season [{vi, en, url, title}], events [{vi, en, url + title | src (a sources.json id), kind: "festival" | "market"}]}.
 */
export function today(ms, P, D = {}, ownerAt = () => -1) {
  const c = vnParts(ms), wdIso = c.wd || 7, L = lunarDate(ms);
  const isLunar = (mo, day) => !L.leap && L.month === mo && L.day === day;
  const seen = new Set(), once = (it) => { const k = nameKey(it.vi); if (seen.has(k)) return false; seen.add(k); return true; };

  // in season: regions.json landscapes / activities of the province, seasons.json and flora (home.json) sights placed in it
  const season = [];
  const refs = new Set();
  for (const it of D.regions?.items || []) {
    if (it.p !== P.p || !it.months?.includes(c.m) || (it.cat !== "landscape" && it.cat !== "activity")) continue;
    if (it.ref) refs.add(it.ref);
    if (once(it)) season.push({ vi: it.vi, en: it.en, url: it.source, title: it.source_title });
  }
  for (const s of [...(D.seasons?.sights || []), ...(D.home?.sights || [])]) {
    if (refs.has(s.id) || !s.months?.includes(c.m) || ownerAt(s.x, s.y) !== P.p) continue;
    if (once(s)) season.push({ vi: s.vi, en: s.en, url: s.source, title: s.source_title });
  }

  // on today: festivals (seasons.json, lunar dates computed), market days (home.json from livelihood.json; regions.json)
  const events = [];
  for (const f of festivalsOn(ms, D.seasons)) if (f.p === P.p && once({ vi: f.n })) events.push({ vi: f.n, en: f.n, src: "wikipedia_vi_festivals", kind: "festival" });
  for (const m of D.home?.markets || []) {
    if (m.state !== P.abbr) continue;
    const on = m.lunar ? isLunar(m.lunar.month, m.lunar.day) : m.days?.includes(wdIso);
    if (on && once(m)) events.push({ vi: m.vi, en: m.en || m.vi, ...(m.wiki ? { url: m.wiki, title: decodeURIComponent(m.wiki.split("/wiki/")[1] || "").replace(/_/g, " ") } : { src: "osm_poi" }), kind: "market" });
  }
  for (const it of D.regions?.items || []) {
    if (it.p !== P.p || it.cat !== "market") continue;
    const on = it.lunar ? isLunar(it.lunar[0], it.lunar[1]) : it.weekday != null && it.weekday === c.wd && (!it.months || it.months.includes(c.m));
    if (on && once(it)) events.push({ vi: it.vi, en: it.en, url: it.source, title: it.source_title, kind: "market" });
  }

  const w = weatherAt(D.weather, P.lon, P.lat, ms);
  return { ...c, lunar: L, moon: moonDays(ms), weather: w.stale ? null : { ...w.value, validAt: w.validAt },
    rice: P.paddy > 0 ? riceAt(ms, P.lat, D.living) : null, season, events };
}
