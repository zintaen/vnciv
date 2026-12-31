"""tools/regress checks: living-world 3D hubs, melee combo, motorbike idle foot-down IK, carjacking paint/kind preservation, and uniformed police dispatch."""
from regress.common import *  # noqa: F401,F403

_INIT = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm'})); " + RUN_CLOCK
_LOAD = [
    ("until", "window.__game && __game.world && __game.livingData && document.querySelector('.gm-loading').hidden", 180000),
    ("wait", 1200, "living mode settled after load"),
]
_END = [("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)]

_LIVING_CHECK = r"""(async () => {
  const G = __game, d = G.livingData, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const until = async (fn, ms) => {
    for (const t0 = Date.now(); !fn() && Date.now() - t0 < ms;) {
      G.update(1 / 30, (ts += 1 / 30));
      await T(40);
    }
    return fn();
  };
  let ts = performance.now() / 1000;
  dispatchEvent(new Event('blur'));

  if (!(await until(() => !!(G.live?.crowd && G.live?.sim && d.hubs3d?.root && G.live.nearAgents.length > 0), 30000))) {
    return { err: 'timeout_init', hasCrowd: !!G.live?.crowd, hasSim: !!G.live?.sim, agents: G.live?.nearAgents?.length || 0 };
  }

  // 1. Hubs placed in scene: the clinic, the police post and the phở shop from the kit pack "service", the rest from parts
  await d.hubs3d.ready;
  const hubAssets = ['svc_clinic', 'svc_police', 'svc_pho', 'svc_repair', 'svc_tailor', 'svc_cyclo'].filter((k) => d.hubs3d.root.getObjectByName(k)?.children.some((o) => o.isLOD && o.children.length)).length;
  let hubMeshes = 0;
  d.hubs3d.root.traverse((o) => { if (o.isMesh) hubMeshes++; });
  const hubsInScene = W.scene.children.includes(d.hubs3d.root);

  // 2. Player melee triggers punchT animation & advances comboStep
  G.hooks('mouseClick', 0);
  G.update(1 / 30, (ts += 1 / 30));
  const punch0 = {
    active: !!d.punchActive,
    step: G.livingPose?.punchStep,
    t: G.livingPose?.punchT || 0,
  };
  await T(440);
  G.hooks('mouseClick', 0);
  G.update(1 / 30, (ts += 1 / 30));
  const punch1Step = G.livingPose?.punchStep;

  // 3. Motorbike idle foot-down ("chống chân") lowers left foot toward ground when stopped vs moving
  const moto = { id: 'reg_moto', kind: 'scooter', x: G.px + 1.5, y: G.py, h: 0, paint: '#c84b31', rideable: true };
  G.live.parked.push(moto);
  const gotOn = G.live.getOn(moto, G.me, { living: true });
  let footDownStopped = false, footDownMoving = true, footRelStopped = null, footRelMoving = null;
  if (gotOn && G.live.car) {
    G.live.car.st.v = 0;
    for (let i = 0; i < 24; i++) G.update(1 / 30, (ts += 1 / 30));
    G.me.updateMatrixWorld(true);
    footDownStopped = !!G.livingPose?.footDown;
    const seatY0 = G.me.getWorldPosition(G.me.position.clone()).y;
    const footY0 = G.me.getObjectByName('foot_L').getWorldPosition(G.me.position.clone()).y;
    footRelStopped = footY0 - seatY0;

    for (let i = 0; i < 24; i++) {
      G.live.car.st.v = 6.5;
      G.update(1 / 30, (ts += 1 / 30));
    }
    G.me.updateMatrixWorld(true);
    footDownMoving = !!G.livingPose?.footDown;
    const seatY1 = G.me.getWorldPosition(G.me.position.clone()).y;
    const footY1 = G.me.getObjectByName('foot_L').getWorldPosition(G.me.position.clone()).y;
    footRelMoving = footY1 - seatY1;

    G.live.car.st.v = 0;
    const off = G.live.getOff(G.me);
    if (off) { G.px = off.x; G.py = off.y; G.near = null; G.checkNear(0); }
    G.update(1 / 30, (ts += 1 / 30));
    G.me.updateMatrixWorld(true);
    const dismountFootRel = G.me.getObjectByName('foot_L').getWorldPosition(G.me.position.clone()).y - W.surface(G.px, G.py);
    footRelMoving = footRelMoving + (dismountFootRel >= -0.05 ? 0 : -10);
  }

  // 4. A vehicle with somebody in it is never offered (borrowing is for parked, free ones)
  const ag = G.live.nearAgents.find((a) => Math.abs(a.v || 0) < 9) || G.live.nearAgents[0];
  let occupiedKept = false;
  if (ag) { ag.v = 0.5; G.px = ag.x - 1.4; G.py = ag.y; G.ph = G.yaw = Math.PI / 2; G.checkNear(0); occupiedKept = G.near?.p?.id !== ag.id && G.live.nearAnyVehicle(G.px, G.py, 4.5, G.ph)?.kind !== 'traffic'; }

  // 5. Wave 1 game feel: hit-stop + damped shake decay to zero, and continuous knockdown -> getup transition
  G.hitStop(45);
  G.shake(0.18, 120);
  const shakeStarted = G.shakeMag > 0 && G.hitStopMs > 0;
  for (let i = 0; i < 8; i++) G.update(1 / 30, (ts += 1 / 30));
  const shakeSettled = G.shakeMag === 0 && G.hitStopMs === 0;

  // (he falls, lies and gets up in the game's own time; the state set by hand with no time left skipped the fall)
  Object.assign(d.vitals, { state: 'knockdown', stateMs: 600 });
  const rise = { down: 9, jump: 0, end: 9, steps: 0 };
  for (; rise.steps < 260 && d.vitals.state !== 'ok'; rise.steps++) {
    G.update(1 / 30, (ts += 1 / 30));
    const y = G.me.getObjectByName('hips').position.y;
    if (d.vitals.state === 'getup') rise.jump = Math.max(rise.jump, Math.abs(y - rise.end));
    rise.down = Math.min(rise.down, y); rise.end = y;
  }
  const getupSmooth = d.vitals.state === 'ok' && rise.down < 0.35 && rise.jump < 0.06 && rise.end > 0.7;
  Object.assign(d.vitals, { rise: null, dustMs: 0 });
  d.vitals.state = 'ok';
  d.vitals.stateMs = 0;

  // 6. Three breaches of the traffic law bring one traffic police motorbike; nobody standing there becomes an officer
  G.px = 0; G.py = 0; G.ph = G.face = 0;
  G.livingData.world.npcs.set('civ_worker_test', {
    id: 'civ_worker_test', seed: 1, char: 'worker', paints: ['#3b5a7a', '#3a3d46'],
    x: G.px + 4, y: G.py + 4, yaw: 0, homeX: G.px + 4, homeY: G.py + 4,
    profile: { id: 'civ_worker_test', role: 'worker', region: 'south', speech: 'playful', isOfficer: false, isSecurity: false, traits: { bravery: 0.4, temper: 0.3, curiosity: 0.4, lawfulness: 0.7, friendliness: 0.6 } },
    vitals: { hp: 100, maxHp: 100, stamina: 100, maxStamina: 100, state: 'ok', dizzyMs: 0, stateMs: 0, safeUntil: 0, sootMs: 0, lastHitAt: -Infinity, hitDir: 'front', comboStep: 0, lastAttackAt: -Infinity, attackReadyAt: 0, blockActive: false, hospitalMs: 0 },
    commitUntil: 0, actualSpeed: 0,
  });
  d.world.reminders.calling = true; d.world.reminders.since = Date.now();
  for (let i = 0; i < 200 && !d.world.pursuit.units.size; i++) { await T(40); G.update(1 / 30, (ts += 1 / 30)); }
  const units = [...d.world.pursuit.units.values()], copsOk = units.length === 1 && units[0].role === 'police_moto';
  const civIntact = d.world.npcs.get('civ_worker_test')?.char === 'worker';
  d.world.reminders.calling = false;

  // 7. Milestone 1 additions: setLiveTrafficIds, "auto" default, dark frosted Display <select>, walkable phoShop heal + reputation, upright idle feet
  const hasLiveTrafficHook = typeof W.setLiveTrafficIds === 'function';
  const lookSt = G.look?.state?.();
  const defaultTierReal = G.gfxPref?.() === 'auto' && lookSt?.pref === 'auto' && (lookSt?.why === 'software renderer' ? lookSt?.tier === 'clean' : lookSt?.tier === 'real');
  G.panel(true);
  G.renderTab('display');
  const gfxSel = document.querySelector('.gm-set select[name="gfx"]');
  const selBg = gfxSel ? getComputedStyle(gfxSel).backgroundColor : '';
  const darkDisplaySelect = Boolean(gfxSel && selBg && selBg !== 'rgb(255, 255, 255)');
  G.panel(false);

  const ps = d.hubs?.phoShop;
  let phoMeshes = 0;
  d.hubs3d.root.traverse((o) => { if (o.isMesh) phoMeshes++; });
  let phoHealOk = false;
  if (ps) {
    G.px = ps.x; G.py = ps.y; G.ph = G.face = 0;
    d.vitals.hp = 50;
    const rep0 = d.world.reputation?.score || 0;
    G.update(1 / 30, (ts += 1 / 30));
    G.checkNear(0);
    if (G.near?.kind === 'eat_pho') {
      await G.use();
      const foodBtn = document.querySelector('.gm-dialog:not([hidden]) [data-food="pho_bo"]') || document.querySelector('.gm-dialog:not([hidden]) [data-food]');
      if (foodBtn) {
        foodBtn.click();
        G.closeDialog?.();
      }
    }
    phoHealOk = d.vitals.hp >= 90 && (d.world.reputation?.score || 0) > rep0;
  }

  for (let i = 0; i < 105; i++) G.update(1 / 30, (ts += 1 / 30));
  G.me.updateMatrixWorld(true);
  const hipP = G.me.getObjectByName('hips').getWorldPosition(G.me.position.clone());
  const fLP = G.me.getObjectByName('foot_L').getWorldPosition(G.me.position.clone());
  const fRP = G.me.getObjectByName('foot_R').getWorldPosition(G.me.position.clone());
  const midX = (fLP.x + fRP.x) * 0.5, midZ = (fLP.z + fRP.z) * 0.5;
  const idleOffset = Math.hypot(hipP.x - midX, hipP.z - midZ);
  const idleUpright = idleOffset < 0.14;

  return {
    hubsInScene, hubAssets, hubMeshes,
    punch0, punch1Step,
    gotOn, footDownStopped, footDownMoving,
    footDelta: (footRelStopped != null && footRelMoving != null) ? Math.round((footRelMoving - footRelStopped) * 1000) / 1000 : null,
    occupiedKept,
    shakeStarted, shakeSettled, getupSmooth, rise,
    copsOk, civIntact,
    hasLiveTrafficHook, defaultTierReal, darkDisplaySelect, phoMeshes, phoHealOk,
    idleOffset: Math.round(idleOffset * 1000) / 1000, idleUpright,
  };
})()"""

# Every parked vehicle near the player can be borrowed by the use key: one of each kind and the clinic's ambulance (owner
# 2026-12-23: it could not). One with somebody in it cannot be taken (owner 2026-12-25).
_ENTER_ALL = r"""(async () => {
  const G = __game, d = G.livingData, W = G.world, L = G.live, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), out = { taken: {}, failed: [] };
  let ts = performance.now() / 1000;
  dispatchEvent(new Event('blur'));
  const calm = () => { Object.assign(d.vitals, { hp: 100, state: 'ok', stateMs: 0 }); d.playerRagdoll = null; };
  const until = async (fn, ms) => { let n = 0; for (const t0 = Date.now(); !fn() && (Date.now() - t0 < ms || n < ms * 0.03);) { n++; calm(); G.update(1 / 30, (ts += 1 / 30)); await T(25); } return !!fn(); }; // (ms of the game's own time at least: at 3 frames a second 4 s are 12 frames, and a car is at 1.3 m/s)
  const go = (x, y) => { G.px = x; G.py = y; G.vel = [0, 0]; G.camT = null; };
  // beside vehicle v (its state read by at()), the prompt names it, E gets the player into that very one
  const enter = async (name, id, at) => {
    if (L.car) { L.eject(G.me); await until(() => !d.playerRagdoll, 200); }
    d.mountSeq = null; calm();
    const v = at(); if (!v) { out.failed.push([name, 'gone']); return false; }
    go(v.x - Math.sin(v.h) * 1.5, v.y + Math.cos(v.h) * 1.5); G.ph = G.yaw = Math.atan2(v.x - G.px, v.y - G.py); G.near = null; G.checkNear(0);
    if (G.near?.p?.id !== id) { out.failed.push([name, 'prompt', G.near?.kind || null, String(G.near?.p?.id)]); return false; }
    G.use();
    const ok = (await until(() => !!L.car, 9000)) && L.car.id === id;
    if (ok) out.taken[name] = [L.car.st.kind, L.car.variant || '', L.car.visualId]; else out.failed.push([name, 'enter', L.car?.id || null, L.parked.includes(v) ? 'still parked' : 'taken away']);
    return ok;
  };
  if (!(await until(() => L.crowd && L.sim && L.parked.length > 3, 30000))) return { err: 'load' };
  const x0 = G.px, y0 = G.py;
  // the clinic's ambulance: parked beside it once the player is near
  const H = d.hubs.hospital; go(H.x, H.y); await until(() => L.parked.some((p) => p.id === 'hub_ambulance'), 20000);
  await until(() => { let ok = false; W.scene.traverse((n) => { ok ||= /ambulance_beacon_L_mesh$/.test(n.name); }); return ok; }, W.lodTier === 'clean' ? 0 : 30000); // (its own model; the light tier, a software GPU's, draws the stand-in)
  await enter('clinic ambulance', 'hub_ambulance', () => L.parked.find((p) => p.id === 'hub_ambulance'));
  if (L.car) {
    const horn = () => dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true })), a = L.car, x = a.st.x, y = a.st.y;
    out.sirenOff = !a.siren; horn(); out.sirenOn = !!a.siren;
    // (what is drawn, not the flag: each lamp's own light, in turn)
    const seen = new Set(); await until(() => { const v = []; a.v.object.traverse((n) => { if (n.isMesh && /beacon_[LR]_mesh$/.test(n.name)) v.push(n.material.emissiveIntensity > 1 ? 1 : 0); }); if (!v.length) { let b = 0; a.v.object.traverse((n) => { b ||= n.isMesh ? n.userData.policeBeacon || 0 : 0; }); v.push(b > 0 ? 1 : 0, b < 0 ? 1 : 0); } /* (the stand-in's bar: one side, then the other) */ seen.add(v.join('')); return false; }, 1500);
    out.lamps = (seen.has('10') && seen.has('01') && !seen.has('11')); out.lampsSeen = [...seen]; horn(); out.sirenOffAgain = !a.siren;
    dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true })); await until(() => a.st.v > 3 || !L.car, 4000); dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true })); out.drove = Math.hypot(a.st.x - x, a.st.y - y) > 0.5; out.v = a.st.v; a.st.v = 0;
    // (it leaves its bay: nothing unseen holds it)
    const B = H.ambulance; await until(() => Math.hypot(a.st.x - B.x, a.st.y - B.y) > 5 || (dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true })), false), 6000); dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true })); a.st.v = 0;
    out.bayFree = Math.hypot(a.st.x - B.x, a.st.y - B.y) > 5 && !W.space.occ.hit(B.x, B.y, 0.4);
  }
  // back from the hospital: before the clinic's door, on free ground, face to the street, the camera in no wall
  if (L.car) L.eject(G.me); go(x0, y0); await until(() => false, 200);
  Object.assign(d.vitals, { hp: 0, state: 'ko', stateMs: 50 });
  for (let i = 0; i < 400 && (Math.hypot(G.px - H.x, G.py - H.y) > 5 || d.vitals.state === 'ko'); i++) { G.update(1 / 30, (ts += 1 / 30)); await T(15); }
  G.update(1 / 30, (ts += 1 / 30)); G.render(); const cp = W.camera.position;
  out.back = [Math.hypot(G.px - H.x, G.py - H.y) < 2.5, !W.solid(G.px, G.py, 0.35), Math.sin(G.face) * Math.sin(H.yaw) - Math.cos(G.face) * Math.cos(H.yaw) > 0.9, !W.block.hit(cp.x, -cp.z, 0.1) && !W.space.occ.hit(cp.x, -cp.z, 0.1, (q) => /^hub-/.test(q))];
  // one parked vehicle of every kind there is round the start (the kerb's rows, the trikes, a moored boat)
  if (L.car) L.eject(G.me); go(x0, y0); await until(() => L.parked.some((p) => /^p\d/.test(p.id)), 8000);
  await until(() => false, 600);
  // (the rows are laid out anew every 90-300 m: go to it, let them settle, then take the nearest one of that kind)
  const near = (k) => L.parked.filter((p) => p.kind === k && p.id !== 'hub_ambulance' && !p.loose).sort((a, b) => Math.hypot(a.x - G.px, a.y - G.py) - Math.hypot(b.x - G.px, b.y - G.py))[0];
  for (const k of new Set(L.parked.filter((p) => p.id !== 'hub_ambulance').map((p) => p.kind))) {
    if (L.car) L.eject(G.me); go(x0, y0); await until(() => false, 300);
    const q = near(k); if (q) { go(q.x - Math.sin(q.h) * 1.5, q.y + Math.cos(q.h) * 1.5); /* (beside it: set down inside it the player pushes it over) */ await until(() => false, 300); }
    const p = near(k); if (p) await enter('parked ' + k, p.id, () => p);
  }
  if (L.car) L.eject(G.me);
  dispatchEvent(new Event('focus'));
  return out;
})()"""

# From E beside it to riding it, W held all the while: how long, by which steps, with a helmet, and nobody leaps (owner 2026-12-30: over 3 s
# until one may drive off). A car has no door yet: he sits at once. What of him goes into the bike: people/mount.test.mjs, with the true models.
_LIFT = r"""(async () => {
  const G = __game, L = G.live, W = G.world, V3 = W.camera.position.constructor, HZ = 30; dispatchEvent(new Event('blur')); G.applyClock = async () => {};
  const T0 = Date.now(), P0 = performance.now(); let off = 0, ts = P0 / 1000; Date.now = () => T0 + off; performance.now = () => P0 + off; // (one clock for all: the walk to it goes by the day's, the motion by the steps)
  const step = async (n = 1) => { for (let i = 0; i < n; i++) { off += 1000 / HZ; G.update(1 / HZ, (ts += 1 / HZ)); if (i % 5 === 0) await new Promise((ok) => setTimeout(ok, 5)); } }, key = (t, k) => dispatchEvent(new KeyboardEvent(t, { key: k, code: 'Key' + k.toUpperCase(), bubbles: true }));
  let at = null; for (let r = 0; r < 60 && !at; r += 1.5) for (let a = 0; a < 6.28 && !at; a += 0.5) { const x = G.px + r * Math.cos(a), y = G.py + r * Math.sin(a), z = W.surface(x, y); let ok = true; for (let i = -5; i <= 5 && ok; i++) for (let j = -5; j <= 5 && ok; j++) ok = !W.solid(x + i * 0.6, y + j * 0.6, 0.35) && Math.abs(W.surface(x + i * 0.6, y + j * 0.6) - z) < 0.12; if (ok) at = [x, y]; }
  if (!at) return { err: 'no room' }; const [x, y] = at, h = 0.4, out = {}, NAMES = ['hips', 'head', 'hand_L', 'hand_R', 'foot_L', 'foot_R'];
  const one = async (name, kind, fall, side, back) => { // (side: m to its left)
    if (L.car) L.eject(G.me); await step(20); Object.assign(G.livingData.vitals, { hp: 100, state: 'ok', stateMs: 0 }); G.livingData.playerRagdoll = G.livingData.mountSeq = null; for (let i = L.parked.length; i--;) if (Math.hypot(L.parked[i].x - x, L.parked[i].y - y) < 9) L.parked.splice(i, 1);
    const p = { id: 'on_' + name, kind, asRidden: kind, x, y, h, rideable: true, ...(fall ? { fall } : {}) }, r = (out[name] = { phases: [], fast: [0], on: null, away: null }); // (asRidden: the player's own, time does not right it for them)
    for (let i = 0; i < 50; i++) { if (!L.parked.includes(p)) L.parked.push(p); /* (the street's rows are laid out anew when its roads come in) */ G.px = x - Math.sin(h) * side; G.py = y + Math.cos(h) * side; G.vel[0] = G.vel[1] = 0; G.yaw = G.ph = G.face = Math.atan2(x - G.px, y - G.py); await step(); if (i % 10 === 0) G.render(); }
    G.near = null; G.checkNear(0); r.near = G.near?.p === p; let was = null; const t0 = off; key('keydown', 'e'); key('keyup', 'e'); if (!back) key('keydown', 'w');
    for (let i = 0; i < 240 && r.away === null; i++) { await step(); const hand = G.livingData.mountSeq?.hand, car = L.car, ph = hand?.phase || car?.tail?.phase; if (ph && r.phases.at(-1) !== ph) r.phases.push(ph); if (back && ph === back) { key('keydown', 's'); await step(3); key('keyup', 's'); await step(20); r.off = !L.car && !G.livingData.mountSeq && L.parked.includes(p); break; }
      const now = NAMES.map((n) => G.me.getObjectByName(n).getWorldPosition(new V3())), v = Math.abs(car?.st.v || 0); if (was && kind !== 'sedan') NAMES.forEach((n, j) => { const d = now[j].distanceTo(was[j]) * HZ - v; if (d > r.fast[0]) r.fast = [+d.toFixed(1), n, +((off - t0) / 1000).toFixed(2)]; }); was = now;
      if (car && r.on === null) { r.on = +((off - t0) / 1000).toFixed(2); r.hat = G.me.userData.char.hat; r.kind = car.st.kind; } if (car && Math.hypot(car.st.x - x, car.st.y - y) > 0.1) r.away = +((off - t0) / 1000).toFixed(2); }
    key('keyup', 'w');
  };
  await one('stands', 'scooter', 0, 1.3); await one('stands, from its right', 'scooter', 0, -1.3); await one('lies towards him', 'scooter', -1.4, 2); await one('lies away from him', 'scooter', 1.4, 2); await one('bicycle', 'bicycle', 0, 1.3); await one('car', 'sedan', 0, 1.9); await one('let go of', 'scooter', 0, 1.3, 'board'); return out;
})()"""

CHECKS = [
    dict(
        name="living3d: from E to riding it: a scooter in 1.5 s, one that lies lifted and ridden in 3, no leap, with a helmet, W held all the while",
        url="#game=hcm",
        ready="!!window.__app",
        init=_INIT,
        steps=_LOAD + [("save", "r", _LIFT)] + _END,
        expect=(
            "S.r && !S.r.err && Object.entries({ stands: 1.5, 'stands, from its right': 1.5, 'lies towards him': 3, 'lies away from him': 3, bicycle: 1.5, car: 1.2 }).every(([n, most]) => { const r = S.r[n];"
            " return r.near && r.on !== null && r.on <= most && r.away - r.on < 0.8 && (n === 'car' || [...(/^lies/.test(n) ? ['reach', 'lift'] : []), 'board', 'rolls'].every((k) => r.phases.includes(k)) && r.fast[0] < 14 && r.hat === (n === 'bicycle' ? r.hat : 'hat_helmet')); })"
            " && S.r['let go of'].off || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
    dict(
        name="living3d: hubs3d, melee combo, motorbike footDown IK, an occupied vehicle is never offered, and one called traffic police motorbike",
        url="#game=hcm",
        ready="!!window.__app",
        init=_INIT,
        steps=_LOAD + [("save", "r", _LIVING_CHECK)] + _END,
        expect=(
            "S.r && !S.r.err && S.r.hubsInScene && S.r.hubAssets === 6"
            " && S.r.punch0?.active && S.r.punch0?.step === 0 && S.r.punch0?.t > 0 && S.r.punch1Step === 1"
            " && S.r.gotOn && S.r.footDownStopped && !S.r.footDownMoving && S.r.footDelta > 0.10"
            " && S.r.occupiedKept && S.r.shakeStarted && S.r.shakeSettled && S.r.getupSmooth && S.r.copsOk && S.r.civIntact"
            " && S.r.hasLiveTrafficHook && S.r.defaultTierReal && S.r.darkDisplaySelect && S.r.phoHealOk && S.r.idleUpright"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
    dict(
        name="living3d: every parked vehicle near the player can be borrowed: one of each kind and the clinic's ambulance (siren key)",
        url="#game=hcm",
        ready="!!window.__app",
        init=_INIT,
        steps=_LOAD + [("save", "r", _ENTER_ALL)] + _END,
        expect=(
            "S.r && !S.r.err && !S.r.failed.length && Object.keys(S.r.taken).length >= 4"
            " && S.r.taken['clinic ambulance']?.[0] === 'ambulance'"
            " && S.r.sirenOff && S.r.lamps && S.r.sirenOn && S.r.sirenOffAgain && S.r.drove && S.r.bayFree && S.r.back.every(Boolean)"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
]
