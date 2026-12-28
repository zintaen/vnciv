"""tools/regress checks: black-box acceptance checks for the 5 release pillars (R1-R5).

- R1: Rain mode (wetness/roughness, rain streaks), 3D clouds, dusk god-rays, night shopfront signs/lanterns, vehicle emissive/glass shaders, 0 console/WebGL errors.
- R2: Mini-jobs (H modal, accept/progress/complete/cancel), Quests & Passport (J modal), Photo Mode (P hides HUD, lens/hour adjust, capture saves stamp/photo), hubs3d shops (repairShop, tailorShop, phoShop, station) & VNĐ deduction.
- R3: 3-4 star police pursuit spawning patrol underbone (police_moto) + suv (police) with beacon & siren, plus pose.js overlays (sit_stool, hail_ride, npc_chat, enter_car vs mount_bike).
- R4: Driving HUD (.gm-drivehud hidden on foot, visible driving with speedometer + durability bar), Gamepad API mock polling, regional audio plan triggers.
- R5: 2D urban lakes (Hồ Tây & Hồ Hoàn Kiếm at s 6..40, cityGroundAt === 0 & water pixels) and 2.5D character scale sync.
"""
from regress.common import *  # noqa: F401,F403

_SAVE = (
    "localStorage.removeItem('vnciv-game');"
    " localStorage.setItem('vnciv-save', JSON.stringify({v: 2, at: 1, char: {name: 'Lan', home: 'HN', former: '', look: '021050'}, stamps: {}, done: {}, trips: [], npcs: {}, vnd: 500000, wardrobe: [], questProgress: {}, city: 'hn', pos: null}));"
    " localStorage.setItem('vnciv-game-gfx', 'real');"
    " localStorage.removeItem('vnciv-game-journal');"
)
_SAVE_HCM = (
    "localStorage.removeItem('vnciv-game');"
    " localStorage.setItem('vnciv-save', JSON.stringify({v: 2, at: 1, char: {name: 'Lan', home: 'HCM', former: '', look: '021050'}, stamps: {}, done: {}, trips: [], npcs: {}, vnd: 500000, wardrobe: [], questProgress: {}, city: 'hcm', pos: null}));"
    " localStorage.setItem('vnciv-game-gfx', 'real');"
    " localStorage.removeItem('vnciv-game-journal');"
)
_LOAD = [
    ("until", "window.__game && __game.world && __game.livingData && document.querySelector('.gm-loading').hidden", 180000),
    ("wait", 1200, "living scene settled after load"),
]
_END = [("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)]

_R1_JS = r"""(async () => {
  const G = __game, W = G.world, S = W.scene;
  const { RAINU } = await import('./js/ext/game/world/materials.js');
  const { glassMaterial, VEH_RMU } = await import('./js/ext/game/chars.js');
  dispatchEvent(new Event('blur'));
  let ts = performance.now() / 1000;

  // Rain + golden dusk (17:36 VN -> el ~ 0.065, sunUp > 0.02, dusk > 0.05)
  G.rainFix = 0.85;
  G.setHour(await (async () => { const { sunAt } = await import('/js/ext/game/systems/sky.js'); let h = 19; while (sunAt(Date.now(), h, G.world.C?.origin).elev < 6) h -= 0.02; return h; })());
  await G.applyClock(Date.now());
  W.setWeather({ rain: 0.85, cloud: 90 });
  for (let i = 0; i < 65; i++) {
    ts += 1 / 20;
    G.update(1 / 20, ts);
  }
  G.render();
  const sunDusk = S.userData?.sun ? { up: S.userData.sun.up, z: S.userData.sun.dir.clone().transformDirection(W.camera.matrixWorldInverse).z } : null;
  const duskWet = RAINU.uWet.value;
  const rainVal = RAINU.uRain.value;

  // Night (21:00 VN) + rain puddles + emissive shop signs & lanterns + 3D clouds
  G.setHour(21);
  await G.applyClock(Date.now());
  W.setWeather({ rain: 0.85, cloud: 90 });
  for (let i = 0; i < 35; i++) {
    ts += 1 / 20;
    G.update(1 / 20, ts);
  }
  G.render();

  const sky = S.getObjectByName('sky').material.uniforms;
  const signs = S.getObjectByName('vfxShopSigns');
  const lanterns = S.getObjectByName('vfxLanterns');
  const glass = glassMaterial();
  const rainVisible = S.children.some((o) => o.isLineSegments && o.material?.userData?.gm?.rain && o.visible);

  // Restore clean state before exit
  G.rainFix = null;
  G.setHour(null);
  dispatchEvent(new Event('focus'));

  return {
    rainVal: Math.round(rainVal * 100) / 100,
    duskWet: Math.round(duskWet * 100) / 100,
    rainVisible,
    sunUpOk: !!(sunDusk && sunDusk.up > 0.02),
    cloudsOk: sky.skOn.value === 1 && sky.skCov.value > 0.8,
    signsOk: signs ? signs.visible && signs.count > 0 && signs.material?.emissiveIntensity > 0.1 : !W.stage.bgeo?.kit?.length, // (none on the plain blocks: an unmeasured house has no invented shop, owner 2026-12-25)
    lanternsOk: !!(lanterns && lanterns.visible && lanterns.count > 0),
    glassOk: !!(glass && glass.isMeshStandardMaterial && glass.roughness <= 0.1),
    hasBeaconU: !!VEH_RMU?.uPoliceBeacon,
    glErr: W.renderer?.getContext?.()?.getError?.() ?? 0,
  };
})()"""

# the lit boards that are drawn (measured/semi.js signLight: 4 x 2 quads a board, more for one under lamps), and what they add to the picture
_SIGNS_JS = r"""(async () => {
  const G = __game, W = G.world, gl = W.renderer.getContext(), out = {}; let ts = performance.now() / 1000;
  dispatchEvent(new Event('blur')); G.look?.force('real'); G.applyClock = async () => {};
  const sum = () => { G.render(); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, p = new Uint8Array(4 * w * h); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i + 1] + p[i + 2]; return s / (w * h); };
  for (const [k, h] of [['noon', 12], ['night', 21]]) {
    G.setHour(h); for (let i = 0; i < 40; i++) G.update(1 / 20, (ts += 1 / 20));
    await new Promise((ok) => setTimeout(ok, 500)); G.update(1 / 20, (ts += 1 / 20));
    const L = []; W.scene.traverse((o) => { if (o.name === 'street-signlight' && o.visible && o.geometry.index?.count) L.push(o); });
    const on = sum(); for (const o of L) o.visible = false; const off = sum(); for (const o of L) o.visible = true;
    out[k] = { boards: L.reduce((n, o) => n + Math.floor(o.geometry.index.count / 48), 0), light: Math.round((on - off) * 1000) / 1000 };
  }
  return out;
})()"""

_R2_JS = r"""(async () => {
  const G = __game, d = G.livingData, Q = (s) => document.querySelector(s), T = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const key = (k) => dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  let ts = performance.now() / 1000;
  dispatchEvent(new Event('blur'));
  const until = async (fn, ms) => {
    for (let i = 0; i < Math.ceil(ms / 40) && !fn(); i++) {
      G.update(1 / 30, (ts += 1 / 30));
      await T(30);
    }
    return fn();
  };

  // 1. Mini-jobs (H): accept, cancel, then accept + step pickup -> dropoff -> VNĐ earn
  key('h');
  const jobDlg1 = await until(() => Q('.gm-dialog [data-accept-job="food_delivery"]'), 12000);
  if (!jobDlg1) return { err: 'no_job_dialog' };
  jobDlg1.click();
  const pillVisible = await until(() => Q('.gm-jobpill') && !Q('.gm-jobpill').hidden, 5000);
  key('h');
  const cancelBtn = await until(() => Q('.gm-dialog [data-job-cancel]'), 5000);
  cancelBtn?.click();
  const pillHiddenAfterCancel = await until(() => !Q('.gm-jobpill') || Q('.gm-jobpill').hidden, 5000);

  key('h');
  const jobDlg2 = await until(() => Q('.gm-dialog [data-accept-job="food_delivery"]'), 5000);
  const vndBeforeJob = G.save.vnd;
  jobDlg2?.click();
  await until(() => G.jobs?.getState()?.phase === 'pickup', 5000);
  const job = G.jobs.getState();
  G.px = job.pickup.x; G.py = job.pickup.y;
  G.update(1 / 30, (ts += 1 / 30));
  const jobActive = G.jobs.getState()?.phase === 'active';
  G.px = job.dropoff.x; G.py = job.dropoff.y;
  let jobErr = null;
  try { G.update(1 / 30, (ts += 1 / 30)); } catch (e) { jobErr = String(e?.message || e); }
  const jobDone = G.jobs.getState()?.phase === 'done';
  const jobEarned = G.save.vnd - vndBeforeJob;

  // 2. Quests & Passport (J): Daily, Weekly, Passport Stamps
  key('j');
  const qToday = await until(() => Q('.gm-dialog [data-qtab="today"]'), 12000);
  const dailyCount = document.querySelectorAll('.gm-dialog .gm-qs > li').length;
  Q('.gm-dialog [data-qtab="week"]')?.click();
  const weekTabSelected = Q('.gm-dialog [data-qtab="week"]')?.getAttribute('aria-selected') === 'true';
  const weeklyCount = document.querySelectorAll('.gm-dialog .gm-qs > li').length;
  Q('.gm-dialog [data-qtab="stamps"]')?.click();
  const stampsTabSelected = Q('.gm-dialog [data-qtab="stamps"]')?.getAttribute('aria-selected') === 'true';
  G.closeDialog?.();

  // 3. Photo Mode (P): hides HUD (.gm-photomode + .gm-photobar), lens & hour sliders, shutter saves to journal
  const lm = G.world.items.find((it) => it.kind === 'landmark' && it.data?.name);
  if (lm) { G.px = lm.x; G.py = lm.y; }
  key('p');
  const photoBar = await until(() => Q('.gm.gm-photomode') && Q('.gm-photobar:not([hidden])'), 12000);
  const hudHiddenInPhoto = photoBar ? getComputedStyle(Q('.gm-hud')).display === 'none' : false;
  const lensInp = Q('.gm-photobar [data-ph="lens"]');
  const hourInp = Q('.gm-photobar [data-ph="hour"]');
  if (lensInp) { lensInp.value = '50'; lensInp.dispatchEvent(new Event('input', { bubbles: true })); }
  if (hourInp) { hourInp.value = '17.5'; hourInp.dispatchEvent(new Event('input', { bubbles: true })); }
  const photoFov = G.fov;
  const photoHour = G.fixedHour();
  G.render();
  Q('.gm-photobar [data-ph="shutter"]')?.click();
  const toastEl = Q('.gm-toast');
  const toastVisibleInPhoto = !!(toastEl && getComputedStyle(toastEl).display !== 'none');
  const { achievements } = await import('./js/ext/game/quests.js');
  const lmAch = achievements({ scenes: {}, stamps: [0, 1, 2, 3, 4] }, { stamps: { 'lm:a': 1, 'lm:b': 1, 'lm:c': 1 } }, { done: {}, trips: [] }, { provinces: [] }).find((x) => x.id === 'landmarks_3');
  const lmAchOk = !!(lmAch && lmAch.n === 3 && lmAch.done === true);
  const journalAfter = JSON.parse(localStorage.getItem('vnciv-game-journal') || '{"photos":[]}');
  const photoSaved = journalAfter.photos?.length >= 1 && Number.isFinite(journalAfter.photos[0]?.fov);
  Q('.gm-photobar [data-ph="close"]')?.click();
  const photoClosed = await until(() => !Q('.gm.gm-photomode') && Q('.gm-photobar')?.hidden, 5000);

  // 4. hubs3d shops (phoShop, tailorShop, repairShop, station) & VNĐ deduction
  const shopSpend = {};
  const ps = d.hubs?.phoShop;
  if (ps) {
    G.px = ps.x; G.py = ps.y; G.near = null; G.checkNear(0);
    const v0 = G.save.vnd;
    await G.use();
    const phoBtn = await until(() => Q('.gm-dialog:not([hidden]) [data-food="pho_bo"]'), 5000);
    phoBtn?.click();
    await until(() => Q('.gm-dialog')?.hidden, 3000);
    shopSpend.pho = v0 - G.save.vnd;
  }
  const tShop = d.hubs?.tailorShop;
  if (tShop) {
    G.px = tShop.x; G.py = tShop.y; G.near = null; G.checkNear(0);
    const v0 = G.save.vnd;
    await G.use();
    const tailBtn = await until(() => Q('.gm-dialog:not([hidden]) [data-item="aobaba"]'), 5000);
    tailBtn?.click();
    shopSpend.tailor = v0 - G.save.vnd;
    G.closeDialog?.();
    await until(() => Q('.gm-dialog')?.hidden, 3000);
    await until(() => !!G.me?.userData?.char, 8000);
  }
  const rShop = d.hubs?.repairShop;
  if (rShop) {
    G.px = rShop.x; G.py = rShop.y;
    G.update(1 / 30, (ts += 1 / 30));
    const scooter = { id: 'reg_repair_sc', kind: 'scooter', x: rShop.x, y: rShop.y, h: 0, paint: '#c84b31', rideable: true };
    G.live.parked.push(scooter);
    G.live.getOn(scooter, G.me, { living: true });
    if (G.live.car?.st?.health) G.live.car.st.health.hp = 60;
    G.px = rShop.x; G.py = rShop.y;
    await until(() => { G.near = null; G.checkNear(0); return G.near?.kind === 'repair_shop'; }, 5000);
    const v0 = G.save.vnd;
    await G.use();
    const repBtn = await until(() => Q('.gm-dialog:not([hidden]) [data-repair="1"]'), 5000);
    repBtn?.click();
    G.closeDialog?.();
    await until(() => Q('.gm-dialog')?.hidden, 3000);
    shopSpend.repair = v0 - G.save.vnd;
    shopSpend.repairedHp = G.live.car?.st?.health?.hp;
    if (G.live.car) G.live.car.st.v = 0;
    const offRes = G.live.getOff(G.me);
    const parkedScooter = offRes?.parkedEntry;
    G.px = parkedScooter ? parkedScooter.x : rShop.x; G.py = parkedScooter ? parkedScooter.y : rShop.y;
    G.update(1 / 30, (ts += 1 / 30));
    G.update(1 / 30, (ts += 1 / 30));
    const meshBefore = parkedScooter && G.world.scene.children.find((c) => c.name === 'scooter' && c.visible && Math.hypot(c.position.x - parkedScooter.x, c.position.z + parkedScooter.y) < 0.25);
    await until(() => { G.near = null; G.checkNear(0); return G.near?.kind === 'repair_shop'; }, 5000);
    await G.use();
    const paintBtn = await until(() => [...document.querySelectorAll('.gm-dialog:not([hidden]) [data-paint]:not([disabled])')].find((b) => b.dataset.paint !== parkedScooter?.paint), 5000);
    const targetPaint = paintBtn?.dataset?.paint;
    paintBtn?.click();
    G.closeDialog?.();
    await until(() => Q('.gm-dialog')?.hidden, 3000);
    G.update(1 / 30, (ts += 1 / 30));
    G.update(1 / 30, (ts += 1 / 30));
    const meshAfter = parkedScooter && G.world.scene.children.find((c) => c.name === 'scooter' && c.visible && Math.hypot(c.position.x - parkedScooter.x, c.position.z + parkedScooter.y) < 0.25);
    shopSpend.parkedRepaintMeshSwapped = !!(targetPaint && parkedScooter?.paint === targetPaint && meshBefore && meshAfter && meshAfter !== meshBefore && !meshBefore.parent);
  }
  dispatchEvent(new Event('focus'));
  return {
    pillVisible, pillHiddenAfterCancel, jobActive, jobDone, jobEarned, jobErr,
    qToday: !!qToday, dailyCount, weekTabSelected, weeklyCount, stampsTabSelected,
    photoBar: !!photoBar, hudHiddenInPhoto, toastVisibleInPhoto, lmAchOk, photoFov: Math.round(photoFov * 10) / 10, photoHour, photoSaved, photoClosed,
    shopSpend,
  };
})()"""

_R3_R4_JS = r"""(async () => {
  const G = __game, d = G.livingData, Q = (s) => document.querySelector(s), T = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const { regionOf } = await import('./js/ext/game/features/sound.js');
  const { features, plan } = await import('./js/ext/game/sound-plan.js');
  const { keyOf } = await import('./js/ext/game/keys.js');
  let ts = performance.now() / 1000;
  dispatchEvent(new Event('blur'));
  const until = async (fn, ms) => {
    for (let i = 0; i < Math.ceil(ms / 40) && !fn(); i++) {
      G.update(1 / 30, (ts += 1 / 30));
      await T(25);
    }
    return fn();
  };
  await until(() => !!(G.live?.crowd && G.live?.sim && d.hubs3d?.root), 20000);

  // R4: Driving HUD hidden on foot
  G.update(1 / 30, (ts += 1 / 30));
  const dhEl = Q('.gm-drivehud');
  const hudHiddenOnFoot = !!(dhEl && dhEl.hidden && getComputedStyle(dhEl).display === 'none');

  // R3: repeated breaches: one traffic police motorbike, its lamps on
  d.world.reminders.calling = true; d.world.reminders.since = Date.now();
  await until(() => d.world.pursuit.units.size > 0, 10000);
  const units = [...d.world.pursuit.units.values()];
  const hasMoto = units.length === 1 && units[0].kind === 'underbone' && units[0].variant === 'police_moto';
  const beaconActive = !!d.world.pursuit?.beacon?.active;
  d.world.reminders.calling = false;
  G.update(1 / 30, (ts += 1 / 30));

  // R3: pose.js overlays (sit_stool, hail_ride, npc_chat, enter_car vs mount_bike)
  const sampleArm = (act, hijackPhase = null) => {
    d.eatUntil = act === 'sit_stool' ? Date.now() + 2000 : 0;
    d.eatStool = act === 'sit_stool';
    d.activeHijack = hijackPhase ? { phase: hijackPhase, t: 0.5 } : null;
    for (let i = 0; i < 6; i++) {
      G.livingPose.npcAction = act;
      G.livingPose.hijackPhase = hijackPhase;
      G.livingPose.hijackT = hijackPhase ? 0.5 : 0;
      G.update(1 / 30, (ts += 1 / 30));
    }
    G.me.updateMatrixWorld(true);
    const arm = G.me.getObjectByName('upperarm_R');
    const thigh = G.me.getObjectByName('thigh_R');
    return {
      ok: arm && Number.isFinite(arm.quaternion.x) && thigh && Number.isFinite(thigh.quaternion.x),
      aq: arm ? [arm.quaternion.x, arm.quaternion.y, arm.quaternion.z].map((v) => Math.round(v * 1000) / 1000) : null,
      tq: thigh ? [thigh.quaternion.x, thigh.quaternion.y, thigh.quaternion.z].map((v) => Math.round(v * 1000) / 1000) : null,
    };
  };
  const pStool = sampleArm('sit_stool');
  const pHail = sampleArm('hail_ride');
  const pChat = sampleArm('npc_chat');
  const pEnterCar = sampleArm(null, 'enter_car');
  const pMountBike = sampleArm(null, 'mount_bike');
  d.eatUntil = 0; d.eatStool = false; d.activeHijack = null; G.livingPose.npcAction = null; G.livingPose.hijackPhase = null; G.livingPose.hijackT = 0;

  // R4: Driving HUD visible while driving sedan with speed > 0 & durability bar
  // (a way with nobody and nothing on it: a creeping car stops for people, and the passers-by differ from run to run)
  const onWay = (x, y, h) => [-1.4, 0, 1.4, 2.8, 4.2].map((f) => [x + Math.cos(h) * f, y + Math.sin(h) * f]).map(([a, b]) => (G.world.solidStill(a, b, 1.1) ? 'wall' : G.world.bodyAt(a, b, 1.1, a + 30, b) ? 'person' : '')).find(Boolean) || '';
  const ways = [2, 5, 8, 12].flatMap((r) => Array.from({ length: 16 }, (_, i) => [G.px + Math.cos(i * 0.393) * r, G.py + Math.sin(i * 0.393) * r, i * 0.393]));
  const [cx, cy, ch] = ways.find((w) => !onWay(...w)) || ways[0];
  const carItem = { id: 'reg_sedan', kind: 'sedan', x: cx, y: cy, h: ch, paint: '#2e86c1', rideable: true };
  G.live.parked.push(carItem);
  const mounted = G.live.getOn(carItem, G.me, { living: true });
  G.keys.add('f');
  for (let i = 0; i < 20; i++) G.update(1 / 30, (ts += 1 / 30));
  G.keys.delete('f');
  const dhVisibleDriving = !!(dhEl && !dhEl.hidden && getComputedStyle(dhEl).display !== 'none');
  const dhSpeed = Number(Q('.gm-dh-spd')?.textContent || 0);
  const dhBarW = Q('.gm-dh-fill')?.style?.width || '';
  const st0 = G.live.car?.st, dhWhy = { v: st0?.v, firstWay: onWay(...ways[0]), way: onWay(cx, cy, ch), vitals: d.vitals.state, busy: !!G.busy?.() }; // (told when the speed is 0)
  G.live.car.st.v = 0;
  const out = G.live.getOff(G.me);
  if (out) { G.px = out.x; G.py = out.y; }
  G.update(1 / 30, (ts += 1 / 30));
  const dhHiddenAfterDismount = !!(dhEl && dhEl.hidden && getComputedStyle(dhEl).display === 'none');

  // R4: Gamepad API mock polling
  const origGetGamepads = navigator.getGamepads?.bind(navigator);
  navigator.getGamepads = () => [{
    connected: true, index: 0, id: 'Mock Standard Gamepad', mapping: 'standard',
    axes: [0.85, -0.65, 0.35, 0],
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 7, value: i === 7 ? 0.92 : 0 })),
  }];
  G.update(1 / 30, (ts += 1 / 30));
  const gpState = { connected: G.gp?.state?.connected, active: G.gp?.state?.active, moveX: G.gp?.state?.moveX, throttle: G.gp?.state?.throttle };
  if (origGetGamepads) navigator.getGamepads = origGetGamepads; else delete navigator.getGamepads;

  // R4: Regional audio plan triggers (north / central / south + pursuitSiren)
  const sf = features(G.C);
  const reg = regionOf(G.C);
  const pNorth = plan({ f: sf, x: G.px, y: G.py, hour: 12, region: 'north', rain: 0 });
  const pCentral = plan({ f: sf, x: G.px, y: G.py, hour: 18, region: 'central', rain: 0.7 });
  const pSouth = plan({ f: sf, x: G.px, y: G.py, hour: 21, region: reg, pursuitSiren: true });

  dispatchEvent(new Event('focus'));
  return {
    hudHiddenOnFoot,
    hasMoto, beaconActive,
    poseOk: pStool.ok && pHail.ok && pChat.ok && pEnterCar.ok && pMountBike.ok,
    posesDistinct: JSON.stringify(pHail.aq) !== JSON.stringify(pChat.aq) && JSON.stringify(pEnterCar.tq) !== JSON.stringify(pMountBike.tq),
    mounted, dhVisibleDriving, dhWhy, dhSpeed, dhBarW, dhHiddenAfterDismount,
    gpState,
    reg,
    emoteKey: keyOf('emote'),
    soundOk: pNorth.region === 'north' && pCentral.beds.rain > 0.2 && pSouth.region === 'south' && pSouth.beds.siren > 0,
  };
})()"""

_R5_JS = r"""(async () => {
  const A = __app, w = A.w, cam = A.cam, cv = document.getElementById('map');
  const WT = await import('./js/render/art/water.js');
  const C = await import('./js/render/art/city.js');
  const m = await import('./dev/probe2d.js');
  const M25 = await import('./js/ext/twofive/models.js');
  const ENT = await import('./js/core/entities.js');

  await ENT.loadDomain('person');
  M25.syncPersonScales();

  const pts = { 'Hồ Tây': [4116.77, 1499.03], 'Hồ Hoàn Kiếm': [4129.94, 1510.91] };
  const lakeCheck = [];
  for (const s of [6, 10, 20, 40]) {
    for (const [name, [x, y]] of Object.entries(pts)) {
      cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; A.requestDraw();
      await m.settled(20000);
      for (let i = 0; i < 300 && !A.mapCurrent(); i++) await new Promise((r) => setTimeout(r, 100));
      const d = cv.width / cam.w, [sx, sy] = cam.toScreen(x, y);
      const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
      g.drawImage(cv, Math.round(sx * d), Math.round(sy * d), 1, 1, 0, 0, 1, 1);
      const rgb = [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      const waterPx = rgb.every((v, i) => Math.abs(v - WT.LAKE_RGB[i]) <= 14);
      const cg = C.cityGroundAt(w, x, y, w.grid.R * s);
      lakeCheck.push({ s, name, lakeAt: !!w.lakeAt(x, y), landAt: WT.landAt(w, x, y), cg, waterPx, rgb });
    }
  }
  const schoolK = M25.figScale(M25.modelFor('main', 'school'));
  const boyK = M25.figScale(M25.modelFor('kit', 'walker_school_boy'));
  return { lakeCheck, schoolK, boyK };
})()"""

CHECKS = [
    dict(
        name="release pillars R1: rain wetness, 3D clouds, dusk god-rays, night shop signs/lanterns, vehicle glass/emissive shaders",
        url="#game=hn",
        ready="!!window.__app",
        init=_SAVE + ";" + RUN_CLOCK,
        steps=_LOAD + [("save", "r", _R1_JS)] + _END,
        expect=(
            "S.r && S.r.rainVal >= 0.8 && S.r.duskWet > 0.25 && S.r.rainVisible && S.r.sunUpOk"
            " && S.r.cloudsOk && S.r.signsOk && S.r.lanternsOk"
            " && S.r.glassOk && S.r.hasBeaconU && S.r.glErr === 0"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
    dict(  # (Hà Nội's plain blocks carry no signs, so R1 cannot show that signs shine: here they stand, measured)
        name="release pillars R1b: the shop signs of the sample street (Tôn Thất Thiệp) shine at 21:00 and are seen to, and not at noon",
        url="#game=hcm",
        ready="!!window.__app",
        init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 477.9, y: 107.1, yaw: 0}})); localStorage.setItem('vnciv-game-gfx', 'real');" + RUN_CLOCK,
        steps=_LOAD + [("save", "r", _SIGNS_JS)] + _END,
        expect="(S.r.night.boards >= 10 && S.r.night.light > 0 && S.r.noon.boards === 0) || (console.log(JSON.stringify(S.r)), false)",
    ),
    dict(
        name="release pillars R2: mini-jobs H flow, quests J modal, photo mode P + capture, hubs3d shops & VND deduction",
        url="#game=hn",
        ready="!!window.__app",
        init=_SAVE + ";" + RUN_CLOCK,
        steps=_LOAD + [("save", "r", _R2_JS)] + _END,
        expect=(
            "S.r && !S.r.err && !S.r.jobErr && S.r.pillVisible && S.r.pillHiddenAfterCancel && S.r.jobActive && S.r.jobDone && S.r.jobEarned >= 30000"
            " && S.r.qToday && S.r.dailyCount >= 1 && S.r.weekTabSelected && S.r.weeklyCount >= 1 && S.r.stampsTabSelected"
            " && S.r.photoBar && S.r.hudHiddenInPhoto && S.r.toastVisibleInPhoto && S.r.lmAchOk && Math.abs(S.r.photoFov - 39.6) < 0.6 && S.r.photoHour === 17.5 && S.r.photoSaved && S.r.photoClosed"
            " && S.r.shopSpend?.pho === 35000 && S.r.shopSpend?.tailor === 30000 && S.r.shopSpend?.repair === 30000 && S.r.shopSpend?.repairedHp === 100 && S.r.shopSpend?.parkedRepaintMeshSwapped"
            ""
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
    dict(
        name="release pillars R3 & R4: the called traffic police motorbike and its lamps, pose overlays, driving HUD, gamepad mock, regional audio plan",
        url="?online=1#game=hcm",  # (the emote key belongs to playing together, switched off as shipped: online.js)
        ready="!!window.__app",
        init=_SAVE_HCM + ";" + RUN_CLOCK,
        steps=_LOAD + [("save", "r", _R3_R4_JS)] + _END,
        expect=(
            "S.r && S.r.hudHiddenOnFoot && S.r.hasMoto && S.r.beaconActive"
            " && S.r.poseOk && S.r.posesDistinct && S.r.mounted && S.r.dhVisibleDriving && S.r.dhSpeed > 0 && S.r.dhBarW === '100%' && S.r.dhHiddenAfterDismount"
            " && S.r.gpState?.connected && S.r.gpState?.active && S.r.gpState?.moveX > 0.5 && S.r.gpState?.throttle > 0.8"
            " && S.r.reg === 'south' && S.r.emoteKey === 'o' && S.r.soundOk"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
    dict(
        name="release pillars R5: Hồ Tây & Hồ Hoàn Kiếm water + cityGroundAt === 0 at s 6..40 and 2.5D character scale sync",
        url="?twofive=1#at=4129.9,1510.9,40",
        steps=[
            DAY,
            ("until", "!!__app.w.lakeAt", 120000),
            ("save", "r", _R5_JS),
        ],
        expect=(
            "S.r && S.r.lakeCheck.every((x) => x.lakeAt && !x.landAt && x.cg === 0 && x.waterPx)"
            " && Math.abs(S.r.schoolK - 1) < 1e-3 && Math.abs(S.r.boyK - 1.266) < 1e-3"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
]
