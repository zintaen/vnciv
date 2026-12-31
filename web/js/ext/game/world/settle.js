// THE SCENE'S MATRICES, once a picture and only for what is shown. three.js works out every one of them, hidden things too, at every
// render() of the scene, and a picture has two (the scene, then the labels): a fifth of the processor's time in a full street.
import { Bone, Object3D } from "../../../vendor/three/three.module.js";

const plain = Object3D.prototype.updateMatrixWorld, AT = Symbol("settled at"), QUIET = Symbol("bones");
// A skeleton has nothing to draw, yet three.js walks through every bone for the picture and again for each shadow: two in five of a full
// street's objects. So a bone is `visible` only when something that is no bone hangs on it or on one below (a hat, a bag).
const show = (b) => { for (; b?.isBone && !b.visible; b = b.parent) b.visible = true; };
for (const k of ["add", "attach"]) { const was = Object3D.prototype[k]; Bone.prototype[k] = function (...a) { was.apply(this, a); if (a.some((o) => o && !(o.isBone && !o.visible))) { this.visible = false; show(this); } return this; }; }
function quiet(b) { b[QUIET] = true; let any = false; for (const c of b.children) if (c.isBone ? quiet(c) : true) any = true; return (b.visible = any); }
// (a pose works out its bones' matrices half way (pose.js: where a hand is), then turns them on: such a bone has to be worked out again though it ends as in
// the last picture. Who lay still after a fall was drawn without how the fall left them, and sprang 40 cm into it as they began to get up)
const matrix = Object3D.prototype.updateMatrix; Bone.prototype.updateMatrix = function () { matrix.call(this); if (this[AT]) this[AT].x = NaN; };
/** Has o moved in its parent, or changed parents, since it was last asked? What stands still is not worked out again, nor what hangs on it.
 *  (Whoever writes an object's `matrix` himself, matrixAutoUpdate off, says so: matrixWorldNeedsUpdate = true.) */
function moved(o) {
  const p = o.position, q = o.quaternion, s = o.scale, a = o[AT];
  if (!a) { o[AT] = { x: p.x, y: p.y, z: p.z, a: q.x, b: q.y, c: q.z, d: q.w, u: s.x, v: s.y, w: s.z, up: o.parent }; return true; }
  if (a.x === p.x && a.y === p.y && a.z === p.z && a.a === q.x && a.b === q.y && a.c === q.z && a.d === q.w && a.u === s.x && a.v === s.y && a.w === s.z && a.up === o.parent && !o.pivot) return false;
  a.x = p.x; a.y = p.y; a.z = p.z; a.a = q.x; a.b = q.y; a.c = q.z; a.d = q.w; a.u = s.x; a.v = s.y; a.w = s.z; a.up = o.parent; return true;
}
/** As o.updateMatrixWorld(force), but what is hidden is left as it is and caught up with the first time it is shown. over: takes what
 *  layer 1 shows (the labels, and the lights: post.js draws them last), so that nobody looks through the whole scene for them again.
 *  each: told of everything that is shown (as traverseVisible(each) would be: admit.js asks what is new). */
export function settle(o, force = false, over = null, each = null) {
  if (o.isBone) { if (!o[QUIET]) quiet(o); } else if (!o.visible) { if (force) o.matrixWorldNeedsUpdate = true; return; } // (what it hangs from has moved: remembered; a bone is hidden from the drawing only)
  if (each && o.visible) each(o);
  if (over && o.layers.mask & 2) { over.push(o); over = null; } // (with all that hangs on it)
  if (o.updateMatrixWorld !== plain) { for (const c of o.children) if (c.isBone && !c[QUIET]) quiet(c); o.updateMatrixWorld(force); if (each && o.visible) for (const c of o.children) c.traverseVisible(each); return; } // (skins, cameras, people/follow.js: their own way)
  if (o.matrixAutoUpdate && moved(o)) { o.updateMatrix(); o[AT].x = o.position.x; }
  if (o.matrixWorldNeedsUpdate || force) {
    if (o.matrixWorldAutoUpdate) { if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix); else o.matrixWorld.copy(o.matrix); }
    o.matrixWorldNeedsUpdate = false; force = true;
  }
  const c = o.children; for (let i = 0; i < c.length; i++) settle(c[i], force, over, each);
}
