/** Figures far from the scene's origin. three gives the graphics card the bones and the figure's own inverse in world
 *  coordinates, as 32-bit floats: 122 km out their steps are 8 mm, 300 km out 3 cm, and a body turns ragged. Here both
 *  are told from a place near the figure (skeleton.near), taken off while they are still doubles. Within 2 km of the
 *  origin nothing changes. A bone marked `raw` carries numbers, not a place (figure.js: bend_*). */
import { Matrix4, Skeleton, SkinnedMesh, Vector3 } from "../../../vendor/three/three.module.js";

const FAR = 2000, S = Skeleton.prototype, M = SkinnedMesh.prototype, m4 = new Matrix4(), t4 = new Matrix4(), p = new Vector3();
const update = S.update, world = M.updateMatrixWorld, bent = M.applyBoneTransform;
const off = (n, k = 1) => t4.makeTranslation(n.x * k, n.y * k, n.z * k);

/** The place near `at` that the skeleton's figure is told from: moved on once it lies over 2 km (or `far` m) away. → whether there is one but the origin. */
export function nearBy(s, at, far = FAR) {
  const n = (s.near ||= new Vector3());
  if (at.distanceTo(n) > far) { if (at.length() < FAR) n.set(0, 0, 0); else n.copy(at).round(); }
  return !!(n.x || n.y || n.z);
}

if (!S.afar) {
  S.afar = true;
  M.updateMatrixWorld = function (force) {
    world.call(this, force);
    const s = this.skeleton; if (!s || this.bindMode !== "attached") return;
    // (one mesh of a figure moves the place on, so that all its meshes tell from the same one; that one gone, any does)
    s.lead ||= this;
    if (nearBy(s, p.setFromMatrixPosition(this.matrixWorld), s.lead === this ? FAR : 2 * FAR)) this.bindMatrixInverse.multiply(off(s.near));
  };
  S.update = function () {
    const n = this.near; if (!n || !(n.x || n.y || n.z)) return update.call(this);
    this.bones.forEach((b, i) => {
      m4.multiplyMatrices(b.matrixWorld, this.boneInverses[i]);
      if (!b.raw) { const e = m4.elements; e[12] -= n.x; e[13] -= n.y; e[14] -= n.z; }
      m4.toArray(this.boneMatrices, i * 16);
    });
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  };
  M.applyBoneTransform = function (i, v) { // (on the processor the bones stay in the world's coordinates)
    const n = this.skeleton.near; if (!n || !(n.x || n.y || n.z)) return bent.call(this, i, v);
    const b = this.bindMatrixInverse; b.multiply(off(n, -1)); const r = bent.call(this, i, v); b.multiply(off(n)); return r;
  };
}
