// dev/wallgap.js: how far the wall that stops a person stands from the wall that is drawn. `(await import('./dev/wallgap.js')).wallGap()` in a running
// game: from the street, straight at every outer wall within R m of the player; where the game stops them (world.solid, as mode.js walks), and how far in front of
// their middle the first drawn thing is then, at four heights. → {n, rows: [{x, y, gap (m; under 0: their middle is behind it), at (the height), what (the mesh), row}]}
const M = await import("../js/vendor/three/three.module.js");
export const HEIGHTS = [0.25, 0.6, 1.1, 1.5], STOP = 0.4;

/** What it is called, or the nearest name over it. */
const nameOf = (m) => { for (let q = m; q; q = q.parent) if (q.name) return q === m ? q.name : `in ${q.name}`; return m.material?.name || m.material?.type || m.type; };

/** Is what the ray met drawn there? A form that fades (assets.js lodF: [in0, in1, out0, out1] m from the camera) counts only where it stands whole: the far boxes of the houses,
 *  metres wider than their walls, are in the scene from the start. (5 m: somebody stands before it.) */
const drawn = (q) => { if (q.object.material.opacity === 0) return false; const F = q.object.geometry.attributes.lodF; if (!F?.array) return true; const k = (F.isInstancedBufferAttribute ? q.instanceId || 0 : 0) * 4, [a, , c, e] = [0, 1, 2, 3].map((i) => Math.abs(F.array[k + i])); return a < 5 && !(e && Math.max(c, e) < 5); };

export function wallGap({ R = 35, every = 2, most = 160, g = globalThis.__game } = {}) {
  const W = g.world, rows = [], ray = new M.Raycaster(), o = new M.Vector3(), d = new M.Vector3(), B = [...(g.C.buildings || []), ...(g.C.buildings_ms || [])], near = [];
  ray.camera = W.camera;
  const moving = (m) => { for (let q = m; q; q = q.parent) if (q.userData?.vehicle || q.userData?.char || q === g.me) return true; return m.isSkinnedMesh; };
  W.scene.traverseVisible((m) => { if (m.isMesh && m.material && m.geometry.attributes.position?.array !== null && (!m.isInstancedMesh || m.instanceMatrix.array) && !moving(m) && !/^(sky|puddle|rain|vfx|water)/i.test(m.name)) near.push(m); });
  let n = 0, no = 0;
  for (const r of B) {
    if (r.length < 8) continue; const P = []; for (let i = 2; i + 1 < r.length; i += 2) P.push([r[i], r[i + 1]]);
    if (!P.some(([x, y]) => Math.hypot(x - g.px, y - g.py) < R)) continue;
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length], L = Math.hypot(bx - ax, by - ay); if (L < 1) continue;
      for (let s = Math.min(L / 2, 0.7); s < L - 0.4; s += every) {
        const x = ax + ((bx - ax) * s) / L, y = ay + ((by - ay) * s) / L; if (Math.hypot(x - g.px, y - g.py) > R || n >= most) continue;
        for (const k of [1, -1]) {
          const nx = (k * (by - ay)) / L, ny = (-k * (bx - ax)) / L, qx = x + nx * 1.7, qy = y + ny * 1.7;
          if (W.block.hit(x + nx * 0.1, y + ny * 0.1, 0.01) || W.solid(qx, qy, STOP)) continue; // (inside, or no room to stand before it)
          let t = 0; while (t < 1.7 && !W.solid(qx - nx * (t + 0.02), qy - ny * (t + 0.02), STOP)) t += 0.02;
          if (!W.block.hit(qx - nx * (t + 0.02), qy - ny * (t + 0.02), STOP)) { no++; continue; } // (something else stopped them)
          n++; let best = null; const z = W.surface(qx, qy);
          for (const h of HEIGHTS) {
            o.set(qx, z + h, -qy); d.set(-nx, 0, ny); ray.set(o, d); ray.far = 2.4;
            const hit = ray.intersectObjects(near, false).find(drawn); // (the first in front of them)
            const gap = hit ? hit.distance - t : 9; if (!best || gap < best.gap) best = { gap: +gap.toFixed(3), at: h, what: hit ? nameOf(hit.object) : "nothing" };
          }
          rows.push({ x: +x.toFixed(2), y: +y.toFixed(2), nx: +nx.toFixed(2), ny: +ny.toFixed(2), ...best, row: B.indexOf(r) });
        }
      }
    }
  }
  return { n, no, rows };
}

/** One place (x, y): how near each outline is, from what radius on the game stops one there, and the drawn things about it at the heights. */
export function wallAt(x, y, g = globalThis.__game) {
  const W = g.world, near = [], ray = new M.Raycaster(), B = [...(g.C.buildings || []), ...(g.C.buildings_ms || [])], radii = [0.01, 0.1, 0.2, 0.3, 0.4, 0.5], out = { block: radii.filter((r) => W.block.hit(x, y, r)), solid: radii.filter((r) => W.solid(x, y, r)), wall: W.block.wall?.(x, y, 1.5), rows: [], rays: [] };
  ray.camera = W.camera; W.scene.traverseVisible((m) => { if (m.isMesh && m.material && m.geometry.attributes.position?.array !== null && (!m.isInstancedMesh || m.instanceMatrix.array) && !m.isSkinnedMesh) near.push(m); });
  B.forEach((r, k) => { if (r.length < 8) return; let d = 9, c = false; const n = (r.length - 2) >> 1; for (let i = 0, j = n - 1; i < n; j = i++) { const ax = r[2 + j * 2], ay = r[3 + j * 2], bx = r[2 + i * 2], by = r[3 + i * 2], L = (bx - ax) ** 2 + (by - ay) ** 2 || 1, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L)); d = Math.min(d, Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y)); if ((by > y) !== (ay > y) && x < ((ax - bx) * (y - by)) / (ay - by) + bx) c = !c; } if (c || d < 2) out.rows.push({ k, inside: c, d: +d.toFixed(3), h: r[0], src: r[1], id: r.id || null }); });
  for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8, z = W.surface(x, y); for (const h of HEIGHTS) { ray.set(new M.Vector3(x, z + h, -y), new M.Vector3(Math.cos(a), 0, -Math.sin(a))); ray.far = 1.2; const q = ray.intersectObjects(near, false).find(drawn); if (q) out.rays.push([+a.toFixed(2), h, +q.distance.toFixed(3), nameOf(q.object)]); } }
  return out;
}

/** Up on the roofs, where a flyer lands and walks: from free points (every `every` m within R of (x, y)) eight ways, the first drawn wall within 3 m at the heights over
 *  the roof, and where the game stops them before it. → {n, rows: [{x, y, z (the roof's height), a (the way), gap (as in wallGap; under 0: into the wall), at, what}]}
 *  from 0, to 0: the same on the ground, for whatever is drawn there (houses of the street tiles, goods, boards): wallGap knows only the outlines of the square. */
export function roofGap({ x = 0, y = 0, R = 30, every = 3, from = 3, to = Infinity, most = 600, g = globalThis.__game } = {}) {
  const W = g.world, near = [], rows = [], ray = new M.Raycaster(), o = new M.Vector3(), d = new M.Vector3(); let n = 0; ray.camera = W.camera;
  W.scene.traverseVisible((m) => { if (m.isMesh && m.material && m.geometry.attributes.position?.array !== null && (!m.isInstancedMesh || m.instanceMatrix.array) && !m.isSkinnedMesh && !/^(sky|puddle|rain|vfx|water)/i.test(m.name)) near.push(m); });
  const hitAt = (px, py, z, dx, dy, far) => { o.set(px, z, -py); d.set(dx, 0, -dy); ray.set(o, d); ray.far = far; return ray.intersectObjects(near, false).find((q) => drawn(q) && Math.abs(q.face?.normal ? q.face.normal.clone().transformDirection(q.object.matrixWorld).y : 0) < 0.5); };
  for (let i = -R; i <= R; i += every) for (let j = -R; j <= R; j += every) {
    const px = x + i, py = y + j, up = W.block.top(px, py, 0.05); if (up < from || up > to || rows.length >= most) continue; const z = W.surface(px, py) + up; if (W.solidAt(px, py, STOP, up)) continue;
    for (let a = 0; a < 8; a++) {
      const dx = Math.cos((a * Math.PI) / 4), dy = Math.sin((a * Math.PI) / 4); let best = null;
      for (const h of HEIGHTS) { const q = hitAt(px, py, z + h, dx, dy, 3); if (q && (!best || q.distance < best.D)) best = { D: q.distance, at: h, what: nameOf(q.object) }; } if (!best || best.D < 0.2) continue;
      const roof = (t) => W.surface(px + dx * t, py + dy * t) + W.block.top(px + dx * t, py + dy * t, 0.05); if (Math.abs(roof(Math.max(0, best.D - 0.1)) - z) > 0.4) continue; // (over the roof's edge, or a step)
      let t = 0; while (t < best.D + 1 && !W.solidAt(px + dx * (t + 0.02), py + dy * (t + 0.02), STOP, z - W.surface(px + dx * (t + 0.02), py + dy * (t + 0.02)))) t += 0.02; n++;
      rows.push({ x: +px.toFixed(2), y: +py.toFixed(2), z: +up.toFixed(1), a, gap: +(best.D - t).toFixed(3), at: best.at, what: best.what }); } }
  return { n, rows };
}
