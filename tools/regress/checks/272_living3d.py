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
  const hubAssets = ['svc_clinic', 'svc_police', 'svc_pho'].filter((k) => d.hubs3d.root.getObjectByName(k)?.children[0]?.children.length).length;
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

CHECKS = [
    dict(
        name="living3d: hubs3d, melee combo, motorbike footDown IK, carjacking kind/paint parity, and uniformed police dispatch",
        url="#game=hcm",
        ready="!!window.__app",
        init=_INIT,
        steps=_LOAD + [("save", "r", _LIVING_CHECK)] + _END,
        expect=(
            "S.r && !S.r.err && S.r.hubsInScene && S.r.hubAssets === 3"
            " && S.r.punch0?.active && S.r.punch0?.step === 0 && S.r.punch0?.t > 0 && S.r.punch1Step === 1"
            " && S.r.gotOn && S.r.footDownStopped && !S.r.footDownMoving && S.r.footDelta > 0.10"
            " && S.r.hijackOk && S.r.shakeStarted && S.r.shakeSettled && S.r.getupSmooth && S.r.copsOk && S.r.civIntact"
            " && S.r.hasLiveTrafficHook && S.r.defaultTierReal && S.r.darkDisplaySelect && S.r.phoHealOk && S.r.idleUpright"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
]
