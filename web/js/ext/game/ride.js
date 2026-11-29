// Role-play mode: a trip by rail, road or ferry ridden on the G4 country layer (country.js) instead of the atlas fly-over.
// The leg's path is draped on the terrain (drapePath); three short vignettes (leaving, half way, arriving) follow the
// train, coach or boat over the real heights and land use around those three points, then the destination scene opens.
// Compressed time: ~2.4 s each (one still view each when reduced motion is on). A failure (no tiles in time) → false,
// and the caller flies the atlas camera as before. Drawn with the scene's renderer; nothing runs after it resolves.
import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, Fog, HemisphereLight, InstancedMesh,
  Matrix4, Mesh, MeshLambertMaterial, PerspectiveCamera, Quaternion, Scene, Vector3, BoxGeometry,
} from "../../vendor/three/three.module.js";
import * as K from "./country.js";
import { terrainGeo, vehicleGeo, merge } from "./world.js";
import { getAsset } from "./assets.js"; // G1.6: the kit's coach, boat and trees when loaded (procedural otherwise)

const STOPS = [0.04, 0.5, 0.94], SPAN = 1600, MS = 2400; // where along the leg, metres ridden in each, time per vignette

/** Strips of width w along point lists (three space, y lifted), merged into one mesh of one colour. */
function strips(list, colour) {
  const pos = [], idx = [];
  for (const [P, w, lift] of list) {
    const n = P.length, o = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
      const nx = (-dz / L) * w / 2, nz = (dx / L) * w / 2;
      pos.push(P[i].x + nx, P[i].y + lift, P[i].z + nz, P[i].x - nx, P[i].y + lift, P[i].z - nz);
      if (i) idx.push(o + 2 * i - 2, o + 2 * i - 1, o + 2 * i, o + 2 * i - 1, o + 2 * i + 1, o + 2 * i);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals();
  return new Mesh(g, new MeshLambertMaterial({ color: colour, side: 2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
}
const strip = (P, w, lift, colour) => strips([[P, w, lift]], colour);

/**
 * Ride `path` ([[x, y], …] map units, from here to there). opts: {mode, alive() (false = the session closed), still
 * (reduced motion)}. → true when ridden, false when it could not be prepared.
 */
export async function ride(renderer, path, { mode = "rail", alive = () => true, still = false } = {}) {
  const flat = path.flat(), origin = { x: path[0][0], y: path[0][1] };
  const timeout = (ms) => new Promise((r) => setTimeout(() => r(null), ms));
  const xyz = await Promise.race([K.drapePath(flat, { mode, origin }), timeout(6000)]);
  if (!xyz || xyz.length < 12 || !alive()) return false;
  const P = [];
  for (let i = 0; i < xyz.length; i += 3) P.push(new Vector3(xyz[i], xyz[i + 2], -xyz[i + 1]));
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + P[i].distanceTo(P[i - 1]));
  const total = cum[cum.length - 1];
  const at = (s, out = new Vector3()) => { // a point s metres along
    s = Math.max(0, Math.min(total, s));
    let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
    const f = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    return out.copy(P[i - 1]).lerp(P[i], f);
  };
  const stops = (total < SPAN * 3 ? [0.5] : STOPS).map((f) => Math.max(SPAN / 2, Math.min(total - SPAN / 2, f * total)));
  // the country around each vignette (z9 near it), with a deadline
  const toMap = (v) => [origin.x + v.x / K.M_PER_UNIT, origin.y + -v.z / K.M_PER_UNIT];
  const res = await Promise.race([Promise.all(stops.map((s) => K.around(...toMap(at(s)), origin, { far: 22, split5: 10, split7: 5, treeRange: 5, houseRange: 5 }))), timeout(9000)]);
  if (!res || !alive()) return false;
  const scene = new Scene(), sky = new Color("#cfe0ea");
  scene.background = sky; scene.fog = new Fog(sky, 400, 6000);
  const sun = new DirectionalLight("#fff1d6", 2.2); sun.position.set(0.4, 0.8, 0.3);
  scene.add(new HemisphereLight("#dfeaff", "#b49a78", 1.1), sun, new AmbientLight("#ffffff", 0.15));
  const mat = new MeshLambertMaterial({ vertexColors: true }), seen = new Set(), trees = [], houses = [], nearTrees = [[], [], []];
  // G1.6: the country's own lines along the way (roads, the rail line, rivers, canals; tunnels hidden) and the kit's
  // trees (bàng, dừa, tre) within ~200 m of the track, the cheap cones farther out
  const LINE = { 1: ["#4a4c50", (a) => [14, 10, 8][a] || 8], 2: ["#8a7f74", () => 4.5], 3: ["#3f8ea6", (a) => a || 20], 4: ["#4f97ad", () => 6] }, lines = { 1: [], 2: [], 3: [], 4: [] };
  const pg = new Map(), gkey = (x, z) => `${Math.floor(x / 200)},${Math.floor(z / 200)}`;
  for (const p of P) pg.set(gkey(p.x, p.z), 1);
  const sg = new Map(); // segments by 100 m cell: no house stands on the track
  for (let i = 1; i < P.length; i++) for (const p of [P[i - 1], P[i]]) { const k = `${Math.floor(p.x / 100)},${Math.floor(p.z / 100)}`; (sg.get(k) || sg.set(k, new Set()).get(k)).add(i); }
  const onTrack = (x, z, r) => {
    const i0 = Math.floor(x / 100), j0 = Math.floor(z / 100);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const s2 of sg.get(`${i},${j}`) || []) {
      const a = P[s2 - 1], b = P[s2], dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L));
      if (Math.hypot(a.x + dx * t - x, a.z + dz * t - z) < r) return true;
    }
    return false;
  };
  const byTrack = (x, z) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (pg.has(gkey(x + i * 200, z + j * 200))) return true; return false; };
  const kitTrees = ["tree_bang", "palm_coconut", "bamboo_clump"].map((n) => getAsset(n));
  for (const { tiles } of res) for (const t of tiles) {
    if (seen.has(t.key)) continue;
    seen.add(t.key);
    scene.add(new Mesh(terrainGeo(t), mat));
    for (const l of t.lines || []) {
      if (!LINE[l.kind] || l.flags & 2 || l.pts.length < 6) continue;
      const Q = []; for (let i = 0; i + 2 < l.pts.length; i += 3) Q.push(new Vector3(l.pts[i], l.pts[i + 2], -l.pts[i + 1]));
      lines[l.kind].push([Q, LINE[l.kind][1](l.attr), l.kind === 3 || l.kind === 4 ? 0.3 : 0.6]);
    }
    for (let i = 0; i + 4 < t.trees.length; i += 5) {
      const x = t.trees[i], z = -t.trees[i + 1];
      if (onTrack(x, z, 6)) continue;
      if (kitTrees.every(Boolean) && byTrack(x, z)) nearTrees[(i / 5) % 3 | 0].push(x, t.trees[i + 2], z, t.trees[i + 3]);
      else trees.push(x, t.trees[i + 2], z, t.trees[i + 3]);
    }
    for (let i = 0; i + 4 < t.houses.length; i += 5) if (!onTrack(t.houses[i], -t.houses[i + 1], 10 + Math.min(t.houses[i + 3], 14) * 0.7)) houses.push(t.houses[i], t.houses[i + 2], -t.houses[i + 1], t.houses[i + 3], t.houses[i + 4]);
  }
  const M4 = new Matrix4(), Q = new Quaternion(), S = new Vector3(), V = new Vector3(), UP = new Vector3(0, 1, 0);
  const inst = (geo, list, k, f) => { const n = Math.min(list.length / k, 20000); if (!n) return; const m = new InstancedMesh(geo, new MeshLambertMaterial({ vertexColors: true }), n); for (let i = 0; i < n; i++) { f(list, i * k); m.setMatrixAt(i, M4); } scene.add(m); };
  inst(merge([[new CylinderGeometry(0.2, 0.3, 2.4, 4, 1, true), "#6b4f35", new Matrix4().makeTranslation(0, 1.2, 0)], [new ConeGeometry(2.6, 5.5, 6), "#5a9442", new Matrix4().makeTranslation(0, 4.6, 0)]]), trees, 4,
    (a, o) => M4.compose(V.set(a[o], a[o + 1], a[o + 2]), Q.identity(), S.setScalar(a[o + 3])));
  inst(merge([[new BoxGeometry(1, 1, 1), "#efe3cc", new Matrix4().makeTranslation(0, 0.5, 0)], [new ConeGeometry(0.78, 0.45, 4), "#b4502e", new Matrix4().makeTranslation(0, 1.2, 0)]]), houses, 5,
    (a, o) => M4.compose(V.set(a[o], a[o + 1], a[o + 2]), Q.setFromAxisAngle(UP, -a[o + 4]), S.set(Math.min(a[o + 3], 14), 5, Math.min(a[o + 3], 14) * 0.8)));
  nearTrees.forEach((list, k) => { // (kit trees at 0.8–1.2 × their size: the tiles' scale is for the 8 m cone)
    const a = kitTrees[k]; if (!a || !list.length) return;
    const m = new InstancedMesh(a.geometry, a.material, list.length / 4);
    for (let i = 0; i < list.length / 4; i++) { const o = i * 4; m.setMatrixAt(i, M4.compose(V.set(list[o], list[o + 1], list[o + 2]), Q.setFromAxisAngle(UP, o), S.setScalar(0.8 + (o % 5) * 0.1))); }
    scene.add(m);
  });
  for (const [k, list] of Object.entries(lines)) if (list.length) scene.add(strips(list, LINE[k][0]));
  // the way: rails on a ballast bed with two rails, a road, or nothing at sea; the vehicle (the kit's coach or boat)
  if (mode === "rail") { scene.add(strip(P, 5, 0.4, "#8a7f74")); for (const o of [-0.75, 0.75]) scene.add(strip(P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b.x - a.x, b.z - a.z) || 1; return new Vector3(p.x - ((b.z - a.z) / L) * o, p.y, p.z + ((b.x - a.x) / L) * o); }), 0.15, 0.55, "#d0d4d8")); }
  else if (mode === "road") scene.add(strip(P, 9, 0.4, "#45474a"));
  const kv = mode === "road" ? getAsset("veh_coach") : mode === "ferry" ? getAsset("boat_trawler") : null;
  const veh = kv ? new Mesh(kv.geometry, kv.material) : new Mesh(mode === "rail" ? merge([0, 1, 2, 3, 4].map((c) => [new BoxGeometry(3, 3.4, 18), c ? "#f0ece2" : "#2e86c1", new Matrix4().makeTranslation(0, 2.1, -c * 19)]).concat([0, 1, 2, 3, 4].map((c) => [new BoxGeometry(3.04, 0.9, 16), "#22303c", new Matrix4().makeTranslation(0, 2.6, -c * 19)])))
    : mode === "road" ? vehicleGeo("coach") : merge([[new BoxGeometry(5, 2, 18), "#7a4e2d", new Matrix4().makeTranslation(0, 1, 0)], [new BoxGeometry(4, 2.4, 7), "#f4efe2", new Matrix4().makeTranslation(0, 3, -3)]]),
  new MeshLambertMaterial({ vertexColors: true }));
  scene.add(veh);
  const size = renderer.getSize(new Vector3()), cam = new PerspectiveCamera(50, size.x / Math.max(1, size.y), 1, 7000);
  const A = new Vector3(), B = new Vector3(), C = new Vector3();
  const frame = (s, k) => {
    at(s, A); at(s + 25, B);
    veh.position.copy(A); veh.lookAt(B.x, A.y, B.z);
    at(s - 70, C); const side = k % 2 ? 24 : -24, dx = B.x - A.x, dz = B.z - A.z, L = Math.hypot(dx, dz) || 1;
    cam.position.set(C.x + (-dz / L) * side, Math.max(C.y, A.y) + 28, C.z + (dx / L) * side);
    cam.lookAt(A.x, A.y + 4, A.z);
    renderer.setRenderTarget(null); renderer.render(scene, cam);
  };
  for (let k = 0; k < stops.length && alive(); k++) {
    const s0 = stops[k] - SPAN / 2;
    await new Promise((done) => {
      const t0 = performance.now();
      const step = () => {
        if (!alive()) return done();
        const f = still ? 0.5 : (performance.now() - t0) / MS;
        if (!document.hidden) frame(s0 + SPAN * Math.min(1, f), k);
        if (f >= 1 || (still && performance.now() - t0 > 1500)) return done();
        setTimeout(() => requestAnimationFrame(step), 30); // ~30 fps
      };
      requestAnimationFrame(step);
    });
  }
  scene.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  return true;
}
