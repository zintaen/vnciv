// Regional life on the role-play's country layer (stream divworld): what a z9 tile (country.js decodeTile) grows,
// houses and holds near the player, and the vessels on the sea around it. Everything is the entity catalog's
// (core/entities.js query: region, landcover, month, hour, rice stage, elevation) under spawn.json's `country` rules
// (land use → landcover, stands, houses, life, sea); no kind is named here. Deterministic: the same tile, place and
// time give the same placements (hash seeds, no Math.random). Pure (no DOM, no three.js): stream.js draws the result,
// tools/validate_world.mjs checks it (nothing on a carriageway, in water or in a house; vessels only on water).
//
//   const env = await loadEnv({ base })                     catalog + vehmix, flows, fishing grid, wildlife, ferries
//   const p = planTile(t, env, { ms, near: [mx, my] })   → {items: [{id, model, x, y, z, yaw, s: [sx, sy, sz],
//        cat: land|water|air|road, r, house?, path?}], blocked}  x east / y south metres from the tile's corner
//   const v = planSea(env, mx, my, ms, { waterAt, range })  → [{id, model, mx, my, yaw, light}] (map units)
import { query, archetype, visualOf, countryRules, slotOf, loadCatalog, loadDomain, archetypesOf } from "../../core/entities.js";
import { regionOf, vehRegionAt } from "../../core/life.js";
import { riceStage, vnParts } from "../../core/clock.js";
import { segDist } from "../../core/space.js";
import { M_PER_UNIT as M, tileHeight } from "./country.js";
import { bankAt } from "./shore.js";

export const RES = 8; // m: the blocked grid's cell
export const BIT = { road: 1, water: 2, house: 4 };
export const LIFE_R = 3000; // m around `near`: kit stands, regional houses and life (beyond: the plain layer; within the street tiles, detail/draw.js RANGE 1.2 km, theirs)
const FIELDS = new Set([2, 3]); // the country's paddies and crops
export const BUDGET = 18000; // (real3: denser forests and villages; the kit levels and impostors keep the far ones cheap) // kit instances a tile may add (stands; houses and life on top)
const WATER_CLS = new Set([0, 1]);
const PLACED = new Set(["flora", "building", "structure"]); // domains whose kinds without a landcover are placed by hand only

/** A stable draw 0..1 (32-bit integer hash; country.js's). */
export const hash = (a, b, c, d) => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f) ^ d;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
};

let envP = null;
/** The catalog (every domain the rules name) and the data the rules read, once. */
export function loadEnv({ base = "data/", fetch: f = globalThis.fetch, kit = null } = {}) {
  const get = (u) => f(`${base}${u}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return (envP ||= Promise.all([loadCatalog({ base: `${base}catalog/`, fetch: f }), ...["building", "structure", "vehicle", "animal", "flora", "person", "prop", "vessel"].map((d) => loadDomain(d, { base: `${base}catalog/`, fetch: f })),
    get("vehmix.json"), get("flows.json"), get("livelihood_fishing.json"), get("wildlife.json"), get("living.json"), get("game/travel.json"), kit]).then((a) => {
    const [vehmix, flows, fishing, wildlife, living, travel, kitDoc] = a.slice(9);
    return makeEnv({ rules: countryRules(), vehmix, flows, fishing, wildlife, living, travel, kit: kitDoc });
  }).catch((e) => { envP = null; throw e; }));
}
/** The env from documents already in hand (tests, the validator). */
export function makeEnv({ rules, vehmix, flows = null, fishing = null, wildlife = null, living = null, travel = null, kit = null }) {
  const ferries = (travel?.legs || []).filter((l) => l.mode === "ferry" && l.path?.length >= 4).map((l) => lane(l.path));
  const coastal = flows?.coastal?.pts ? lane(flows.coastal.pts.flat ? flows.coastal.pts.flat() : flows.coastal.pts) : null;
  // real3: each harbour's fleet from the GFW grid (spawn.json sea.harbour.fleet: the fishing hours of the cells within
  // radius_km, a boat per hours_per_boat, shared among the harbours that are nearest to each cell); none: boats' range
  const FL = rules?.sea?.harbour?.fleet, hs = flows?.fishing || [];
  const fleet = new Float64Array(hs.length);
  if (FL && fishing?.cells) for (const c of fishing.cells) {
    let b = -1, bd = ((FL.radius_km * 1000) / M) ** 2;
    hs.forEach((h, i) => { const d = (h.x - c[0]) ** 2 + (h.y - c[1]) ** 2; if (d < bd) { bd = d; b = i; } });
    if (b >= 0) fleet[b] += c[2] / FL.hours_per_boat;
  }
  const harbours = hs.map((h, i) => ({ ...h, fleet: FL && fishing?.cells ? Math.min(FL.max, Math.round(fleet[i])) : null, lanes: (h.paths || []).map((p) => lane(p.flat())) }));
  const sites = (wildlife?.sites || []).map((s) => ({ ...s, kinds: archetypesOf("animal").filter((a) => a.habitat?.sites?.includes(s.id)).map((a) => a.id) }));
  return { rules, vehmix, flows, fishing, living, ferries, coastal, harbours, sites, kit: kit?.assets || {}, memo: new Map() };
}
/** A polyline (flat map units) with its cumulative lengths. */
function lane(flat) {
  const n = flat.length / 2, cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(flat[2 * i] - flat[2 * i - 2], flat[2 * i + 1] - flat[2 * i - 1]);
  return { p: flat, cum, len: cum[n - 1] };
}
/** Point and heading at distance d (map units) along a lane. */
export function along(L, d) {
  d = Math.max(0, Math.min(L.len, d));
  let i = 1;
  while (i < L.cum.length - 1 && L.cum[i] < d) i++;
  const a = L.cum[i - 1], f = L.cum[i] > a ? (d - a) / (L.cum[i] - a) : 0, p = L.p;
  const ax = p[2 * i - 2], ay = p[2 * i - 1], bx = p[2 * i], by = p[2 * i + 1];
  return [ax + (bx - ax) * f, ay + (by - ay) * f, Math.atan2(bx - ax, by - ay)];
}

/** The kinds of a rule for a context, memoised: [{id, w}]. */
function kinds(env, domain, prefixes, ctx) {
  const key = `${domain}|${prefixes}|${ctx.region}|${ctx.landcover}|${ctx.stage}|${ctx.elev == null ? "" : Math.round(ctx.elev / 50)}|${ctx.month}|${Math.floor(ctx.h)}`;
  let v = env.memo.get(key);
  if (!v) {
    v = query(domain, { region: ctx.region, month: ctx.month, h: ctx.h, landcover: ctx.landcover, stage: ctx.stage, elev: ctx.elev, prefixes: prefixes || null })
      .filter((k) => visualOf(k.id)?.model && (domain !== "vehicle" || archetype(k.id)?.motion?.mover === "driver")
        && !(PLACED.has(domain) && ctx.landcover && !archetype(k.id)?.habitat?.landcover?.length)); // (no landcover: set by hand, e.g. a landmark banyan)
    if (env.memo.size > 600) env.memo.clear(); // (a few hundred contexts near the player)
    env.memo.set(key, v);
  }
  return v;
}
const choose = (list, r) => { let s = 0; for (const k of list) s += k.w; for (const k of list) { r -= k.w / s; if (r < 0) return k.id; } return list.length ? list[list.length - 1].id : null; };
/** Footprint {w, l, h} (m) of a kit model (kit.json size), 2 m when unknown. */
const sizeOf = (env, model) => { const s = env.kit[model]?.size; return s ? { w: s[0], l: s[2], h: s[1] } : { w: 2, l: 2, h: 2 }; };

/** The instance paints [hexA, hexB] of an archetype (visual.paints: one pair by the draw r, or the bloom pair in
 *  time.bloom_months and the other outside them), null = the model's own colours. */
export function paintOf(id, r, month) {
  const a = archetype(id), P = a?.visual?.paints, b = a?.time?.bloom_months;
  if (!P?.length) return null;
  const p = b ? P[b.includes(month) ? 0 : Math.min(1, P.length - 1)] : P[Math.floor(r * P.length) % P.length];
  return Array.isArray(p) ? p : [p, p];
}

/** The regional house archetype for a building at map point (mx, my), elevation elev m, landcover lc (village, town,
 *  highland), by a stable draw r (the country layer's houses rule: the same choice on both layers). → id or null. */
export function houseAt(env, mx, my, elev, r, lc = null) {
  const R = env.rules, HR = R?.houses;
  if (!HR) return null;
  const vr = vehRegionAt(env.vehmix, mx, my), region = vr === "north_mountains" && elev >= (R.mountains_m ?? 300) ? "mountains" : regionOf({ vr, elev });
  lc ??= elev >= HR.highland_m ? "highland" : HR.landcover;
  const ctx = { region, landcover: lc, elev, month: 1, h: 12, stage: null };
  return choose(kinds(env, HR.domain, HR.prefixes, ctx), r) || choose(kinds(env, HR.domain, HR.prefixes, { ...ctx, landcover: HR.landcover }), r);
}

/** A regional tree for a settled place (the street tiles' land-use and street trees, detail/): the catalog's flora.tree
 *  kinds of the map point's region for landcover `lc` (default village), by a stable draw r. → archetype id or null. */
export function treeAt(env, mx, my, r, { lc = "village", ms = Date.now() } = {}) {
  const R = env.rules, vr = vehRegionAt(env.vehmix, mx, my), p = vnParts(ms);
  const region = vr === "north_mountains" ? "mountains" : regionOf({ vr });
  return choose(kinds(env, "flora", R?.yard?.prefixes?.slice(0, 1) || ["flora.tree"], { region, landcover: lc, month: p.m, h: 12, stage: null, elev: null }), r);
}

/** A street tile's life slot (detail/tiles.js LIFE: a clear circle of radius r m at map point mx, my on a cell of
 *  land-use class cls, the cell's slot k): the country layer's stand (or, every fourth slot, its life rule) for that class,
 *  picked by the catalog for the region, month, rice stage and elevation; lived: people live there. → {id, model, s (scale, fit to r)} or null. */
export function slotAt(env, mx, my, cls, k, r, { ms = Date.now(), elev = 0, lived = false } = {}) {
  const R = env.rules;
  if (!R) return null;
  const vr = vehRegionAt(env.vehmix, mx, my), north = vr === "red_river" || vr === "north_mountains", clk = clockOf(env, ms, north);
  const region = vr === "north_mountains" && elev >= (R.mountains_m ?? 300) ? "mountains" : regionOf({ vr, elev });
  const lcs = (R.landcover[cls] || []).filter(([, , e]) => !e || (elev >= e[0] && elev < e[1])), seed = hash(Math.round(mx * 50), Math.round(my * 50), k, 97);
  const lc = choose(lcs.map(([id, w]) => ({ id, w })), seed);
  const life = k % 4 === 3 ? R.life.filter((L) => L.classes?.includes(cls) && !(cls === 4 && L.domain === "person")) : [], rules = life.length ? life : R.stands.filter((s) => s.classes.includes(cls) && (!s.regions || s.regions.includes(vr)) && !(lived && s.wild?.includes(vr)));
  const key = (rule) => -Math.log(hash(k, rules.indexOf(rule), Math.round(mx * 10), 98) + 1e-9) / Math.min(rule.share ?? 1, 1.5); // (a draw weighted by the rule's share)
  for (const rule of rules.slice().sort((a, b) => key(a) - key(b))) {
    const id = choose(kinds(env, rule.domain, rule.prefixes, { region, landcover: rule.landcover || lc, elev, month: clk.month, h: clk.h, stage: clk.stage }), seed);
    if (!id) continue;
    if (rule.layout === "ground") return null; // (the terrain paints it: ground.js)
    const model = visualOf(id).model, sz = sizeOf(env, model), d = Math.hypot(sz.w, sz.l) / 2;
    return { id, model, s: Math.min(rule.plot_m ? rule.plot_m / Math.max(sz.w, sz.l) : 1.2, r / d) };
  }
  return null;
}

/** The blocked grid of a tile (RES m cells): carriageways and track beds (BIT.road), water (land-use water cells,
 *  rivers, canals: BIT.water), houses (BIT.house, stamped by planTile). Conservative: a cell is marked when any of it
 *  may touch the thing, so an item whose box of cells is clear touches none. */
export function blockGrid(t) {
  const S = t.side * M, N = Math.ceil(S / RES), g = new Uint8Array(N * N), q = (t.side / 65535) * M, G = t.G, cm = S / G;
  const stamp = (bit, ax, ay, bx, by, r) => {
    const e = r + RES * 0.7072, i0 = Math.max(0, Math.floor((Math.min(ax, bx) - e) / RES)), i1 = Math.min(N - 1, Math.floor((Math.max(ax, bx) + e) / RES));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - e) / RES)), j1 = Math.min(N - 1, Math.floor((Math.max(ay, by) + e) / RES));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (segDist((i + 0.5) * RES, (j + 0.5) * RES, ax, ay, bx, by) <= e) g[j * N + i] |= bit;
  };
  for (const l of t.lines) {
    if (l.flags & 2) continue; // (tunnels)
    const hw = l.kind === 1 ? ([14, 10, 8][l.attr] || 8) / 2 : l.kind === 2 ? 2.25 : l.kind === 3 ? (l.attr || 20) / 2 : l.kind === 4 ? 3 : 0;
    if (!hw) continue;
    const bit = l.kind <= 2 ? BIT.road : BIT.water, a = l.xy;
    for (let i = 0; i + 3 < a.length; i += 2) stamp(bit, a[i] * q, a[i + 1] * q, a[i + 2] * q, a[i + 3] * q, hw + 0.5);
  }
  for (let cj = 0; cj < G; cj++) for (let ci = 0; ci < G; ci++) {
    if (!WATER_CLS.has(t.cls[cj * G + ci])) continue;
    const i0 = Math.floor((ci * cm) / RES), i1 = Math.min(N - 1, Math.floor(((ci + 1) * cm) / RES)), j0 = Math.floor((cj * cm) / RES), j1 = Math.min(N - 1, Math.floor(((cj + 1) * cm) / RES));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) g[j * N + i] |= BIT.water;
  }
  if (t.shore) { const { d } = t.shore, W = Math.sqrt(d.length), w = S / (W - 2); for (let j = 1; j < W - 1; j++) for (let i = 1; i < W - 1; i++) if (d[j * W + i] < 128) for (let v = Math.floor(((j - 1) * w) / RES); v < (j * w) / RES && v < N; v++) for (let u = Math.floor(((i - 1) * w) / RES); u < (i * w) / RES && u < N; u++) g[v * N + u] |= BIT.water; } // (the sea by its line: a coast's cell of 100 m is half in it, and salt fields and fish traps lay on the open water)
  if (t.bank) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (bankAt(t.bank, (i + 0.5) / N, (j + 0.5) / N) < 0) g[j * N + i] |= BIT.water; // (a lake too, by its line)
  return { g, N, stamp, S };
}
export const EDGE = 12; // m: nothing reaches this near the tile's edge (a neighbour tile's road may run just over it)
/** Bits under a circle (x, y, r metres from the tile corner); within EDGE of the tile's edge = BIT.road (never placed). */
export function under(B, x, y, r) {
  if (x - r < EDGE || y - r < EDGE || x + r > B.S - EDGE || y + r > B.S - EDGE) return BIT.road;
  const i0 = Math.floor((x - r) / RES), i1 = Math.floor((x + r) / RES), j0 = Math.floor((y - r) / RES), j1 = Math.floor((y + r) / RES);
  let b = 0;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) b |= B.g[j * B.N + i];
  return b;
}
const markCircle = (B, x, y, r, bit) => {
  const i0 = Math.max(0, Math.floor((x - r) / RES)), i1 = Math.min(B.N - 1, Math.floor((x + r) / RES)), j0 = Math.max(0, Math.floor((y - r) / RES)), j1 = Math.min(B.N - 1, Math.floor((y + r) / RES));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) B.g[j * B.N + i] |= bit;
};

/** Height (m) of a tile at tile-local metres: on the drawn terrain's own triangles (country.js buildTile: each 100 m
 *  cell split along its north-east / south-west diagonal), so a thing set at it touches the ground the player sees. */
export const heightIn = (t, x, y) => tileHeight(t, t.x * t.side + x / M, t.y * t.side + y / M);
/** The side (m) of the cells heightIn reads. */
export const cellIn = (t) => (t.side * M) / (t.hf ? t.F : t.G);
/** Stands of many stems, beds of a crop, beasts on their feet: they lie along the slope (level on it a stand hung metres in the air on its low side; a buffalo as low as its lowest foot stood up to 1 m in the ground). */
export const leans = (id) => /^flora\.(forest|crop)\.|^flora\.tree\.(bamboo_grove|mangrove_clump)|^animal\.land\.|^person\./.test(id);
/** Where a foot of radius 1 asks a ground that is no grid (a street tile's): its rim and half way in. */
const RINGS = [1, 0.5].flatMap((k) => Array.from({ length: 8 }, (_, a) => [k * Math.cos(a * Math.PI / 4), k * Math.sin(a * Math.PI / 4)]));
/** How far a thing's foot reaches, of its footprint's radius (half the diagonal of its model's box, crown and all): its trunks as the models have them (measured 29 Dec 2026). By the crown's width a tree stood up to 4 m deep in a slope. */
const FEET = [[/^flora\.forest\.|bamboo_grove/, 0.7], [/cay_da$|banyan/, 0.5], [/cay_quat|cay_dao/, 0.4], [/tree_evergreen_tall|tree_gao|tree_dau|bamboo_clump/, 0.2], [/mangrove_clump/, 0.9], [/^flora\.tree\./, 0.1]];
export const footOf = (id) => FEET.find(([q]) => q.test(id))?.[1] ?? 0.9;
/**
 * How a thing (catalog id, footprint radius r) stands at (x, y) on the ground h: [its height, its rise per metre along x and y]: a stand
 * along the slope, all else level; as low as the lowest ground round its foot asks (sunk a little on the high side, never floating on the
 * low side; core/rules.js groundContact).
 */
export function seat(h, id, x, y, r, c = 0) {
  const q = Math.max(1, r / 2), R = r * footOf(id);
  const gx = leans(id) ? (h(x + q, y) - h(x - q, y)) / (2 * q) : 0, gy = leans(id) ? (h(x, y + q) - h(x, y - q)) / (2 * q) : 0; let z = h(x, y);
  const look = (u, v) => { z = Math.min(z, h(x + u, y + v) - gx * u - gy * v); };
  if (!c) for (const [a, b] of RINGS) look(a * R, b * R); else { // (ground of flat triangles, cells of c m split from corner to corner: exactly its lowest place in the circle. That is a corner of them, where one of their edges meets the rim, or the rim's lowest point in one of them. Asked at 8 points of the rim, a fold between two of them left a stand up to 0.9 m in the air)
    const i0 = Math.floor((x - R) / c), i1 = Math.floor((x + R) / c), j0 = Math.floor((y - R) / c), j1 = Math.floor((y + R) / c), k0 = Math.floor((x + y - R * Math.SQRT2) / c), k1 = Math.floor((x + y + R * Math.SQRT2) / c);
    const cut = (nx, ny, d) => { const s = Math.sqrt(Math.max(0, R * R - d * d)); look(nx * d - ny * s, ny * d + nx * s); look(nx * d + ny * s, ny * d - nx * s); }; // (the line nx u + ny v = d)
    for (let i = i0 + 1; i <= i1; i++) { cut(1, 0, i * c - x); for (let j = j0 + 1; j <= j1; j++) if (Math.hypot(i * c - x, j * c - y) <= R) look(i * c - x, j * c - y); }
    for (let j = j0 + 1; j <= j1; j++) cut(0, 1, j * c - y); for (let k = k0 + 1; k <= k1; k++) cut(Math.SQRT1_2, Math.SQRT1_2, (k * c - x - y) * Math.SQRT1_2);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const f of [0.25, 0.75]) { const X = (i + f) * c, Y = (j + f) * c, e = c / 8, a = (h(X + e, Y) - h(X, Y)) / e - gx, b = (h(X, Y + e) - h(X, Y)) / e - gy, l = Math.hypot(a, b); if (l * R > 0.02) look((-a / l) * R, (-b / l) * R); }
  }
  return [id === "flora.tree.mangrove_clump" ? z - 0.04 * r : z, gx, gy]; // (the mangrove's model stands on a plate of mud 3 % of its radius high: under the ground with it)
}
const SINK = 1, HEAVY = /^animal\.land\.(buffalo|cow|horse|pig|elephant|gaur|saola)/;
/** How deep (m) the ground lies over a stand's foot at most, at its middle and half way out. */
const sunk = (t, x, y, r, z, [gx, gy]) => Math.max(heightIn(t, x, y) - z, ...RINGS.slice(8).map(([a, b]) => heightIn(t, x + a * r, y + b * r) - z - gx * a * r - gy * b * r));
/** An instance's matrix (three's elements) sheared along a slope, what is upright stays so: a rise per metre along its world x and z. */
export function shear(e, sx, sz) { for (const c of [0, 4, 8]) e[c + 1] += sx * e[c] + sz * e[c + 2]; }
const clsIn = (t, x, y) => { const cm = (t.side * M) / t.G; return t.cls[Math.min(t.G - 1, Math.max(0, Math.floor(y / cm))) * t.G + Math.min(t.G - 1, Math.max(0, Math.floor(x / cm)))]; };

/** The clock context of a time: {month, h, stage (by the crop calendar of the tile's latitude half)}. */
function clockOf(env, ms, north) {
  const p = vnParts(ms), cal = env.living?.crop_calendar?.regions?.[north ? "north" : "south"];
  return { month: p.m, h: p.h, stage: cal ? riceStage(cal.seasons, p.m) : null };
}

/**
 * Plan a z9 tile's regional life. opts: ms (the scene's clock), near ([mx, my] the player: kit detail within
 * LIFE_R of it). → {items, blocked (the grid, for tests), region}. Item cats: land (on free land), water (vessels:
 * on water only), air (water birds and flocks: anywhere off roads and houses), road (vehicles: on a carriageway).
 */
export function planTile(...a) { const it = planSteps(...a); for (;;) { const r = it.next(); if (r.done) return r.value; } }
/** planTile in parts: it stops now and then, so that a square's landing holds no frame up (35 ms in one piece). */
export function* planSteps(t, env, { ms = Date.now(), near = null, radius = null } = {}) {
  const R = env.rules, s = t.side, x0 = t.x * s, y0 = t.y * s, S = s * M, G = t.G, cm = S / G, items = [];
  if (!R) return { items, region: null };
  const B = blockGrid(t), lifeR = radius ?? LIFE_R; // (radius: the whole tile for the atlas, people/life2d.js)
  const nx = near ? (near[0] - x0) * M : S / 2, ny = near ? (near[1] - y0) * M : S / 2;
  const inLife = (x, y) => Math.hypot(x - nx, y - ny) < lifeR;
  if (nx < -lifeR || ny < -lifeR || nx > S + lifeR || ny > S + lifeR) return { items, region: null, blocked: B };
  const vr = vehRegionAt(env.vehmix, x0 + s / 2, y0 + s / 2), north = vr === "red_river" || vr === "north_mountains";
  const clk = clockOf(env, ms, north), tz = t.x * 4099 + t.y;
  const regionAt = (elev) => (vr === "north_mountains" && elev >= (R.mountains_m ?? 300) ? "mountains" : regionOf({ vr, elev })); // (the uplands' valleys too: nhà sàn)
  const ctxAt = (x, y, landcover, extra = {}) => { const elev = heightIn(t, x, y); return { region: regionAt(elev), landcover, elev, month: clk.month, h: clk.h, stage: clk.stage, ...extra }; };
  const put = (id, x, y, { yaw = 0, s3 = null, cat = "land", z = null, r = null, ...more } = {}) => {
    const model = visualOf(id)?.model;
    if (!model) return false;
    const sz = sizeOf(env, model), sc = s3 || [1, 1, 1], rad = r ?? Math.hypot(sz.w * sc[0], sz.l * sc[2]) / 2;
    const bad = under(B, x, y, rad);
    if (cat === "water" ? (bad & BIT.road) || (bad & BIT.house) || !(under(B, x, y, 0.1) & BIT.water) || !allWater(B, x, y, rad) : cat === "air" ? bad & (BIT.road | BIT.house) : cat === "road" ? bad & (BIT.house | BIT.water) : bad) return false;
    const [z1, ...lean] = z == null && /^(flora|structure|building|animal\.land|person)\./.test(id) ? seat((u, v) => heightIn(t, u, v), id, x, y, rad, cellIn(t)) : [z ?? heightIn(t, x, y), 0, 0];
    // (a stand is one stiff group: over a fold its middle sank up to 10.8 m; there the wood is the slopes' own canopy, systems/tile-hills.js. And no herd of heavy beasts on ground over 25 degrees)
    if (z == null && (/^flora\.(forest|crop)\./.test(id) ? sunk(t, x, y, rad, z1, lean) > SINK : HEAVY.test(id) && Math.hypot(...lean) > 0.466)) return false;
    items.push({ id, model, x, y, z: z ?? Math.max(z1, cat === "water" ? 0 : -Infinity), yaw, s: sc, cat, r: rad, ...(leans(id) && { lean }), ...more });
    return true;
  };

  // houses: a regional archetype each (region, town or village, elevation), stamped into the grid first
  const HR = R.houses, hs = t.houses, q = (s / 65535) * M;
  if (hs?.x?.length) for (let k = 0; k < hs.x.length; k++) markCircle(B, hs.x[k] * q, hs.y[k] * q, hs.size[k] * Math.SQRT1_2, BIT.house); // (every footprint first)
  // real3: a village's centre house (spawn.json houses.centre, e.g. the Tây Nguyên nhà rông): in each cell_m square of
  // the tile with at least min_houses houses in its regions, the biggest house nearest their middle is that archetype;
  // it is never a random pick
  const HC = HR?.centre, centre = new Map(); // house index → id
  if (HC && hs?.x?.length) {
    const cells = new Map();
    for (let k = 0; k < hs.x.length; k++) { const c = `${Math.floor((hs.x[k] * q) / HC.cell_m)},${Math.floor((hs.y[k] * q) / HC.cell_m)}`; (cells.get(c) || cells.set(c, []).get(c)).push(k); }
    for (const ks of cells.values()) {
      if (ks.length < HC.min_houses) continue;
      let mx = 0, my = 0; for (const k of ks) { mx += hs.x[k] * q; my += hs.y[k] * q; } mx /= ks.length; my /= ks.length;
      if (!HC.regions.includes(regionAt(heightIn(t, mx, my)))) continue;
      let best = -1, bs = -Infinity;
      for (const k of ks) { const sc = hs.size[k] * 4 - Math.hypot(hs.x[k] * q - mx, hs.y[k] * q - my); if (sc > bs) { bs = sc; best = k; } }
      centre.set(best, HC.id);
    }
  }
  const notCentre = (list) => (HC ? list.filter((k) => k.id !== HC.id) : list);
  if (HR && hs?.x?.length) for (let k = 0; k < hs.x.length; k++) {
    if (!(k & 63)) yield;
    const x = hs.x[k] * q, y = hs.y[k] * q, foot = hs.size[k] * Math.SQRT1_2;
    if (!inLife(x, y)) continue;
    const c = clsIn(t, x, y); if (c === 0) continue; // (on the sea: its plain block on a deck, tile-houses.js)
    const lc = HR.town_classes.includes(c) ? "town" : heightIn(t, x, y) >= HR.highland_m ? "highland" : HR.landcover;
    let id = centre.get(k) || choose(notCentre(kinds(env, HR.domain, HR.prefixes, ctxAt(x, y, lc))), hash(tz, k, 7, 1));
    if (!id && lc !== HR.landcover) id = choose(notCentre(kinds(env, HR.domain, HR.prefixes, ctxAt(x, y, HR.landcover))), hash(tz, k, 7, 2));
    if (!id) continue;
    // the model inside its own footprint's circle (scaled down to it, up to 1.15), so it reaches no further than the
    // mapped building did; too small a footprint for the model keeps the plain box
    const model = visualOf(id).model, sz = sizeOf(env, model), d = Math.hypot(sz.w, sz.l) / 2, sc = Math.min(1.15, foot / d);
    if (sc < 0.55 || under(B, x, y, d * sc) & (BIT.road | BIT.water)) continue; // (a house mapped over water or by a road: its box, as mapped)
    items.push({ id, model, x, y, z: seat((u, v) => heightIn(t, u, v), id, x, y, d * sc, cellIn(t))[0], yaw: -(hs.angle[k] * Math.PI) / 256, s: [sc, sc, sc], cat: "land", r: d * sc, house: k, foot });
  }

  // real3: village hedges (spawn.json hedge: lũy tre làng): along each side a cell of min_houses+ houses shares with a
  // field cell, a line of bamboo clumps and village trees just inside the village, so the fields' horizon is a
  // continuous tree line; gaps where a house, road or water is
  const HG = R.hedge;
  if (HG && hs?.x?.length) {
    const nh = new Uint16Array(G * G);
    for (let k = 0; k < hs.x.length; k++) nh[Math.min(G - 1, Math.floor((hs.y[k] * q) / cm)) * G + Math.min(G - 1, Math.floor((hs.x[k] * q) / cm))]++;
    let n = 0;
    const cap = HG.cap[0];
    for (let c = 0; c < G * G && n < cap; c++) {
      if (nh[c] < HG.min_houses) continue;
      const i = c % G, j = (c - i) / G;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const i2 = i + di, j2 = j + dj;
        if (i2 < 0 || j2 < 0 || i2 >= G || j2 >= G || !HG.edge_classes.includes(t.cls[j2 * G + i2]) || nh[j2 * G + i2] >= HG.min_houses) continue;
        const ex = (i + 0.5 + di * 0.5) * cm - di * HG.inset_m, ey = (j + 0.5 + dj * 0.5) * cm - dj * HG.inset_m, yaw = di ? 0 : Math.PI / 2;
        for (let u = -cm / 2 + HG.step_m / 2; u < cm / 2; u += HG.step_m) {
          const x = ex + (di ? 0 : u) + (hash(tz, c, u, 40) - 0.5) * 3, y = ey + (di ? u : 0) + (hash(tz, c, u, 41) - 0.5) * 3;
          if (!inLife(x, y)) continue;
          const id = choose(kinds(env, "flora", HG.prefixes, ctxAt(x, y, "village")), hash(tz, c, u, 42));
          if (id && put(id, x, y, { yaw: yaw + hash(tz, c, u, 43) * 0.6, s3: [HG.scale, HG.scale, HG.scale] })) n++;
        }
      }
    }
  }

  // stands: one per 100 m cell near the player, by the cell's land use (landcover, a stand rule, its layout)
  const budget = BUDGET, cells = [];
  const stands = R.stands.filter((r) => !r.regions || r.regions.includes(vr)); // (real3: a stand may keep to its regions, vehmix's)
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) if (inLife((i + 0.5) * cm, (j + 0.5) * cm) && stands.some((r) => r.classes.includes(t.cls[j * G + i]))) cells.push(j * G + i);
  const perCell = cells.length ? budget / cells.length : 0;
  let nth = 0;
  for (const c of cells) {
    if (!(nth++ & 7)) yield;
    const i = c % G, j = (c - i) / G, cls = t.cls[c], cx = (i + 0.5) * cm, cy = (j + 0.5) * cm, elev = heightIn(t, cx, cy);
    if ((cls === 4 || cls === 5) && Math.hypot(heightIn(t, cx + 40, cy) - heightIn(t, cx - 40, cy), heightIn(t, cx, cy + 40) - heightIn(t, cx, cy - 40)) > 24) continue; // (a wooded slope: its closed canopy is systems/tile-hills.js')
    const lcs = (R.landcover[cls] || []).filter(([, , e]) => !e || (elev >= e[0] && elev < e[1]));
    const lcPick = choose(lcs.map(([id, w]) => ({ id, w })), hash(tz, c, 1, 3));
    // the cell's stand: an occasional one (share < 1) by its draw, else the first main one (share ≥ 1 first) with kinds here
    const rules = stands.filter((r) => r.classes.includes(cls)), occ = rules.filter((r) => r.share != null && r.share < 1 && hash(tz, c, rules.indexOf(r), 4) < r.share);
    const order = [...occ, ...rules.filter((r) => r.share == null || r.share >= 1).sort((a, b) => (b.share ?? 1) - (a.share ?? 1))];
    let rule = null, list = [];
    for (const r of order) { list = kinds(env, r.domain, r.prefixes, ctxAt(cx, cy, r.landcover || lcPick)); if (list.length) { rule = r; break; } }
    if (rule?.layout === "ground") continue; // (painted on the terrain: ground.js)
    const id = rule && choose(list, hash(tz, c, 2, 5));
    if (!id) continue;
    const model = visualOf(id).model, sz = sizeOf(env, model), cap = Math.max(1, Math.min(rule.cap, Math.round(perCell * (rule.share > 1 ? rule.share : 1))));
    const yaw = hash(tz, c, 3, 6) * Math.PI * 2;
    if (rule.layout === "scatter") {
      const n = Math.max(1, Math.round(cap * (rule.cover ?? 1)));
      for (let k = 0; k < n; k++) {
        const x = (i + hash(i, j, k, tz ^ 2)) * cm, y = (j + hash(i, j, k, tz ^ 3)) * cm, f = 0.8 + 0.45 * hash(k, i, j, tz), kid = k % 3 === 2 ? choose(list, hash(tz, c, k, 9)) : id;
        put(kid, x, y, { yaw: hash(k, j, i, tz) * 6.283, s3: [f, f, f] });
      }
      continue;
    }
    // grid / rows: plots of plot_m (the model scaled to it, its height to ymax) in a block of block_m about the cell centre
    const fit = rule.plot_m ? rule.plot_m / Math.max(sz.w, sz.l) : 1, sy = rule.plot_m ? Math.min(fit, rule.ymax ?? fit) : 1;
    const pw = (rule.plot_m || Math.max(sz.w, sz.l)) + (rule.gap_m || 0), per = Math.max(1, Math.floor((rule.block_m || 80) / pw));
    const ca = Math.cos(yaw), sa = Math.sin(yaw), half = ((per - 1) * pw) / 2, step = Math.max(1, Math.floor((per * per) / cap));
    for (let k = 0, m = 0; k < per * per && m < cap; k += step) {
      const u = (k % per) * pw - half, v = Math.floor(k / per) * pw - half, x = cx + u * ca - v * sa, y = cy + u * sa + v * ca;
      if (clsIn(t, x, y) !== cls) continue; // (a block keeps to its own land use)
      if (put(id, x, y, { yaw: rule.layout === "rows" ? yaw : yaw + (k % 2) * Math.PI, s3: [fit, sy, fit] })) m++;
    }
  }

  // yards: a tree or banana by some houses; animals by some
  const houseList = items.filter((it) => it.house != null);
  const yardAt = (h, k, extra) => { const a = hash(tz, h.house, k, 11) * 6.283, d = Math.max(h.r, h.foot) + RES + 2 + 5 * hash(tz, h.house, k, 12); /* (past the footprint's stamped cells) */ return [h.x + Math.cos(a) * d, h.y + Math.sin(a) * d, a, extra]; };
  if (R.yard) for (const h of houseList) if (hash(tz, h.house, 1, 13) < R.yard.per_house) {
    const [x, y] = yardAt(h, 1), id = choose(kinds(env, R.yard.domain, R.yard.prefixes, ctxAt(x, y, R.yard.landcover)), hash(tz, h.house, 2, 14));
    if (id) put(id, x, y, { yaw: hash(tz, h.house, 3, 15) * 6.283 });
  }

  // life: herds and herders, farmers by the rice stage, birds, ducks on the canals, yard animals, stalls, traffic, wildlife
  // (nobody works in the woods but beside a field or a house: a hill town had most of its farmers in the forest. The atlas asks for a whole tile and moves them itself, people/life2d.js)
  const homes = new Set(); for (const h of houseList) homes.add(Math.floor(h.y / cm) * G + Math.floor(h.x / cm));
  const edge = (i, j) => { for (let q = 0; q < 9; q++) { const u = i + (q % 3) - 1, v = j + Math.floor(q / 3) - 1; if (u >= 0 && v >= 0 && u < G && v < G && (FIELDS.has(t.cls[v * G + u]) || homes.has(v * G + u))) return true; } return false; };
  for (const L of R.life) {
    yield;
    const lr = R.life.indexOf(L) + 20;
    if (L.classes && L.per_km2) for (const c of cells) {
      if (!L.classes.includes(t.cls[c])) continue;
      const i = c % G, j = (c - i) / G; if (!radius && L.domain === "person" && t.cls[c] === 4 && !edge(i, j)) continue;
      const mult = L.stage ? L.stage[clk.stage] ?? 1 : 1;
      if (hash(tz, c, lr, 16) >= L.per_km2 * mult * (cm / 1000) ** 2) continue;
      const cx = (i + 0.3 + 0.4 * hash(tz, c, lr, 17)) * cm, cy = (j + 0.3 + 0.4 * hash(tz, c, lr, 18)) * cm, ctx = ctxAt(cx, cy, L.landcover);
      const list = kinds(env, L.domain, L.prefixes, ctx), n = 1 + Math.floor(hash(tz, c, lr, 19) * (L.group_max || 1));
      const air = L.domain === "animal" && L.prefixes?.some((p) => p.startsWith("animal.air"));
      for (let k = 0; k < n; k++) {
        const id = choose(list, hash(tz, c, lr + k, 20));
        if (!id) break;
        const a = hash(c, k, lr, 21) * 6.283, d = (L.wander_m || 3) * (1 + k), fly = air && L.fly_m && hash(c, k, lr, 22) < 0.4;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        put(id, x, y, { yaw: hash(k, c, lr, 23) * 6.283, cat: air ? "air" : "land", z: fly ? heightIn(t, x, y) + L.fly_m[0] + (L.fly_m[1] - L.fly_m[0]) * hash(k, c, lr, 24) : null, fly });
      }
      if (L.with && hash(tz, c, lr, 25) < L.with.p) {
        const id = choose(kinds(env, L.with.domain, L.with.prefixes, ctx), hash(tz, c, lr, 26));
        if (id) put(id, cx + 5, cy + 3, { yaw: hash(tz, c, lr, 27) * 6.283 });
      }
    }
    if (L.near === "house" && L.per_house) for (const h of houseList) {
      if (!inLife(h.x, h.y) || hash(tz, h.house, lr, 28) >= L.per_house) continue;
      const [x, y] = yardAt(h, lr), id = choose(kinds(env, L.domain, L.prefixes, ctxAt(x, y, L.landcover)), hash(tz, h.house, lr, 29));
      if (id) put(id, x, y, { yaw: hash(h.house, lr, tz, 30) * 6.283 });
    }
    if (L.near === "canal" || L.near === "road") {
      const kind = L.near === "canal" ? 4 : 1;
      for (let li = 0; li < t.lines.length; li++) {
        const l = t.lines[li];
        if (l.kind !== kind || l.flags & 2) continue;
        const a = l.xy, hw = kind === 1 ? ([14, 10, 8][l.attr] || 8) / 2 : 3, per = Array.isArray(L.per_km) ? L.per_km[l.attr] ?? L.per_km[L.per_km.length - 1] : L.per_km;
        for (let i = 0; i + 3 < a.length; i += 2) {
          const ax = a[i] * q, ay = a[i + 1] * q, bx = a[i + 2] * q, by = a[i + 3] * q, len = Math.hypot(bx - ax, by - ay);
          if (!len || !inLife((ax + bx) / 2, (ay + by) / 2)) continue;
          const n = Math.floor(per * (len / 1000) + hash(tz, li, i, lr));
          for (let k = 0; k < n; k++) {
            const f = hash(li, i, k, lr + tz), x = ax + (bx - ax) * f, y = ay + (by - ay) * f, ux = (bx - ax) / len, uy = (by - ay) / len, side_ = hash(li, k, i, lr) < 0.5 ? 1 : -1;
            const heading = Math.atan2(ux, uy) + (side_ < 0 ? Math.PI : 0); // (three yaw of a model facing +z: the way along the line)
            if (L.domain === "vehicle") { // on its lane (a quarter of the carriageway off the centre line), moving along the line
              const id = choose(kinds(env, "vehicle", L.prefixes, ctxAt(x, y, L.landcover)), hash(li, i, k, 31));
              const off = (hw / 2) * side_;
              if (id) put(id, x - uy * off, y + ux * off, { yaw: heading, cat: "road", r: 0.8, line: li, seg: i, f, dir: side_, off });
              continue;
            }
            if (L.domain === "vessel") { // (real3: boats on a canal's water, along it, a little off its centre line)
              const off = hw * 0.25 * side_, id = choose(kinds(env, "vessel", L.prefixes, ctxAt(x, y, L.landcover)), hash(li, i, k, 35));
              if (id) put(id, x - uy * off, y + ux * off, { yaw: heading, cat: "water", z: Math.max(0, heightIn(t, x - uy * off, y + ux * off)) + 0.3 }); // (on the drawn water strip: systems/tile-lines.js LINE lifts rivers and canals 0.3 m)
              continue;
            }
            const off = (hw + (L.near === "canal" ? -1.5 : 3)) * side_, px = x - uy * off, py = y + ux * off;
            const list = kinds(env, L.domain, L.prefixes, ctxAt(px, py, L.landcover)), id = choose(list, hash(li, i, k, 32));
            if (id && put(id, px, py, { yaw: heading, cat: L.near === "canal" ? "air" : "land" }) && L.with && hash(li, i, k, 33) < L.with.p) {
              const wid = choose(kinds(env, L.with.domain, L.with.prefixes, ctxAt(px, py, "field")), hash(li, i, k, 34)), o2 = off + 3 * side_;
              if (wid) put(wid, x - uy * o2, y + ux * o2, { yaw: heading });
            }
          }
        }
      }
    }
    if (L.sites) for (const site of env.sites) { // wildlife at its wildlife.json places, in its months (the catalog's)
      const sx = (site.x - x0) * M, sy = (site.y - y0) * M, rr = (site.r_km || 2) * 1000;
      if (sx < -rr || sy < -rr || sx > S + rr || sy > S + rr || !site.kinds.length) continue;
      const ks = site.kinds.filter((id) => { const tm = archetype(id)?.time?.months; return !tm || tm.includes(clk.month); });
      for (let g = 0; g < ks.length * (L.groups || 1); g++) {
        const id = ks[g % ks.length], a = archetype(id), air = id.startsWith("animal.air"), swim = a?.motion?.mover === "swimmer";
        const n = Math.max(1, Math.round((a?.group?.size?.[1] || 3) * (0.5 + hash(g, tz, 35, 0) / 2)));
        for (let tries = 0; tries < 6; tries++) {
          const ang = hash(g, tries, 36, tz) * 6.283, d = rr * Math.sqrt(hash(g, tries, 37, tz)), cx = sx + Math.cos(ang) * d, cy = sy + Math.sin(ang) * d;
          if (cx < 0 || cy < 0 || cx > S || cy > S || !inLife(cx, cy)) continue;
          let ok = 0;
          for (let k = 0; k < n; k++) ok += put(id, cx + 3 * Math.cos(k * 2.4) * Math.sqrt(k), cy + 3 * Math.sin(k * 2.4) * Math.sqrt(k), { yaw: hash(k, g, 38, tz) * 6.283, cat: swim ? "water" : air ? "air" : "land", wild: true }) ? 1 : 0;
          if (ok) break;
        }
      }
    }
  }
  // river boats on the wide rivers (spawn.json slots.vessel.river)
  const RV = R.sea?.river, slot = RV && slotOf("vessel", RV.slot);
  if (RV) for (let li = 0; li < t.lines.length; li++) {
    const l = t.lines[li];
    if (l.kind !== 3 || (l.attr || 20) < RV.min_w) continue;
    const a = l.xy;
    for (let i = 0; i + 3 < a.length; i += 2) {
      const ax = a[i] * q, ay = a[i + 1] * q, bx = a[i + 2] * q, by = a[i + 3] * q, len = Math.hypot(bx - ax, by - ay);
      if (!len || !inLife(ax, ay)) continue;
      for (let k = 0, n = Math.floor(RV.per_km * (len / 1000) + hash(tz, li, i, 40)); k < n; k++) {
        const f = hash(li, i, k, 41), x = ax + (bx - ax) * f, y = ay + (by - ay) * f, ctx = ctxAt(x, y, "river");
        const id = choose(kinds(env, "vessel", slot?.prefixes || ["vessel"], ctx), hash(li, i, k, 42));
        if (id) put(id, x, y, { yaw: Math.atan2(bx - ax, by - ay) + (k % 2) * Math.PI, cat: "water" });
      }
    }
  }
  return { items, blocked: B, region: regionAt(heightIn(t, S / 2, S / 2)) };
}
/** The whole hull (kit size, map units, heading yaw from +y) is on water: its keel line and both beams. */
export function hullAfloat(env, model, x, y, yaw, waterAt) {
  const sz = sizeOf(env, model), l = sz.l / 2 / M, w = sz.w / 2 / M, s = Math.sin(yaw), c = Math.cos(yaw);
  for (let u = -1; u <= 1; u += 0.25) for (let v = -1; v <= 1; v++) if (!waterAt(x + s * u * l + c * v * w, y + c * u * l - s * v * w)) return false; // (bow to stern every quarter, both beams)
  return true;
}
function allWater(B, x, y, r) { // every cell under the circle is water (a hull fully afloat)
  const i0 = Math.floor((x - r) / RES), i1 = Math.floor((x + r) / RES), j0 = Math.floor((y - r) / RES), j1 = Math.floor((y + r) / RES);
  if (i0 < 0 || j0 < 0 || i1 >= B.N || j1 >= B.N) return false;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!(B.g[j * B.N + i] & BIT.water)) return false;
  return true;
}

/**
 * Vessels on the sea around (mx, my) at time ms (map units): the fishing harbours' boats (in harbour by day, out along
 * their paths to the grounds at dusk, back at dawn), the fishing grounds' fleets (the GFW grid: a boat per
 * hours_per_boat hours, squid boats with lights at night), ships at the seaports' anchorages, the coastal lane and the
 * ferries on their legs. waterAt(mx, my) → true on water (the layer's sea or water class). → [{id, model, mx, my, yaw,
 * light}] within `range` map units, deterministic in (place, time).
 */
export function planSea(env, mx, my, ms, { waterAt, range = 60 } = {}) {
  const R = env.rules?.sea, out = [];
  if (!R) return out;
  const p = vnParts(ms), h = p.h, near = (x, y) => Math.abs(x - mx) < range && Math.abs(y - my) < range;
  const region = (x, y) => regionOf({ vr: vehRegionAt(env.vehmix, x, y) });
  const ctxOf = (x, y, rule) => ({ region: region(x, y), landcover: rule.landcover, month: p.m, h, stage: null, elev: null });
  const add = (rule, x, y, yaw, r, light = false, id = null) => {
    id ??= choose(kinds(env, rule.domain, rule.prefixes, ctxOf(x, y, rule)), r);
    if (!id || !hullAfloat(env, visualOf(id).model, x, y, yaw, waterAt)) return;
    out.push({ id, model: visualOf(id).model, mx: x, my: y, yaw, light: light || (id.endsWith(".squid") && (h >= 18 || h < 5)) });
  };
  // fishing harbours
  for (const [hi, hb] of env.harbours.entries()) {
    if (!near(hb.x, hb.y) && !hb.lanes.some((L) => near(L.p[L.p.length - 2], L.p[L.p.length - 1]))) continue;
    const H = R.harbour, n = hb.fleet != null ? Math.max(H.boats[0], hb.fleet) : H.boats[0] + Math.floor(hash(hi, 0, 50, 0) * (H.boats[1] - H.boats[0] + 1));
    for (let k = 0; k < n; k++) {
      const L = hb.lanes[k % Math.max(1, hb.lanes.length)], r = hash(hi, k, 51, 0);
      const out0 = H.out[0] + (H.out[1] - H.out[0]) * r, back0 = H.back[0] + (H.back[1] - H.back[0]) * r, trip = 3; // h at sea each way (illustrative)
      let f; // 0 = in harbour, 1 = on the ground
      if (!L) f = 0;
      else if (h >= out0 && h < out0 + trip) f = (h - out0) / trip;
      else if (h >= out0 + trip || h < back0) f = 1;
      else if (h >= back0 && h < back0 + trip) f = 1 - (h - back0) / trip;
      else f = 0;
      let x, y, yaw;
      if (f > 0 && L) { [x, y, yaw] = along(L, L.len * f); x += (hash(hi, k, 52, 0) - 0.5) * 2; y += (hash(hi, k, 53, 0) - 0.5) * 2; }
      else { // moored: the first spot afloat on a widening ring round the harbour (a river mouth's quay, the lagoon)
        const id = choose(kinds(env, H.domain, H.prefixes, ctxOf(hb.x, hb.y, H)), hash(hi, k, 55, 0)), model = id && visualOf(id).model;
        for (let tr = 0; tr < 10 && model; tr++) {
          const a = r * 6.283 + tr * 2.4, d = 0.15 + tr * 0.25 + hash(hi, k, 54, tr) * 0.2; x = hb.x + Math.cos(a) * d; y = hb.y + Math.sin(a) * d; yaw = a;
          if (hullAfloat(env, model, x, y, yaw, waterAt)) break;
        }
        if (model && near(x, y)) add(H, x, y, yaw, 0, false, id);
        continue;
      }
      if (near(x, y)) add(H, x, y, yaw, hash(hi, k, 55, 0));
    }
  }
  // fishing grounds (GFW 0.1° cells: [x, y, hours])
  const GR = R.ground, cu = env.fishing?.cell_units || [53, 56];
  for (const [ci, c] of (env.fishing?.cells || []).entries()) {
    if (!near(c[0], c[1])) continue;
    const n = Math.min(GR.max, Math.floor(c[2] / GR.hours_per_boat));
    for (let k = 0; k < n; k++) {
      const x = c[0] + (hash(ci, k, 60, p.m) - 0.5) * cu[0], y = c[1] + (hash(ci, k, 61, p.m) - 0.5) * cu[1];
      add(GR, x, y, hash(ci, k, 62, p.d) * 6.283, hash(ci, k, 63, 0));
    }
  }
  // seaports: ships at anchor off the port, out along its seaward direction
  const PR = R.port;
  for (const [pi, po] of (env.flows?.ports || []).entries()) {
    if (!near(po.x, po.y)) continue;
    const n = PR.ships[po.class] ?? 1, dir = po.dir || [0, 1];
    for (let k = 0; k < n; k++) {
      const km = PR.off_km[0] + (PR.off_km[1] - PR.off_km[0]) * hash(pi, k, 70, 0), sd = (hash(pi, k, 71, 0) - 0.5) * 3;
      const x = po.x + (dir[0] * km * 1000) / M - (dir[1] * sd * 1000) / M, y = po.y + (dir[1] * km * 1000) / M + (dir[0] * sd * 1000) / M;
      add(PR, x, y, hash(pi, k, 72, 0) * 6.283, hash(pi, k, 73, 0));
    }
  }
  // moving lanes: the coastal shipping lane, the ferries on their legs (to and fro)
  const t = ms / 1000;
  const moving = (L, rule, key, bounce) => {
    if (!L || !L.len) return;
    const every = (rule.every_km * 1000) / M, v = rule.mps / M, n = Math.max(1, Math.floor(L.len / every));
    for (let k = 0; k < n; k++) {
      let d = (k * every + v * t + hash(key, k, 80, 0) * every) % (bounce ? 2 * L.len : L.len), back = false;
      if (bounce && d > L.len) { d = 2 * L.len - d; back = true; }
      const [x, y, yaw] = along(L, d);
      if (near(x, y)) add(rule, x, y, yaw + (back ? Math.PI : 0), hash(key, k, 81, 0));
    }
  };
  moving(env.coastal, R.coastal, 1, false);
  env.ferries.forEach((L, i) => moving(L, R.ferry, 100 + i, true));
  return out;
}
