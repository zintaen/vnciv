// What changes its state with the hour on a measured street (life.js openAt): roller shutters go up and down, open shops
// throw light on the footpath, stools, parasols and crates come out before them. One small mesh a street, drawn anew when a state changes.
import { KIT } from "./matter.js";
import { Mesh3, seen as col, mul } from "./mesh.js";
import { Face, S, smear, parasol } from "./fronts.js";
import { slats } from "./shopfront.js";
import { lin, sgn } from "./frame.js";
import { kept, openAt } from "./life.js";
import { rng } from "../logic.js";

const FOLK = /bar|pub|restaurant|massage/, RED = ["#b8322c", "#b8322c", "#2f5f9e", "#2f7d4a", "#d9a72c"];
/** The states at hour h, as one string: equal strings, equal meshes. */
export const stateOf = (doors, day, h, off) => `${day}|${Math.floor(h * 2)}|${doors.map(({ p }) => +openAt(p, h, off)).join("")}`;

/** (a point) → the same place 3 cm over the ground there: light lies on what it falls on, which may be half a metre under a shop's floor. */
const ground = (st, base) => ([X, Y]) => { const q = st.f.inv(X, Y), [x, y] = st.f.at(...q); return [x, y, base(x, y) + st.height(...q) + st.rise(...q) + 0.03]; };

export function semi(st, base, doors, day, h, off) {
  const m = { mass: new Mesh3(), sill: new Mesh3(), shade: new Mesh3(), soft: new Mesh3(), grime: new Mesh3(), spill: new Mesh3(), names: new Mesh3(), people: [], lamps: [], things: [] }, { doc, f: F0 } = st, at = (a, o) => { const [x, y] = F0.at(a, o); return [x, y, base(x, y) + st.height(a, o)]; };
  const down = ground(st, base);
  /** What draw() draws at (u, d) of a face can be pushed over (loose.js): a kind of data/game/physics.json, w × h × depth m. */
  const loose = (kind, id, f, u, d, size, draw) => { const P = f.p(u, 0, d); for (const k of [m.soft, m.mass, m.shade, m.names]) k.tag(id); draw(); for (const k of [m.soft, m.mass, m.shade, m.names]) k.tag("street"); m.things.push({ kind, id, x: P[0], y: P[1], z: P[2], yaw: Math.atan2(f.e[1], f.e[0]), w: size[0], h: size[1], d: size[2] }); };
  doors.forEach((q, i) => {
    const { f, h: g, p } = q, r = rng(300 + i * 7919), d = rng(300 + i + day * 977), open = openAt(p, h, off); q.shut = null; // (what stands before it now, for shopfront.js: a shutter's tag; false: leaves of wood)
    if (open) {
      f.rect(m.sill, g.u0, g.u1, g.y0, g.y0 + 0.1, -g.r - 0.02, col("#55534f"), S.metal); // (the threshold line of an open front: shown only with "mức độ dựng", look/level_line.js)
      const g0 = (q.tint[0] + q.tint[1] + q.tint[2]) / 3, t = q.tint.map((v) => 0.2 * v + 0.8 * g0), A = [t[0] * 0.5, t[1] * 0.41, t[2] * 0.31], uv = (u, z) => q.uv(f.p(u, 0, z)), Z = [0, 0, 0], on = (u, d) => down(f.p(u, 0, d)); // (a coloured room colours the slabs only a little: white lamps under the canopies are part of it)
      for (let n = Math.max(1, Math.round((g.u1 - g.u0) / 3)), k = 0; k < n; k++) { const P = f.p(g.u0 + ((g.u1 - g.u0) * (k + 0.5)) / n, 0, 0.5); m.lamps.push([P[0], P[1], 2.2, Math.min(3, (g.u1 - g.u0) / n), mul([t[0], t[1] * 0.82, t[2] * 0.62], 0.8)]); }
      for (const [u, v, l, k] of [[g.u0 - 0.9, g.u0 + 0.2, 0, 1], [g.u0 + 0.2, g.u1 - 0.2, 1, 1], [g.u1 - 0.2, g.u1 + 0.9, 1, 0]]) for (const [d0, d1, g0, g1] of [[0, 0.65, 1, 0.75], [0.65, 1.3, 0.75, 0.5], [1.3, 2.1, 0.5, 0.34], [2.1, 2.9, 0.34, 0.18], [2.9, 3.8, 0.18, 0]]) m.spill.quad(on(u, d1), on(v, d1), on(v, d0), on(u, d0), [l ? mul(A, g1) : Z, k ? mul(A, g1) : Z, k ? mul(A, g0) : Z, l ? mul(A, g0) : Z], 0, [uv(u, d1), uv(v, d1), uv(v, d0), uv(u, d0)]);
      if (!q.bars && FOLK.test(p.trade) && (h > 16.5 || h < 2) && d() < 0.75) { const P = f.p(g.u0 + (g.u1 - g.u0) * (0.2 + d() * 0.6), 0, 0.7 + d() * 0.9); if (!kept(st, ...st.f.inv(P[0], P[1]))) m.people.push({ id: `door${i}`, x: P[0], y: P[1], face: Math.atan2(f.n[1], f.n[0]) + (d() - 0.5) * 1.6, pose: d() < 0.6 ? "idle" : "talk", sd: d() }); } // (who asks the passers-by in; INVENTED one by one, their number as in the counts of the evening)
      if (!q.bars && d() < 0.3) { const c = col(RED[(d() * 5) | 0]), u = g.u0 + (g.u1 - g.u0) * d() * 0.7, n = 1 + ((d() * 3) | 0), z = 0.2 + d() * 0.3; for (let k = 0; k < n; k++) { const s = mul(c, 0.85 + d() * 0.2); loose("crate", `crate${i}|${k}`, f, u + 0.25, z + 0.18, [0.5, 0.25, 0.36], () => f.box(m.soft, u, u + 0.5, k * 0.27, k * 0.27 + 0.25, z, z + 0.36, s, 0, "K")); m.things.at(-1).z += k * 0.27; } }
    } else if (p.leaf) { q.shut = false; // (two leaves of wood, each of three panels)
      const c = col(p.leaf), z = 0.04 - g.r, mid = (g.u0 + g.u1) / 2; for (const [a, b] of [[g.u0, mid - 0.01], [mid + 0.01, g.u1]]) { f.rect(m.mass, a, b, g.y0, g.y1, z, mul(c, 0.55), S.wood); for (const [y0, y1] of [[0.1, 0.42], [0.46, 0.66], [0.7, 0.96]]) f.box(m.mass, a + 0.1, b - 0.1, g.y0 + (g.y1 - g.y0) * y0, g.y0 + (g.y1 - g.y0) * y1, z, z + 0.03, c, S.wood); }
    } else if (!q.bars && !p.columns) {
      const c = col(q.col || ["#8b8d86", "#7d7a70", "#9a9890", "#6f7a78"][(r() * 4) | 0]), z = 0.03 - g.r; q.paint = c; for (const k of [m.mass, m.grime]) k.tag(q.shut = `shut${i}`); f.rect(m.mass, g.u0, g.u1, g.y0, g.y1, z - 0.03, mul(c, 0.4), S.metal);
      slats(f, m.mass, g, z, c);
      const x = { m, r }; smear(f, x, "damp", g.u0, g.u1, g.y0, 1.2, z + 0.03); { const k = r(), w = 0.7 + r() * 0.5, u = g.u0 + 0.1 + r() * Math.max(0, g.u1 - g.u0 - w - 0.2), y = 0.5 + r() * 0.7; if (k < 0.3) smear(f, x, k < 0.17 ? "tag" : "stencil", u, u + w, y, y + w * 0.9, z + 0.04); } for (const k of [m.mass, m.grime]) k.tag("street"); // (most are clean)
    }
  });
  // stools round low tables, and parasols: out while the shop behind them is open (nobody behind: at meal times, by day)
  const rows = [...(doc.furniture || []), ...(doc.yards || []).flatMap((y) => (y.things || []).filter((t) => t.t === "parasol").map((t) => ({ ...t, a: t.at[0], o: t.at[1] })))];
  rows.forEach((t, i) => {
    if (t.t !== "chairs" && t.t !== "parasol") return;
    const a1 = t.a1 ?? t.a, mid = (t.a + a1) / 2, side = t.o > st.mid(mid) ? "left" : "right", shop = (doc.fronts || []).filter((q) => q.side === side).flatMap((q) => q.shops || []).find((p) => /bar|pub|cafe|restaurant|noodle|banh/.test(p.trade || "") && mid > p.a0 && mid < p.a1), food = (h > 6 && h < 13.5) || h > 16 || h < 0.5;
    const out = t.states ? openAt(t, h, off) : t.t === "parasol" ? h > 7.5 && h < 18.5 : shop ? openAt(shop, h, off) : food; if (!out) return;
    const L = Math.abs(a1 - t.a), n = Math.max(1, Math.round(L / 1.9)), d = rng(900 + i * 31 + day * 7), full = h > 17 || h < 1 ? 1 : 0.65;
    for (let k = 0; k < n; k++) {
      const q = (k + 0.5) / n, a = t.a + (a1 - t.a) * q + (d() - 0.5) * 0.4, o = t.o + ((t.o1 ?? t.o) - t.o) * q + (d() - 0.5) * 0.5; if (t.t === "chairs" && (d() > full || kept(st, a, o))) continue;
      const w = d() * 6.28, e = [Math.cos(w), Math.sin(w)], f = new Face(at(a, o), e, [e[1], -e[0]]);
      if (t.t === "parasol") { const R = t.r || 1.15, H = t.h || 2.5, c = col(t.col || "#e8e6de"); loose("parasol", `parasol${i}|${k}`, f, 0, 0, [2 * R, H, 2 * R], () => { f.box(m.soft, -0.22, 0.22, 0, 0.1, -0.22, 0.22, col("#77756f"), 0, "K"); parasol(f, { mass: m.shade, fine: m.shade, near: m.shade }, 0, 0, H - R * 0.42, 0, R, c);
        const b = st.names?.get(t); if (b?.uv) for (const s of [0, 4]) { const M = at(a, st.mid(a)), away = (n) => { const e = ((n + 0.5) * Math.PI) / 4 + 0.2, q = f.p(Math.cos(e), 0, Math.sin(e)); return (q[0] - f.O[0]) * (M[0] - f.O[0]) + (q[1] - f.O[1]) * (M[1] - f.O[1]); }, k = ([0, 1, 2, 3, 4, 5, 6, 7].sort((p, n) => away(n) - away(p))[0] + s) & 7, g = ((k + 0.5) * Math.PI) / 4 + 0.2, y0 = H - R * 0.244 - 0.05, y1 = H - R * 0.42 - 0.02, P = (q, v) => f.p(Math.cos(g) * R * q - Math.sin(g) * v, y0 + ((q - 0.49) / 0.41) * (y1 - y0) + 0.075, Math.sin(g) * R * q + Math.cos(g) * v), e = 0.23 * R, U = b.uv; const Q = [P(0.86, e), P(0.86, -e), P(0.56, -e), P(0.56, e)], T = [[U[0], U[1]], [U[2], U[1]], [U[2], U[3]], [U[0], U[3]]]; m.names.quad(...Q, [1, 1, 1], 0, T); } // (on the two sides that face the street)
        }); continue; }
      const c = col(RED[(d() * 5) | 0]), stool = (x, z, s, y, k1) => { f.box(m.soft, x - s, x + s, y - 0.05, y, z - s, z + s, k1, 0, "K"); for (const p of [-1, 1]) for (const v of [-1, 1]) f.box(m.soft, x + p * s * 0.8 - 0.02, x + p * s * 0.8 + 0.02, 0, y, z + v * s * 0.8 - 0.02, z + v * s * 0.8 + 0.02, mul(k1, 0.8), 0, "tbK"); };
      const top = col(d() < 0.5 ? "#a9adb0" : "#7a5a3c"); loose("table", `table${i}|${k}`, f, 0, 0, [0.54, 0.5, 0.54], () => stool(0, 0, 0.27, 0.5, top)); const own = m.things.at(-1); for (let j = 0, N = 2 + ((d() * 3) | 0); j < N; j++) { const g = (j * 6.28) / N + d() * 0.5, s = [Math.cos(g) * 0.7, Math.sin(g) * 0.7]; const sat = d() < (h > 17 || h < 1 ? 0.6 : 0.45), sd = d(), [X, Y] = f.p(s[0], 0, s[1]); if (m.things.some((q) => q !== own && (q.kind === "stool" || q.kind === "table") && Math.hypot(q.x - X, q.y - Y) < (q.kind === "table" ? 0.6 : 0.65))) continue; /* (no stool in another table or another guest) */ loose("stool", `stool${i}|${k}|${j}`, f, ...s, [0.28, 0.3, 0.28], () => stool(...s, 0.14, 0.3, c)); if (sat) { m.things.at(-1).sat = true; const P = f.p(s[0], 0, s[1]), O = f.p(0, 0, 0); m.people.push({ id: `seat${i}|${k}|${j}`, x: P[0], y: P[1], face: Math.atan2(O[1] - P[1], O[0] - P[0]), pose: "sit", sd }); } }
    }
  });
  return m;
}
const LAMP = [1, 0.86, 0.64], TUBE = [1, 0.97, 0.92]; // (the lamps over a board; what is in a box)
export const BRIGHT = 3; // (the meshes hold a third of the light: a colour ends at 1)
/** The light of the signs at hour h (fronts.js lightOf), added to what is there: {on: over the boards, in their own picture
 *  (art.js signAtlas uv), round: soft light behind letters, on the wall and on the ground before them, rows: for wet.js}. Closed shops are dark. */
export function signLight(boards, h, off, st, base) {
  const down = ground(st, base);
  const on = new Mesh3(), round = new Mesh3(), rows = [], over = (m, b, u0, u1, y0, y1, d, nx, ny, g, uv) => { const P = (i, j) => b.f.p(u0 + ((u1 - u0) * i) / nx, y0 + ((y1 - y0) * j) / ny, d), C = (i, j) => g(i / nx, j / ny).map((v) => v / BRIGHT), T = (i, j) => [uv[0] + ((uv[2] - uv[0]) * i) / nx, uv[1] + ((uv[3] - uv[1]) * j) / ny]; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]; m.quad(...q.map((v) => P(...v)), q.map((v) => C(...v)), 0, uv && q.map((v) => T(...v))); } };
  const hump = (s, t) => Math.sin(Math.PI * s) * Math.sin(Math.PI * t), light = (c) => c[0] * 0.21 + c[1] * 0.72 + c[2] * 0.07;
  for (const b of boards) {
    if (!b.light || !b.uv || (b.by && !openAt(b.by, h, off))) continue;
    const { u0, y0, d, w, h: H, light: k } = b, u1 = u0 + w, y1 = y0 + H, bg = col(b.bg || b.back || "#33302e"), ink = col(b.ink || b.art?.find((q) => q.text && q.col)?.col || "#f4ead2"), glow = k === "box" ? bg : k === "halo" ? TUBE : k === "spot" ? mul(LAMP, 0.4) : ink;
    if (k === "spot") { const n = Math.max(1, Math.round(w / 1.4)), pool = (s, t) => { let v = 0.28; for (let i = 0; i < n; i++) v += 1.3 * Math.exp(-(((s - (i + 0.5) / n) * w) ** 2) / (0.07 + 0.2 * (1 - t))) * (0.12 + 0.88 * t * t); return mul(LAMP, v); }; over(on, b, u0, u1, y0, y1, d + 0.006, n * 4, 4, pool, b.uv); if (b.bare && b.back) over(round, b, u0, u1, y0, y1, d - 0.03, n * 4, 4, (s, t) => pool(s, t).map((v, i) => v * bg[i]), null); }
    else { const g = (KIT.glow[k] ?? 1) * (b.shine ?? 1) * (k === "box" ? 1 / (0.4 + light(bg)) : 1); over(on, b, u0, u1, y0, y1, d + 0.006, 4, 2, k === "box" ? (s, t) => mul(TUBE, g * (0.5 + 0.75 * hump(s, t))) : () => mul(TUBE, g), b.uv); if (b.plate) { if (b.back) over(round, b, u0, u1, y0, y1, d - 0.02, 6, 4, (s, t) => glow.map((v, i) => 1.1 * b.plate * v * bg[i] * (0.35 + hump(s, t))), null); } /* (the letters light their own plate: a black one stays black) */ else if (k !== "box" && (b.back || d < 0.4)) over(round, b, u0 - 0.1, u1 + 0.1, y0 - 0.1, y1 + 0.1, d - 0.03, 6, 4, (s, t) => mul(glow, { front: 0.1, neon: 0.35, halo: 0.8 }[k] * hump(s, t)), null); }
    if (k !== "spot") over(round, b, u0 - 0.45, u1 + 0.45, y0 - 0.45, y1 + 0.45, d + 0.05, 6, 4, (s, t) => mul(glow, 0.07 * (b.plate ?? 1) * hump(s, t)), null); // (what the eye adds round a light)
    if (w > 0.7 && y0 < 7) { const q = b.f.p((u0 + u1) / 2, 0, d); rows.push([q[0], q[1], (y0 + y1) / 2, w, mul(glow, Math.min(1, H))]); }
    if (w > 1 && y0 < 5) lay(round, down, b, u0, u1, d, mul(glow, (0.13 * Math.min(H, 1.5)) / BRIGHT));
  }
  return { on, round, rows };
}
/** A soft patch of light on the ground before a board. */
function lay(m, down, { f }, u0, u1, d, c) { const U = [u0 - 0.8, u0 + 0.3, u1 - 0.3, u1 + 0.8], D = [d - 0.8, d + 0.3, d + 1, d + 1.8, d + 2.6], K = [0, 1, 0.7, 0.35, 0], g = (i, j) => (i % 3 ? mul(c, K[j]) : [0, 0, 0]), P = (i, j) => down(f.p(U[i], 0, D[j])); for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) m.quad(P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), P(i, j), [g(i, j + 1), g(i + 1, j + 1), g(i + 1, j), g(i, j)]); }
/** Where a vehicle of life.js parkedAt stands in the scene: a row for parked.js. */
export function rowOf(st, base, v, n = 0) {
  const s = sgn(v.o > st.mid(v.a) ? "left" : "right"), [dx, dy] = st.f.dir(v.a), [x, y] = st.f.at(v.a, v.o);
  const turn = Math.atan2(dy * s, dx * s) + (v.kind === "cars" ? -Math.PI / 2 : Math.PI) + v.turn, h = (k) => { const X = x + Math.cos(turn) * k, Y = y + Math.sin(turn) * k; return base(X, Y) + st.height(...st.f.inv(X, Y)); };
  const [l, r] = v.kind === "cars" ? [h(-0.8), h(0.8)] : [h(0), h(0)]; return [v.kind, x, y, (l + r) / 2, turn, v.a, v.pick, v.paint, n, (r - l) / 1.6];
}
