// Unit tests for Photo Mode tethered Drone physics, procedural quadcopter mesh, Photo Mode integration, and vi-drone i18n.
// Run: node web/js/ext/game/drone.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "../../vendor/three/three.module.js";
import * as GS from "../../core/gamestate.js";
import { createDroneState, createDroneMesh, DRONE_MAX_RADIUS, DRONE_MIN_ALT, DRONE_MAX_ALT, DRONE_ROOF_CLEAR } from "./drone.js";
import { createPhotoMode, recordLandmarkCapture } from "./photo.js";
import { FILES as VI_FILES } from "../../i18n/vi.js";
import { merge } from "../../i18n/vi-core.js";
import viDroneDict from "../../i18n/vi-drone.js";

const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

const VALID_JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP///w==";

// 1. Exponential velocity & tilt inertia + coordinate conventions
{
  const flat = { ground: () => 0, hit: () => false, top: () => 0 };
  const d = createDroneState({ anchorX: 0, anchorY: 0, anchorZ: 0, yaw: 0, pitch: 0.2 });
  assert.equal(d.maxRadius, DRONE_MAX_RADIUS);
  assert.equal(d.minAlt, DRONE_MIN_ALT);
  assert.equal(d.maxAlt, DRONE_MAX_ALT);
  assert.equal(d.dist, 0);

  // Ramp up northward (yaw = 0 -> +y)
  d.step(0.05, { forward: 1 }, flat);
  const vEarly = d.vy;
  assert.ok(vEarly > 0 && vEarly < 10, `expected smooth ramp-up, got vy=${vEarly}`);
  assert.ok(d.tiltPitch > 0, `expected nose-down tilt on forward acceleration, got ${d.tiltPitch}`);

  for (let i = 0; i < 40; i++) d.step(0.05, { forward: 1 }, flat);
  assert.ok(d.vy > 17.5 && d.vy <= 18.01, `expected cruise ~18 m/s, got ${d.vy}`);
  assert.ok(Math.abs(d.vx) < 1e-6);

  // Coasting stop after releasing input
  d.step(0.05, { forward: 0 }, flat);
  assert.ok(d.vy > 10, `expected velocity inertia after release, got ${d.vy}`);
  for (let i = 0; i < 40; i++) d.step(0.05, { forward: 0 }, flat);
  assert.equal(d.vy, 0);
  assert.ok(Math.abs(d.tiltPitch) < 0.01);

  // Sprint + strafe right (yaw = 0 -> +x)
  const d2 = createDroneState({ anchorX: 0, anchorY: 0, anchorZ: 0, yaw: 0 });
  for (let i = 0; i < 40; i++) d2.step(0.05, { right: 1, sprint: true }, flat);
  assert.ok(d2.vx > 35 && d2.vx <= 36.01, `expected sprint strafe ~36 m/s, got ${d2.vx}`);
  assert.ok(d2.tiltRoll > 0.2, `expected bank right tilt > 0, got ${d2.tiltRoll}`);
}

// 2. Radial tether clamp (180 m) + tangential sliding
{
  const flat = { ground: () => 0, hit: () => false, top: () => 0 };
  const d = createDroneState({ anchorX: 25, anchorY: -40, anchorZ: 0, yaw: 0 });
  for (let i = 0; i < 250; i++) d.step(0.05, { forward: 1, sprint: true }, flat);
  assert.ok(d.dist <= 180 + 1e-6, `tether dist exceeded 180: ${d.dist}`);
  assert.ok(d.dist >= 179.9, `expected drone at tether edge, got ${d.dist}`);
  assert.equal(d.tethered, true);

  const x0 = d.x;
  for (let i = 0; i < 20; i++) d.step(0.05, { forward: 1, right: 1, sprint: true }, flat);
  assert.ok(d.x > x0 + 5, "drone should slide tangentially along tether circle");
  assert.ok(Math.hypot(d.x - 25, d.y + 40) <= 180 + 1e-6, "tether radius preserved while sliding");
}

// 3. Ground (including sloped terrain), max altitude, and roof clearance
{
  const sloped = { ground: (x, y) => 10 + 0.1 * x + 0.05 * y, hit: () => false, top: () => 0 };
  const d = createDroneState({ anchorX: 0, anchorY: 0, anchorZ: 10, yaw: 0 });

  // Min altitude above ground
  for (let i = 0; i < 60; i++) d.step(0.05, { up: -1, forward: 1 }, sloped);
  const gHere = sloped.ground(d.x, d.y);
  assert.ok(Math.abs((d.z - gHere) - DRONE_MIN_ALT) < 1e-4, `min alt ${d.z - gHere} != ${DRONE_MIN_ALT}`);
  assert.ok(Math.abs(d.alt - DRONE_MIN_ALT) < 1e-4);

  // Max altitude above ground
  for (let i = 0; i < 300; i++) d.step(0.05, { up: 1, sprint: true }, sloped);
  assert.ok(Math.abs((d.z - sloped.ground(d.x, d.y)) - DRONE_MAX_ALT) < 1e-4, `max alt ${d.alt}`);

  // Roof clearance when flying above a 25 m building and descending
  const bldgEnv = {
    ground: () => 0,
    hit: (x, y, r) => x + r > 10 && x - r < 30 && y + r > -10 && y - r < 10,
    top: (x, y, r) => (x + r > 10 && x - r < 30 && y + r > -10 && y - r < 10 ? 25 : 0),
  };
  const dRoof = createDroneState({ anchorX: 0, anchorY: 0, anchorZ: 0, startZ: 35, yaw: Math.PI / 2 });
  for (let i = 0; i < 30; i++) dRoof.step(0.05, { forward: 1 }, bldgEnv);
  assert.ok(dRoof.x > 12 && dRoof.x < 28, `expected drone over roof above 25m, x=${dRoof.x}`);
  for (let i = 0; i < 60; i++) dRoof.step(0.05, { up: -1 }, bldgEnv);
  assert.ok(dRoof.z >= 25 + DRONE_ROOF_CLEAR - 1e-4, `expected roof clearance >= ${25 + DRONE_ROOF_CLEAR}, got ${dRoof.z}`);
}

// 4. Wall sliding when below roof height
{
  const bldgEnv = {
    ground: () => 0,
    hit: (x, y, r) => x + r > 10 && x - r < 30 && y + r > -30 && y - r < 30,
    top: (x, y, r) => (x + r > 10 && x - r < 30 && y + r > -30 && y - r < 30 ? 25 : 0),
  };
  const d = createDroneState({ anchorX: 5, anchorY: 0, anchorZ: 0, startZ: 8, yaw: Math.PI / 2 });
  for (let i = 0; i < 30; i++) {
    d.step(0.05, { forward: 1, right: -1 }, bldgEnv); // +x (blocked at 10) and +y (free!)
    assert.equal(bldgEnv.hit(d.x, d.y, d.radius - 1e-4), false, `step ${i}: drone penetrated wall`);
  }
  assert.ok(d.x <= 10 - d.radius + 1e-4, `drone entered building wall below roof: x=${d.x}`);
  assert.ok(d.y > 5, `drone failed to slide along wall in +y: y=${d.y}`);

  // Rising above roof height (25 m) allows flying right across the building
  for (let i = 0; i < 60; i++) d.step(0.05, { up: 1 }, bldgEnv);
  assert.ok(d.z > 26);
  for (let i = 0; i < 30; i++) d.step(0.05, { forward: 1 }, bldgEnv);
  assert.ok(d.x > 14, `expected drone to fly over roof when above 25m, got x=${d.x}`);
}

// 5. Procedural quadcopter mesh + update + dispose
{
  const scene = new THREE.Scene();
  const mesh = createDroneMesh(THREE);
  scene.add(mesh.object);
  assert.equal(mesh.object.name, "drone");

  const hull = mesh.object.getObjectByName("drone-hull");
  const canopy = mesh.object.getObjectByName("drone-canopy");
  const battery = mesh.object.getObjectByName("drone-battery");
  const band = mesh.object.getObjectByName("drone-band");
  const gimbal = mesh.object.getObjectByName("drone-gimbal");
  assert.equal(hull.geometry.parameters.radialSegments, 8, "octagonal hull");
  assert.equal(canopy.geometry.parameters.radialSegments, 8, "octagonal canopy");
  assert.ok(battery && band && gimbal);
  assert.equal(mesh.rotors.length, 4);
  assert.equal(mesh.leds.length, 4);
  for (let i = 0; i < 4; i++) {
    assert.ok(mesh.object.getObjectByName(`drone-arm-${i}`));
    assert.ok(mesh.object.getObjectByName(`drone-blur-${i}`));
  }

  const state = { x: 12, y: -8, z: 24, vx: 6, vy: 4, vz: 1, yaw: 0.5, pitch: 0.3, tiltPitch: 0.15, tiltRoll: -0.1 };
  const r0Before = mesh.rotors.map((r) => r.blades.rotation.y);
  mesh.update(0.1, state);
  assert.ok(Math.abs(mesh.object.position.x - 12) < 1e-6);
  assert.ok(Math.abs(mesh.object.position.y - 24) < 0.05);
  assert.ok(Math.abs(mesh.object.position.z - 8) < 1e-6);
  for (let i = 0; i < 4; i++) {
    assert.notEqual(mesh.rotors[i].blades.rotation.y, r0Before[i], `rotor ${i} should spin`);
  }
  const c0 = mesh.leds[0].mat.color.getHex();
  mesh.update(0.5, state);
  const c1 = mesh.leds[0].mat.color.getHex();
  assert.notEqual(c0, c1, "nav LED should blink across phase");

  mesh.dispose();
  assert.equal(mesh.object.parent, null, "dispose removes drone from scene");
}

// 6. Photo Mode integration: camera restore, zero player teleport, FPV snapshot hide, landmark around drone OR player
{
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.5, 0.5, 3000);
  camera.position.set(42, 3.5, 12);
  camera.lookAt(42, 2, 17);
  camera.updateMatrixWorld();
  const origPos = camera.position.toArray();

  const S = {
    px: 42,
    py: -17,
    yaw: 0.4,
    pitch: 0.25,
    dist: 5,
    fov: 55,
    fp: true,
    vel: [2, -1],
    keys: new Set(["du"]),
    cityId: "hn",
    cityName: () => "Hà Nội",
    C: { map: { x: 1000, y: 500, scale: 1 }, half_m: 300 },
    world: {
      scene,
      camera,
      items: [
        { kind: "landmark", x: 150, y: -17, r: 45, data: { name: "Tháp Rùa" } },
      ],
      ground: () => 0,
      block: { hit: () => false, top: () => 0 },
      viewCalled: null,
      view(x, y, z) { this.viewCalled = [x, y, z]; },
    },
    canvas: { width: 800, height: 600 },
    renderCalls: 0,
    render() { this.renderCalls++; },
    fixedHour: () => null,
  };

  const st = mem();
  const pm = createPhotoMode(S, { storage: st });
  assert.equal(pm.isDroneActive(), false);
  assert.equal(pm.toggleDrone(true), true);
  assert.equal(pm.isDroneActive(), true);
  assert.ok(scene.getObjectByName("drone"), "drone mesh added to scene");
  assert.equal(S.px, 42);
  assert.equal(S.py, -17);

  // Step drone ~108m east toward Tháp Rùa without moving S.px/S.py
  for (let i = 0; i < 120; i++) {
    pm.stepDrone(0.05, { forward: 1, up: 1, yaw: Math.PI / 2, pitch: 0.3 }, { ground: () => 0, hit: () => false, top: () => 0 });
  }
  const ds = pm.getDroneState();
  assert.ok(ds.x > 130 && ds.x < 180, `drone should be near landmark at x=150, got ${ds.x}`);
  assert.equal(S.px, 42, "player X untouched");
  assert.equal(S.py, -17, "player Y untouched");

  // FPV mode hides mesh during snapshot
  pm.setDroneView("fpv");
  assert.equal(scene.getObjectByName("drone").visible, false);

  // recordLandmarkCapture detects landmark near drone OR player without moving player
  const gs = GS.store(st);
  const resDrone = recordLandmarkCapture({
    storage: st,
    gs,
    cityId: "hn",
    cityName: "Hà Nội",
    C: S.C,
    world: S.world,
    px: S.px,
    py: S.py,
    droneX: ds.x,
    droneY: ds.y,
    dataUrl: VALID_JPEG,
  });
  assert.equal(resDrone.ok, true);
  assert.equal(resDrone.landmark?.name, "Tháp Rùa");
  assert.equal(S.px, 42);
  assert.equal(S.py, -17);

  // Also detects landmark near player when drone is far away over empty spot
  const resPlayer = recordLandmarkCapture({
    storage: st,
    gs,
    cityId: "hn",
    cityName: "Hà Nội",
    C: S.C,
    world: S.world,
    px: 148,
    py: -17,
    droneX: -50,
    droneY: -50,
    dataUrl: VALID_JPEG,
  });
  assert.equal(resPlayer.landmark?.name, "Tháp Rùa");

  // Closing Photo Mode disposes drone mesh and restores camera
  pm.close();
  assert.equal(pm.isDroneActive(), false);
  assert.equal(scene.getObjectByName("drone"), undefined, "drone mesh disposed on close");
  assert.equal(S.yaw, 0.4);
  assert.equal(S.pitch, 0.25);
  assert.equal(S.dist, 5);
  assert.equal(S.fp, true);
  assert.deepEqual(camera.position.toArray(), origPos);
  assert.deepEqual(S.world.viewCalled, [42, -17, 0]);
  assert.equal(S.px, 42);
  assert.equal(S.py, -17);

  // Dispose also cleans up active drone
  pm.toggleDrone(true);
  assert.equal(pm.isDroneActive(), true);
  pm.dispose();
  assert.equal(pm.isDroneActive(), false);
  assert.equal(scene.getObjectByName("drone"), undefined);
}

// 7. UI contract + no data-opens + Vietnamese i18n zero conflicts
{
  const photoSrc = readFileSync(new URL("./photo.js", import.meta.url), "utf8");
  const featSrc = readFileSync(new URL("./features/photo.js", import.meta.url), "utf8");
  const droneSrc = readFileSync(new URL("./drone.js", import.meta.url), "utf8");
  assert.ok(!/data-opens/.test(photoSrc + featSrc + droneSrc), "one-opener rule: zero data-opens in drone/photo UI");
  assert.equal(DRONE_MAX_RADIUS, 180);
  for (const attr of ['data-ph="drone"', 'aria-pressed', 'data-ph="drone-view"', "${DRONE_MAX_RADIUS}m", "WASD to fly · Space up, Shift down · Drag to look"]) {
    assert.ok(photoSrc.includes(attr), `photo.js missing ${attr}`);
  }

  const merged = Object.create(null);
  const conflicts = [];
  merge({ ...VI_FILES, "vi-drone": viDroneDict }, merged, Object.create(null), conflicts);
  assert.equal(conflicts.length, 0, `i18n conflicts: ${JSON.stringify(conflicts)}`);

  const rx = /(?<![\w.$])t\(\s*"((?:[^"\\]|\\.)*)"\s*[,)]/g;
  for (const src of [photoSrc, featSrc, droneSrc]) {
    for (const m of src.matchAll(rx)) {
      const k = JSON.parse(`"${m[1]}"`);
      if (/[A-Za-z]{2}/.test(k)) {
        assert.ok(merged[k], `Missing Vietnamese translation for t(${JSON.stringify(k)})`);
      }
    }
  }
}

console.log("drone ok");
