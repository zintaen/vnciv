// Manhole covers and kerb inlets on ordinary streets (world/iron.js says where; world/road_surface.js reads what photos show): one
// mesh, laid again round the player every few metres from the square's own list and the street tiles'. Every corner takes the drawn
// road's height, so each lies in the road's plane whatever its slope. A measured street draws its own (measured/ground.js).
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshLambertMaterial } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { corners, ironSoon } from "../world/iron.js";
import { ironSheet } from "../measured/art.js";
import { track } from "../look/shade.js";

const R = 90, STEP = 8, MAX = 700, LIFT = 0.02, HIGH = 80; // m seen; m walked before they are laid again; quads; m over the road: just over its paint (PAVE.mark), which an edge line stops at a grating by; m up, where none is seen

register("scene", { id: "iron", order: 975, build(w) {
  const { C, occ, sea, sp, surface, scene, keep, aniso, baseGround, half } = w, stats = (w.ironStats = { real: 0, inferred: 0, near: 0 });
  if (occ || sea || !C.origin) return {};
  const sheet = ironSheet(aniso); keep(sheet.map);
  const mat = new MeshLambertMaterial({ map: sheet.map, color: "#85827e", alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -9 }); mat.userData.pbr = { roughness: 0.62 }; track(mat); keep(mat); w.wetMats?.push(mat);
  const g = keep(new BufferGeometry()), pos = new BufferAttribute(new Float32Array(MAX * 12), 3).setUsage(DynamicDrawUsage), uv = new BufferAttribute(new Float32Array(MAX * 8), 2).setUsage(DynamicDrawUsage), nor = new Int8Array(MAX * 12), idx = new Uint16Array(MAX * 6);
  for (let i = 0; i < MAX; i++) { for (let k = 0; k < 4; k++) nor[12 * i + 3 * k + 1] = 127; idx.set([0, 1, 2, 0, 2, 3].map((v) => v + 4 * i), 6 * i); }
  g.setAttribute("position", pos); g.setAttribute("uv", uv); g.setAttribute("normal", new BufferAttribute(nor, 3, true)); g.setIndex(new BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
  const mesh = new Mesh(g, mat); mesh.name = "street iron"; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.renderOrder = 1; scene.add(mesh);
  let own = [], at = null, asked = 0, n = 0;
  if (C.coreRoads) ironSoon({ edges: C.coreRoads.edges, nodes: C.coreRoads.nodes, road: sp.road, level: baseGround, lift: (row, x, y) => (w.osmBridges?.liftFor(row)?.(x, y) || 0) + baseGround(x, y) - w.ground0(x, y), wet: sp.wet, real: w.seen.filter((q) => q[0] < 2), keep: (x, y) => Math.abs(x) < half && Math.abs(y) < half }).then((L) => {
    if (w.disposed) return; own = L; at = null;
    for (const q of own) stats[q.src ? "inferred" : "real"]++;
  }).catch((e) => console.warn("game: covers and inlets", e));
  if (w.seen.length) w.opts?.onMapillary?.();
  const round = (x, y) => own.filter((q) => Math.abs(q.x - x) < R && Math.abs(q.y - y) < R && !C.measured?.inside(q.x, q.y, 1)).concat(w.far?.iron?.(x, y, R) || []);
  function lay(x, y) {
    const L = round(x, y); n = L.length; at = [x, y]; stats.near = n;
    if (n > MAX) L.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)).length = MAX;
    L.forEach((q, i) => {
      if (!q.at) { // (its corners once: right front, right back, left back, left front of the street's way)
        q.at = corners(q, surface, LIFT);
      }
      pos.array.set(q.at, 12 * i); const [u0, v0, u1, v1] = sheet.uv[q.k]; uv.array.set([u1, v0, u1, v1, u0, v1, u0, v0], 8 * i);
    });
    g.setDrawRange(0, 6 * L.length); pos.needsUpdate = uv.needsUpdate = true;
  }
  return {
    view(x, y, z) { mesh.visible = n > 0 && !(z > HIGH); if (!at || Math.hypot(x - at[0], y - at[1]) > STEP) lay(x, y); },
    update(t) { if (!at || Math.abs(t - asked) < 1) return; asked = t; if (round(...at).length !== n) lay(...at); }, // (a street tile came in)
  };
} });
