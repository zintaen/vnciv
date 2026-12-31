// The railways of a street tile: their bed, sleepers and rails, at the heights worked out for the whole line (core/profile.js toldHeights: rails), dug into the hill and banked over the hollows as the roads are; over a
// bridge a plain slab on piers; in a tunnel nothing. Without told heights (an older archive) they lie on the ground. Pure JS (no three.js).
import { segGrid } from "../../../core/space.js";
import { hex3, offsetRow } from "../geom.js";

const BED = 5, CROWN = 1.6, GAUGE = 1, LIFT = 0.24, TIE = 0.05, STEEL = 0.14, SPAN = 24; // (the crushed stone lies flat to CROWN m beside the middle and falls from there to its edge; how far a sleeper stands out of it; a rail's height)
// m: the bed's width; a metre gauge (the maps' rails carry none here); the bed over the ground; from pier to pier
/** A list of numbers that grows by the piece: the rails of a town as plain arrays, copied anew each time they were full, threw away up to 130 MB. */
const PIECE = 1536, QUAD = [0, 1, 2, 0, 2, 3];
class Numbers {
  constructor(Kind) { this.Kind = Kind; this.parts = []; this.length = 0; }
  push(v) { const k = this.length++ % PIECE; if (!k) this.parts.push(new this.Kind(PIECE)); this.parts[this.parts.length - 1][k] = v; }
  set(i, v) { this.parts[Math.floor(i / PIECE)][i % PIECE] = v; }
  all() { const o = new this.Kind(this.length); this.parts.forEach((p, i) => o.set(p.subarray(0, this.length - i * PIECE), i * PIECE)); return o; }
}
const typed = (b) => ({ position: b.position.all(), color: b.color.all(), uv: b.uv.all(), index: b.index.all() });
const lerp = (a, b, t) => a + (b - a) * t;

/** rails: [0, x, y, …] with .z and .on, or without: ground(x, y) then. inside(x, y): this tile draws there.
 *  → {segs: the pieces on the ground, for core/space.js cutOf and geom.js fillBanks; runs: what is drawn, [{on, row, z}]}. */
export function layRails(rails, ground, inside) {
  const segs = [], runs = [];
  rails.forEach((r, n) => {
    const Z = r.z || Array.from({ length: (r.length - 1) >> 1 }, (_, i) => ground(r[1 + 2 * i], r[2 + 2 * i])), P = Z.map((c, i) => ({ x: r[1 + 2 * i], y: r[2 + 2 * i], c, up: 0 })); let run = null;
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], on = r.on?.[i - 1] || 0; if (Math.hypot(b.x - a.x, b.y - a.y) < 0.05) continue;
      if (r.z && !on) segs.push(Object.assign([0, a.x, a.y, b.x, b.y], { a, b, hw: BED / 2 + 0.25, wk: 0, r: -1 - n }));
      const at = (t) => [lerp(a.x, b.x, t), lerp(a.y, b.y, t)], A = inside(...at(0)), B = inside(...at(1)); let t0 = 0, t1 = 1;
      if (on === 2 || (!A && !B)) { run = null; continue; }
      if (A !== B) { let lo = 0, hi = 1; for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (inside(...at(m)) === A) lo = m; else hi = m; } if (A) t1 = lo; else t0 = hi; }
      if (!run || run.on !== on || t0) runs.push((run = { on, row: [0, ...at(t0)], z: [lerp(a.c, b.c, t0)] }));
      run.row.push(...at(t1)); run.z.push(lerp(a.c, b.c, t1)); if (t1 < 1) run = null;
    }
  });
  return { segs, runs: runs.filter((q) => q.row.length > 4) };
}

/** The runs over a bridge that the map names a truss ([[x0, y0, x1, y1]], its ends) are marked so (.truss) and given: [{a, b: [x, y, head of the rails]}], for world/railworks_parts.js. A bent one, or a stump at a tile's side, stays a slab. */
export function trussRuns(runs, named) {
  const out = []; if (!named?.length) return out; const g = segGrid(named.map((q) => [0, ...q]), () => 0.01);
  for (const q of runs) { const r = q.row, n = r.length; if (q.on !== 1 || !(Math.hypot(r[n - 2] - r[1], r[n - 1] - r[2]) >= 18)) continue; const L = Math.hypot(r[n - 2] - r[1], r[n - 1] - r[2]);
    let ok = true; for (let i = 1; i + 1 < n; i += 2) if (!(g.clear(r[i], r[i + 1], 8) < 4) || Math.abs((r[n - 2] - r[1]) * (r[i + 1] - r[2]) - (r[n - 1] - r[2]) * (r[i] - r[1])) / L > 1) ok = false;
    if (ok) { q.truss = true; const up = LIFT + TIE + STEEL; out.push({ a: [r[1], r[2], q.z[0] + up], b: [r[n - 2], r[n - 1], q.z.at(-1) + up] }); } }
  return out;
}
/** The runs less what lies on the slabs of a level crossing. decks: [[x0, y0, x1, y1]] along the track. */
function offDecks(runs, decks) {
  if (!decks.length) return runs; const out = [];
  for (const q of runs) {
    if (q.on) { out.push(q); continue; } let run = null; const r = q.row;
    for (let i = 3; i + 1 < r.length; i += 2) {
      const x = r[i - 2], y = r[i - 1], dx = r[i] - x, dy = r[i + 1] - y, L = Math.hypot(dx, dy) || 1e-9, h0 = q.z[(i - 3) / 2], h1 = q.z[(i - 1) / 2], cut = [];
      for (const [a, b, c, d] of decks) { const at = (u, v) => ((u - x) * dx + (v - y) * dy) / (L * L), far = (u, v) => Math.abs((u - x) * dy - (v - y) * dx) / L, s = at(a, b), t = at(c, d); if (Math.max(s, t) > 0 && Math.min(s, t) < 1 && Math.min(far(a, b), far(c, d)) < 0.4) cut.push([Math.max(0, Math.min(s, t)), Math.min(1, Math.max(s, t))]); }
      cut.sort((a, b) => a[0] - b[0]); cut.push([1, 1]); let t = 0;
      for (const [a, b] of cut) {
        if (a - t > 1e-6) { const p = (k) => [x + dx * k, y + dy * k]; if (!run || t > 0) out.push((run = { on: 0, row: [0, ...p(t)], z: [lerp(h0, h1, t)] })); run.row.push(...p(a)); run.z.push(lerp(h0, h1, a)); }
        if (b > t && b < 1) { run = null; t = b; } else if (b >= 1 && a < 1) { run = null; t = 1; }
      }
    }
  }
  return out.filter((q) => q.row.length > 4);
}
const EASE = 6, DECK = 0.175; // m: over which the rails come down to a crossing's slabs; the slabs' head over the street's height (its asphalt and SLAB_UP: world/crossing_parts.js)
/** (x, y) → 1 at a crossing's slabs, 0 from EASE m on. */
const deckNear = (decks) => { const g = decks.length ? segGrid(decks.map((d) => [0, ...d]), () => 0.01) : null; return (x, y) => { const q = g?.nearest(x, y, EASE); if (!q) return 0; const k = 1 - q.d / EASE; return q.d < 0.4 ? 1 : k * k * (3 - 2 * k); }; };
/** The height of the rails' head on the line whose own height is line(x, y), as railGeometry draws it: for the trains. */
export const railHead = (line, streetZ, decks) => { const near = deckNear(decks); return (x, y) => { const h = line(x, y) + LIFT + TIE + STEEL, k = near(x, y); return k ? lerp(h, streetZ(x, y) + DECK, k) : h; }; };
/** runs as above; street(x, y, z): m from there to a level crossing's asphalt, below 0 on it, streetZ(x, y): the street's height (its asphalt lies PAVE.road over it, the footway PAVE.walk: the rails show over both, the bed over neither); ground(x, y): under a bridge; clear(x, y): m to the nearest carriageway; decks: the slabs of the level crossings, [[x0, y0, x1, y1]] on the track: nothing lies there, and the rails come to their height.
 *  → {bed, ties, rails, deck}: geometries for draw.js. */
export function railGeometry(runs, street, streetZ, ground, clear, decks = []) {
  runs = offDecks(runs, decks); const near = deckNear(decks);
  const into = (d, m = 0) => Math.max(0, Math.min(1, 1 - (d - m) / 0.6)); // (the bed goes down 1.6 m before the asphalt: its pieces are 1.5 m long, and one that ended on it stood out of it)
  // (near a street a point every 1.5 m, as the track goes down into the asphalt and up again)
  runs = runs.map((q) => {
    if (q.on) return q; const row = [0, q.row[1], q.row[2]], z = [q.z[0]];
    for (let i = 3; i + 1 < q.row.length; i += 2) {
      const x = q.row[i - 2], y = q.row[i - 1], dx = q.row[i] - x, dy = q.row[i + 1] - y, L = Math.hypot(dx, dy), h0 = q.z[(i - 3) / 2], h1 = q.z[(i - 1) / 2], n = Math.max(1, Math.ceil(L / 1.5)); let was = street(x, y, h0) < 5 || near(x, y) > 0;
      for (let k = 1; k <= n; k++) { const t = k / n, h = lerp(h0, h1, t), now = street(x + dx * t, y + dy * t, h) < 5 || near(x + dx * t, y + dy * t) > 0; if (k === n || now || was) { row.push(x + dx * t, y + dy * t); z.push(h); } was = now; }
    }
    return { on: 0, row, z };
  });
  const G = runs.map(({ row, z }) => { const g = segGrid([row], () => 0.01); return (x, y) => { const q = g.nearest(x, y, 8); if (!q) return z[0]; const i = (q.i - 1) / 2; return lerp(z[i], z[i + 1], q.t); }; });
  const top = new Map(runs.map((q, i) => [q.row, (x, y, m) => { const h = G[i](x, y); const k = q.on ? 0 : into(street(x, y, h), m); return k ? lerp(h, streetZ(x, y) - 0.13, k) : h; }])), rows = runs.map((q) => q.row);
  const rise = new Map(runs.map((q, i) => [q.row, (x, y) => (q.on ? 1 : 1 - into(street(x, y, G[i](x, y))))])); // (1 on the open line, 0 in the asphalt, where the rail's head alone shows)
  const box = () => ({ position: new Numbers(Float32Array), color: new Numbers(Float32Array), uv: new Numbers(Float32Array), index: new Numbers(Uint32Array) }), ties = box(), deck = box(), bed = Object.assign(box(), { told: 0 }), loose = box(), rails = box(); // (told: its material wants 0 there, detail/ballast.js)
  const quad = (b, p, c) => { const n = b.position.length / 3; for (const [x, z, y] of p) { b.position.push(x); b.position.push(z); b.position.push(y); for (let k = 0; k < 3; k++) b.color.push(c[k]); b.uv.push(b.told ?? x); b.uv.push(b.told == null ? -y : 0); } for (let k = 0; k < 6; k++) b.index.push(n + QUAD[k]); };
  const slab = (b, x, y, ux, uy, l, w, z0, z1, h0, h1, c) => { // (along (ux, uy) l m from (x, y), w wide; its top from z0 to z1, its foot from h0 to h1)
    const nx = (-uy * w) / 2, ny = (ux * w) / 2, X = x + ux * l, Y = y + uy * l, t = [[x + nx, z0, -y - ny], [x - nx, z0, -y + ny], [X - nx, z1, -Y + ny], [X + nx, z1, -Y - ny]], f = t.map(([a, , d], i) => [a, i < 2 ? h0 : h1, d]);
    quad(b, t, c); quad(b, [f[3], f[2], f[1], f[0]], c); for (let i = 0; i < 4; i++) quad(b, [t[i], f[i], f[(i + 1) % 4], t[(i + 1) % 4]], c);
  };
  const tie = hex3("#a19b8f"), side = hex3("#77716a"), stone = hex3("#b7b1a6"), flint = hex3("#8a8175"), flank = hex3("#7b7165"), head = hex3("#b4b8bb"), web = hex3("#5d4536");
  /** A strip along row r between the offsets o0 < o1 (m, left positive), as high as h0(x, y) and h1(x, y) of the line's own points say. */
  const strip = (b, r, o0, o1, h0, h1, c) => { const A = offsetRow(r, o0), B = offsetRow(r, o1); for (let i = 1; i + 3 < r.length; i += 2) quad(b, [[A[i], h0(r[i], r[i + 1]), -A[i + 1]], [A[i + 2], h0(r[i + 2], r[i + 3]), -A[i + 3]], [B[i + 2], h1(r[i + 2], r[i + 3]), -B[i + 3]], [B[i], h1(r[i], r[i + 1]), -B[i + 1]]], c); };
  const open = new Set(runs.filter((q) => q.truss).map((q) => q.row)); // (there the rails alone: the truss has its own sleepers and floor)
  const own = new Map(rows.map((r, i) => [r, i])), crowns = new Map();
  for (const r of rows) {
    const t = top.get(r), k = rise.get(r), rail0 = (x, y) => t(x, y, 0) + LIFT + 0.07 + (TIE + STEEL - 0.07) * k(x, y), rail = (x, y) => { const n = near(x, y); return n ? lerp(G[own.get(r)](x, y) + LIFT + TIE + STEEL, streetZ(x, y) + DECK, n) : rail0(x, y); }, base = (x, y) => (near(x, y) ? rail(x, y) - STEEL : t(x, y, 0) + LIFT);
    const crown = (x, y) => (near(x, y) ? Math.min(t(x, y, 1.6) + LIFT, rail(x, y) - TIE - STEEL) : t(x, y, 1.6) + LIFT), foot = (x, y) => Math.min(t(x, y, 1.6) - 0.02, crown(x, y)); crowns.set(r, crown);
    if (!open.has(r)) { strip(bed, r, -CROWN, CROWN, crown, crown, flint); strip(bed, r, CROWN, BED / 2, crown, foot, flank); strip(bed, r, -BED / 2, -CROWN, foot, crown, flank);
      const lie = (x, y) => foot(x, y) + 0.035; for (const s of [-1, 1]) { const n = loose.position.length / 3; strip(loose, r, Math.min(s * (BED / 2 - 0.12), s * (BED / 2 + 0.3)), Math.max(s * (BED / 2 - 0.12), s * (BED / 2 + 0.3)), lie, lie, flank); for (let q = n; q < loose.position.length / 3; q++) { const inner = (q - n) % 4 < 2 === s > 0; loose.uv.set(q * 2, inner ? 0.02 : 1); loose.uv.set(q * 2 + 1, 0); } } } // (stones that rolled off it)
    for (const o of [-1, 1].map((s) => (s * (GAUGE + 0.07)) / 2)) { strip(rails, r, o - 0.035, o + 0.035, rail, rail, head); strip(rails, r, o + 0.035, o + 0.055, rail, base, web); strip(rails, r, o - 0.055, o - 0.035, base, rail, web); }
  }
  runs.forEach(({ on, row, z, truss }, n) => {
    if (truss) return; let s = 0, next = 0.35, pier = SPAN / 2;
    for (let i = 3; i + 1 < row.length; i += 2) {
      const x = row[i - 2], y = row[i - 1], dx = row[i] - x, dy = row[i + 1] - y, L = Math.hypot(dx, dy); if (L < 0.05) continue; const ux = dx / L, uy = dy / L;
      for (; next < s + L; next += 0.7) { const u = x + ux * (next - s), v = y + uy * (next - s), h = crowns.get(row)(u, v) - LIFT; if (on || street(u, v, G[n](u, v)) > 1) for (const [a0, a1, z0, z1, c] of [[-0.11, 0.11, TIE, TIE, tie], [-0.13, -0.11, -0.01, TIE, side], [0.11, 0.13, TIE, -0.01, side]]) quad(ties, [[a0, 1, z0], [a0, -1, z0], [a1, -1, z1], [a1, 1, z1]].map(([a, b, z]) => [u + ux * a - uy * b * 0.95, h + LIFT + z, -(v + uy * a + ux * b * 0.95)]), c); }
      if (on) {
        const k = (i - 3) / 2, h0 = z[k] + LIFT - 0.03, h1 = z[k + 1] + LIFT - 0.03; slab(deck, x, y, ux, uy, L, BED, h0, h1, h0 - 1.2, h1 - 1.2, stone);
        for (; pier < s + L; pier += SPAN) { const t = (pier - s) / L, u = x + dx * t, v = y + dy * t, h = lerp(h0, h1, t) - 1.2, f = ground(u, v) - 0.5; if (h - f > 1 && clear(u, v) > 1.5) slab(deck, u - ux * 0.6, v - uy * 0.6, ux, uy, 1.2, BED - 1.6, h, h, f, f, stone); }
      }
      s += L;
    }
  });
  return { bed: typed(bed), loose: typed(loose), ties: typed(ties), rails: typed(rails), deck: typed(deck) };
}
