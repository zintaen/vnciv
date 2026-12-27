// The map-art model: turns the optional map-layer files (infrastructure, military, wonders, trade) into what the layers
// draw, once per data arrival, and places each site at its true point.
//
//   createModel(w) → model; model.setData(name, data) (re-runs the placement); model.version (bumps on change)
//   model fields: net, ports, airports, installations, ranges (cell sets), parks (cell sets), wonders, routes, intl, data
//   each site item: {kind, data, cell, x, y (km, where it is drawn), size(Rpx) → css px, minRpx, prio}
//   visibleSites(model, layerId, Rpx) → items drawn at this zoom (decluttered, cached per zoom bucket)
//   wonderMotif(wonder) → the sprite motif for a wonders.json row (WONDER_MOTIF_BY_ID, else a generic one by kind)
//
// Every site stands at its true point (an accurate atlas: Chùa Một Cột in Ba Đình, not a hex away across Sông Hồng); the
// city art clears its blocks under the site's base (w.siteAt, read by render/art/city.js), and overlapping sites and
// name plates give way by priority (visibleSites, the plates' layout), never by moving.
import { networkSteps, prepareRoutes, portTier, airportTier } from "../../render/art/improvements.js";
import { prepareCellSet, fortKind, isAirfieldName } from "../../render/art/sites.js";
import { hashStr } from "../../core/util.js";
import { coastLive } from "../../render/art/water.js";

/** International arcs of trade.json (in-frame routes marked drawn): the same arc art as the domestic routes, in their
 * own colour, never "top" (thinner and lighter than the domestic ones). */
export const INTL_STYLE = { color: "#c2459a", dash: [1.4, 1.2], marker: "plane", label: "International" };
function prepareIntl(w, trade) {
  const routes = (trade?.international?.routes || []).filter((r) => r.drawn && Array.isArray(r.path))
    .map((r) => ({ ...r, a: r.city, b: r.foreign }));
  return prepareRoutes(w, { zones: trade.zones, routes }).map((rt) => ({ ...rt, top: false, style: INTL_STYLE, intl: true }));
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// No port tonnage is published, so a port's glyph tier is its seaport class (Decision 804/QĐ-TTg): special, I, II/III.
const PORT_TIER = { special: 0, I: 1, II: 2, III: 2 };

/**
 * What each wonder looks like, by wonders.json id: the motif names a sprite in render/art/sites.js WONDER_MOTIFS.
 * Picked by hand from what the site is (karst towers, a citadel gate, a pagoda, …); ids not listed get a generic motif
 * for their kind: a national park a forest, a university a modern campus block (every listed university is a 20th
 * century national or regional university system), anything else sites.js drawWonder's fallback by kind.
 */
export const WONDER_MOTIF_BY_ID = {
  // UNESCO World Heritage sites
  "wh-672": "karst", "wh-1438": "karst", "wh-951": "cave", "wh-678": "citadel", "wh-1328": "citadel", "wh-1358": "citadel",
  "wh-1732": "pagoda", "wh-948": "quarter", "wh-949": "chamtower",
  // national parks (unlisted ones fall back to a forest)
  "np-Q1137913": "peak", "np-Q1749733": "peak", "np-Q1258339": "coast", "np-Q1749599": "coast", "np-Q1537215": "karst",
  "np-Q3895700": "karst", "np-Q1320113": "coast", "np-Q125333": "coast", "np-Q1583627": "coast",
  // landmarks
  "lm-Q1186292": "onepillar", "lm-Q1202019": "gate", "lm-Q5964889": "temple", "lm-Q2670019": "truss", "lm-Q55954790": "goldbridge",
  "lm-Q28197259": "flagtower", "lm-Q933384": "palace", "lm-Q18640924": "skyscraper", "lm-Q874234": "mausoleum", "lm-Q192721": "tunnel",
};

export function wonderMotif(x) {
  const m = WONDER_MOTIF_BY_ID[x?.id];
  if (m) return m;
  if (x?.kind === "university") return "campus";
  if (x?.rule === "national_park") return "forest";
  return null; // drawWonder falls back to a generic motif by kind and variant
}

// Zoom rules (hex radius in css px) and sizes (css px), per site kind. Exported for the gallery and the docs.
export const SITE_RULES = {
  port: {
    minRpx: (p) => (p.rank <= 12 ? 10 : p.rank <= 50 ? 22 : 40),
    size: (tier, Rpx) => clamp(Rpx * [1.0, 0.86, 0.72][tier], 13, [66, 58, 50][tier]),
  },
  airport: {
    minRpx: (tier) => [10, 15, 22, 36, 36][tier],
    size: (tier, Rpx) => clamp(Rpx * [1.0, 0.86, 0.72, 0.62, 0.62][tier], 12, [62, 54, 46, 40, 40][tier]),
  },
  fort: {
    minRpx: (f) => (f.tier === "major" ? 8 : f.tier === "base" ? 22 : 40),
    size: (tier, Rpx) => clamp(Rpx * (tier === "major" ? 1.0 : tier === "base" ? 0.8 : 0.62), 12, tier === "major" ? 66 : 52),
  },
  wonder: {
    minRpx: () => 2.4,
    size: (rank, Rpx) => clamp(Rpx * 1.3, rank <= 5 ? 15 : 13, 72), // (72: the drawn glyph, ~1.3× this, stays under ~96 px)
  },
};

export function createModel(w, app = null) {
  function work(n) { // (6 ms at a time)
    if (!n.steps) return; // (the zoom left this net and came back: two timers, the other one finished it)
    if (n !== m._net) { n.steps = null; if (m._nets[n.k] === n) delete m._nets[n.k]; return; } // (no longer wanted)
    for (const t = performance.now(); performance.now() - t < 6;) { const r = n.steps.next(); if (r.done) { m._last = n.net = r.value; n.steps = null; m.version++; app?.requestDraw?.(); return; } }
    setTimeout(work, 0, n);
  }
  const m = {
    w, version: 0, data: {},
    get net() {
      const d = m.data.infrastructure;
      if (!d?.lines) return null; // (the mapped lines come lazily: index.js wantLines)
      // (built per land mask: the OSM coast's version and whether this zoom draws it, render/art/water.js coastLive;
      //  and again on the rivers' measured widths: riverBankAt)
      const k = `${w.coastV || 0}${coastLive(w) ? "c" : "g"}`;
      if (!m._net || m._net.k !== k || m._net.rw !== w.riverWidths) {
        if (m._net?.v !== w.coastV || m._net?.rw !== w.riverWidths) m._nets = {};
        m._net = m._nets[k] ??= { k, v: w.coastV, rw: w.riverWidths, net: null, steps: networkSteps(w, d) };
        if (m._net.steps) work(m._net);
      }
      return m._net.net || m._last; // (the last one until the new one is cut)
    }, _nets: {}, ports: [], airports: [], installations: [], ranges: [], parks: [], wonders: [], routes: [], intl: [],
    rangeById: new Map(),
    _vis: new Map(),
  };
  m.setData = (name, data) => {
    m.data[name] = data || null;
    if (name === "infrastructure") {
      m._net = null; m._nets = {}; // (built on first use, and again when the OSM coast changes the land mask: ext/islands2d coastV)
      m.ports = (data?.ports || []).filter(okCell(w)).map((p) => ({
        kind: "port", data: p, cell: p.cell, tier: PORT_TIER[p.class] ?? portTier(p), prio: 300 + (p.rank || 999),
        minRpx: SITE_RULES.port.minRpx(p),
      }));
      m.airports = (data?.airports || []).filter(okCell(w)).map((a, k) => {
        const tier = airportTier(a);
        return { kind: "airport", data: a, cell: a.cell, tier, prio: 400 + tier * 1000 + k, minRpx: SITE_RULES.airport.minRpx(tier) };
      });
    } else if (name === "military") {
      m.installations = (data?.installations || []).filter(okCell(w)).map((f, k) => ({
        kind: "fort", data: f, cell: f.cell, tier: f.tier, fort: fortKind(f.component), prio: 200 + k,
        minRpx: SITE_RULES.fort.minRpx(f), muted: f.status && f.status !== "act", coastal: nearWater(w, f.cell), airfield: isAirfieldName(f.name),
      }));
      m.ranges = (data?.ranges || []).filter((r) => Array.isArray(r.cells) && r.cells.length).map((r) => ({ range: r, ...prepareCellSet(w, r.cells) }));
      m.rangeById = new Map(m.ranges.map((r) => [r.range.id, r]));
    } else if (name === "wonders") {
      m.wonders = (data?.wonders || []).filter(okCell(w)).map((x, k) => ({
        kind: "wonder", data: x, cell: x.cell, wkind: x.kind, prio: (x.rank || 99) * 4 + k * 0.01, minRpx: SITE_RULES.wonder.minRpx(),
        variant: hashStr(x.id) % 3, motif: wonderMotif(x),
      }));
      m.parks = (data?.wonders || []).filter((x) => x.kind === "natural" && Array.isArray(x.cells) && x.cells.length > 1)
        .map((x) => ({ wonder: x, ...prepareCellSet(w, x.cells) }));
    } else if (name === "trade") {
      m.routes = data ? prepareRoutes(w, data) : [];
      m.intl = data ? prepareIntl(w, data) : [];
    }
    place(m);
    m._vis.clear();
    m.version++;
  };
  return m;
}

const okCell = (w) => (x) => x && Number.isInteger(x.cell) && x.cell >= 0 && x.cell < w.grid.size;


function nearWater(w, cell) {
  if (w.water?.[cell]) return true;
  for (let d = 0; d < 6; d++) {
    const j = w.grid.neighbour(cell, d);
    if (j >= 0 && w.water?.[j]) return true;
  }
  return false;
}

// The ground a site's base clears in the city art: the glyph's base, at most 300 m (1.5 map units) round the point.
const SITE_FOOT = 1.5;
/** Each site stands at its true point (x, y; its hex's centre only for one without). Sites sharing a hex are drawn
 * smaller; visibleSites declutters what still overlaps, and the city art clears its blocks under them (w.siteAt). */
function place(m) {
  const { grid } = m.w;
  const all = [...m.wonders, ...m.installations, ...m.ports, ...m.airports];
  const load = new Map();
  for (const it of all) load.set(it.cell, (load.get(it.cell) || 0) + 1);
  for (const it of all) {
    const n = load.get(it.cell);
    it.k = Math.min(m.w.cityByCell.has(it.cell) ? 0.72 : 1, n >= 3 ? 0.6 : n === 2 ? 0.74 : 1);
    it.x = Number.isFinite(it.data.x) ? it.data.x : grid.cx(it.cell);
    it.y = Number.isFinite(it.data.y) ? it.data.y : grid.cy(it.cell);
  }
  const ix = new Map(), G = grid.R; // (SITE_FOOT + a block's half pitch stay well under G) // (bucketed by hex radius: a site's footprint never reaches past one bucket)
  for (const it of all) {
    const k = `${Math.floor(it.x / G)},${Math.floor(it.y / G)}`;
    (ix.get(k) || ix.set(k, []).get(k)).push(it);
  }
  // Is (x, y) within pad of the base of a site drawn at scale s (css px per map unit)? The city art leaves those lots
  // out, as it does drawn water (render/art/city.js). (Every site whose zoom rule passes, layer switches aside: a
  // landmark keeps its grounds.)
  m.w.siteAt = (x, y, s, pad = 0) => {
    const Rpx = s * G, bx = Math.floor(x / G), by = Math.floor(y / G);
    for (let i = bx - 1; i <= bx + 1; i++) for (let j = by - 1; j <= by + 1; j++) for (const it of ix.get(`${i},${j}`) || []) {
      if (Rpx < it.minRpx) continue;
      const r = Math.min(SITE_FOOT, (siteSize(it, Rpx) * 0.3) / s) + pad;
      if ((it.x - x) ** 2 + (it.y - y) ** 2 < r * r) return true;
    }
    return false;
  };
  m.w.sitesV = (m.w.sitesV || 0) + 1;
}

/** Glyph size (css px) of a site at a zoom. */
export function siteSize(it, Rpx) {
  const k = Rpx >= 16 ? it.k ?? 1 : 1; // zoomed out only one site per hex shows anyway
  if (it.kind === "port") return k * SITE_RULES.port.size(it.tier, Rpx);
  if (it.kind === "airport") return k * SITE_RULES.airport.size(it.tier, Rpx);
  if (it.kind === "fort") return k * SITE_RULES.fort.size(it.tier, Rpx);
  return k * SITE_RULES.wonder.size(it.data.rank || 99, Rpx);
}

/**
 * The items of a layer drawn at this zoom: passing their zoom rule, then decluttered greedily by priority (a site is
 * skipped when it would cover more than ~40% of one already kept). Depends only on the zoom (not the viewport), so
 * hit tests agree with what was drawn; cached per 0.25 px bucket.
 */
export function visibleSites(m, layerId, items, Rpx) {
  const b = Math.round(Rpx * 4) / 4;
  const key = `${layerId}|${b}`;
  let out = m._vis.get(key);
  if (out) return out;
  const s = b / m.w.grid.R; // css px per km
  const cand = items.filter((it) => b >= it.minRpx).sort((p, q) => p.prio - q.prio);
  out = [];
  const kept = [];
  for (const it of cand) {
    const r = siteSize(it, b) / 2;
    const x = it.x * s, y = it.y * s;
    let ok = true;
    for (const [kx, ky, kr] of kept) {
      if ((kx - x) ** 2 + (ky - y) ** 2 < ((kr + r) * 0.62) ** 2) { ok = false; break; }
    }
    if (!ok) continue;
    kept.push([x, y, r]);
    out.push(it);
  }
  if (m._vis.size > 400) m._vis.clear();
  m._vis.set(key, out);
  return out;
}

/** The topmost item of `list` under (x, y) km at this zoom, or null. */
export function hitSites(list, x, y, Rpx, grid) {
  const s = Rpx / grid.R;
  for (let k = list.length - 1; k >= 0; k--) {
    const it = list[k];
    const r = (siteSize(it, Rpx) / 2) * 0.85 / s;
    if ((it.x - x) ** 2 + (it.y - y) ** 2 <= r * r) return it;
  }
  return null;
}
