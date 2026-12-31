// What stands wholly behind houses or a hill, or out of the picture, is not drawn nor walked through. From a street in the middle of a town a
// third of a picture's draw calls were the trees and farms of the land 1 to 3 km off, none of which one could see. The graphics card is asked
// (an occlusion query a box, never waited for): is any point of the box round them in the picture? The answer is a few pictures old, so nothing
// is held back for it that is near, that just came into the picture (a turn of the head), or while the eye moves fast (a flight, a fall);
// and nothing at all whose shadow may fall where shadows are drawn.
import { Box3, BoxGeometry, Frustum, Matrix4, Mesh, MeshBasicMaterial, DoubleSide, Vector3 } from "../../../vendor/three/three.module.js";

export const FAR = 250, MISSES = 6, PAD = 10, NEW = 60; // m; so many pictures without a point before it goes (one point brings it back); m round the box; pictures a new one is drawn anyway (admit.js lets it in meanwhile)
const AGAIN = 3; // so many of them after a leap of the eye (the camera's arm past a trunk) for what was hidden before it: the answer still out, then two of the new place
const RISE = 0.4, RUN = 0.35, SHADE = 170; // m up or down within MISSES pictures (a kerb or a step is none: each showed the whole town for ten pictures; past a wall 10 m off it lifts the view at FAR by PAD), and m a picture in all, from which nothing counts as behind; m to which there are sun shadows (systems/sky.js SUN_FAR)
const ys = [], all = new Set(), last = new Vector3(Infinity, 0, 0), F = new Frustum(), M = new Matrix4(), B = new Box3(); let unit = null, mat = null, live = null; // (live: one query at a time, WebGL's rule)

/** Before a picture through camera, its place final: what need not be drawn is hidden, the rest shown. */
export function look(camera) {
  const p = camera.position, fast = ys.push(p.y) && (ys.length > MISSES + 1 && ys.shift(), Math.max(...ys) - Math.min(...ys) > RISE) || p.distanceTo(last) > RUN; last.copy(p); if (!all.size) return;
  camera.updateMatrixWorld(); F.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
  for (const f of all) f(camera, fast);
}

/** group, a child of parent, is shown while on() and while box (Box3 in parent's space) can be seen by camera() (the player's, or null: then always). low():
 *  the sun's height as its sine. → drop() */
export function behind(parent, group, box, camera, low = () => 1, on = () => true) {
  if (!unit) { unit = new BoxGeometry(1, 1, 1); unit.userData.shared = true; } // (shared: stream.js letGo leaves it)
  mat ??= Object.assign(new MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true, side: DoubleSide, fog: false, toneMapped: false }), { forceSinglePass: true });
  const tall = box.max.y - box.min.y, big = box.clone().expandByScalar(PAD), m = new Mesh(unit, mat); big.getCenter(m.position); big.getSize(m.scale); m.name = "behind"; m.renderOrder = 1e6; m.visible = false; m.userData.look = false; parent.add(m);
  let gl = null, q = null, asked = false, misses = 0, age = 0;
  m.onBeforeRender = (r, _, cam) => { if (cam !== camera() || asked || live || !r.getContext) return; gl = r.getContext(); if (!gl.beginQuery) return; q ??= gl.createQuery(); gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, q); live = m; };
  m.onAfterRender = () => { if (live !== m) return; gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE); live = null; asked = true; };
  const see = (c, fast) => {
    if (gl?.isContextLost() || (q && !gl.isQuery(q))) { asked = false; q = null; misses = 0; } // (or it was lost and is back since the last frame: the question went with it)
    if (asked && gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { asked = false; if (gl.getQueryParameter(q, gl.QUERY_RESULT)) misses = 0; else misses++; }
    const y = low(), reach = Math.max(FAR, y > 0 ? SHADE + (tall * Math.sqrt(1 - y * y)) / y : 0); B.copy(big).applyMatrix4(parent.matrixWorld);
    const far = c === camera() && ++age > NEW && B.distanceToPoint(c.position) > reach, there = !far || F.intersectsBox(B);
    if (!far || !there) misses = 0; else if (fast) misses = Math.min(misses, MISSES - AGAIN); m.visible = far && there; group.visible = on() && there && misses < MISSES;
  };
  all.add(see);
  return { drop() { all.delete(see); if (q && !gl.isContextLost()) gl.deleteQuery(q); q = null; m.removeFromParent(); } };
}
