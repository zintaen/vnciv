// A railway's steel truss bridge and its tunnels' mouths out of their models (pack "railworks", tools/blender/vnkit_d_works.py).
// trussParts() and tunnelParts() are pure; drawRailworks() makes one instanced mesh a model, near and far levels by assets.js spread().
import { Group, Matrix4 } from "../../../vendor/three/three.module.js";
import { getAsset, loadPack, spread } from "../assets.js";
import { instanced } from "./materials.js";

const at = (x = 0, y = 0, z = 0) => new Matrix4().makeTranslation(x, y, z), turn = (a) => new Matrix4().makeRotationY(a), size = (x, y = 1, z = 1) => new Matrix4().makeScale(x, y, z);
const mul = (...m) => m.reduce((a, b) => a.multiply(b), new Matrix4());
export const BAY = 6, SPAN = 48, WIDE = 5.4, CAP = 2.07; // m: a bay; the span aimed at; the truss from outside to outside; the pier's shaft begins this far under the rails

/** The parts of a truss bridge from a to b, both [x, y, z: top of the rails]. ground(x, y): the bank's or the bed's height: piers stand between two spans. walk: a footway outside, to the right of a → b.
 *  → [{n, m: Matrix4}]. How the spans are cut is assumed: equal ones of about 48 m, in whole bays. */
export function trussParts({ a, b, ground, walk = true }) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), spans = Math.max(1, Math.round(L / SPAN)), bays = Math.max(3, Math.round(L / spans / BAY)), k = Math.hypot(L, b[2] - a[2]) / spans / bays / BAY, d = k * BAY, P = [];
  const base = mul(at(a[0], a[2], -a[1]), turn(Math.atan2(dy, dx) + Math.PI / 2), new Matrix4().makeRotationX(-Math.atan2(b[2] - a[2], L))), put = (n, m) => P.push({ n, m: mul(base, m) }); // (a model's +z goes along the track)
  for (let s = 0, z = 0; s < spans; s++) for (let i = 0; i < bays; i++, z += d) {
    put(i === 0 || i === bays - 1 ? "rw_end" : "rw_bay", i === bays - 1 ? mul(at(0, 0, z + d), turn(Math.PI), size(1, 1, k)) : mul(at(0, 0, z), size(1, 1, k)));
    put("rw_deck", mul(at(0, 0, z), size(1, 1, k))); if (walk) put("rw_walk", mul(at(0, 0, z), size(1, 1, k)));
  }
  for (let s = 0; s <= spans; s++) {
    const t = s / spans, x = a[0] + dx * t, y = a[1] + dy * t, z = a[2] + (b[2] - a[2]) * t, m = mul(at(x, z, -y), turn(Math.atan2(dy, dx) + Math.PI / 2)), h = z - CAP - (ground ? ground(x, y) : z - CAP - 4) + 0.5;
    P.push({ n: "rw_cap", m }); if (h > 0.05) P.push({ n: "rw_pier", m: mul(m, at(0, -CAP), size(1, h)) });
  }
  return P;
}

/** The parts of a tunnel's mouth and what one sees of its lining. {x, y, z: top of the rails, h: heading out of the hill, deep: m of lining drawn (24), stone}; a refuge every 30 m, right and left by turns. */
export function tunnelParts({ x, y, z, h, deep = 24, stone = true }) {
  const base = mul(at(x, z, -y), turn(h + Math.PI / 2)), P = [{ n: stone ? "rw_mouth_s" : "rw_mouth", m: base }];
  for (let i = 0, d = 0.2; d < deep; i++, d += 3) P.push({ n: "rw_bore", m: mul(base, at(0, 0, -d)) });
  for (let i = 0, d = 12; d < deep; i++, d += 30) { const s = i % 2 ? 1 : -1; P.push({ n: "rw_niche", m: mul(base, at(s * 2.17, 0, -d), turn((-s * Math.PI) / 2)) }); }
  return P;
}

/** Draws them all into a group. */
export async function drawRailworks(parts) {
  await loadPack("railworks"); if (!getAsset("rw_bay")) return null;
  const group = new Group(), by = new Map(); group.name = "railworks";
  for (const p of parts) by.set(p.n, [...(by.get(p.n) || []), p.m]);
  for (const [n, l] of by) { const g = getAsset(n), im = instanced(g.geometry, g.material, l.length); l.forEach((m, i) => im.setMatrixAt(i, m)); im.name = n; im.castShadow = im.receiveShadow = true; im.userData.model = n; group.add(im); spread(im); }
  return group;
}
