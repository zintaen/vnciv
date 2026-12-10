// Contact shadows: a soft dark disc on the ground under every person, vehicle and animal near the camera, so nothing
// floats where the sun's shadow is faint (overcast, night, under a crown's shade) and the feet and wheels meet the
// ground. Sources: the instanced pools that ask for it (systems/kit.js pool, userData.blob; the far crowd, chars.js),
// sized and turned by each instance's footprint, and the rigged figures (the player, the near crowd, other players).
import { Box3, CanvasTexture, InstancedMesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { liveChars } from "../chars.js";

const CAP = 384, R = 60; // blobs at most; metres from the camera (past it a blob is a pixel)
const FIG = 0.75; // m: a standing figure's blob

register("scene", { id: "blobs", order: 960, at: { draw: 900 }, build(w) {
  const { scene, camera, surface } = w;
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.45, "rgba(0,0,0,0.75)"); g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const tex = w.keep(new CanvasTexture(c));
  const mat = new MeshBasicMaterial({ color: "#000000", map: tex, transparent: true, depthWrite: false, opacity: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  const blobs = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, CAP);
  blobs.frustumCulled = false; blobs.castShadow = blobs.receiveShadow = false; blobs.count = 0; blobs.name = "blobs";
  blobs.userData.look = false;
  scene.add(blobs);
  const src = [], bsrc = [], figs = [], roots = new Set();
  let n = 0, k = 0;
  const v = new Vector3(), bb = new Box3(), E = blobs.instanceMatrix.array;
  const collect = () => { // (direct top-level scene.children + chars.js liveChars registry every 20 draws: no scene.traverse)
    src.length = 0; bsrc.length = 0; figs.length = 0; roots.clear();
    const ch = scene.children;
    for (let i = 0; i < ch.length; i++) {
      const o = ch[i];
      if (o.isInstancedMesh && o.userData.blob && o !== blobs) {
        const b = o.geometry.boundingBox || (o.geometry.computeBoundingBox(), o.geometry.boundingBox);
        src.push([o, (b.max.x - b.min.x) * 1.15, (b.max.z - b.min.z) * 1.15, (b.max.x + b.min.x) / 2, (b.max.z + b.min.z) / 2]);
      } else if (o.isBatchedMesh && o.userData.blob) {
        bsrc.push([o, []]);
      } else if (o.isSkinnedMesh) {
        roots.add(o);
      }
    }
    for (const c of liveChars()) {
      let r = c.object;
      while (r.parent && r.parent !== scene) r = r.parent;
      if (r.parent === scene) roots.add(r);
    }
    for (const r of roots) figs.push(r);
  };
  const put = (px, pz, ax, az, bx, bz) => { // (one blob: the plane's x and z axes scaled and turned, at the ground)
    if (n >= CAP) return;
    const gy = surface(px, -pz), o = n++ * 16;
    E[o] = ax; E[o + 1] = 0; E[o + 2] = az; E[o + 3] = 0; E[o + 4] = 0; E[o + 5] = 1; E[o + 6] = 0; E[o + 7] = 0;
    E[o + 8] = bx; E[o + 9] = 0; E[o + 10] = bz; E[o + 11] = 0; E[o + 12] = px; E[o + 13] = gy + 0.02; E[o + 14] = pz; E[o + 15] = 1;
  };
  return {
    draw() {
      if (k++ % 20 === 0) collect();
      n = 0;
      const cx = camera.position.x, cz = camera.position.z;
      for (const [m, sx, sz, ox, oz] of src) {
        if (!m.visible) continue;
        const a = m.instanceMatrix.array;
        for (let i = 0; i < m.count; i++) {
          const o = i * 16, px = a[o + 12], pz = a[o + 14];
          if (Math.abs(px - cx) > R || Math.abs(pz - cz) > R) continue;
          // (the footprint's x and z axes from the instance's own; its offset from the origin carried along)
          const ux = a[o], uz = a[o + 2], wx = a[o + 8], wz = a[o + 10];
          put(px + ux * ox + wx * oz, pz + uz * ox + wz * oz, ux * sx, uz * sx, wx * sz, wz * sz);
        }
      }
      for (const [m, dims] of bsrc) {
        if (!m.visible || !m._matricesTexture) continue;
        const a = m._matricesTexture.image.data, infos = m._instanceInfo;
        for (let i = 0; i < infos.length; i++) {
          const info = infos[i];
          if (!info.active || !info.visible) continue;
          const o = i * 16, px = a[o + 12], pz = a[o + 14];
          if (Math.abs(px - cx) > R || Math.abs(pz - cz) > R) continue;
          let d = dims[info.geometryIndex];
          if (!d) {
            m.getBoundingBoxAt(info.geometryIndex, bb);
            d = dims[info.geometryIndex] = [(bb.max.x - bb.min.x) * 1.15, (bb.max.z - bb.min.z) * 1.15, (bb.max.x + bb.min.x) / 2, (bb.max.z + bb.min.z) / 2];
          }
          const ux = a[o], uz = a[o + 2], wx = a[o + 8], wz = a[o + 10];
          put(px + ux * d[2] + wx * d[3], pz + uz * d[2] + wz * d[3], ux * d[0], uz * d[0], wx * d[1], wz * d[1]);
        }
      }
      for (const r of figs) {
        if (!r.visible || !r.parent) continue;
        r.getWorldPosition(v);
        if (Math.abs(v.x - cx) > R || Math.abs(v.z - cz) > R || v.y - surface(v.x, -v.z) > 0.6) continue; // (seated on a vehicle: the vehicle's blob)
        put(v.x, v.z, FIG, 0, 0, FIG);
      }
      blobs.count = n; blobs.instanceMatrix.needsUpdate = true;
    },
    setDay({ night = 0 }) { mat.opacity = 0.3 + 0.25 * night; }, // (darker where no sun shadow does the work)
    dispose() { blobs.geometry.dispose(); mat.dispose(); },
  };
} });
