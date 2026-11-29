// Real administrative outlines for the seamless 2D map (phase K): admin_geo.json (pipeline/build/ext_basemap.py) holds
// the 34 provinces and the 63 former provinces as shared-border arcs. Province borders, the province colour bands,
// theme (lens) fills and the selected province's outline are drawn on these instead of hex edges. The province OF a
// place is still the hex grid's (world.json owner / county); these shapes are for drawing (and the click test, which
// falls back to the hex where no outline holds the point).
//
//   decodeAdmin(doc) → {"34": L, "63": L}   L = {arcs: [Float32Array x, y, …], units: [{i, rings: [[signed arc]]}]}
//   prepareAdmin(w, doc) → admin           per level: unit paths, inner borders, the land border, per-unit band
//                                          edges (no coast), loops for world.js stateOutline's cache; Path2D (browser)
//   adminLevel(w) → "34" | "63" | null     which division the map shows now (null: a historical frame of ext/borders)
//   unitColours(w, lens, level)            a lens's colour per unit when its values are constant per unit, else null
import { FOREIGN } from "../../world.js";

/** Pure: the arcs decoded to map units and each unit's rings (arc refs). */
export function decodeAdmin(doc) {
  const out = {};
  for (const level of ["34", "63"]) {
    const L = doc?.[level];
    if (!L) continue;
    const q = doc.q || 2;
    const arcs = L.arcs.map((a) => {
      const p = new Float32Array(a.length);
      let x = 0, y = 0;
      for (let k = 0; k < a.length; k += 2) {
        x += a[k]; y += a[k + 1];
        p[k] = x / q; p[k + 1] = y / q;
      }
      return p;
    });
    out[level] = { arcs, units: L.units.map((u) => ({ i: u.i, rings: u.r })) };
  }
  return out;
}

/** Pure: a ring's points (flat x, y), arcs joined in order (a negative ref ~k runs arc k backwards). */
export function ringPoints(L, ring) {
  const pts = [];
  for (const r of ring) {
    const a = L.arcs[r < 0 ? ~r : r], n = a.length / 2;
    for (let k = 0; k < n; k++) {
      const j = r < 0 ? n - 1 - k : k;
      if (k === 0 && pts.length) continue; // shared with the previous arc's end
      pts.push(a[2 * j], a[2 * j + 1]);
    }
  }
  return pts;
}

/** Pure: per arc, how many unit rings use it, and the land-border flag of each single arc (near foreign land). */
export function classifyArcs(w, L) {
  const used = new Uint8Array(L.arcs.length);
  for (const u of L.units) for (const ring of u.rings) for (const r of ring) used[r < 0 ? ~r : r]++;
  const land = new Uint8Array(L.arcs.length), { grid } = w, owner = w.raw.owner;
  const nearForeign = (x, y) => {
    const c = grid.cellAt(x, y);
    if (c < 0) return false;
    if (owner[c] === FOREIGN) return true;
    for (let d = 0; d < 6; d++) { const j = grid.neighbour(c, d); if (j >= 0 && owner[j] === FOREIGN) return true; }
    return false;
  };
  L.arcs.forEach((a, k) => {
    if (used[k] !== 1) return;
    const n = a.length / 2, step = Math.max(1, Math.floor(n / 8));
    let hit = 0, all = 0;
    for (let j = 0; j < n; j += step) { all++; if (nearForeign(a[2 * j], a[2 * j + 1])) hit++; }
    land[k] = hit * 2 >= all ? 1 : 0;
  });
  return { used, land };
}

export function prepareAdmin(w, doc) {
  const D = decodeAdmin(doc), out = {};
  for (const [level, L] of Object.entries(D)) {
    const { used, land } = classifyArcs(w, L);
    const unitPath = new Map(), bandEdge = new Map(), loops = new Map();
    const inner = new Path2D(), nation = new Path2D();
    const addArc = (P, a) => { P.moveTo(a[0], a[1]); for (let k = 2; k < a.length; k += 2) P.lineTo(a[k], a[k + 1]); };
    L.arcs.forEach((a, k) => { if (used[k] > 1) addArc(inner, a); else if (land[k]) addArc(nation, a); });
    for (const u of L.units) {
      let P = unitPath.get(u.i), E = bandEdge.get(u.i), lp = loops.get(u.i);
      if (!P) { unitPath.set(u.i, (P = new Path2D())); bandEdge.set(u.i, (E = new Path2D())); loops.set(u.i, (lp = [])); }
      for (const ring of u.rings) {
        const pts = ringPoints(L, ring);
        P.moveTo(pts[0], pts[1]);
        for (let k = 2; k < pts.length; k += 2) P.lineTo(pts[k], pts[k + 1]);
        P.closePath();
        lp.push(pts);
        for (const r of ring) { const k = r < 0 ? ~r : r; if (used[k] > 1 || land[k]) addArc(E, L.arcs[k]); }
      }
    }
    out[level] = { unitPath, bandEdge, loops, inner, nation };
  }
  return out;
}

/** The division the map shows: the 34 (default), the 63 (world.js adminBorders "63"), or null (another frame). */
export function adminLevel(w) {
  if (!w._borders34 || w.stateLines === w._borders34.stateLines) return "34";
  if (w._borders63 && w.stateLines === w._borders63.stateLines) return "63";
  return null;
}

const levelCache = new WeakMap(); // lens → "34" | "63" | "cell"
/** Is the lens constant over each province ("34"), each former province ("63"), or neither ("cell")? */
export function lensLevel(w, lens) {
  let v = levelCache.get(lens);
  if (v) return v;
  const vals = lens.values, test = (unitOf) => {
    const seen = new Map();
    for (let i = 0; i < vals.length; i++) {
      const u = unitOf[i];
      if (u == null || u < 0 || w.water[i] || vals[i] == null) continue;
      const s = seen.get(u);
      if (s === undefined) seen.set(u, vals[i]);
      else if (s !== vals[i]) return false;
    }
    return seen.size > 0;
  };
  v = test(w.raw.owner) ? "34" : Array.isArray(w.raw.county) && test(w.raw.county) ? "63" : "cell";
  levelCache.set(lens, v);
  return v;
}

/** Mean lens colour (w.rgb, so dimming and no-data are included; the per-hex shading averages out) per unit. */
export function unitColours(w, level) {
  const unitOf = level === "63" ? w.raw.county : w.raw.owner, sum = new Map();
  for (let i = 0; i < unitOf.length; i++) {
    const u = unitOf[i];
    if (u == null || u < 0 || w.water[i]) continue;
    const c = w.rgb[i];
    let s = sum.get(u);
    if (!s) sum.set(u, (s = [0, 0, 0, 0]));
    s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; s[3]++;
  }
  const out = new Map();
  for (const [u, s] of sum) out.set(u, `rgb(${Math.round(s[0] / s[3])},${Math.round(s[1] / s[3])},${Math.round(s[2] / s[3])})`);
  return out;
}
