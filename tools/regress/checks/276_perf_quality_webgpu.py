"""tools/regress checks: Group 1-4 runtime contracts for 60 FPS, 3D visuals, suspension/IK/EMS 115, and WebGPU parity."""
from regress.common import *  # noqa: F401,F403

_SAVE = (
    "localStorage.removeItem('vnciv-game');"
    " localStorage.setItem('vnciv-save', JSON.stringify({v: 2, at: 1, char: {name: 'Lan', home: 'HN', former: '', look: '021050'}, stamps: {}, done: {}, trips: [], npcs: {}, vnd: 500000, wardrobe: [], questProgress: {}, city: 'hn', pos: null}));"
    " localStorage.setItem('vnciv-game-gfx', 'real');"
    " localStorage.removeItem('vnciv-game-journal');"
)

_LOAD = [
    ("until", "window.__game && __game.world && __game.livingData && document.querySelector('.gm-loading').hidden", 180000),
    ("wait", 1200, "living scene settled after load"),
]

_END = [("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)]

_CHECK_JS = r"""(async () => {
  const G = __game, W = G.world, S = W.scene;
  const { vehicle } = await import('./js/ext/game/chars.js');
  const { createVehicle, stepLivingVehicle } = await import('./js/ext/game/drive/vehicle.js');
  const { footSlopeOffset, computeLookAtAngles } = await import('./js/ext/game/pose.js');
  const { createEmsState, stepEms, getEmsSirenState } = await import('./js/ext/game/social/ems.js');
  const { detectWebGpu, createGpuPostChain } = await import('./js/ext/game/gpu.js');

  dispatchEvent(new Event('blur'));
  let ts = performance.now() / 1000;

  // --- Group 1: DRS, Reflection Layer Culling, CPU caches & Country Worker ---
  const drsSt = G.drs?.state?.();
  const stats = W.stats || {};
  const sunMask = W.look?.sun?.layers?.mask ?? 0;
  const hemiMask = W.look?.hemi?.layers?.mask ?? 0;

  // --- Group 2: Night Lamp Cones (real vs clean), Active Vehicle Lights, Wheel Spray & Skid ---
  G.look?.force?.('real');
  G.rainFix = 0.75;
  G.setHour(21.5);
  await G.applyClock(Date.now());
  W.setWeather({ rain: 0.75, cloud: 80 });
  for (let i = 0; i < 20; i++) G.update(1 / 20, (ts += 1 / 20));
  G.render();

  const cones = S.getObjectByName('vfxLampCones');
  const conesRealVisible = !!cones?.visible;
  G.look?.force?.('clean');
  const conesCleanHidden = cones ? !cones.visible : false;
  G.look?.force?.('real');
  const conesRestoredVisible = !!cones?.visible;

  const sedan = vehicle('sedan');
  const amb = vehicle('suv', { variant: 'ambulance' });
  let vehLightsOk = typeof sedan?.setLights === 'function' && typeof amb?.setLights === 'function';
  if (vehLightsOk) {
    sedan.setLights({ head: true, brake: true, turn: 1, night: 1, rain: 0.5 });
    amb.setLights({ head: true, brake: false, turn: 0, night: 1, rain: 0.5 });
  }
  const ambulanceOk = !!(amb && typeof amb.dispose === 'function');
  sedan?.dispose?.();
  amb?.dispose?.();

  let vfxOk = false, spraySpawned = 0, skidSpawned = 0, sprayMesh = false, skidMesh = false;
  if (W.vfx) {
    W.vfx.spawnSpray(0, 1.0, 0, 1.2, 1.4, 0, 0.45);
    W.vfx.spawnSkid(0, 0, 0, 0, 1);
    G.update(1 / 30, (ts += 1 / 30));
    spraySpawned = W.vfx.stats?.spraySpawned ?? 0;
    skidSpawned = W.vfx.stats?.skidSpawned ?? 0;
    sprayMesh = !!S.getObjectByName('vfxWheelSpray');
    skidMesh = !!S.getObjectByName('vfxSkidMarks');
    vfxOk = spraySpawned >= 1 && skidSpawned >= 1 && sprayMesh && skidMesh;
  }

  // --- Group 3: Suspension, Flat-ground Foot IK zero-op / Look-At, & 115 EMS Responder ---
  const st = createVehicle('sedan', 0, 0, 0);
  for (let i = 0; i < 30; i++) stepLivingVehicle(st, { throttle: 1, brake: 0, steer: 0 }, 1 / 30);
  for (let i = 0; i < 10; i++) stepLivingVehicle(st, { throttle: 0, brake: 1, steer: 0.35 }, 1 / 30);
  const suspOk = Number.isFinite(st.suspPitch) && Math.abs(st.suspPitch) > 1e-4 && st.braking === true;

  const ikFlat = footSlopeOffset(0, 0, 0);
  const ikSlope = footSlopeOffset(0.12, -0.05, 0);
  const lookAng = computeLookAtAngles(3, 0.2, 4, 0);
  const lookOk = Number.isFinite(lookAng.yaw) && Number.isFinite(lookAng.pitch) && Math.abs(lookAng.yaw) <= 0.65;

  const liveEmsPresent = !!G.livingData?.world?.ems;
  const ems = createEmsState(), asked = [], cars = { call: (c) => asked.push(c), home() {}, calls: () => asked.map((c) => ({ id: c.id, at: 'way', a: 1, x: 40 - asked.t, y: 15, h: 0, v: 10 })) }; // (the traffic, core/calls.js: its own node test)
  for (asked.t = 0; asked.t < 20; asked.t++) stepEms(ems, { service: cars, npcs: [{ id: 'npc_test', x: 10, y: 15, vitals: { state: 'ko' } }], dt: 0.05, now: 1050 + asked.t * 50, playerPos: { x: 10, y: 15 } });
  const unit = ems.unit, emsMoved = !!unit && unit.x < 25;
  const sirenSt = getEmsSirenState({ ems });

  // --- Group 4: WebGPU helper contracts (avoid Blink 'No available adapters.' warning under SwiftShader) ---
  const gpuProbeOk = typeof detectWebGpu === 'function';
  const gpuPostChainFn = typeof createGpuPostChain === 'function';

  // Cleanup
  G.rainFix = null;
  G.setHour(null);
  G.look?.force?.('real');
  await G.applyClock(Date.now());
  dispatchEvent(new Event('focus'));

  return {
    drsScale: drsSt?.scale ?? -1,
    reflMask: stats.refl?.mask ?? -1,
    reflFar: stats.refl?.far ?? -1,
    hasSignals: stats.signals != null,
    hasTraffic: stats.traffic != null,
    workerBuilds: G.stream?.stats?.workerBuilds ?? -1,
    sunReflLayer: (sunMask & 4) !== 0,
    hemiReflLayer: (hemiMask & 4) !== 0,
    conesExist: !!cones,
    conesCount: cones?.count ?? 0,
    conesRealVisible,
    conesCleanHidden,
    conesRestoredVisible,
    vehLightsOk,
    ambulanceOk,
    vfxOk,
    liveEmsPresent,
    suspOk,
    ikFlatInactive: ikFlat.active === false,
    ikSlopeActive: ikSlope.active === true,
    lookOk,
    emsDispatched: !!unit,
    emsMoved,
    emsVehicleCount: asked.length,
    emsSirenActive: !!sirenSt?.active,
    gpuProbeOk,
    gpuPostChainFn,
    glErr: W.renderer?.getContext?.()?.getError?.() ?? 0,
  };
})()"""

CHECKS = [
    dict(
        name="perf_quality3d: G1-G4 perf telemetry, night lamp cones/VFX, suspension/IK/EMS 115, and WebGPU probe",
        url="#game=hn",
        ready="!!window.__app",
        init=_SAVE,
        steps=_LOAD + [("save", "r", _CHECK_JS)] + _END,
        expect=(
            "S.r.drsScale >= 0.72 && S.r.drsScale <= 1"
            " && S.r.reflMask === 2 && S.r.reflFar > 0 && S.r.reflFar <= 900"
            " && S.r.hasSignals && S.r.hasTraffic && S.r.workerBuilds >= 0"
            " && S.r.sunReflLayer && S.r.hemiReflLayer"
            " && S.r.conesExist && S.r.conesCount > 0 && S.r.conesRealVisible && S.r.conesCleanHidden && S.r.conesRestoredVisible"
            " && S.r.vehLightsOk && S.r.ambulanceOk && S.r.vfxOk"
            " && S.r.liveEmsPresent && S.r.suspOk && S.r.ikFlatInactive && S.r.ikSlopeActive && S.r.lookOk"
            " && S.r.emsDispatched && S.r.emsMoved && S.r.emsVehicleCount === 1 && S.r.emsSirenActive"
            " && S.r.gpuProbeOk && S.r.gpuPostChainFn && S.r.glErr === 0"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
]
