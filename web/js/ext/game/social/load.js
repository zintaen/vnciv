// What somebody carries (a shoulder pole with its baskets, a stick, a hoe, a baton, an umbrella) is a thing of its own once
// they fall: it drops beside them, lies on the ground, and they take it up again as they do their hat (hats.js stepHat).
// n.load: {bare: it is off, id, parts: its pieces (world/debris.js), hatPiece: the first of them, fetch, hatLeft}.
import { Mesh, BufferAttribute, BufferGeometry, Box3, Matrix4, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { GRAB, ON } from "./hats.js";

export const HELD = /^prop_(ganh|cane|hoe|baton)$/, UMBRELLA = "umbrella";
const V2 = new Vector3(), D = new Vector3(), M0 = new Vector3(), UP = new Vector3(0, 1, 0), Q3 = new Quaternion(), V = new Vector3(), C = new Vector3(), P = new Vector3(), S = new Vector3(), Q = new Quaternion(), Q2 = new Quaternion(), LEVEL = new Quaternion(), SLACK = 0.04, ss = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

/** The thing figure c holds now (as last drawn), or null. */
export const heldBy = (c) => { for (const [p, o] of c?.propObjs || []) if (o.visible && HELD.test(p)) return p; return null; };

const splits = new WeakMap();
/** A shoulder pole's geometry as {pole, sides: [{basket, cords, rim}]} (rim: the height the cords come up from), by its pieces' shape: the cords are its long upright triangles. */
export function split(g) {
  if (splits.has(g)) return splits.get(g);
  const a = g.attributes.position, I = g.index, n = I ? I.count : a.count, at = (i) => (I ? I.getX(i) : i); let top = -1e9, low = 1e9; for (let i = 0; i < a.count; i++) { top = Math.max(top, a.getY(i)); low = Math.min(low, a.getY(i)); }
  const H = top - low, got = { pole: [], b0: [], c0: [], b1: [], c1: [] };
  for (let i = 0; i < n; i += 3) {
    const t = [at(i), at(i + 1), at(i + 2)], y = t.map((v) => a.getY(v)), hi = Math.max(...y), lo = Math.min(...y), z = t.reduce((s, v) => s + a.getZ(v), 0);
    got[lo > top - 0.1 * H ? "pole" : `${hi - lo > 0.4 * H ? "c" : "b"}${z > 0 ? 1 : 0}`].push(...t);
  }
  const part = (list) => { const o = new BufferGeometry(); for (const k in g.attributes) o.setAttribute(k, g.attributes[k]); o.setIndex(new BufferAttribute(a.count > 65535 ? new Uint32Array(list) : new Uint16Array(list), 1)); o.userData = g.userData; o.boundingBox = new Box3(); for (const v of list) o.boundingBox.expandByPoint(V.fromBufferAttribute(a, v)); return o; };
  const r = { pole: part(got.pole), sides: [0, 1].map((k) => { const cords = part(got[`c${k}`]); return { basket: part(got[`b${k}`]), cords, rim: cords.boundingBox.min.y, top: cords.boundingBox.max.y }; }) }; splits.set(g, r); return r;
}
/** The cords of basket b, k 0 (slack, on the fruit) … 1 (taut, up to the pole); to: the point of the pole they go up to (world). */
const cords = (b, k, to) => { const c = b.cords, m = b.mid || M0; V2.set(m.x, b.rim, m.z); c.quaternion.identity(); if (to) { D.copy(to).sub(b.p).applyQuaternion(Q3.copy(b.q).invert()).divide(b.mesh.scale).add(m).sub(V2); const l = D.length(); k = (l * b.mesh.scale.y) / b.long; if (k > SLACK) c.quaternion.setFromUnitVectors(UP, D.divideScalar(l)); } const s = Math.max(SLACK, Math.min(1.2, k)); c.scale.y = s; c.position.copy(V2).sub(m).sub(V2.multiply(c.scale).applyQuaternion(c.quaternion)); };

/** n's thing `id` drops: o is the object as it is drawn on them (its world place counts); (vx, vy): the way they are thrown. add: debris.add. near: who else stands there [[x, y], …]; shut(x, y, r): a trunk or a wall is there. → n.load */
export function dropLoad(n, id, o, vx, vy, add, near = [], shut = () => false) {
  o.updateWorldMatrix(true, false); o.matrixWorld.decompose(P, Q, S); const p = P.clone(), q = Q.clone(), s = S.clone(), r = V.set(-1, 0, 0).applyQuaternion(q).setY(0).normalize(), way = vx * r.x - vy * r.z;
  const reach = o.geometry && id === "prop_ganh" ? 0.7 : 0.2, first = way > 0.5 ? -0.8 : 1.9, gap = (v) => { let m = 9; for (const t of [0.1, 0.2, 0.3, 0.45, 0.8]) for (const e of [-1, -0.5, 0, 0.5, 1]) { const x = p.x + r.x * v * t + r.z * e * reach, y = -(p.z + r.z * v * t - r.x * e * reach); for (const [X, Y] of near) m = Math.min(m, Math.hypot(x - X, y - Y)); if (t > 0.1 && shut(x, y, Math.abs(e) === 1 ? reach * 0.35 : 0.03)) m = Math.min(m, 0.2); if (v !== first) m = Math.min(m, Math.hypot(x - n.x - vx * t, y - n.y - vy * t) + (t < 0.25 ? 0.3 : 0.15)); } return m; };
  const side = [first, first / 3, -first / 3, -first].map((v) => [v, Math.min(0.55, gap(v))]).reduce((a, b) => (b[1] > a[1] + 0.02 ? b : a))[0] /* (nor through who stands beside them, nor into a trunk) */, vel = new Vector3(r.x * side, 0.4, r.z * side), L = { bare: true, id, parts: [], hatPiece: null, fetch: null, hatLeft: false }; // (off the shoulder it lay on, clear of where they fall; thrown to that side themselves, they leave it behind)
  const piece = (g, more = {}, w = [0, 0, 0]) => { const mesh = new Mesh(g, o.material), mid = g.boundingBox.getCenter(new Vector3()); mesh.name = "_loose_load"; mesh.position.copy(p); mesh.quaternion.copy(q); mesh.scale.copy(s); if (more.cords) { more.cords = new Mesh(more.cords, o.material); mesh.add(more.cords); cords({ ...more, mid: null }, 0); } L.parts.push(Object.assign(add({ mesh, own: false, kind: "load", whose: n.id, mu: 0.9, v: vel, w: new Vector3(...w), ...more }), { mid })); };
  if (id === "prop_ganh") { const G = split(o.geometry); piece(G.pole); for (const e of G.sides) piece(e.basket, { cords: e.cords, rim: e.rim, long: (e.top - e.rim) * s.y, on: 1 }); }
  else if (o.userData.piece) L.parts.push(Object.assign(add({ ...o.userData.piece(), kind: "load", whose: n.id, mu: 0.7, v: vel.setY(1), w: new Vector3() }), { mid: o.userData.mid }));
  else { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); piece(o.geometry, {}, [q.x > 0 ? 1.5 : -1.5, 0, 1]); }
  L.hatPiece = L.parts[0]; return (n.load = L);
}

/** Where they stand to take the pole up, and which way they look: beside it, between the two baskets, the pole by their right hand, where there is room to stand (room(x, y, r)); via: round a basket's end first. null: any side does (a thing for one hand). */
export function spotOf(L, x, y, room = null) {
  const [pole, a, b] = L.parts; if (!b) return null; if (L.fetch?.spot && L.fetch.k != null) return L.fetch.spot;
  let ux = b.p.x - a.p.x, uy = -(b.p.z - a.p.z); const d = Math.hypot(ux, uy) || 1; ux /= d; uy /= d; const l = V.set(0, 0, 1).applyQuaternion(pole.q), t = Math.sign(l.x * ux - l.z * uy) || 1, f = Math.hypot(l.x, l.z); if (f > 0.9 && Math.abs(l.x * ux - l.z * uy) > 0.8) { ux = (l.x * t) / f; uy = (-l.z * t) / f; } const mx = (a.p.x + b.p.x) / 2, my = -(a.p.z + b.p.z) / 2, right0 = (pole.p.x - mx) * uy - (-pole.p.z - my) * ux; if (right0 < 0) { ux = -ux; uy = -uy; }
  const at = (ux, uy) => { const off0 = Math.max(-1.1, Math.min(0.8, (pole.p.x - mx) * uy - (-pole.p.z - my) * ux - 0.33)), X = mx + uy * off0, Y = my - ux * off0, along = (x - X) * ux + (y - Y) * uy, off = -(x - X) * uy + (y - Y) * ux, s = off > -0.2 ? 1 : -1, via = [X - uy * s * 0.85, Y + ux * s * 0.85]; // (off: to their left)
    return { x: X, y: Y, dir: [ux, uy], ok: !room || room(X, Y, 0.25), via: Math.abs(along) > 0.25 && (Math.abs(off) < 0.7 || Math.abs(along) > 0.9) && (!room || room(...via, 0.25)) ? via : null }; }, p = at(ux, uy);
  if (p.ok) return p; const q = at(-ux, -uy); return q.ok ? q : p; // (a trunk between the baskets: from the pole's other side)
}
/** The heading somebody at (x, y) stands in with a shoulder pole on, who looked along `from` and would look along yaw: turned aside as little as it takes so that neither basket hangs in one of near [[x, y], …] nor where it is shut(x, y) (a trunk), and step (rad) further towards it, round the side on which the pole goes through none of them; no way round: they stay as they stand. */
export function poleHeading(x, y, from, yaw, near, shut = () => false, step = 9) {
  const room = (h) => { let m = 9; for (const s of [1, -1]) { const X = x + s * 0.7 * Math.sin(h), Y = y - s * 0.7 * Math.cos(h); if (shut(X, Y) || shut(x + s * 0.95 * Math.sin(h), y - s * 0.95 * Math.cos(h))) m = Math.min(m, 0.3); for (const [a, b] of near) m = Math.min(m, Math.hypot(X - a, Y - b)); } return m; }, here = room(from), wrap = (v) => Math.atan2(Math.sin(v), Math.cos(v));
  const way = (h) => { const d = wrap(h - from), ok = (d) => { const n = Math.ceil(Math.abs(d) / 0.15); for (let i = 1; i <= n; i++) if (room(from + (d * i) / n) < Math.min(here - 0.02, 0.5)) return false; return true; }; return ok(d) ? d : ok(d - Math.sign(d || 1) * 2 * Math.PI) ? d - Math.sign(d || 1) * 2 * Math.PI : null; };
  let best = 0, most = here; for (const t of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.57, -1.57]) { const r = room(yaw + t); if (r <= most && r <= 0.55) continue; const d = way(yaw + t); if (d == null) continue; most = r; best = d; if (r > 0.55) break; }
  return from + Math.max(-step, Math.min(step, best));
}
/** The parts at k (GRAB … ON) of taking them up. o: the thing as it will hang on them (hidden still); ground(x, z); hand: [x, y, z] of the hand that has it. */
export function liftLoad(L, k, o, ground, hand) {
  if (o) { o.updateWorldMatrix(true, false); o.matrixWorld.decompose(P, Q, S); }
  for (const b of L.parts) { b.from ||= { p: b.p.clone(), q: b.q.clone(), g: b.p.y - ground(b.p.x, b.p.z) }; b.still = true; b.age = 0; } if (!o) return;
  const grip = ss((k - GRAB) / 0.1), [pole, ...sides] = L.parts;
  if (!sides.length) { pole.q.copy(pole.from.q).slerp(Q, grip); pole.p.lerpVectors(pole.from.p, P.copy(pole.mid).applyMatrix4(o.matrixWorld), grip); return; }
  // the pole goes with the hand: up beside them, level, over the shoulder and down on to it; the baskets stand until their cords draw them up, and swing in under its ends
  const [dx, dy] = L.fetch?.dir || [0, -1], put = ss((k - 0.69) / (ON - 0.7)), yaw = Math.atan2(dx, -dy), flip = V.set(0, 0, 1).applyQuaternion(pole.from.q).dot(C.set(dx, 0, -dy)) < 0; // (flip: it lies the other way round; both its ends are alike)
  Q2.setFromAxisAngle(V.set(0, 1, 0), yaw).slerp(Q, put); P.copy(pole.mid).applyMatrix4(o.matrixWorld); if (hand) { const rx = dy, rz = dx, a = (P.x - hand[0]) * dx - (P.z - hand[2]) * dy; C.set(hand[0] + rx * 0.05 + a * dx, Math.max(hand[1] + 0.02, ground(hand[0], hand[2]) + pole.from.g), hand[2] + rz * 0.05 - a * dy); P.lerp(C, 1 - put); } C.copy(P);
  pole.p.copy(pole.from.p).lerp(C, grip); pole.q.copy(pole.from.q).slerp(flip ? Q.copy(Q2).multiply(LEVEL.setFromAxisAngle(V.set(0, 1, 0), Math.PI)) : Q2, grip); LEVEL.identity();
  sides.forEach((b, i) => {
    const to = flip ? sides[1 - i] : b; P.copy(to.mid).sub(pole.mid).multiply(S).applyQuaternion(Q2).add(C); const y0 = ground(b.p.x, b.p.z) + b.from.g, e = Math.max(ss((P.y - y0 + 0.12) / 0.42), ss((k - ON + 0.12) / 0.11)); b.q.copy(b.from.q).slerp(Q2, e); b.p.lerpVectors(b.from.p, P, e); b.p.y = Math.max(ground(b.p.x, b.p.z) + b.from.g, P.y);
    P.set(0, to.rim + to.long / S.y - pole.mid.y, (to.mid.z - pole.mid.z) * (flip ? -1 : 1)).multiply(S).applyQuaternion(pole.q); P.add(pole.p); cords(b, 0, P); // (to where they hang from the pole)
  });
}
/** What lies there lies in nobody: discs [x, y, r] of who fell push their thing aside. free(x, y): there is room. */
export function pushAside(parts, discs, dt, free = () => true) {
  for (const b of parts) { if (b.from) continue; const long = b.h[0] > 0.4 && b.h[1] < 0.1 ? 0 : b.h[2] > 0.4 && b.h[0] < 0.1 ? 2 : -1, r = long < 0 ? Math.min(b.h[0], b.h[2]) : 0.03, n = long < 0 ? [0] : [-1, -0.5, 0, 0.5, 1]; let best = 0, bx = 0, by = 0;
    for (const t of n) { V.set(0, 0, 0); if (t) V.setComponent(long, b.h[long] * t).applyQuaternion(b.q); const x = b.p.x + V.x, y = -b.p.z - V.z; for (const [X, Y, R] of discs) { const d = Math.hypot(x - X, y - Y), in_ = r + R - d; if (in_ > best) { best = in_; bx = d > 1e-3 ? (x - X) / d : 1; by = d > 1e-3 ? (y - Y) / d : 0; } } }
    if (best > 0.005) { const k = Math.min(best, 1.5 * dt), x = b.p.x + bx * k, y = -b.p.z + by * k; if (free(x, y)) { b.p.x = x; b.p.z = -y; b.still = false; } } }
}
/** Struck while it was on its way up: it falls again from where it is. */
export function letGo(L) { for (const b of L.parts) if (b.from) { b.from = null; b.still = false; b.v.set(0, 0, 0); b.w.set(0, 0, 0); if (b.cords) cords(b, 0); } }
