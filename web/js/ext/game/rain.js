// Role-play weather (world core clock): rain streaks around the camera when the live GFS weather (core/clock.js
// weatherAt, the same now.json the 2D atlas draws) has rain at the scene. Level 0 … 1 from rainLevel(mm/h): how many
// streaks fall (illustrative density), nothing drawn at 0.
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineBasicMaterial, LineSegments } from "../../vendor/three/three.module.js";
import { rng } from "../../core/util.js";

const BOX = 40, TOP = 26, FALL = 14, LEN = 0.9; // m around / above the camera; m/s; streak length (m)

export function createRain(scene, camera, { phone = false } = {}) {
  const N = phone ? 500 : 1500, pos = new Float32Array(N * 6), seed = new Float32Array(N * 3), r = rng(17);
  for (let i = 0; i < N; i++) { seed[3 * i] = (r() - 0.5) * 2 * BOX; seed[3 * i + 1] = r() * TOP; seed[3 * i + 2] = (r() - 0.5) * 2 * BOX; }
  const geo = new BufferGeometry(), attr = new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage);
  geo.setAttribute("position", attr);
  const mat = new LineBasicMaterial({ color: "#c9d6e2", transparent: true, opacity: 0.45, depthWrite: false });
  const lines = new LineSegments(geo, mat);
  lines.frustumCulled = false; lines.visible = false; lines.renderOrder = 5;
  scene.add(lines);
  let level = 0;
  return {
    set(l) { level = Math.max(0, Math.min(1, l || 0)); lines.visible = level > 0; mat.opacity = 0.25 + 0.3 * level; },
    get level() { return level; },
    tick(t) {
      if (!level) return;
      const n = Math.round(N * level), c = camera.position, drop = (t * FALL) % TOP;
      geo.setDrawRange(0, n * 2);
      for (let i = 0; i < n; i++) {
        const y = ((seed[3 * i + 1] - drop) % TOP + TOP) % TOP, x = c.x + seed[3 * i], z = c.z + seed[3 * i + 2], k = 6 * i;
        pos[k] = x; pos[k + 1] = c.y - 6 + y; pos[k + 2] = z;
        pos[k + 3] = x + 0.08; pos[k + 4] = c.y - 6 + y - LEN; pos[k + 5] = z;
      }
      attr.needsUpdate = true;
    },
    dispose() { scene.remove(lines); geo.dispose(); mat.dispose(); },
  };
}
