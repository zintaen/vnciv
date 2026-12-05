// core/entities: the entity catalog at run time, for every view (2D placement layers, the 2.5D layer, the role-play and
// any later game mode). Pure (no DOM; fetch is injected), seeded; tested by entities.test.mjs and life.test.mjs.
// Adding a kind is a catalog entry, not code: renderers ask here instead of keeping their own kind lists.
//
//   loadCatalog({base, fetch})   activities.json + spawn.json once (lazy: on the first layer or scene that needs life)
//   loadDomain(domain)           the divassets archetype file data/catalog/<domain>.json, on first need (missing = none)
//   useCatalog({activities, spawn, archetypes})   the same, synchronously (node tests, a host that has the docs)
//   ACTS, ACT                    the activities, flattened for core/life (filled in place: imports stay live)
//   query(domain, ctx) → [{id, w}]               archetypes that suit ctx {place, region, month, h, day, mood, landcover, lane}, weighted
//   pick(domain, ctx, r) → id | null             one of them by a stable draw r (0..1): seedOf(place, time slot, …)
//   visualOf(id) → {model, sprite} | null        the archetype's visual (catalog first, then spawn.json's interim stubs)
// Spawn rules: spawn.json rows {domain, id, regions, places, months, hours [from, to), when, w}; an archetype of the
// catalog with no row spawns by its own habitat (regions, near) and time (hours [[start, end, weight]], months).
import { hashStr } from "./util.js";
import { onLane } from "./rules.js";

export const ACTS = [], ACT = {};
// the catalog's regions (vehmix.json's six, VHLSS) → core/life's (north mountains central south highlands mekong coast islands)
const OF_CAT = { red_river: ["north"], north_mountains: ["mountains"], central_coast: ["central", "coast"], highlands: ["highlands"], south_east: ["south"], mekong: ["mekong"] };
// the catalog's habitat.near → core/life's place kinds where such a kind belongs
const NEAR = { market: ["market", "street"], field: ["field", "park"], river: ["river", "lake", "floating"], port: ["harbour", "beach"], highway: ["road", "street"] };
/** Weight 0..1 of hour h in [[start, end, weight]…] windows (end < start wraps midnight); null = any time. */
export function hourWeight(wins, h) {
  if (!wins) return 1;
  let w = 0;
  for (const [a, b, k = 1] of wins) if (a <= b ? h >= a && h < b : h >= a || h < b) w = Math.max(w, k);
  return w;
}
const ARCH = new Map(), ROWS = new Map();
let STUB = {}, FLOOD = null, SLOTS = {}, COUNTRY = null;
/** spawn.json slots: {domain: {slot: {place, prefixes}}} (the role-play world's habitat slots). */
export const slotOf = (domain, slot) => SLOTS[domain]?.[slot] || null;
/** spawn.json country: the country layer's rules (land use → landcover, stands, houses, life, sea; ext/game/countrylife.js). */
export const countryRules = () => COUNTRY;

let ROLES = {};
/** Flatten an activities.json row into the shape core/life reads (levelOf, planPlace, sceneAt). */
const flat = (a) => ({ ...a.rules, id: a.id, vi: a.name.vi, en: a.name.en, at: a.places, who: a.who, participants: a.participants || ROLES[a.who] || null, pose: a.anims?.["3d"],
  props: a.props || [], form: a.group.form, n: a.group.size, g: a.group.max_groups, hours: a.time.hours, wkHours: a.time.weekend_hours, wx: a.weather, provenance: a.provenance });

/** Install catalog documents (any subset). */
export function useCatalog({ activities = null, spawn = null, archetypes = null } = {}) {
  if (activities) {
    ROLES = activities.roles || {};
    ACTS.length = 0;
    for (const k of Object.keys(ACT)) delete ACT[k];
    for (const a of activities.activities || []) { const f = flat(a); ACTS.push(f); ACT[f.id] = f; }
  }
  if (spawn) {
    STUB = spawn.archetypes || {}; FLOOD = spawn.flood || null; SLOTS = spawn.slots || {}; COUNTRY = spawn.country || null;
    for (const r of spawn.rules_spawn || []) ROWS.set(r.id, { w: 1, regions: null, months: null, hours: null, when: null, places: null, ...r, explicit: true });
  }
  if (archetypes) registerArchetypes(archetypes);
}
/** Catalog archetypes (divassets' data/catalog/<domain>.json rows): kept for visualOf, and spawnable by their habitat and
 *  time when spawn.json has no row for them. */
export function registerArchetypes(rows) {
  for (const a of rows || []) {
    ARCH.set(a.id, a);
    if (ROWS.get(a.id)?.explicit) continue;
    const rg = a.habitat?.regions, near = a.habitat?.near || [];
    const regions = rg ? [...new Set(rg.flatMap((r) => OF_CAT[r] || [r]).concat(near.some((n) => n === "coast" || n === "sea") ? ["coast", "islands"] : []))] : null;
    const places = a.habitat?.places ?? (near.length ? [...new Set(near.flatMap((n) => NEAR[n] || [n]))] : null);
    ROWS.set(a.id, { id: a.id, domain: a.domain, w: a.spawn_w ?? a.share ?? 1, regions, places, wx: a.time?.weather ?? null, lc: a.habitat?.landcover ?? null,
      months: a.time?.months ?? null, wins: a.time?.hours ?? null, weekdays: a.time?.weekdays ?? null, when: a.time?.when ?? null,
      stages: a.time?.stages ?? null, elev: a.habitat?.elevation_m ?? null });
  }
}
export const archetype = (id) => ARCH.get(id) || null;
/** Every archetype of a domain the catalog has registered (e.g. the wildlife with habitat.sites). */
export const archetypesOf = (domain) => [...ARCH.values()].filter((a) => a.domain === domain);
let BH = null, BHn = -1;
/** The true height (m, the catalog's visual.scale.true_m[1]) of the building or structure the kit model `model` draws, or
 *  0: not one, or its domain not loaded yet (loadDomain "building" / "structure"). */
export function buildingHeight(model) {
  if (BHn !== ARCH.size) {
    BHn = ARCH.size; BH = new Map();
    for (const a of ARCH.values()) if ((a.domain === "building" || a.domain === "structure") && a.visual?.scale?.true_m?.[1] > 0) for (const n of [a.visual.model].flat()) if (n) BH.set(n, a.visual.scale.true_m[1]);
  }
  return BH.get(model) || 0;
}
/** {model, sprite} of an archetype: the catalog's visual, else spawn.json's interim stub, else null. model: the kit model
 *  that draws it (a rigged figure's far LOD, visual.lod_far, where its source is the figure). */
export function visualOf(id) {
  const v = ARCH.get(id)?.visual, s = STUB[id];
  if (!v && !s) return null;
  const m = v?.lod_far ?? v?.model;
  return { model: (Array.isArray(m) ? m[0] : m) ?? s?.model ?? null, sprite: v?.sprite ?? s?.sprite ?? null };
}

/** Archetypes of a domain that suit ctx {place (kind), region, month, h, day (core/life dayOf), mood (moodOf), prefixes,
 *  landcover, lane (core/rules.js onLane), stage (rice stage), elev (m)}: [{id, w}]. */
export function query(domain, { place = null, region = null, month = 0, h = 12, day = null, mood = null, prefixes = null, landcover = null, lane = null, stage = null, elev = null } = {}) {
  const out = [], flood = FLOOD && region === FLOOD.region && FLOOD.months.includes(month) ? FLOOD[domain] ?? 1 : 1;
  for (const k of ROWS.values()) {
    if (k.domain !== domain || (prefixes && !prefixes.some((p) => k.id === p || k.id.startsWith(`${p}.`))) || (k.regions && region && !k.regions.includes(region)) || (k.explicit && k.places && place && !k.places.includes(place))) continue;
    if (k.months && month && !k.months.includes(month)) continue;
    if (lane && !onLane(ARCH.get(k.id), lane)) continue; // (core/rules.js: no motorbike on an expressway)
    if (landcover && k.lc?.length && !k.lc.includes(landcover)) continue; // (the catalog's habitat.landcover: no pigs in a city centre)
    if (stage && k.stages && !k.stages.includes(stage)) continue; // (a paddy patch of another rice stage, core/clock.js riceStage)
    if (elev != null && k.elev && (elev < k.elev[0] || elev > k.elev[1])) continue; // (habitat.elevation_m: tea and coffee on hills)
    if (k.hours && !(h >= k.hours[0] && h < k.hours[1])) continue;
    if (k.weekdays && day && !k.weekdays.includes(day.wd)) continue;
    let w = k.w * hourWeight(k.wins, h) * (k.places && place && !k.places.includes(place) ? 0.2 : 1); // (a catalog kind's habitat.near: where it is commoner)
    if (k.wx) { // the catalog's weather multipliers; a kind made for rain or cold is rare without it
      w *= mood?.rain > 0 ? k.wx.rain ?? 1 : (k.wx.rain ?? 1) > 1 ? 0.03 : 1;
      if (k.wx.cold) w *= mood?.cold ? k.wx.cold : k.wx.cold > 1 ? 0.1 : 1;
      if (k.wx.heat) w *= mood?.hot ? k.wx.heat : 1;
    }
    if (k.when === "rain") w = mood?.rain > 0 ? 4 * mood.raincoat : 0;
    else if (k.when) w = day?.[k.when] ? w * 2 : 0;
    w *= flood;
    if (w > 0) out.push({ id: k.id, w });
  }
  return out;
}
/** One archetype of query(domain, ctx) by a stable draw r (0..1), or null. */
export function pick(domain, ctx, r) {
  const ks = query(domain, ctx);
  let s = 0;
  for (const k of ks) s += k.w;
  for (const k of ks) { r -= k.w / s; if (r < 0) return k.id; }
  return ks.length ? ks[ks.length - 1].id : null;
}
/** A stable draw 0..1 from any parts (a place id, a time slot, a member index): the same in both views. */
export const seedOf = (...parts) => (hashStr(parts.join(":")) % 1000003) / 1000003;

let loading = null;
const LIFE_DOMAINS = ["person", "prop", "animal", "vessel", "flora"]; // (what the activities' members and props are picked from)
const domains = new Map();
const getJson = (f, u) => f(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
/** activities.json and spawn.json, once (a failed load is tried again on the next call). → true when the activities are in. */
export function loadCatalog({ base = "data/catalog/", fetch: f = globalThis.fetch } = {}) {
  return (loading ||= Promise.all([getJson(f, `${base}activities.json`), getJson(f, `${base}spawn.json`), ...LIFE_DOMAINS.map((d) => loadDomain(d, { base, fetch: f }))]).then(([activities, spawn]) => {
    if (!activities) { loading = null; return false; }
    useCatalog({ activities, spawn });
    return true;
  }));
}
/** The catalog's archetypes of one domain (divassets' file), once; a missing file = none. */
export function loadDomain(domain, { base = "data/catalog/", fetch: f = globalThis.fetch } = {}) {
  if (!domains.has(domain)) domains.set(domain, getJson(f, `${base}${domain}.json`).then((d) => { registerArchetypes(d?.archetypes || []); return !!d; }));
  return domains.get(domain);
}
