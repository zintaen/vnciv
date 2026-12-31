// The measured streets (web/data/game/measured/<id>.json, listed by place in index.json): streets whose road, kerbs,
// footpaths, fronts and furniture were measured from street photos. This file is their geometry without three.js
// (frame.test.mjs): the street's frame, its cross section and heights, and the cut of the generic scene under it.
// Frame: a = metres along the axis, o = metres to its left (negative: right). Every field of a file is optional.
// systems/street_measured.js draws them with ground.js, fronts.js and things.js.
import { refetch } from "../../../app/refetch.js";
import { loadFaces, loadSigns, noted } from "../../../core/signs.js";
import { form } from "./form.js";
import { setClasses } from "./matter.js";
import { mPerDeg } from "../../../core/util.js";
import { decodeRoads } from "../../../core/roads.js";
import { PAVE, edgeWidth, inRing, ROAD_W } from "../../../core/space.js";

/** m the building over a street's end is cut back behind its drawn front, whose open ground floor needs the room. */
export const DEEP = 6.5;
/** m on each side of a bend over which the street's normal turns. */
const BEND = 8;
export const SIDES = /** @type {const} */ (["left", "right"]);
export const sgn = (side) => (side === "right" ? -1 : 1);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
/** The value at a on points [[a, v], …]; where two points share an a (a jump), hi picks the later one. */
export function lin(p, a, hi = false) {
  if (!p.length) return 0;
  let i = 0;
  while (i < p.length && (hi ? p[i][0] <= a : p[i][0] < a)) i++;
  if (!i) return p[0][1];
  if (i === p.length) return p[i - 1][1];
  const [a0, v0] = p[i - 1], [a1, v1] = p[i];
  return a1 - a0 < 1e-9 ? (hi ? v1 : v0) : v0 + ((v1 - v0) * (a - a0)) / (a1 - a0);
}

/** The frame of an axis [[x, y], …] (m): at(a, o) → [x, y], inv(x, y) → [a, o], dir(a) → the unit vector along it. The normal turns over
 *  BEND m on either side of a bend, so both are continuous and each other's inverse out to about 25 m from the axis.
 *  place [m along, m to the left]: the whole survey moved against its axis (the file's `place`); map: the same without it. */
export function frame(pts, place) {
  if (place) { const map = frame(pts), [p, l] = place, b = map.box, m = Math.hypot(p, l); return { ...map, map, box: [b[0] - m, b[1] - m, b[2] + m, b[3] + m], at: (a, o) => map.at(a + p, o + l), dir: (a) => map.dir(a + p), inv(x, y) { const [a, o] = map.inv(x, y); return [a - p, o - l]; } }; }
  const len = [], U = [], S = [], A = [0];
  for (let i = 1; i < pts.length; i++) { const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1], L = Math.hypot(dx, dy); len.push(L); U.push([dx / L, dy / L]); A.push(A[i - 1] + L); }
  const put = (a, x, y, tx, ty) => { const L = Math.hypot(tx, ty); S.push([a, x, y, -ty / L, tx / L]); };
  put(0, ...pts[0], ...U[0]);
  for (let i = 1; i + 1 < pts.length; i++) {
    const r = Math.min(BEND, len[i - 1] * 0.49, len[i] * 0.49), [x, y] = pts[i], [px, py] = U[i - 1], [qx, qy] = U[i];
    for (let k = 0; k <= 8; k++) { const t = k / 8, u = (1 - t) * (1 - t) * r, v = t * t * r; put(A[i] - r + 2 * r * t, x - px * u + qx * v, y - py * u + qy * v, px * (1 - t) + qx * t, py * (1 - t) + qy * t); }
  }
  put(A[A.length - 1], ...pts[pts.length - 1], ...U[U.length - 1]);
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of S) { box[0] = Math.min(box[0], s[1]); box[1] = Math.min(box[1], s[2]); box[2] = Math.max(box[2], s[1]); box[3] = Math.max(box[3], s[2]); }
  const seg = (a) => { let i = 0; while (i < S.length - 2 && S[i + 1][0] <= a) i++; return i; };
  return {
    length: A[A.length - 1], box,
    at(a, o) { const i = seg(a), p = S[i], q = S[i + 1], t = (a - p[0]) / (q[0] - p[0]); return [p[1] + (q[1] - p[1]) * t + (p[3] + (q[3] - p[3]) * t) * o, p[2] + (q[2] - p[2]) * t + (p[4] + (q[4] - p[4]) * t) * o]; },
    dir(a) { const i = seg(a), p = S[i], q = S[i + 1], t = clamp((a - p[0]) / (q[0] - p[0])), nx = p[3] + (q[3] - p[3]) * t, ny = p[4] + (q[4] - p[4]) * t, L = Math.hypot(nx, ny); return [ny / L, -nx / L]; },
    inv(x, y) {
      let ba = 0, bo = Infinity;
      for (let i = 0; i + 1 < S.length; i++) {
        const p = S[i], q = S[i + 1], qx = x - p[1], qy = y - p[2], dx = q[1] - p[1], dy = q[2] - p[2], ex = q[3] - p[3], ey = q[4] - p[4];
        // the t whose normal line passes through (x, y): cross(q − t·d, n + t·e) = 0
        const c = qx * p[4] - qy * p[3], b = qx * ey - qy * ex - (dx * p[4] - dy * p[3]), k = -(dx * ey - dy * ex);
        let t = -c / b;
        if (Math.abs(k) > 1e-9) for (let n = 0; n < 4; n++) t -= (c + b * t + k * t * t) / (b + 2 * k * t);
        if (!((t >= -1e-6 || !i) && (t <= 1 + 1e-6 || i === S.length - 2))) continue;
        const nx = p[3] + ex * t, ny = p[4] + ey * t, o = ((qx - dx * t) * nx + (qy - dy * t) * ny) / (nx * nx + ny * ny);
        if (Math.abs(o) < Math.abs(bo)) { bo = o; ba = p[0] + (q[0] - p[0]) * t; }
      }
      return [ba, bo];
    },
  };
}

export const STEP = { h: 0.16, d: 0.32 }; // m: a step of a forecourt
const FOOT = 5.5; // m from kerb to fronts where a file says neither
/** One street of a file in the local metres of `origin` ({lat, lon}, or {at(lon, lat) → [x, y]}: a street tile's frame); ends: m of the axis at its two ends that belong
 *  to the streets across. Its lines are point lists [[a, o], …] (lin): `kerb` the kerbs' face with the mouths of the
 *  side streets and the corners at the ends, `base` the kerbs straight on, `edge` where the ground meets the fronts. */
export function street(doc, origin, ends = [6, 6]) {
  const [kx, ky] = origin.at ? [] : mPerDeg(origin);
  const f = frame(doc.axis.map(origin.at ? ([lon, lat]) => origin.at(lon, lat) : ([lon, lat]) => [(lon - origin.lon) * kx, (lat - origin.lat) * ky]), doc.place);
  const a0 = doc.a0 ?? ends[0], a1 = doc.a1 ?? f.length - ends[1], sec = { crown: 0.08, kerb_h: 0.15, kerb_w: 0.2, foot_fall: 0.015, ...(Array.isArray(doc.section) ? doc.section[0] : doc.section) };
  const base = {}, kerb = {}, edge = {}, mouth = {}, drops = {};
  for (const side of SIDES) {
    const s = sgn(side);
    const pts = (doc.kerb_line?.[side] || (doc.kerbs || []).flatMap((k) => (k[side] == null ? [] : [[k.a0 + 3, k[side]], [k.a1 - 3, k[side]]]))).slice().sort((p, q) => p[0] - q[0]);
    base[side] = pts.length ? pts : [[0, s * 4]];
    const K = (a) => lin(base[side], a);
    mouth[side] = (doc.side_streets || []).filter((m) => m.side === side).map((m) => ({ r: Math.min(3.5, (m.a1 - m.a0) / 4), ...m })).sort((p, q) => p.a0 - q.a0);
    // where the ground ends: the fronts, their forecourts, straight on over the mouths
    const F = (doc.fronts || []).filter((q) => q.side === side).map((q) => ({ ...q, e: (q.o ?? K((q.a0 + q.a1) / 2) + s * FOOT) + s * (q.set || 0) })).sort((p, q) => p.a0 - q.a0);
    edge[side] = F.length ? F.flatMap((q) => (q.line ? q.line.map(([a, o]) => [Math.max(q.a0, Math.min(q.a1, a)), o + s * (q.set || 0)]) : [[q.a0, q.e], [q.a1, q.e]])) : doc.section?.foot?.[side] || base[side].map(([a, o]) => [a, o + s * FOOT]);
    // the kerb's face, along a: quarter circles of radius r round into the streets at the ends and into each mouth
    const out = [], R = Math.min(5, (a1 - a0) / 8);
    const arc = (c, da, r, away) => { for (let i = 0; i <= 6; i++) { const t = ((away ? i : 6 - i) / 6) * (Math.PI / 2); out.push([c + da * r * Math.sin(t), K(c) + s * r * (1 - Math.cos(t))]); } };
    const straight = (p, q) => { for (const v of base[side]) if (v[0] > p + 0.1 && v[0] < q - 0.1) out.push(v); };
    const far = (m) => s * Math.max(Math.abs(lin(edge[side], m.a0)), Math.abs(lin(edge[side], m.a1))), gap0 = mouth[side].find((m) => m.a0 <= a0 && m.a1 > a0), gap1 = mouth[side].find((m) => m.a1 >= a1 && m.a0 < a1); // (gap0, gap1: a mouth the street itself begins or ends in)
    const bent = doc.kerb_ends?.[side]; let at = bent?.lo.length ? base[side][0][0] : a0 + R; // (its bends at the ends as they were measured)
    if (gap0) out.push([a0, far(gap0)]); else if (bent?.lo.length) out.push([a0, lin([...bent.lo, base[side][0]], a0)], ...bent.lo.filter(([a]) => a > a0 + 0.1), base[side][0]); else arc(at, -1, R, false);
    for (const m of mouth[side]) {
      if (m !== gap0) { straight(at, m.a0); arc(m.a0, 1, m.r, true); out.push([m.a0 + m.r, far(m)]); }
      if (m === gap1) break;
      out.push([m.a1 - m.r, far(m)]); arc(m.a1, -1, m.r, false);
      at = m.a1;
    }
    const last = base[side].at(-1); if (gap1) out.push([a1, far(gap1)]); else if (bent?.hi.length) { straight(at, last[0]); out.push(last, ...bent.hi.filter(([a]) => a < a1 - 0.1), [a1, lin([last, ...bent.hi], a1)]); }
    else { straight(at, a1 - R); arc(a1 - R, 1, R, true); }
    kerb[side] = out;
    drops[side] = [
      ...(doc.ramps || []).filter((r) => r.side === side).map((r) => [r.a0, r.a1]), // (where they were looked for, a crossing without one keeps its kerb)
      ...(doc.ramps ? [] : doc.zebra || []).filter((z) => Math.abs((s > 0 ? z.o1 : z.o0) - K((z.a0 + z.a1) / 2)) < 2.5 && z.a1 - z.a0 < 6).map((z) => [z.a0, z.a1]),
      ...mouth[side].flatMap((m) => [[m.a0 + 0.3, m.a0 + m.r], [m.a1 - m.r, m.a1 - 0.3]]),
    ];
  }
  const road = PAVE.road(4), KH = sec.kerb_h, roll = doc.profile?.middle, held = !!origin.at && !!roll, dip = (side, a, o) => (roll ? lin(roll, a) * (held ? 1 : 1 - down(side, a, o)) : 0); // (dip: the street's own profile, gone where it meets the streets across; held: there too, those are lifted with it: levelled)
  const kerbH = (side, a) => { let k = 1; for (const [p, q] of drops[side]) k = Math.min(k, clamp((Math.max(p - a, a - q)) / 0.8)); return 0.02 + (KH - 0.02) * smooth(k); };
  /** m from (a, o) to the kerb line of a side. */
  const kerbDist = (side, a, o) => { const P = kerb[side]; let d = Infinity; for (let i = 0; i + 1 < P.length; i++) { const [pa, po] = P[i], [qa, qo] = P[i + 1]; if (pa - a > d || a - qa > d) continue; const da = qa - pa, dn = qo - po, t = clamp(((a - pa) * da + (o - po) * dn) / (da * da + dn * dn || 1)); d = Math.min(d, Math.hypot(pa + da * t - a, po + dn * t - o)); } return d; };
  /** How far (0–1) the ground at (a, o) has come down to the generic street it runs into: the ends and the mouths. */
  let onto = 0; // (down: also what it comes down to: at an end the other street's pavement, at an alley's mouth its carriageway)
  const down = (side, a, o) => {
    const e = 1 - smooth(Math.min(a - a0, a1 - a) / 6); let k = 0;
    for (const m of mouth[side]) k = Math.max(k, (1 - smooth((Math.abs(lin(edge[side], a)) - Math.abs(o)) / 3)) * smooth(Math.min(a - m.a0 + 1, m.a1 + 1 - a)));
    onto = e + k > 0 ? (e * PAVE.walk + k * PAVE.road(6)) / (e + k) + 0.004 : 0; return Math.max(e, k);
  };
  const st = {
    doc, f, a0, a1, held, base, kerb, edge, mouth, drops, sec, kerbH, kerbDist, KW: sec.kerb_w,
    mid: (a) => (lin(base.left, a) + lin(base.right, a)) / 2,
    /** The height (m over the scene's ground) at (a, o); foot: on the footpath side of the kerb (null: by the line). */
    height(a, o, foot = null) {
      const l = lin(base.left, a), r = lin(base.right, a), side = o > (l + r) / 2 ? "left" : "right", s = sgn(side);
      if (!(foot ?? (o - lin(kerb[side], a)) * s > 0)) {
        const t = (2 * o - l - r) / (l - r), k = smooth(Math.min(a - a0, a1 - a) / 6);
        return road - 0.008 + sec.crown * k * Math.max(0, 1 - t * t) + dip(side, a, o);
      }
      const d = Math.min(12, kerbDist(side, a, o)), k = kerbH(side, a), top = road + k + (KH - k) * smooth((d - st.KW) / 1.6) + sec.foot_fall * d;
      const n = down(side, a, o); return top + (onto - top) * n + dip(side, a, o);
    },
    /** How far the steps of a set-back front lift its forecourt at (a, o). */
    rise(a, o) { for (const q of doc.fronts || []) if (q.steps && q.set && a > q.a0 && a < q.a1) { const s = sgn(q.side), d = s * (o - lin(edge[q.side], a)) + q.set; if (d > 0 && d < q.set + 0.5) return STEP.h * Math.min(q.steps, Math.floor(d / STEP.d) + 1); } return 0; },
    contains: (a, o, m = 0) => a > a0 - m && a < a1 + m && o < lin(edge.left, a) + m && o > lin(edge.right, a) - m,
  };
  return st;
}

// --- the cut ----------------------------------------------------------------------------------------------------------
const BUILT = 9; // a building row's source for a measured front (row[1]; the pipeline's own are 0–4)
export const isFront = (row) => row[1] === BUILT;
const LOW = { wall: 0.4, fence: 0.2, hoarding: 0.3 }; // m thick: fronts that are no building
/** A street of a file and how the map's lines lie on it, for the two that move them: {st, near(x, y, m) → m along the OSM axis or
 *  null, own(r, i0): all of a line is on it, mid(a) → the middle between the kerbs, moved([x0, y0, …]) → the line on that
 *  middle, a point every 8 m, wide(a): m between the kerbs}. ends: as street() takes them. */
function onAxis(d, origin, ends) {
  const st = street(d, origin, ends), { f } = st, L = f.length, map = f.map || f; // (the map's lines lie on the axis, wherever the survey is placed)
  const near = (x, y, m) => { const [a, o] = map.inv(x, y); return Math.abs(o) < m && a > -m && a < L + m ? a : null; };
  const own = (r, i0) => { for (let i = i0; i + 1 < r.length; i += 2) if (near(r[i], r[i + 1], 1.5) == null) return false; return true; };
  const mid = (a) => { const p = map.at(a, 0), q = f.at(a, st.mid(clamp(a, st.a0, st.a1))), k = smooth(Math.min(a, L - a) / 12); return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; };
  const moved = (r) => { const A = []; for (let i = 0; i + 1 < r.length; i += 2) A.push(clamp(map.inv(r[i], r[i + 1])[0], 0, L)); const q = [...mid(A[0])]; for (let i = 1; i < A.length; i++) { const n = Math.max(1, Math.ceil(Math.abs(A[i] - A[i - 1]) / 8)); for (let k = 1; k <= n; k++) q.push(...mid(A[i - 1] + ((A[i] - A[i - 1]) * k) / n)); } return q; };
  const wide = (a) => { a = clamp(a, st.a0 + 6, st.a1 - 6); return lin(st.base.left, a) - lin(st.base.right, a); };
  return { st, near, own, mid, moved, wide };
}

export const EASE = 150; // m: from a measured street's level to the terrain around it
/** Do cars stand along both kerbs of street st over most of it? */
const carsBothSides = (st) => SIDES.every((s) => (st.doc.life || []).some((z) => z.set === "along" && z.cap > 4 && ((z.o0 + z.o1) / 2 > st.mid(z.a0) ? "left" : "right") === s));

/** The road file `doc` (web/data/core/roads/<scene>.json, as OSM has it) with the measured streets `docs` in it: their nodes
 *  and edges on the middle between the kerbs, as wide and as busy as measured, and measured: {street: its ends}. Done once,
 *  when the file is built (tools/measured_roads.mjs), so that the 2D map's traffic and the role-play's are the same. */
export function measureRoads(doc, docs) {
  const g = { ...doc, nodes: doc.nodes.slice(), ways: doc.ways.slice(), edges: doc.edges.slice(), measured: {} }, edges = decodeRoads(doc).edges, N = doc.nodes, cm = (l) => l.map((v) => Math.round(v * 100) / 100);
  for (const d of docs) {
    const { st, own } = onAxis(d, doc.origin), { f } = st, L = f.length;
    // the ends: half the widest carriageway of the streets across
    const endAt = (a) => { const [x, y] = f.at(a, 0); let w = 0; for (const e of edges) if (e.cls <= 4 && !own(e.pts, 0)) for (let i = 0; i < e.pts.length; i += 2) if (Math.hypot(e.pts[i] - x, e.pts[i + 1] - y) < 3) w = Math.max(w, edgeWidth(e)); return (w || ROAD_W[3]) / 2; };
    const ends = g.measured[d.id] = [d.a0 ?? endAt(0), d.a1 != null ? L - d.a1 : endAt(L)];
    const { near, mid, moved, wide } = onAxis(d, doc.origin, ends), at = new Map();
    for (let i = 0; i + 1 < N.length; i += 2) { const a = near(N[i], N[i + 1], 1.5); if (a != null) { at.set(i / 2, a); [g.nodes[i], g.nodes[i + 1]] = cm(mid(a)); } }
    g.edges = g.edges.map((e) => {
      if (!at.has(e[0]) || !at.has(e[1]) || !own(e, 3)) return e;
      const q = moved([N[2 * e[0]], N[2 * e[0] + 1], ...e.slice(3), N[2 * e[1]], N[2 * e[1] + 1]]), w = g.ways[e[2]].slice();
      w[9] = Math.round(wide((at.get(e[0]) + at.get(e[1])) / 2) * 10); if (d.busy) w[18] = d.busy; if (carsBothSides(st)) { w[18] ||= 1; w[19] = Math.round(Math.min(325, Math.max(110, w[9] * 5 - 225))); } // (cm: half of what the parked cars leave free, 2.25 m a side with the room a wide car needs beside them)
      return [e[0], e[1], g.ways.push(w) - 1, ...cm(q.slice(2, -2))];
    });
  }
  return g;
}

/** The terrain g(x, y) made level under the measured streets: a height grid holds the roofs too and gave a street that
 *  is level within 0.3 m a hill of 3.8 m. One height for each street (st.level, the lowest of its terrain: roofs only add), its
 *  own profile comes on top (height; one that holds to its ends lifts the land round it too: held); it runs out into the terrain over EASE m. */
export function levelled(streets, g) {
  const flat = streets.map((st) => { const P = [0, st.f.length].map((a) => st.f.at(a, 0)), ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], z = (st.level ??= Array.from({ length: 24 }, (_, i) => g(...st.f.at((st.f.length * i) / 23, 0))).sort((p, q) => p - q)[4]); return { P, z, ux, uy, L2: ux * ux + uy * uy, R: 60 + EASE, up: st.held && ((t) => lin(st.doc.profile.middle, t * st.f.length)) }; });
  return (x, y, h = g(x, y)) => { for (const { P, z, ux, uy, L2, R, up } of flat) { const dx = x - P[0][0], dy = y - P[0][1], t = Math.max(0, Math.min(1, (dx * ux + dy * uy) / L2)), d = Math.hypot(dx - ux * t, dy - uy * t); if (d >= R) continue; const k = Math.min(1, (R - d) / EASE); h += (z + (up ? up(t) : 0) - h) * k * k * (3 - 2 * k); } return h; };
}

/** The scene C with the measured streets `docs` cut into it, before it is built (mode.js): the axis' road rows moved onto
 *  the middle between the kerbs (as the road file's own edges are already: measureRoads), the buildings under the streets
 *  and their fronts dropped, the fronts themselves added as rows (collisions, shadows on the ground, the map).
 *  C.measured (without a street too: the street tiles' ones join it, systems/street_measured.js): {streets, inside(x, y), height(x, y) → m or null}. */
export function cutScene(C, docs) {
  const out = { ...C, roads: (C.roads || []).slice(), filed: C.filed || C.roads }, streets = []; // (filed: as the file has them, for the heights told by row: world/heights.js)
  for (const d of docs) {
    const { st, near, own, mid, moved } = onAxis(d, C.origin, C.coreRoads?.doc.measured?.[d.id]), L = st.f.length; // (no road file: street()'s own ends)
    streets.push(st);
    out.roads = out.roads.map((r) => {
      if (own(r, 1)) { const q = [r[0], ...moved(r.slice(1))]; q.measured = true; return q; }
      const q = r.slice(); let hit = false;
      for (const i of [1, r.length - 2]) { const a = near(r[i], r[i + 1], 1.5); if (a != null && a > 8 && a < L - 8) { [q[i], q[i + 1]] = mid(a); hit = true; } }
      return hit ? q : r;
    });
  }
  const M = out.measured = {
    streets,
    find(x, y, m = 0) { for (const st of streets) { const b = st.f.box; if (x < b[0] - 40 || y < b[1] - 40 || x > b[2] + 40 || y > b[3] + 40) continue; const [a, o] = st.f.inv(x, y); if (st.contains(a, o, m)) return [st, a, o]; } return null; },
    inside: (x, y, m = 0) => !!M.find(x, y, m),
    /** The scene's own street trees [[x, y, …]] that may stay: none within 12 m of a measured street, whose photos show every tree there is. */
    wild: (T) => T.filter((t) => !M.inside(t[0], t[1], 12)),
    level: (g) => { const at = levelled(streets, g); return (x, y) => at(x, y); }, // (the place alone: geom.js buildings() passes a house's row number too, and all Huế hung in the air at it)
    height(x, y) { const h = M.find(x, y); return h && h[0].height(h[1], h[2]) + h[0].rise(h[1], h[2]); },
  };
  cutBuildings(out, streets);
  return out;
}

/** The houses round the corners (doc.side_fronts) as pieces of wall: {p: its row, A → B (scene m, seen from outside), n: outwards,
 *  D: how deep, first: m it starts before its line, so that it meets the corner house; key: its chunk}. */
export function sideLots(st) {
  const out = [];
  (st.doc.side_fronts || []).forEach((s, k) => {
    const P = s.line.map(([a, o]) => st.f.at(a, o)), len = [0]; for (let i = 1; i < P.length; i++) len.push(len[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const at = (t) => { let i = 1; while (i + 1 < P.length && len[i] < t) i++; const q = (t - len[i - 1]) / (len[i] - len[i - 1]); return [0, 1].map((j) => P[i - 1][j] + (P[i][j] - P[i - 1][j]) * q); };
    const home = (st.doc.fronts || []).find((q) => sideAt({ side_fronts: [s] }, q.a0, q) || sideAt({ side_fronts: [s] }, q.a1, q)), want = { west: [1, 0], east: [-1, 0], north: [0, -1], south: [0, 1] }[s.side];
    s.parts.forEach((p, i) => {
      let A = at(p.t0), B = at(p.t1); if (p.t1 - p.t0 < 0.5) return;
      const L0 = Math.hypot(B[0] - A[0], B[1] - A[1]); if (!i && home) { const a = Math.abs(home.a0 - s.line[0][0]) < Math.abs(home.a1 - s.line[0][0]) ? home.a0 : home.a1; A = st.f.at(a, lin(st.edge[home.side], a)); }
      const l = Math.hypot(B[0] - A[0], B[1] - A[1]), first = Math.max(0, l - L0); let n = [(B[1] - A[1]) / l, -(B[0] - A[0]) / l], turn = false; if (n[0] * want[0] + n[1] * want[1] < 0) { [A, B] = [B, A]; n = [-n[0], -n[1]]; turn = true; }
      out.push({ p: { ...p, turn }, A: [A[0] + n[0] * 0.06, A[1] + n[1] * 0.06], B: [B[0] + n[0] * 0.06, B[1] + n[1] * 0.06], n, D: i ? 9 : 2, first, key: `side${k}`, i: k * 40 + i, corner: !i });
    });
  });
  return out;
}
/** Does a row of houses round the corner begin at the end a of a front? */
export const sideAt = (doc, a, q) => (doc.side_fronts || []).some((s) => Math.abs(s.line[0][0] - a) < 0.8 && Math.sign(s.line[0][1]) === sgn(q.side));
/** Is a front only what an open lot (doc.yards) shows itself? */
export const yardAt = (doc, q) => ["fence", "hoarding"].includes(q.kind) && (doc.yards || []).some((y) => y.floor && y.side === q.side && (q.a0 + q.a1) / 2 > Math.min(...y.face.map((v) => v[0])) + 2 && (q.a0 + q.a1) / 2 < Math.max(...y.face.map((v) => v[0])));

/** Where the street has changed since its photos and nobody has taken new ones (the file's `changes` that wait): the stretches of one side. */
const waits = (doc, side) => (doc.changes || []).filter((c) => c.waiting && (!c.side || c.side === side) && (!c.kinds || c.kinds.includes("fronts")));
/** Does (a, o) lie where the houses of such a stretch stood, or in a plain block that stands for a new one (`fronts[].waiting`)? */
export function waitsAt(st, a, o) {
  const side = o > st.mid(a) ? "left" : "right", d = (o - lin(st.edge[side], a)) * sgn(side), q = (st.doc.fronts || []).find((q) => q.side === side && a > q.a0 && a < q.a1);
  return d > -0.5 && d < 10 && !!(q ? q.waiting : waits(st.doc, side).some((c) => a > c.a0 && a < c.a1));
}

/** The buildings that mostly stand where a street and its fronts do go; the others are pushed back behind the fronts.
 *  A front reaches 10 m deep (a block 14, a tower 26), or (30 m at most) as deep as what it replaces. A height that was only guessed (sources
 *  0 and 3) is no more than 3 m over the fronts before it: nothing higher was seen behind them; 8 m behind a wall. */
function cutBuildings(C, streets) {
  const F = streets.flatMap((st) => (st.doc.fronts || []).filter((q) => !yardAt(st.doc, q)).map((q) => ({ st, q, s: sgn(q.side), o: lin(st.edge[q.side], (q.a0 + q.a1) / 2), min: q.depth ?? { block: 14, tower: 26 }[q.kind] ?? 10, stop: 30, low: LOW[q.kind] })));
  // (a stretch that waits for photos: what the scene has there may be gone, so nothing generic stands in its first 10 m)
  for (const st of streets) for (const side of SIDES) for (const { a0, a1 } of waits(st.doc, side)) F.push({ st, q: { side, a0, a1 }, s: sgn(side), o: lin(st.edge[side], (a0 + a1) / 2), min: 10, stop: 30, bare: true });
  for (const f of F) f.deep = f.min;
  // the houses drawn round the corners, and open lots, where (open) no building may stand at all
  const lots = streets.flatMap((st) => [...sideLots(st).filter((l) => !l.corner && !l.p.podium).map(({ A, B, n, D, p }) => [[...A, ...B, B[0] - n[0] * D, B[1] - n[1] * D, A[0] - n[0] * D, A[1] - n[1] * D], p]), ...(st.doc.yards || []).filter((y) => y.floor).map((y) => [y.floor.quad.flatMap(([a, o]) => st.f.at(a, o)), null])]);
  const keep = (r) => {
    const own = r;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 2; i + 1 < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); }
    for (const st of streets) {
      const b = st.f.box; if (x1 < b[0] - 60 || y1 < b[1] - 60 || x0 > b[2] + 60 || y0 > b[3] + 60) continue;
      let n = 0, on = 0, open = 0, cap = 0, left = 0, bare = false;
      const deep = new Map();
      for (let x = x0 + 0.5; x < x1; x += 1.5) for (let y = y0 + 0.5; y < y1; y += 1.5) {
        if (!inRing(r, x, y, 2)) continue;
        const [a, o] = st.f.inv(x, y);
        n++; if (o > 0) left++;
        if (lots.some(([p, row]) => !row && inRing(p, x, y, 0))) open++;
        if (st.contains(a, o) || lots.some(([p]) => inRing(p, x, y, 0))) on++;
        for (const f of F) if (f.st === st && a > f.q.a0 && a < f.q.a1) {
          const d = (o - f.o) * f.s;
          if (d < -1 || d > 45) continue;
          if (f.bare) { bare = true; if (d >= 0 && d < f.min && !F.some((g) => !g.bare && g.st === st && g.q.side === f.q.side && a > g.q.a0 && a < g.q.a1)) on++; continue; }
          cap = Math.max(cap, f.low ? 8 : topOf(f.q) + 3);
          if (f.low) continue;
          if (d >= 0 && d < f.min) on++;
          const e = deep.get(f) || deep.set(f, [Infinity, 0]).get(f); e[0] = Math.min(e[0], d); e[1] = Math.max(e[1], d);
        }
      }
      if (on > n * 0.3 || open > 8) { for (const [f, e] of deep) f.deep = Math.max(f.deep, e[1]); return null; }
      for (const [f, e] of deep) f.stop = Math.min(f.stop, Math.max(f.min, e[0] - 0.1));
      if (!cap && !on && !bare) continue;
      r = r.slice(); r.of = own.of || own; // (of: the row it was)
      if ((cap || !bare) && (r[1] === 0 || r[1] === 3 || r[1] === 5) && r[0] > cap * 10) r[0] = Math.round(cap * 10);
      const side = left * 2 > n ? "left" : "right", s = sgn(side);
      for (let i = 2; i + 1 < r.length; i += 2) {
        const [a, o] = st.f.inv(r[i], r[i + 1]);
        if (a < st.a0 || a > st.a1) continue;
        let e = lin(st.edge[side], a) + s * 0.6;
        for (const f of F) if (f.st === st && f.q.side === side && !f.low && a > f.q.a0 - 0.5 && a < f.q.a1 + 0.5) e = s * Math.max(s * e, s * f.o + f.min);
        if (o * s < e * s) [r[i], r[i + 1]] = st.f.at(a, e);
      }
    }
    return r;
  };
  // the buildings over a street's end are as high as they were measured, and DEEP behind their drawn front
  for (const st of streets) for (const q of st.doc.across || []) {
    if (q.top == null && q.roof == null) continue; // (seen, not measured: the map's own building stays)
    const [[a0, o0], [a1, o1]] = q.line, M = st.f.at((a0 + a1) / 2, (o0 + o1) / 2), N = st.f.at(st.f.length / 2, 0), L = Math.hypot(a1 - a0, o1 - o0); let P = st.f.at((a0 + a1) / 2 + ((o1 - o0) / L) * 4, (o0 + o1) / 2 - ((a1 - a0) / L) * 4); // (4 m behind the front)
    if (Math.hypot(P[0] - N[0], P[1] - N[1]) < Math.hypot(M[0] - N[0], M[1] - N[1])) P = [2 * M[0] - P[0], 2 * M[1] - P[1]];
    const A = st.f.at(a0, o0), B = st.f.at(a1, o1), l = Math.hypot(B[0] - A[0], B[1] - A[1]), n = [(P[0] - M[0]) / 4, (P[1] - M[1]) / 4]; // (n: away from the street)
    const back = (p) => { for (let i = 0; i + 1 < p.length; i += 2) { const d = (p[i] - A[0]) * n[0] + (p[i + 1] - A[1]) * n[1]; if (d > -2 && d < DEEP && Math.abs(((p[i] - A[0]) * (B[0] - A[0]) + (p[i + 1] - A[1]) * (B[1] - A[1])) / l - l / 2) < l / 2 + 60) { p[i] += n[0] * (DEEP - d); p[i + 1] += n[1] * (DEEP - d); } } return p; };
    // (a tower on a wide base lies inside the base's outline too: the smallest outline there is the one measured)
    const spread = (r) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 2; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); y0 = Math.min(y0, r[i + 1]); y1 = Math.max(y1, r[i + 1]); } return (x1 - x0) * (y1 - y0); };
    const own = [...(C.buildings || []), ...(C.buildings_ms || [])].filter((r) => inRing(r, P[0], P[1], 2)).sort((p, r) => spread(p) - spread(r))[0];
    for (const k of ["buildings", "buildings_ms"]) C[k] = C[k]?.map((r) => (r === own ? Object.assign([Math.round((q.roof ?? q.top) * 10), 1, ...back(r.slice(2))], { of: r }) : r));
  }
  C.buildings = (C.buildings || []).map(keep).filter(Boolean);
  if (C.buildings_ms) C.buildings_ms = C.buildings_ms.map(keep).filter(Boolean);
  for (const [p, row] of lots) if (row) C.buildings.push([Math.round(row.top * 10), BUILT, ...p]);
  for (const f of F) {
    if (f.bare) continue;
    f.q.depth ??= f.low ?? Math.min(f.deep, f.stop);
    const P = (a, d) => f.st.f.at(a, f.o + f.s * d);
    C.buildings.push([Math.round(topOf(f.q) * 10), BUILT, ...P(f.q.a0, 0), ...P(f.q.a1, 0), ...P(f.q.a1, f.q.depth), ...P(f.q.a0, f.q.depth)]);
  }
}
/** The height of a front (m): measured, or from its storeys. */
export const topOf = (q) => q.top ?? (LOW[q.kind] ? 3 : (q.h0 ?? 4.2) + (q.h ?? 3.4) * Math.max(0, (q.storeys ?? 3) - 1) + 0.9);

const JOIN = 18, BIT = 0.5; // m: over which a side street turns from its measured kerbs into the map's; the pieces it is cut into on the way
/** The rows whose end lies in a measured mouth, led from the middle and the width between its kerbs (`side_streets[].road`) over JOIN m into
 *  their own: pieces of BIT m, whose widths differ by a few centimetres, `lead` (1–0) telling how far each is still the measured street's (its colours: systems/ground.js). whole: the led line in one piece (for the markings). */
function joinRoads(rows, M, whole) {
  for (const { f, mouth } of M.streets) for (const side of SIDES) for (const m of mouth[side]) {
    if (!m.road || m.o1 == null) continue;
    const C = f.at((m.road[0] + m.road[1]) / 2, m.o1), wide = m.road[1] - m.road[0]; let best = null, D = 5;
    rows.forEach((r, n) => { if (r[0] > 4) return; for (const end of [false, true]) { const i = end ? r.length - 2 : 1, d = Math.hypot(r[i] - C[0], r[i + 1] - C[1]); if (d < D) { D = d; best = [n, end]; } } });
    if (!best) continue;
    // the line from the mouth outwards, over as many of its pieces (streets.js cuts it by fitted width) as the way takes
    const chain = [rows[best[0]]], pts = (r, turn) => { const P = []; for (let i = 1; i + 1 < r.length; i += 2) P.push([r[i], r[i + 1]]); return turn ? P.reverse() : P; }, Q = [], src = (r) => r.src || r;
    let line = pts(chain[0], best[1]), len = 0; const far = Math.max(6, Math.hypot(line[0][0] - C[0], line[0][1] - C[1])); // (its first metres, on the measured ground, are all measured)
    for (let r = chain[0]; r;) {
      const w = r.w ?? ROAD_W[r[0]]; if (!Q.length) Q.push([...line[0], w, 0, r]);
      for (let i = 1; i < line.length; i++) { const [p, q] = [line[i - 1], line[i]], d = Math.hypot(q[0] - p[0], q[1] - p[1]), n = len > far + JOIN ? 1 : Math.max(1, Math.ceil(d / BIT)); for (let k = 1; k <= n; k++) Q.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n, w, len + (d * k) / n, r]); len += d; }
      if (len > far + JOIN) break;
      const e = line.at(-1), at = (n, i) => Math.hypot(n[i] - e[0], n[i + 1] - e[1]) < 0.05; r = rows.find((n) => !chain.includes(n) && src(n) === src(r) && (at(n, 1) || at(n, n.length - 2)));
      if (r) { line = pts(r, !at(r, 1)); chain.push(r); }
    }
    const F = Q[Math.min(Q.length - 1, 8)], L = Math.hypot(F[0] - Q[0][0], F[1] - Q[0][1]) || 1, nx = (Q[0][1] - F[1]) / L, ny = (F[0] - Q[0][0]) / L, off = (C[0] - Q[0][0]) * nx + (C[1] - Q[0][1]) * ny;
    const end = len > far + 1 ? Math.min(JOIN, len - far) : 1, at = Q.map(([x, y, w, s, r]) => { const k = 1 - smooth((s - far) / end); return [x + nx * off * k, y + ny * off * k, w + (wide - w) * k, k, r, w]; });
    const row = (P, w, r, w0, k = 0) => { const q = [r[0]]; for (const p of best[1] ? P.slice().reverse() : P) q.push(p[0], p[1]); q.w = w; q.src = src(r); if (k) q.lead = k; if (r.room != null) q.room = Math.max(0, r.room - Math.max(0, w - w0) / 2); return q; }, out = [];
    if (whole) out.push(row(at, Math.min(at.at(-1)[2], wide), chain[0], wide));
    else for (let i = 0; i + 1 < at.length;) { if (at[i][3]) { out.push(row([at[i], at[i + 1]], (at[i][2] + at[i + 1][2]) / 2, at[i + 1][4], at[i + 1][5], at[i][3])); i++; continue; } let n = i + 1; while (n + 1 < at.length && at[n + 1][4] === at[n][4]) n++; out.push(row(at.slice(i, n + 1), at[n][5], at[n][4], at[n][5])); i = n; }
    rows = rows.filter((r) => !chain.includes(r)).concat(best[1] ? out.reverse() : out);
  }
  return rows;
}

/** The road pieces the generic ground still draws: none of the measured streets' own, the others up to their edge, led into its mouths. */
export function trimRoads(rows, M, whole = false) {
  if (!M) return rows;
  const out = [];
  for (const r of rows) {
    if ((r.src || r).measured) continue;
    if (!M.streets.some(({ f: { box: b } }) => { for (let i = 1; i + 1 < r.length; i += 2) if (r[i] > b[0] - 60 && r[i] < b[2] + 60 && r[i + 1] > b[1] - 60 && r[i + 1] < b[3] + 60) return true; return false; })) { out.push(r); continue; }
    let q = null;
    const start = (x, y) => { q = [r[0], x, y]; for (const k of ["w", "room", "src", "soft", "top", "cut"]) if (k in r) q[k] = r[k]; out.push(q); };
    for (let i = 1; i + 3 < r.length; i += 2) {
      const n = Math.max(1, Math.ceil(Math.hypot(r[i + 2] - r[i], r[i + 3] - r[i + 1])));
      let cut = false; for (let k = 0; k <= n && !cut; k++) cut = M.inside(r[i] + ((r[i + 2] - r[i]) * k) / n, r[i + 1] + ((r[i + 3] - r[i + 1]) * k) / n, 0.5);
      if (!cut) { if (!q) start(r[i], r[i + 1]); q.push(r[i + 2], r[i + 3]); continue; }
      for (let k = 0; k < n; k++) { // (metre by metre up to the edge)
        const P = (j) => [r[i] + ((r[i + 2] - r[i]) * j) / n, r[i + 1] + ((r[i + 3] - r[i + 1]) * j) / n], p = P(k), e = P(k + 1);
        if (M.inside(...p, 0.5) || M.inside(...e, 0.5)) { q = null; continue; }
        if (!q) start(...p);
        q.push(...e);
      }
    }
  }
  return joinRoads(out, M, whole);
}

const files = new Map(); // (each file is asked for once)
const get = (url) => { if (!files.has(url)) files.set(url, refetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); }).catch((e) => { files.delete(url); throw e; })); return files.get(url); };
/** One measured street's file whole (two files a street: its ground and things, its fronts), a copy of the caller's own. */
export async function loadStreet(name, base) {
  const [a, b, c] = await Promise.all([get(`${base}${name}.json`), get(`${base}${name}.fronts.json`), get(`${base}classes.json`)]); setClasses(c);
  return form(structuredClone({ ...a, ...b, file: name }));
}
/** The same to be drawn: with its signs' faces, which go into the street's atlas (art.js plate). On the page, not in a worker: they need its fonts. */
export async function drawnStreet(name, base) {
  const d = await loadStreet(name, base);
  if (d.signs?.length) await loadSigns().then(() => loadFaces(d.signs.map((s) => noted(s)?.[0]).filter(Boolean))).catch((e) => console.warn("game: the signs' faces", e));
  return d;
}
/** The measured streets whose middle ([lon, lat], reach m) `near` accepts (index.json) → [name]; none when there is no list. */
export async function streetsAt(near, base) {
  try { return Object.entries((await get(`${base}index.json`)).streets).filter(([, p]) => near(...p)).map(([n]) => n); } catch (e) { console.warn("game: no measured streets", e); return []; }
}
/** Those of a scene square ({lon, lat, half_m}: a row of the manifest): their files. */
export async function loadMeasured(c, base) {
  const [kx, ky] = mPerDeg(c), names = await streetsAt((lon, lat) => Math.max(Math.abs(lon - c.lon) * kx, Math.abs(lat - c.lat) * ky) < c.half_m, base);
  try {
    return await Promise.all(names.map((n) => drawnStreet(n, base)));
  } catch (e) { console.warn("game: a measured street", e); return []; }
}
