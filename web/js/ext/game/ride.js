// G5d: a trip by rail, road, ferry or air ridden in the world itself (replaces G1.5's three vignettes and the atlas
// fly-over): the train, coach, boat or plane leaves from the travel leg's start in the current scene, runs the whole leg
// on the country layer (stream.js streams the tiles at the vehicle, z7/z5 while it is fast) and arrives at the leg's
// end, where mode.js builds the next scene under a cross-fade. A smooth chase camera follows it the whole way; nothing
// cuts. Compressed time (game tuning, the same rule as drive/cruise.js): the ride lasts 20 s + 0.15 s per km, 25–90 s,
// never less than the Worker's minimum for the leg (worker/progress.js: km ÷ cap × 3600 ÷ 600), eased in and out.
// Positions are metres in the departure scene's frame (stream.js keeps every tile precise far from it).
// Drawn by mode.js's own loop (≤ 30 fps, none while unfocused); step() advances by the real dt it is given.
import { BoxGeometry, ConeGeometry, CylinderGeometry, Matrix4, Mesh, MeshLambertMaterial, Vector3, Group } from "../../vendor/three/three.module.js";
import * as K from "./country.js";
import { vehicleGeo, merge } from "./world.js";
import { getAsset } from "./assets.js";
import { stripGeo } from "./stream.js";
import { frameOf, toLocal, toMap } from "./logic.js";

export const CAP_KMH = { rail: 160, road: 120, ferry: 60, air: 950 }; // worker/progress.js caps
/** Real seconds a leg of km takes (≥ the Worker's minimum for its mode, plus a margin of 2 s). */
export const rideSeconds = (km, mode) => Math.max(Math.min(90, Math.max(25, 20 + 0.15 * km)), Math.max(3, ((km / (CAP_KMH[mode] || 120)) * 3600) / 600) + 2);
/** Share of the length covered at time share u (0..1): eased start and stop (smoothstep), so 0 → 0, 1 → 1. */
export const easeAlong = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
/** Cruise altitude profile (m above the ground) of a flight at share f of its length: climb, cruise, descend. */
export const airAlt = (f, km) => { const top = Math.min(3000, 400 + km * 6); return top * Math.min(1, f / 0.15, (1 - f) / 0.15); };
const LOOK = { rail: [70, 26], road: [36, 14], ferry: [70, 26], air: [160, 48] }; // chase camera: back, up (m)

/**
 * createRide({world, stream, C (departure scene), leg (travel.json), path (flat map units, oriented here → there), still})
 * → Promise<{step(dt) → {x, y (map units), X, Y (frame m), done, f (0..1), km}, dispose(), vehicle (Object3D)}>.
 */
export async function createRide({ world, stream, C, leg, path, still = false }) {
  const mode = leg.mode, origin = { x: C.map.x, y: C.map.y }, base = world.base || 0;
  let xyz = null;
  if (mode !== "air") xyz = await Promise.race([K.drapePath(path, { mode, origin }).catch(() => null), new Promise((r) => setTimeout(() => r(null), 5000))]);
  const P = []; // three-space points (x, height − base, z)
  const F = frameOf(C); // (C14: the leg in the scene's own frame, as the country layer: logic.js frameOf)
  if (xyz && xyz.length >= 6) for (let i = 0; i < xyz.length; i += 3) { const [x, y] = F.toL(xyz[i], xyz[i + 1]); P.push([x, xyz[i + 2] - base, -y]); }
  else for (let i = 0; i + 1 < path.length; i += 2) { const [x, y] = toLocal(C, path[i], path[i + 1]); P.push([x, 0, -y]); }
  // resample long straight pieces (air legs are 2 points) every 200 m so the height can follow the terrain
  const Q = [P[0]];
  for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 200); for (let k = 1; k <= n; k++) Q.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, a[2] + (b[2] - a[2]) * k / n]); }
  const cum = [0];
  for (let i = 1; i < Q.length; i++) cum.push(cum[i - 1] + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][2] - Q[i - 1][2]));
  const total = cum.at(-1) || 1, T = still ? 4 : rideSeconds(leg.km, mode);
  const at = (s, out) => {
    s = Math.max(0, Math.min(total, s));
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] < s) lo = mid; else hi = mid; }
    const f = (s - cum[lo]) / ((cum[hi] - cum[lo]) || 1), a = Q[lo], b = Q[hi];
    out[0] = a[0] + (b[0] - a[0]) * f; out[1] = a[1] + (b[1] - a[1]) * f; out[2] = a[2] + (b[2] - a[2]) * f;
    return out;
  };
  // the way: a ballast bed and rails, or a road strip, along the whole leg (one geometry; the train never floats)
  const g = new Group(); g.name = "ride";
  const ways = [];
  if (mode === "rail") ways.push(new Mesh(stripGeo([[Q, 5, 0.4]]), new MeshLambertMaterial({ color: "#8a7f74", polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
  else if (mode === "road") ways.push(new Mesh(stripGeo([[Q, 9, 0.45]]), new MeshLambertMaterial({ color: "#45474a", polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
  for (const w of ways) g.add(w);
  const mat = new MeshLambertMaterial({ vertexColors: true });
  const kv = mode === "road" ? getAsset("veh_coach") : mode === "ferry" ? getAsset("boat_trawler") : null;
  const T4 = (x, y, z) => new Matrix4().makeTranslation(x, y, z);
  const geo = kv ? null : mode === "rail" ? merge([0, 1, 2, 3, 4].map((c) => [new BoxGeometry(3, 3.4, 18), c ? "#f0ece2" : "#2e86c1", T4(0, 2.1, -c * 19)]).concat([0, 1, 2, 3, 4].map((c) => [new BoxGeometry(3.04, 0.9, 16), "#22303c", T4(0, 2.6, -c * 19)])))
    : mode === "road" ? vehicleGeo("coach")
      : mode === "air" ? merge([[new CylinderGeometry(1.9, 1.9, 34, 10).rotateX(Math.PI / 2), "#f4f6f8", T4(0, 0, 0)], [new ConeGeometry(1.9, 5, 10).rotateX(Math.PI / 2), "#f4f6f8", T4(0, 0, 19.5)], [new BoxGeometry(34, 0.5, 5), "#dfe4ea", T4(0, -0.4, 1)], [new BoxGeometry(11, 0.4, 3), "#dfe4ea", T4(0, 0.6, -15)], [new BoxGeometry(0.4, 6, 4), "#2e5e8e", T4(0, 3.5, -15)], [new BoxGeometry(3.86, 0.6, 26), "#2e5e8e", T4(0, -0.2, 1)]])
        : merge([[new BoxGeometry(5, 2, 18), "#7a4e2d", T4(0, 1, 0)], [new BoxGeometry(4, 2.4, 7), "#f4efe2", T4(0, 3, -3)]]);
  const veh = new Mesh(kv ? kv.geometry : geo, kv ? kv.material : mat);
  veh.castShadow = true; g.add(veh);
  world.scene.add(g);
  const cam = world.camera, A = [0, 0, 0], B = [0, 0, 0], camPos = cam.position.clone(), look = new Vector3(), want = new Vector3();
  const fog0 = { near: world.scene.fog?.near, far: world.scene.fog?.far, cfar: cam.far };
  if (mode === "air" && world.scene.fog) { world.scene.fog.far = Math.max(fog0.far, 14000); cam.far = 15000; cam.updateProjectionMatrix(); }
  else if (world.scene.fog) { world.scene.fog.far = Math.max(fog0.far, 6000); cam.far = Math.max(cam.far, 6200); cam.updateProjectionMatrix(); }
  let t = 0, done = false, off = null;
  const [back, up] = LOOK[mode] || LOOK.rail;
  function step(dt) {
    t += dt;
    const u = Math.min(1, t / T), s = easeAlong(u) * total, f = s / total;
    at(s, A); at(s + 30, B);
    let y = A[1];
    if (mode === "air") y = Math.max(A[1], stream.heightAt(A[0], -A[2]) ?? 0) + airAlt(f, leg.km) + 2;
    else if (mode === "road") { const gh = stream.heightAt(A[0], -A[2]); if (gh != null) y = Math.max(y, gh + 0.3); }
    veh.position.set(A[0], y + (mode === "ferry" ? Math.sin(t * 1.3) * 0.15 : 0), A[2]);
    veh.lookAt(B[0], mode === "air" ? veh.position.y + (airAlt(Math.min(1, f + 0.002), leg.km) - airAlt(f, leg.km)) : veh.position.y, B[2]);
    if (mode === "air") veh.rotateZ(Math.sin(t * 0.3) * 0.04);
    // chase camera: behind and above, eased (a still view when reduced motion is on)
    const dx = B[0] - A[0], dz = B[2] - A[2], L = Math.hypot(dx, dz) || 1;
    want.set(A[0] - (dx / L) * back + (-dz / L) * back * 0.35, y + up, A[2] - (dz / L) * back + (dx / L) * back * 0.35);
    // (the offset from the vehicle is eased, not the position: at 1–2 km/s a lagging position would fall far behind)
    want.x -= A[0]; want.y -= y; want.z -= A[2];
    if (!off) off = camPos.clone().sub(look.set(A[0], y, A[2]));
    if (still) off.copy(want); else off.lerp(want, Math.min(1, dt * (t < 2.5 ? 1.2 : 3)));
    camPos.set(A[0] + off.x, y + off.y, A[2] + off.z);
    cam.position.copy(camPos);
    look.set(A[0], y + 3, A[2]); cam.lookAt(look);
    world.follow(A[0], -A[2], y);
    if (u >= 1) done = true;
    const [mx, my] = toMap(C, A[0], -A[2]);
    return { X: A[0], Y: -A[2], Z: y, x: mx, y: my, f, km: Math.round(f * leg.km), done, h: Math.atan2(-dz, dx) };
  }
  function dispose() {
    g.removeFromParent();
    for (const w of ways) { w.geometry.dispose(); w.material.dispose(); }
    if (geo) geo.dispose();
    mat.dispose();
    if (world.scene.fog) [world.scene.fog.near, world.scene.fog.far] = world.scene.userData.haze || [fog0.near, fog0.far]; // (the hour's haze now, systems/sky.js: a long ride crosses hours)
    cam.far = fog0.cfar; cam.updateProjectionMatrix();
  }
  return { step, dispose, vehicle: veh, T, total };
}
