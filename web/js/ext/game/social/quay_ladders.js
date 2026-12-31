// The iron ladders on quays too high to climb out of the water at (climb.js REACH): at most one a cell of CELL m, on the straight upright piece of wall nearest to the cell's middle, so the same quay has the same ladders
// for everybody. No map has them: all assumed (.assumed), so that nobody who falls in is left in the water (owner, 2026-12-30). ladderIn() is pure; class Ladders looks at a cell now and then round the player and draws them all in one call.
import { CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { OFF, REACH, RUNG } from "../climb.js";
import { edgeAt, shore } from "./swim.js";

export const CELL = 36, HIGHEST = 9; // m; m of wall over the water: higher ones are dams and cliffs
const GRID = 3, SEEN = 200, HALF = 0.33, UNDER = 1.1, MOST = 60 * 40; // m between the places looked at; m: how far they are kept; half a ladder's width; m it goes on under the water (the feet find a rung)

/** The ladder of the cell (i, j), or null: {x, y, z: the edge, wl: the water, yaw, at, ground, ladder: true, assumed: true}. env as bankFrom's (swim.js). */
export function ladderIn(i, j, env) {
  const { water, solid } = env.swim, n = CELL / GRID, P = [], cx = (i + 0.5) * CELL, cy = (j + 0.5) * CELL, wet = new Map(), is = (x, y) => { const k = `${x} ${y}`; let v = wet.get(k); if (v === undefined) wet.set(k, (v = water(x, y) != null)); return v; };
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const x = i * CELL + (a + 0.5) * GRID, y = j * CELL + (b + 0.5) * GRID; if (is(x, y)) [[1, 0], [0, 1], [-1, 0], [0, -1]].forEach(([u, v], q) => { if (!is(x + u * GRID, y + v * GRID)) P.push([Math.hypot(x - cx, y - cy), x, y, (q * Math.PI) / 2]); }); }
  P.sort((a, b) => a[0] - b[0]);
  for (const [, x0, y0, a0] of P.slice(0, 12)) {
    const b0 = shore(water, x0, y0, Math.cos(a0), Math.sin(a0), 0, GRID); if (b0 == null) continue; const F = edgeAt(x0, y0, a0, b0, env, 1); if (!F) continue;
    const [x, y] = F.at(-0.6), a = F.yaw - Math.PI / 2, b = shore(water, x, y, Math.cos(a), Math.sin(a), 0, 1.2), E = b == null ? null : edgeAt(x, y, a, b, env, 1), wl = water(x, y); if (!E || wl == null) continue; // (once more square to it)
    const up = E.z - wl, c = Math.cos(E.yaw - Math.PI / 2), s = Math.sin(E.yaw - Math.PI / 2); if (up < REACH * 0.8 || up > HIGHEST) continue; // (0.8: a child's reach)
    // upright and straight for its width and a hand more, deep before it, nothing in the way of whoever climbs
    if ([-0.45, 0, 0.45].some((o) => { const at = (m) => [E.x + c * m - s * o, E.y + s * m + c * o]; return water(...at(-0.08)) == null || water(...at(0.12)) != null || Math.abs(env.ground(...at(0.15)) - E.z) > 0.08 || [-0.25, -0.6, -1].some((m) => wl - (env.ground(...at(m)) ?? -9) < 1) || solid(...at(-0.6), 0.3); })) continue;
    return { ...E, wl, ladder: true, assumed: true };
  }
  return null;
}
/** The matrices of a ladder's iron: two rails, the rungs, the ties to the wall; a cylinder 1 m long and 1 m in radius each. */
export function ironOf({ x, y, z, wl, yaw }) {
  const out = [], q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw), lie = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2), turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2), c = Math.sin(yaw), s = -Math.cos(yaw), low = wl - UNDER;
  const put = (m, side, h, r, L, o) => out.push(new Matrix4().compose(new Vector3(x + c * m - s * side, h, -(y + s * m + c * side)), o ? q.clone().multiply(o) : q, new Vector3(r, L, r))), len = z - RUNG + 0.015 - low;
  for (const g of [1, -1]) { put(-OFF, g * HALF, low + len / 2, 0.022, len); for (let h = z - RUNG - 0.12; h > low; h -= 1.5) put(-OFF / 2, g * HALF, h, 0.014, OFF + 0.04, lie); }
  for (let h = z - RUNG; h > low; h -= RUNG) put(-OFF, 0, h, 0.014, 2 * HALF, turn);
  return out;
}
/** All ladders round the player. */
export class Ladders {
  constructor(scene) { this.scene = scene; this.cells = new Map(); this.t = 0; this.k = 0; this.mesh = null; }
  /** Those within r of (x, y). */
  near(x, y, r) { const out = []; for (const l of this.cells.values()) if (l && Math.hypot(l.x - x, l.y - y) < r) out.push(l); return out; }
  /** Now and then one cell: a new one, else one of those known once more (a street tile comes later than the country's ground and its quay stands otherwise). */
  step(x, y, env, dt) {
    if ((this.t -= dt) > 0) return; this.t = 0.05; const I = Math.floor(x / CELL), J = Math.floor(y / CELL), R = Math.ceil(SEEN / CELL); let to = null, best = Infinity;
    for (let i = I - R; i <= I + R; i++) for (let j = J - R; j <= J + R; j++) { const d = Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - y); if (d < Math.min(best, SEEN) && !this.cells.has(`${i} ${j}`)) { best = d; to = [i, j]; } }
    let changed = false; if (!to) { this.t = 0.25; /* (all are known: looked at again at leisure) */ const all = [...this.cells.keys()]; if (!all.length) return; to = all[this.k++ % all.length].split(" ").map(Number); if (Math.hypot((to[0] + 0.5) * CELL - x, (to[1] + 0.5) * CELL - y) > SEEN + 2 * CELL) { changed = !!this.cells.get(to.join(" ")); this.cells.delete(to.join(" ")); to = null; } }
    if (to) { const k = to.join(" "), was = this.cells.get(k), l = ladderIn(...to, env); if (was && l && Math.hypot(was.x - l.x, was.y - l.y, was.z - l.z) < 0.05 && Math.abs(was.wl - l.wl) < 0.3) return; if (was?.on?.swims?.climb) return; this.cells.set(k, l); changed = !!(was || l); }
    if (changed) this.draw();
  }
  draw() {
    const M = [...this.cells.values()].filter(Boolean).flatMap(ironOf); if (!this.mesh) { if (!M.length) return; this.mesh = new InstancedMesh(new CylinderGeometry(1, 1, 1, 6), new MeshLambertMaterial({ color: "#7c7871" }), MOST); this.mesh.name = "quay ladders"; this.mesh.instanceMatrix.setUsage(DynamicDrawUsage); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.scene.add(this.mesh); }
    this.mesh.count = Math.min(MOST, M.length); for (let i = 0; i < this.mesh.count; i++) this.mesh.setMatrixAt(i, M[i]); this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() { if (!this.mesh) return; this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); this.mesh = null; }
}
