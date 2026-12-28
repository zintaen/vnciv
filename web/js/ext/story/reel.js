// "Hành trình / Journeys" (phase J): the one library of present-day films over the map (the atlas shows the present,
// owner 2026-11-30). This file is pure (no DOM; reel.test.mjs runs it in node): it turns the content into journeys and
// times them.
//   * every story chapter (chapters.js, more.js, occasions.js) → one journey, a shot per step (its facts and citations),
//   * the tour stops (ext/tour/stops.js) → "Bay qua Việt Nam".
// Nothing is written here but the grouping and the timing: the facts are the chapters' and the stops' own (with their
// sources).
import { t } from "../../i18n.js";

export const MIN_S = 60, MAX_S = 90, PER_S = 7.5; // a journey lasts 60–90 s: 7.5 s per shot
export const FLY_MAX = 3400, FLY_MIN = 1500; // ms of camera flight at the start of a shot (never more than 45 % of it)

// The library's categories, in order (id, English label: the dictionary has them).
export const CATS = [["fly", "Fly-overs"], ["occasion", "Seasons and festivals"]];
// a chapter's category: the seasons and festivals, else a fly-over (a route, a region)
const BY_ID = { rice: "occasion" };
const BY_THEME = { occasion: "occasion" };
export const catOf = (c) => BY_ID[c.id] || BY_THEME[c.theme] || "fly";
// The illustrative hour of the day each journey is shown at (day–night shading; the card says it is illustrative).
const HOUR = { fly: 16.5, occasion: 9, tet: 19.5 };
export const hourOf = (j) => HOUR[j.id] ?? HOUR[j.cat] ?? 10;

/** {chapters, stops} → journeys [{id, cat, title, blurb, shots, kind, next?, soon?}] (chapters: as built;
 *  stops: buildStops()). */
export function buildJourneys({ chapters = [], stops = [] } = {}) {
  const out = [];
  if (stops.length) {
    out.push({ id: "fly", kind: "fly", cat: "fly", title: t("Fly over Vietnam"), blurb: t("From the Lũng Cú flagpole to Cape Cà Mau, by the islands"),
      shots: stops.map((s) => ({ title: s.title, slogan: s.slogan || null, facts: s.facts, cite: [{ label: t("This map's data (sources in Data › Sources)"), url: "" }],
        cam: { x: s.x, y: s.y, z: s.z }, fit: null, stop: s.id })) });
  }
  for (const c of chapters) {
    out.push({ id: c.id, kind: "chapter", cat: catOf(c), title: c.title, blurb: c.blurb, next: c.next, soon: c.soon,
      shots: c.steps.map((s) => ({ title: s.title, facts: s.facts, cite: s.cite, cam: s.cam, fit: s.fit, step: s })) });
  }
  return out;
}

/** Timing of a journey's shots: {total (ms), starts: [ms], durs: [ms]}; total is 60–90 s. */
export function timing(shots) {
  const w = shots.map(() => 1), sum = w.length || 1;
  const total = Math.round(1000 * Math.min(MAX_S, Math.max(MIN_S, sum * PER_S)));
  const durs = w.map((x) => Math.round((total * x) / sum));
  const starts = [];
  let at = 0;
  for (const d of durs) { starts.push(at); at += d; }
  return { total: at, starts, durs };
}

/** The shot that plays at `ms` and the time into it: {k, local}. Past the end: the last shot, at its end. */
export function locate(tm, ms) {
  const n = tm.starts.length;
  if (!n) return { k: -1, local: 0 };
  const m = Math.max(0, Math.min(tm.total, ms));
  let k = n - 1;
  while (k > 0 && tm.starts[k] > m) k--;
  return { k, local: Math.min(tm.durs[k], m - tm.starts[k]) };
}

/** Milliseconds of camera flight in a shot of `dur` ms over a zoom path of length S (camera.js zoomPath). */
export const flyMs = (S, dur) => Math.min(dur * 0.45, Math.max(FLY_MIN, Math.min(FLY_MAX, S * 900)));

/** The beat of a shot at `local` ms (of `dur`, the first `fly` the camera flight): 0 establish (the flight), 1 focus
 *  (the subject lights up), 2 event (its graphic plays), 3 consequence (the end state, the second fact).
 *  {beat, ev}: ev is the event's progress, 0 before the event beat, 1 from the consequence on. still: the end state. */
export function beatAt(local, dur, fly, still = false) {
  if (still) return { beat: 3, ev: 1 };
  const rest = Math.max(1, dur - fly), r = (local - fly) / rest;
  if (local < fly) return { beat: 0, ev: 0 };
  return { beat: r < 0.15 ? 1 : r < 0.6 ? 2 : 3, ev: Math.max(0, Math.min(1, (r - 0.15) / 0.45)) };
}

/** "1:15" for ms. */
export const clock = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/** Journeys matching a search text (title, blurb, shot titles; accents and case ignored) and a category ("" = all). */
export function filter(list, q = "", cat = "") {
  const fold = (s) => String(s || "").replace(/[đĐ]/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const words = fold(q).split(/\s+/).filter(Boolean);
  return list.filter((j) => (!cat || j.cat === cat) && (!words.length || ((hay) => words.every((w) => hay.includes(w)))(fold([j.title, j.blurb, ...j.shots.map((s) => s.title)].join(" ")))));
}
