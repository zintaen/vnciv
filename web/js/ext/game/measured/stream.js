// The measured streets outside the scene squares: found by place, loaded when a street tile near them is, built once for
// all the tiles they reach into (detail/draw.js asks, systems/street_measured.js draws). In the role-play only.
import { lonLatToMap } from "../../../core/util.js";
import { EASE, drawnStreet, street, streetsAt } from "./frame.js";

/** W: the world; M: m per map unit; frame(): the country layer's {x, y} (map units); F(): its frameOf; half(): the scene
 *  square's half; lift: m from the bare ground up to the tiles' streets. */
export function createStreets({ W, M, frame, F, half, lift }) {
  const all = new Map(), base = new URL("data/game/measured/", document.baseURI).href; // name → Promise<street>
  const at = (lon, lat) => { const [x, y] = lonLatToMap(lon, lat), f = frame(); return [(x - f.x) * M, (f.y - y) * M]; }, here = (lon, lat) => F().toL(...at(lon, lat));
  const load = async (name, Group) => {
    const st = street(await drawnStreet(name, base), { at: here }); st.root = new Group(); st.tiles = new Set(); st.deep = 0;
    st.ground = () => st.level + lift; return st;
  };
  return {
    /** The streets that shape the ground of the tile at (X, Y), H m to each side: those that reach into it or stand near it. */
    async near(X, Y, H, tile, Group) {
      const R = H + 60 + EASE, h = half(), names = await streetsAt((lon, lat, r) => { const [x, y] = at(lon, lat), [u, v] = here(lon, lat); return Math.abs(x - X) < R + r && Math.abs(y - Y) < R + r && !(Math.abs(u) < h && Math.abs(v) < h); }, base);
      const L = await Promise.all(names.map((n) => (all.get(n) || all.set(n, load(n, Group)).get(n)).catch((e) => { console.warn("game: a measured street", n, e); all.delete(n); return null; }))).then((q) => q.filter(Boolean));
      for (const st of L) st.tiles.add(tile); return L;
    },
    /** A tile's plan knows how deep the houses behind its fronts are: once every front has met its tile, the street is built. */
    planned(L, plan) {
      for (const { name, depth } of plan.streets || []) { const st = L.find((s) => s.doc.file === name); if (st) depth.forEach((d, i) => { if (d != null && st.doc.fronts[i].depth == null) { st.doc.fronts[i].depth = d; st.deep++; } }); }
    },
    /** One step of street st's building; → true when it stands. */
    step(st) {
      if ((st.done && !st.job) || st.failed) return true; /* (seen before its last step: that one hands the first street's materials over, and without it night, shops and parked cars never came) */ if (st.level == null || st.deep < st.doc.fronts.length) return false;
      try { st.job ??= W().addStreet(st); const t0 = performance.now(); if (st.job.next().done) { st.job = null; st.done = true; } st.ms = Math.max(st.ms || 0, performance.now() - t0); } catch (e) { console.warn("game: a measured street", st.doc.file, e); st.failed = true; }
      return !!((st.done && !st.job) || st.failed);
    },
    /** `tile` is gone: a street of no tile goes too. */
    left(L, tile) { for (const st of L || []) { st.tiles.delete(tile); if (!st.tiles.size) { all.delete(st.doc.file); if (st.job || st.done) W()?.dropStreet?.(st); } } },
  };
}
/** The ground between a measured street's ends and the map's streets that cross there → [{at, road, foot}]: its end and outlines in its own [a, o]: the
 *  carriageway as wide as its kerbs open (kerb_line), 14 m of footpath beside it. rows: map streets [class, x, y, …], inv(x, y) → [a, o]. */
export function mouths(st, rows, inv, widthOf, FAR = 22) {
  const segs = rows.filter((r) => r[0] <= 4).flatMap((r) => { const P = []; for (let i = 1; i + 1 < r.length; i += 2) P.push(inv(r[i], r[i + 1])); return P.slice(1).map((q, i) => [...P[i], ...q, widthOf(r) / 2]); }).filter(([a, o, b, p]) => Math.abs(p - o) > Math.abs(b - a));
  return [[st.a0 ?? 0, -1], [st.a1 ?? st.f.length, 1]].map(([end, s]) => {
    const edge = (o) => { let best = FAR; for (const [a, p, b, q, w] of segs) { if ((o - p) * (o - q) > 0) continue; const c = a + ((b - a) * (o - p)) / (q - p), d = (c - end) * s - w * Math.hypot(b - a, q - p) / Math.abs(q - p); if (d > -20) best = Math.min(best, d); } return best; };
    const K = ["left", "right"].map((side) => { const L = st.doc.kerb_ends?.[side]?.[s < 0 ? "lo" : "hi"] || [], b = st.doc.kerb_line?.[side] || []; return [...(s < 0 ? [...L].reverse() : L), ...(L.length ? [] : [s < 0 ? b[0] : b.at(-1)])].filter(Boolean); }), [l, r] = K;
    if (!l.length || !r.length) return null; const lo = r.at(-1)[1], hi = l.at(-1)[1], out = (o0, o1) => Array.from({ length: 13 }, (_, i) => { const o = o0 + ((o1 - o0) * i) / 12; return [o, edge(o)]; });
    if (end < 0.5 || end > st.f.length - 0.5) return { at: end, road: [[end - s * 0.05, hi], [end + s * 1.5, hi], [end + s * 1.5, lo], [end - s * 0.05, lo]] }; // (a piece that ends in the middle of its street, a0 = 0: the map's own goes on from there, cut square to itself)
    if (out(lo, hi).every(([, d]) => d >= FAR)) return null; // (no street of the map crosses there)
    const line = (o0, o1, more) => out(o0, o1).map(([o, d]) => [end + s * Math.max(0.1, Math.min(d, FAR) + more), o]), bend = (k) => k.filter(([a]) => (a - end) * s > 0), at = (k) => { const i = k.findIndex(([a]) => (a - end) * s > 0); if (i < 1) return k.at(-1)[1]; const [p, q] = [k[i - 1], k[i]]; return p[1] + ((q[1] - p[1]) * (end - p[0])) / (q[0] - p[0]); };
    return { at: end, road: [[end - s * 0.05, at(l)], ...bend(l), ...line(hi, lo, 1.2), ...bend(r).reverse(), [end - s * 0.05, at(r)]], foot: [[end - s * 0.02, hi + 14], ...line(hi + 14, lo - 14, 0.4), [end - s * 0.02, lo - 14]] };
  }).filter(Boolean);
}
