// Role-play "playlife" (phase X: C10 interiors, C11 seasonal activities), pure: no DOM, no three.js. Reads
// web/data/game/life.json (pipeline/build/ext_playlife.py) and the world clock (core/clock.js worldAt). Tested by
// life.test.mjs.
//   doors(life, rows, scene, C)     → the door prompts of a scene [{type, name, x, y, r, url}]
//   seasonOn(life, w)               → {trungthu, banhchung, rice} from the clock (w = worldAt)
//   actsHere(life, w, here)         → the activities open where the player stands
import { toLocal } from "../logic.js";

/** Interior type of a landmark registry template, else null. */
export function typeOf(life, template) {
  for (const [k, v] of Object.entries(life?.interiors || {})) if (v.templates?.includes(template)) return k;
  return null;
}
/** Reach (m) of a door: the outline's farthest vertex from the point plus 6 m, 20 m without an outline, at most 60. */
export function reach(ring, x, y) {
  if (!ring?.length) return 20;
  let r = 0;
  for (let i = 0; i + 1 < ring.length; i += 2) r = Math.max(r, Math.hypot(ring[i] - x, ring[i + 1] - y));
  return Math.min(60, r + 6);
}
/** The door prompts of scene `scene` (C: the scene JSON, for its map origin): registry rows whose template has an
 *  interior, then the places each type lists (atlas map units, or a scene's own metres), within FAR m of the origin. */
export const FAR = 60000;
export function doors(life, rows, scene, C) {
  const out = [];
  for (const r of rows || []) {
    const type = r.scene === scene && Number.isFinite(r.x) && Number.isFinite(r.y) ? typeOf(life, r.template) : null;
    if (type) out.push({ type, name: r.name, name_en: r.name_en || null, x: r.x, y: r.y, r: reach(r.ring, r.x, r.y), url: r.wd ? `https://www.wikidata.org/wiki/${r.wd}` : null });
  }
  for (const [type, v] of Object.entries(life?.interiors || {})) for (const p of v.places || []) {
    let x, y;
    if (p.scene) { if (p.scene !== scene) continue; x = p.x; y = p.y; } else if (p.map && C?.map) [x, y] = toLocal(C, p.map[0], p.map[1]); else continue;
    if (Math.hypot(x, y) < FAR) out.push({ type, name: p.name, name_en: p.name_en || null, x, y, r: 25, url: p.url || null });
  }
  return out;
}

/** Is (x, y) inside a flat ring [x0, y0, x1, y1, …]? (even-odd) */
export function inRing(ring, x, y) {
  let c = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const yi = ring[i + 1], yj = ring[j + 1];
    if ((yi > y) !== (yj > y) && x < ((ring[j] - ring[i]) * (y - yi)) / (yj - yi) + ring[i]) c = !c;
  }
  return c;
}
/** Water within d m of (x, y) in the scene's water areas (the centre and 8 points around it). */
export function nearWater(C, x, y, d = 12) {
  const pts = [[x, y], ...Array.from({ length: 8 }, (_, k) => [x + Math.cos(k * 0.785) * d, y + Math.sin(k * 0.785) * d])];
  for (const ring of C?.water || []) {
    if (ring.length < 6) continue;
    for (const [px, py] of pts) if (inRing(ring, px, py)) return true;
  }
  return false;
}

/** What the season opens (w = core/clock.js worldAt: lunar {day, month, leap}, tetIn days, h hour, rice {stage}). */
export function seasonOn(life, w) {
  const A = life?.activities || {}, L = w?.lunar;
  const tt = A.trungthu, bc = A.banhchung;
  const trungthu = !!(tt && L && !L.leap && L.month === tt.lunar[0] && L.day <= tt.lunar[1] && L.day >= tt.lunar[1] - tt.before && w.h >= tt.from_h);
  const banhchung = !!(bc && Number.isFinite(w?.tetIn) && w.tetIn >= 1 && w.tetIn <= bc.before_tet);
  const rice = A.rice && A.rice.stages.includes(w?.rice?.stage) ? w.rice.stage : null;
  return { trungthu, banhchung, rice };
}

/** Map units → metres between two atlas points (200 m a unit). */
const metres = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * 200;
/** The nearest of life.json places within radius_m of map point m, else null. */
export function placeNear(act, m) {
  let best = null, bd = Infinity;
  for (const p of act?.places || []) { const d = metres(p.map, m); if (d <= act.radius_m && d < bd) { best = p; bd = d; } }
  return best;
}
/** The activities open here, first wins: here = {market (near one), cls (country class under the player, or null),
 *  water (on the water's edge), map: [mx, my]}. → [{id, place?}] */
export function actsHere(life, w, here) {
  const A = life?.activities || {}, s = seasonOn(life, w), out = [];
  if (s.trungthu && here.market) out.push({ id: "trungthu" });
  if (s.banhchung && here.market) out.push({ id: "banhchung" });
  if (s.rice && here.cls === A.rice.cls) out.push({ id: s.rice === "plant" ? "rice_plant" : "rice_harvest" });
  const pot = here.map && placeNear(A.pottery, here.map);
  if (pot) out.push({ id: "pottery", place: pot });
  const boat = here.map && here.water && placeNear(A.thung, here.map);
  if (boat) out.push({ id: "thung", place: boat });
  return out;
}

/** The steps of each activity (English; the page translates them): each is one press of E, the last one completes. */
export const STEPS = {
  trungthu: ["Light the candle in your star lantern", "Walk with the lantern procession", "Watch the full moon rise"],
  banhchung: ["Lay out the dong leaves", "Add sticky rice, mung beans and pork", "Fold the leaves into a square and tie it", "Set the cake to boil"],
  rice_plant: ["Take a bundle of seedlings", "Push the seedlings into the mud, one row", "Step back along the row"],
  rice_harvest: ["Cut a handful of ripe rice", "Lay the sheaf on the bund", "Carry the sheaves to the path"],
  thung: ["Step into the basket boat", "Row with the single oar", "Spin the boat and come back to the shore"],
  pottery: ["Centre the clay on the wheel", "Raise the walls of the pot", "Set it aside to dry before the kiln"],
};
/** Journal kind (journal.js KINDS) of each activity. */
export const KIND = { trungthu: "festival", banhchung: "festival", rice_plant: "view", rice_harvest: "view", thung: "view", pottery: "craft" };
/** The life.json activity behind an activity id (rice_plant / rice_harvest → rice). */
export const actOf = (id) => (id.startsWith("rice_") ? "rice" : id);
/** The journal entry id of an activity done (one per activity, place and year: a festival again next year is new). */
export const entryId = (id, place, year) => `act:${id}:${place ? place.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase().slice(0, 40) : "any"}:${year}`;

/** P4 "locals remember you": a local you talked to on 2 or more days (npc/memory.js relation) greets you from your own
 *  travel journal (journal.js, kept on this device) and suggests a dish of their province that is not in it yet.
 *  C = culture.json, J = the journal, ctx = the talk's {persona, rel}, day = "YYYY-MM-DD". → {last, dish} | null */
export function remember(C, J, ctx, day = "") {
  if ((ctx?.rel | 0) < 2 || !ctx.persona) return null;
  const items = Object.entries(J?.items || {}), have = new Set(items.map(([id]) => id));
  const last = items.sort((a, b) => b[1].at - a[1].at)[0]?.[1] || null;
  const mine = new Set(C?.provinces?.[ctx.persona.province]?.dishes || []);
  const dishes = (C?.dishes || []).filter((d) => mine.has(d.id) && !have.has(d.id));
  let h = 0; for (const ch of `${ctx.persona.id}:${day}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const dish = dishes.length ? dishes[h % dishes.length] : null;
  return last || dish ? { last, dish } : null;
}
