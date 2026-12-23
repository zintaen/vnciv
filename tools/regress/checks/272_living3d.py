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
  const hubAssets = ['svc_clinic', 'svc_police', 'svc_pho', 'svc_repair', 'svc_tailor', 'svc_cyclo'].filter((k) => d.hubs3d.root.getObjectByName(k)?.children[0]?.children.length).length;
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

  // 4. Staged traffic carjack preserves exact kind & paint and spawns ejected driver
  let hijackOk = false, hijackDetail = null;
  const ag = G.live.nearAgents.find((a) => ((a.id * 37) % 100) >= 35 && G.live.mapTrafficVehicle(a).heroOk) || G.live.nearAgents[0];
  if (ag) {
    ag.v = 0.5;
    const mapped = G.live.mapTrafficVehicle(ag);
    G.px = ag.x - 1.4;
    G.py = ag.y;
    G.ph = G.yaw = Math.PI / 2;
    G.checkNear(0);
    const staged = (!G.near || G.near.kind !== 'hijack') ? G.live.beginHijackTraffic(ag) : null;
    if (G.near?.kind === 'hijack') {
      await G.use();
    } else if (staged) {
      const sd = staged.isBike ? 0.62 : 0.95;
      d.hijackSeq = { staged, hRes: { chatter: 'Trả xe lại!' }, agent: ag, driverProfile: { region: d.region, traits: { bravery: 0.7, temper: 0.7, curiosity: 0.3, lawfulness: 0.3, friendliness: 0.3 } }, x0: G.px, y0: G.py, sx: staged.x - Math.sin(staged.h) * sd, sy: staged.y + Math.cos(staged.h) * sd, startedAt: Date.now(), durMs: 420, ejected: false };
    }
    const hijackStarted = !!d.hijackSeq;
    const completed = await until(() => !!G.live.car && !d.hijackSeq, 3500);
    const ejectedNpc = [...d.world.npcs.values()].some((n) => n.dynamic && String(n.id).startsWith('drv_'));
    hijackOk = Boolean(
      hijackStarted && completed && G.live.car &&
      G.live.car.st.kind === mapped.kind &&
      G.live.car.paint === mapped.paint &&
      ejectedNpc
    );
    hijackDetail = {
      hijackStarted, completed, ejectedNpc,
      expected: [mapped.kind, mapped.paint],
      actual: G.live.car ? [G.live.car.st.kind, G.live.car.paint] : null,
    };
    if (G.live.car) {
      G.live.car.st.v = 0;
      const off2 = G.live.getOff(G.me);
      if (off2) { G.px = off2.x; G.py = off2.y; }
    }
  }

  // 5. Wave 1 game feel: hit-stop + damped shake decay to zero, and continuous knockdown -> getup transition
  G.hitStop(45);
  G.shake(0.18, 120);
  const shakeStarted = G.shakeMag > 0 && G.hitStopMs > 0;
  for (let i = 0; i < 8; i++) G.update(1 / 30, (ts += 1 / 30));
  const shakeSettled = G.shakeMag === 0 && G.hitStopMs === 0;

  d.vitals.state = 'knockdown';
  for (let i = 0; i < 6; i++) G.update(1 / 30, (ts += 1 / 30));
  G.me.updateMatrixWorld(true);
  const kdHipY = G.me.getObjectByName('hips').position.y;
  d.vitals.state = 'getup';
  d.vitals.stateMs = 800;
  G.update(1 / 30, (ts += 1 / 30));
  G.me.updateMatrixWorld(true);
  const guHipY = G.me.getObjectByName('hips').position.y;
  const getupSmooth = kdHipY < 0.55 && guHipY >= kdHipY - 1e-4;
  d.vitals.state = 'ok';
  d.vitals.stateMs = 0;

  // 6. Wanted escalation dispatches uniformed dynamic officers without mutating civilian workers
  G.px = 0; G.py = 0; G.ph = G.face = 0;
  G.livingData.world.npcs.set('civ_worker_test', {
    id: 'civ_worker_test', seed: 1, char: 'worker', paints: ['#3b5a7a', '#3a3d46'],
    x: G.px + 4, y: G.py + 4, yaw: 0, homeX: G.px + 4, homeY: G.py + 4,
    profile: { id: 'civ_worker_test', role: 'worker', region: 'south', speech: 'playful', isOfficer: false, isSecurity: false, traits: { bravery: 0.4, temper: 0.3, curiosity: 0.4, lawfulness: 0.7, friendliness: 0.6 } },
    vitals: { hp: 100, maxHp: 100, stamina: 100, maxStamina: 100, state: 'ok', dizzyMs: 0, stateMs: 0, safeUntil: 0, sootMs: 0, lastHitAt: -Infinity, hitDir: 'front', comboStep: 0, lastAttackAt: -Infinity, attackReadyAt: 0, blockActive: false, hospitalMs: 0 },
    commitUntil: 0, actualSpeed: 0,
  });
  d.world.wanted.heat = 120;
  d.world.wanted.stars = 3;
  d.world.wanted.evadeMsLeft = 20000;
  for (let i = 0; i < 8; i++) {
    await T(40);
    G.update(1 / 30, (ts += 1 / 30));
  }
  const cops = [...d.world.npcs.values()].filter((n) => n.dispatchedOfficer);
  const copsOk = cops.length >= 2 && cops.every((c) => c.dynamic === true && (c.char === 'police' || c.char === 'guard' || c.char === 'csgt')) && cops.some((c) => c.char === 'police' || c.char === 'csgt');
  const civIntact = d.world.npcs.get('civ_worker_test')?.char === 'worker';
  d.world.wanted.stars = 0; d.world.wanted.heat = 0;

  // 7. Milestone 1 additions: setLiveTrafficIds, "real" default, dark frosted Display <select>, walkable phoShop heal + reputation, upright idle feet
  const hasLiveTrafficHook = typeof W.setLiveTrafficIds === 'function';
  const lookSt = G.look?.state?.();
  const defaultTierReal = G.gfxPref?.() === 'real' && lookSt?.pref === 'real' && (lookSt?.why === 'software renderer' ? lookSt?.tier === 'clean' : lookSt?.tier === 'real');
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
    hijackOk, hijackDetail,
    shakeStarted, shakeSettled, getupSmooth,
    copsCount: cops.length, copsOk, civIntact,
    hasLiveTrafficHook, defaultTierReal, darkDisplaySelect, phoMeshes, phoHealOk,
    idleOffset: Math.round(idleOffset * 1000) / 1000, idleUpright,
  };
})()"""

# Every vehicle shown near the player can be entered (owner 2026-12-23: the ambulance could not): one parked one of each
# kind, the clinic's ambulance, the one that answers a call (its patient still gets up) and the police's, all by the use key.
_ENTER_ALL = r"""(async () => {
  const G = __game, d = G.livingData, W = G.world, L = G.live, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), out = { taken: {}, failed: [] };
  let ts = performance.now() / 1000;
  dispatchEvent(new Event('blur'));
  const calm = () => { Object.assign(d.vitals, { hp: 100, state: 'ok', stateMs: 0 }); d.playerRagdoll = null; };
  const until = async (fn, ms) => { for (const t0 = Date.now(); !fn() && Date.now() - t0 < ms;) { calm(); G.update(1 / 30, (ts += 1 / 30)); await T(25); } return !!fn(); };
  const go = (x, y) => { G.px = x; G.py = y; G.vel = [0, 0]; G.camT = null; };
  // beside vehicle v (its state read by at()), the prompt names it, E gets the player into that very one
  const enter = async (name, id, at) => {
    if (L.car) { L.eject(G.me); await until(() => !d.playerRagdoll, 200); }
    d.hijackSeq = d.mountSeq = null; calm();
    const v = at(); if (!v) { out.failed.push([name, 'gone']); return false; }
    go(v.x - Math.sin(v.h) * 1.5, v.y + Math.cos(v.h) * 1.5); G.ph = G.yaw = Math.atan2(v.x - G.px, v.y - G.py); G.near = null; G.checkNear(0);
    if (G.near?.p?.id !== id) { out.failed.push([name, 'prompt', G.near?.kind || null, String(G.near?.p?.id)]); return false; }
    G.use();
    const ok = (await until(() => !!L.car, 9000)) && L.car.id === id;
    if (ok) out.taken[name] = [L.car.st.kind, L.car.variant || '', L.car.visualId]; else out.failed.push([name, 'enter', L.car?.id || null]);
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
    const q = near(k); if (q) { go(q.x, q.y); await until(() => false, 300); }
    const p = near(k); if (p) await enter('parked ' + k, p.id, () => p);
  }
  // the ambulance that answers a call: taken while the crew treats somebody, who still gets up
  if (L.car) L.eject(G.me); go(x0, y0); await until(() => d.world.npcs.size > 0, 8000);
  const n = [...d.world.npcs.values()].find((q) => !q.profile?.isOfficer);
  if (n) {
    d.world.ems.cooldownUntil = 0; const lie = () => { if (d.world.ems.unit?.phase !== 'treating') Object.assign(n.vitals, { hp: 0, state: 'ko', stateMs: 60000 }); };
    await until(() => { lie(); return d.world.ems.unit?.phase === 'treating'; }, 30000);
    const u = d.world.ems.unit; d.world.ems.unit && (u.treatMsLeft = 9000); await until(() => false, 200);
    await enter('called ambulance', u?.id, () => d.world.ems.unit); out.sirenRuns = !!L.car?.siren;
    out.patientUp = await until(() => n.vitals.state === 'ok', 45000);
  } else out.failed.push(['called ambulance', 'nobody near']);
  // the police's, at 4 stars
  for (const role of ['police_moto', 'police_truck']) {
    if (L.car) L.eject(G.me); go(x0, y0); const w = d.world.wanted, hot = () => { w.stars = 4; w.heat = 300; w.evadeMsLeft = 60000; w.arrestHoldS = 0; };
    const unit = () => [...d.world.pursuit.units.values()].find((q) => q.role === role);
    await until(() => { hot(); return !!unit(); }, 20000); const u = unit(); if (u) u.v = 0; G.update(1 / 60, (ts += 1 / 60)); if (u) u.v = 0;
    await enter(role, u?.id, () => u && d.world.pursuit.units.get(u.id));
    w.stars = 0; w.heat = 0;
  }
  if (L.car) L.eject(G.me);
  dispatchEvent(new Event('focus'));
  return out;
})()"""

CHECKS = [
    dict(
        name="living3d: hubs3d, melee combo, motorbike footDown IK, carjacking kind/paint parity, and uniformed police dispatch",
        url="#game=hcm",
        ready="!!window.__app",
        init=_INIT,
        steps=_LOAD + [("save", "r", _LIVING_CHECK)] + _END,
        expect=(
            "S.r && !S.r.err && S.r.hubsInScene && S.r.hubAssets === 6"
            " && S.r.punch0?.active && S.r.punch0?.step === 0 && S.r.punch0?.t > 0 && S.r.punch1Step === 1"
            " && S.r.gotOn && S.r.footDownStopped && !S.r.footDownMoving && S.r.footDelta > 0.10"
            " && S.r.hijackOk && S.r.shakeStarted && S.r.shakeSettled && S.r.getupSmooth && S.r.copsOk && S.r.civIntact"
            " && S.r.hasLiveTrafficHook && S.r.defaultTierReal && S.r.darkDisplaySelect && S.r.phoHealOk && S.r.idleUpright"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
    dict(
        name="living3d: every vehicle near the player can be entered: a parked one of each kind, the clinic's and the called ambulance (siren key, patient still treated), the police's",
        url="#game=hcm",
        ready="!!window.__app",
        init=_INIT,
        steps=_LOAD + [("save", "r", _ENTER_ALL)] + _END,
        expect=(
            "S.r && !S.r.err && !S.r.failed.length && Object.keys(S.r.taken).length >= 7"
            " && S.r.taken['clinic ambulance']?.[0] === 'ambulance' && S.r.taken['called ambulance']?.[0] === 'ambulance' && !!S.r.taken.police_moto && !!S.r.taken.police_truck"
            " && S.r.sirenOff && S.r.lamps && S.r.sirenOn && S.r.sirenOffAgain && S.r.drove && S.r.sirenRuns && S.r.patientUp && S.r.bayFree && S.r.back.every(Boolean)"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
]
