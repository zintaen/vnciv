// Animals that notice what comes at them: a dog trots aside, hens scatter with a flap of their wings, ducks paddle off,
// birds take off, circle and come back down. A layer over each animal's own stroll (logic.js animalAt …): an offset from
// where it would be, gone again when it is back. Nothing is asked of a model but its size, so a new one drops in; the
// wings in flight are drawn here (wingGeo), at the model's own shoulders.
import { BufferAttribute, BufferGeometry } from "../../../vendor/three/three.module.js";

/** By habitat slot (systems/animals.js). near: m from a person walking up at which it goes (a runner: × 1.6); clear: m a
 *  vehicle's path may pass it by; v, a: m/s, m/s² of its flight; far: m it goes at least; back: m/s home again; fly, swim, flap. */
export const SHY = {
  dog: { near: 1.3, clear: 1.3, v: 5.5, a: 14, far: 3.5, back: 1.1 },
  chicken: { near: 1.8, clear: 1.5, v: 3.6, a: 14, far: 3, back: 0.6, flap: true },
  duck: { near: 3, clear: 2, v: 1.6, a: 3, far: 5, back: 0.4, swim: true },
  person: { near: 0, clear: 1.1, v: 3.4, a: 12, far: 2.2, back: 1.2 }, // (who stands or walks where a vehicle or a falling motorbike comes: physics/street.js)
  buffalo: { near: 0, clear: -99, v: 4.5, a: 5, far: 12, back: 1.1 }, // (nothing scares it; a blow makes it run: world/beast.js)
  egret: { near: 7, clear: 6, v: 8, a: 6, far: 15, back: 8, fly: true },
};
const AHEAD = 1.4; // s: a vehicle that will be on it within this is seen coming

/** The threat of T [{x, y, vx, vy, L, W: half length and width (0: on foot)}] that animal kind S at (x, y) minds, or null. */
export function threatOf(S, x, y, T) {
  for (const t of T) {
    const dx = x - t.x, dy = y - t.y, d = Math.hypot(dx, dy); if (d > 40) continue;
    const v = Math.hypot(t.vx, t.vy);
    if (!t.L) { if (d < S.near * (v > 3 ? 1.6 : v > 0.3 ? 1 : 0.55)) return t; continue; }
    if (v < 0.5) continue; // (a standing vehicle is furniture)
    const ux = t.vx / v, uy = t.vy / v, ahead = dx * ux + dy * uy, side = Math.abs(-dx * uy + dy * ux);
    if (ahead > -t.L && ahead < t.L + v * AHEAD + 0.5 && side < t.W + S.clear) return t;
  }
  return null;
}
/** One step of animal o (o.st kept on it; o.stay: its place is upset, it keeps off for now) whose stroll has it at base [x, y, heading, speed]; T the threats; free(x, y): it may
 *  stand there; wall(x, y, z): a building is there at height z (a bird rises before it); wet(x, y). → base itself while calm, else its own [x, y, heading, speed, height above ground, flap 0..1]. */
export function react(o, slot, base, T, dt, free, wet = () => false, wall = () => false) {
  const S = SHY[slot]; if (!S) return base;
  let q = o.st; const x = base[0] + (q ? q.x : 0), y = base[1] + (q ? q.y : 0), t = q && q.z > 1.5 ? null : threatOf(S, x, y, T);
  if (!q && !t) return base;
  q ||= o.st = { x: 0, y: 0, z: 0, h: base[2], v: base[3], mode: "", t: 0, dir: 0, n: 0 };
  q.t += dt;
  const ok = (a, r) => { const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; return S.swim ? wet(px, py) : S.fly || (free(px, py) && !wet(px, py)); };
  if (t && (q.mode !== "go" || q.t > 0.35)) { // away from it; from a vehicle also out of its path, to the side it is on
    const v = Math.hypot(t.vx, t.vy) || 1, dx = x - t.x, dy = y - t.y, d = Math.hypot(dx, dy) || 1;
    let a = Math.atan2(dy / d, dx / d);
    if (t.L) { const s = Math.sign(-dx * t.vy + dy * t.vx) || (o.ph > 3 ? 1 : -1); a = Math.atan2(t.vx / v, -t.vy / v) + (s < 0 ? Math.PI : 0); a = Math.atan2(Math.sin(a) + (0.35 * t.vy) / v, Math.cos(a) + (0.35 * t.vx) / v); }
    for (const e of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, Math.PI]) if (ok(a + e, 0.7) && ok(a + e, 1.6)) { a += e; break; }
    q.dir = a; q.mode = "go"; q.t = 0; q.n++;
  }
  const home = Math.hypot(q.x, q.y); let want = q.dir, v = S.v, up = 0;
  if (S.fly) {
    const stay = 9 + ((o.ph || 0) * 1.7) % 9; // s in the air
    if (q.mode === "go" && q.t > 1.5) q.mode = "round";
    if (q.mode === "round") { // round its place, some 20 m out
      const a = Math.atan2(q.y, q.x), s = o.ph > 3 ? 1 : -1; want = a + s * (Math.PI / 2 + Math.max(-0.9, Math.min(0.9, (home - 20) * 0.08)));
      if (q.t > stay && !threatOf({ near: S.near * 1.5, clear: S.clear * 1.5 }, base[0], base[1], T)) { q.mode = "home"; q.t = 0; }
    }
    if (q.mode === "home") { want = Math.atan2(-q.y, -q.x); v = Math.min(S.v, home * 0.7 + 0.8); }
    const top = q.mode === "home" ? Math.min(9, home * 0.45 - 0.3) : 9; up = Math.max(-2.2, Math.min(2.8, (top - q.z) * 1.2));
  } else {
    if (q.mode === "go" && home > 0 && q.t > 0.3 + S.far / S.v) { q.mode = "wait"; q.t = 0; }
    if (q.mode === "home" && o.stay && home > 0.6) { q.mode = "wait"; q.t = 0; }
    if (q.mode === "wait") { v = 0; if (q.t > 2.5 + (o.ph || 0) * 0.4 && !(o.stay && q.t < 30)) { q.mode = "home"; q.t = 0; } }
    if (q.mode === "home") {
      want = Math.atan2(-q.y, -q.x); v = Math.min(S.back, home * 2 + 0.05);
      if (!ok(want, Math.min(0.5, home))) { v = 0; if (q.t > 6) { o.x += q.x; o.y += q.y; q.x = q.y = 0; if (o.off !== undefined) o.st = null; } } // (its way back is shut: it settles where it is)
    } else if (v && !ok(q.dir, 0.45)) { const a = [0.7, -0.7, 1.4, -1.4, 2.2, -2.2].find((e) => ok(q.dir + e, 0.7)); if (a === undefined) v = 0; else q.dir += a; want = q.dir; }
  }
  let e = want - q.h; e = Math.atan2(Math.sin(e), Math.cos(e)); const turn = (S.fly ? (q.mode === "round" ? 2.2 : 6) : 11) * dt;
  if (v > 0.02) q.h += Math.max(-turn, Math.min(turn, e));
  q.v += Math.max(-S.a * dt, Math.min(S.a * dt, v - q.v));
  const step = q.v * dt, dir = S.fly ? q.h : want; // (on the ground it goes the way it means to, its body turning after)
  if (q.mode === "home" && home <= step + (S.fly ? 0.35 : 0.12) && q.z < 0.1) { o.st = null; o.hs = q.h; return base; }
  if (S.fly || v || q.v > 0.05) { /* (home it looks no farther than its place: a tree or post behind that kept it up for good) */ const nx = q.x + Math.cos(dir) * step, ny = q.y + Math.sin(dir) * step; const see = q.mode === "home" ? Math.min(1.5, home) : 1.5; if (S.fly ? !wall(base[0] + nx + Math.cos(dir) * see, base[1] + ny + Math.sin(dir) * see, q.z) || !(up = 2.8) : q.mode === "home" || (!S.swim && !free(base[0] + nx, base[1] + ny) && free(x, y)) ? q.mode === "home" : S.swim === wet(base[0] + nx, base[1] + ny) || (!S.swim && !wet(base[0] + nx, base[1] + ny))) { q.x = nx; q.y = ny; } }
  q.z = Math.max(0, q.z + up * dt);
  const run = q.mode === "go", hop = S.fly ? q.z : run ? Math.abs(Math.sin(q.t * 13)) * (S.flap ? 0.16 : S.swim ? 0 : 0.07) : 0;
  return [base[0] + q.x, base[1] + q.y, q.h, q.v, hop, S.fly ? (q.z > 0.02 || run ? (up < -0.5 ? 0.45 : 1) : 0) : S.flap && run ? 1 : 0];
}

/** One wing (a unit span along +x, chord along z, its root at 0), instanced twice a bird. */
export function wingGeo() {
  const g = new BufferGeometry(), P = [0, 0, 0.42, 0.45, 0.03, 0.5, 1, 0, 0.1, 0, 0, -0.45, 0.5, 0.03, -0.38, 0.95, 0, -0.12], I = [0, 1, 3, 1, 4, 3, 1, 2, 4, 2, 5, 4];
  g.setAttribute("position", new BufferAttribute(new Float32Array(P), 3)); g.setIndex(I); g.computeVertexNormals();
  g.setIndex([...I, ...I.toReversed()]); return g; // (both faces with the upper one's normal: thin feathers let the sky's light through, the underside is no brown of the ground)
}
/** A long body at `was` [x, y, heading] wants to be at `to`: as much of it as takes it no deeper into anybody (deep(x, y, h), m): all, the step without the turn, the turn without the step, or nothing. */
export function keepClear(was, to, deep) {
  const d = deep(...was.slice(0, 3)) + 1e-3; return [to, [to[0], to[1], was[2]], [was[0], was[1], to[2]]].find((q) => deep(...q) <= d) || was.slice(0, 3);
}
