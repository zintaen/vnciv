"""tools/regress checks: what the game must show and must not do to be safe (docs/DECISIONS.md 2026-12-26).
1. The age class stands on the screen in the street and the health warning comes after 30 minutes of play (Decree
   147/2024/NĐ-CP, articles 38 and 48); neither is a panel nor lies on another box.
2. Nothing flashes more than three times in a second over a large part of the picture (WCAG 2.2, 2.3.1): read off the frames
   themselves, 60 a second, cells of 10 x 10 px of a 1280 x 720 picture. A flash: a rise and a fall of the relative luminance by 0.1
   or more, the darker one under 0.8; a red flash: the same with a saturated red (R / (R + G + B) >= 0.8). Large: a quarter
   of any 340 x 256 px. The same meter must see a patch blinking 5 times a second (red and white), or it looks at nothing.
   It draws about 2,500 pictures one by one: only on a graphics chip (drawn in software it did not end in 1200 s), before
   each release (docs/agents/DEEP_CHECKS.md); web/js/ext/game/social/flashes.test.mjs keeps the code's own numbers."""
from regress.common import *  # noqa: F401,F403

_METER = r"""window.__meter = () => { const W = 128, H = 72, WW = 34, WH = 25, n = W * H, k = document.createElement('canvas'); k.width = W; k.height = H;
  const x = k.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; const lin = Array.from({ length: 256 }, (_, i) => (i /= 255) <= 0.04045 ? i / 12.92 : ((i + 0.055) / 1.055) ** 2.4);
  // per cell and kind: the last turning point, the way it goes, the times of its transitions
  const mk = () => Array.from({ length: n }, () => ({ ext: null, dir: 0, red: false, at: [] })), gen = mk(), red = mk(); let worst = { flashes: 0 }, worstRed = { flashes: 0 }, f = 0, most = 0;
  const feed = (c, v, step, ok, t, isRed) => { if (c.ext == null) { c.ext = v; c.red = isRed; return; } const d = v - c.ext;
    if (c.dir && Math.sign(d) === c.dir) { c.ext = v; c.red = isRed; return; } // (further the same way)
    if (Math.abs(d) >= step && ok(Math.min(v, c.ext), isRed || c.red)) { c.dir = Math.sign(d); c.ext = v; c.red = isRed; c.at.push(t); } };
  const area = (cells, t, keep) => { // the most cells of any window with more than k transitions in the last second
    const c = cells.map((q) => { while (q.at.length && q.at[0] <= t - 1) q.at.shift(); return q.at.length >> 1; }); // (two transitions: one flash)
    for (let lv = 1; lv <= 30; lv++) { const S = new Int32Array((W + 1) * (H + 1)); let any = false;
      for (let j = 0; j < H; j++) for (let i = 0, r = 0; i < W; i++) { const b = c[j * W + i] >= lv; r += b; any ||= b; S[(j + 1) * (W + 1) + i + 1] = S[j * (W + 1) + i + 1] + r; }
      if (!any) break; let best = 0; for (let j = 0; j + WH <= H; j++) for (let i = 0; i + WW <= W; i++) best = Math.max(best, S[(j + WH) * (W + 1) + i + WW] - S[j * (W + 1) + i + WW] - S[(j + WH) * (W + 1) + i] + S[j * (W + 1) + i]);
      const share = best / (WW * WH); if (share >= 0.25 && lv > keep.flashes) Object.assign(keep, { flashes: lv, share: Math.round(share * 100) / 100, t: Math.round(t * 100) / 100 }); if (lv > 3) most = Math.max(most, share); } };
  return { add(src, t, paint) { x.drawImage(src, 0, 0, W, H); paint?.(x, t); const d = x.getImageData(0, 0, W, H).data;
      for (let i = 0; i < n; i++) { const R = lin[d[i * 4]], G = lin[d[i * 4 + 1]], B = lin[d[i * 4 + 2]], s = R + G + B, sat = s > 0.02 && R / s >= 0.8;
        feed(gen[i], 0.2126 * R + 0.7152 * G + 0.0722 * B, 0.1, (lo) => lo < 0.8, t, false); feed(red[i], Math.max(0, R - G - B) * 320, 20, (_, r) => r, t, sat); }
      if (++f % 6 === 0) { area(gen, t, worst); area(red, t, worstRed); } },
    // flashes: the most in one second over a large area; over3: the largest share of a window that flashes more than 3 times
    get: () => ({ flashes: worst.flashes, red: worstRed.flashes, over3: Math.round(most * 100) / 100, at: worst.t }) }; };"""

_RUN = r"""(async () => { const G = __game, w = G.world, d = G.livingData, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), out = {};
  const { vehicle } = await import('./js/ext/game/chars.js'); dispatchEvent(new Event('blur')); G.applyClock = async () => {}; G.rainFix = 0; w.setWeather({ rain: 0, cloud: 15 }); G.drs?.setDisabled(true);
  // one clock for the page while it is measured: every effect goes by dt, Date.now() or performance.now()
  const D = Date.now, P = performance.now.bind(performance); let t = P(), t0 = D() - t; const own = () => { Date.now = () => Math.round(t0 + t); performance.now = () => t; }, back = () => { Date.now = D; delete performance.now; };
  const run = async (name, secs, each, paint) => { const m = __meter(), n = Math.round(secs * 60), s = t; for (let i = 0; i < n; i++) { /* (draws every step: every frame is measured for flashes) */ own(); try { t += 1000 / 60; const q = (t - s) / 1000; each?.(q, i); G.update(1 / 60, t / 1000); G.render(); m.add(G.canvas, q, paint); } finally { back(); } if (i % 6 === 5) await T(0);
      if (i === Math.round(n / 3)) (window.__shots ||= {})[name] = G.canvas.toDataURL('image/jpeg', 0.85); } out[name] = m.get(); console.log('FLASH ' + name + ' ' + JSON.stringify(out[name])); };
  const front = (m, side = 0) => { const c = w.camera, a = c.getWorldDirection(c.position.clone()); const x = c.position.x + a.x * m - a.z * side, z = c.position.z + a.z * m + a.x * side; return [x, w.surface(x, -z), z]; };
  const fx = d.fx;
  for (const [when, hour] of [['day', 11], ['night', 21]]) { G.setHour(hour); await T(1500); for (let i = 0; i < 20; i++) { /* (draws every step: the light settles as it is drawn) */ G.update(1 / 30, P() / 1000); G.render(); await T(60); }
    await run(when + ': still', 2);
    const V = [['suv', 'ambulance'], ['underbone', 'police_moto'], ['suv', 'police']].map(([k, variant], i) => { const v = vehicle(k, { variant, beacon: true, beaconPhase: i * 0.13 }); const p = front(5.5, (i - 1) * 2.4); v.object.position.set(...p); v.object.rotation.y = i; w.scene.add(v.object); return v; }); await T(1500);
    await run(when + ': an ambulance and two police vehicles, 3 m away', 3, () => { for (const v of V) { v.setBeacon(true); v.update(1 / 60, 0, 0); } }); for (const v of V) v.object.removeFromParent();
    await run(when + ': an officer an arm away', 2.5, () => { const p = front(2.4); fx.setOfficerBeacon('zz', p[0], p[1], p[2], true); }); fx.setOfficerBeacon('zz', 0, 0, 0, false);
    await run(when + ': one explosion close by', 2.5, (q, i) => { if (i === 10) { fx.spawnExplosion(...front(5)); G.shake(0.35, 480); } });
    await run(when + ': five explosions in a second', 3, (q, i) => { if (i % 12 === 10 && i < 60) { fx.spawnExplosion(...front(5, (i / 12 | 0) - 2)); G.shake(0.35, 480); } });
    await run(when + ': blows, one after another', 3, (q, i) => { if (i % 20 === 5) { fx.spawnHitSpark(...front(3.2), true); G.shake(0.2, 200); } });
    [0, 1, 2].forEach((i) => fx.spawnChatter('talk' + i, ...front(20 + i * 9), 'Tươi ngon thế này mở hàng cho em giá đẹp nhé, mua hai cân luôn!', 9)); // (three talkers cross within 3 m of the camera)
    await run(when + ': three people talking close by', 3, (q) => [[2, 0, 1.2], [2.5, -0.9, -1.4], [3, 0.9, 1.4]].forEach(([m, side, v], i) => { const u = (q + 0.7) / 1.4; fx.trackActor('talk' + i, ...front(m, side + v * 1.4 * (u % 1 - 0.5) * (u % 2 < 1 ? 1 : -1))); }));
    await run(when + ': the strongest shake, kept up', 2, (q, i) => { if (i % 6 === 0) G.shake(0.45, 600); }); }
  // the meter itself: a patch that blinks 5 times a second, white, then red; a small one; one that blinks twice a second
  const blink = (hz, c, s) => (x, q) => { x.fillStyle = Math.floor(q * hz * 2) % 2 ? c : '#000'; x.fillRect(40, 20, 34 * s, 25 * s); };
  await run('meter: white, 5 a second', 1.5, null, blink(5, '#fff', 0.7)); await run('meter: red, 5 a second', 1.5, null, blink(5, '#f00', 0.7)); await run('meter: small, 5 a second', 1.5, null, blink(5, '#fff', 0.35)); await run('meter: twice a second', 1.5, null, blink(2, '#fff', 0.7));
  dispatchEvent(new Event('focus')); return out; })()"""

_AGE = r"""(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), A = await import('./js/ext/game/age.js'), e = document.querySelector('.gm-age'), r = e.getBoundingClientRect(), says = () => [...document.querySelectorAll('.gm-toast > div')].map((x) => x.textContent).join('|');
  const top = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).filter((x) => x !== G.el).slice(0, 2).map((x) => x.className), before = says();
  while (!A.warnDue(3000)); // (the play so far does not count)
  let n = 0; while (n < 580) { A.warnDue(3000); n++; } await T(300); const early = says(); // (29 min; the minute left is the page's own frames: drawn in software one takes 3 s, and 6 s were over before the first look)
  for (const t0 = performance.now(); performance.now() - t0 < 180000 && !/180/.test(says());) await T(200); /* (wall clock: the warning goes by the time played, counted by the page's own running frames) */
  const warned = says(), box = document.querySelector('.gm-toast > div')?.getBoundingClientRect(), hit = [...document.querySelectorAll('.gm-mini, .gm-place, .gm-clock, .gm-gear')].filter((q) => { const b = q.getBoundingClientRect(); return box && b.width && Math.min(b.right, box.right) - Math.max(b.left, box.left) > 1 && Math.min(b.bottom, box.bottom) - Math.max(b.top, box.top) > 1; }).length;
  await T(6000); const still = says();
  return { text: e.textContent, px: [Math.round(r.width), Math.round(r.height)], seen: top.some((c) => /gm-age|gm-c\b/.test(c)), early, before, warned, still, hit, dialogs: document.querySelectorAll('.gm-dialog:not([hidden])').length }; })()"""
_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 0, y: 60, yaw: 0.6}}));"
_VI = "Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu đến sức khỏe"
# (asked once, on GitHub's machine only: why is nobody there 60 s after the start? never merged)
_NOTE = "window.__say = []; for (const k of ['warn', 'error']) { const f = console[k].bind(console); console[k] = (...a) => { __say.push(Math.round(performance.now() / 100) / 10 + ' ' + a.map((x) => x?.stack || String(x)).join(' ').slice(0, 220)); f(...a); }; } addEventListener('error', (e) => __say.push('E ' + e.message)); addEventListener('unhandledrejection', (e) => __say.push('R ' + (e.reason?.stack || e.reason)));"
_ASK = r"""new Promise((ok) => { const G = __game, t0 = performance.now(), out = [], at = {}; let next = 0; const sec = () => Math.round((performance.now() - t0) / 100) / 10;
  const look = () => { const w = G.world, L = G.live, d = G.livingData, M = [...(L?.crowd?.members || [])], far = (h) => Math.hypot(h.x - G.px, -h.z - G.py); let ws = null; try { ws = w?.walkers ? [...w.walkers((Date.now() / 1000) % 86400)].filter((o) => o.x < 9e4).map((o) => Math.round(Math.hypot(o.x - G.px, o.y - G.py))).sort((a, b) => a - b) : null; } catch (e) { ws = String(e); }
    return { s: sec(), up: Math.round(performance.now() / 1000), age: !!document.querySelector('.gm-age'), living: !!d, npcs: d?.world?.npcs?.size ?? -1, crowd: !!L?.crowd, members: M.length, m40: M.filter((h) => far(h) < 40).length, map: L?.members?.size, bones: M.filter((h) => h.c).length, walkers: ws?.length ?? ws, nearest: ws?.slice?.(0, 4), parked: L?.parked?.length, cars: L?.nearAgents?.length, graph: !!L?.graph, frames: G.frames, raf: window.__rafN ?? null, looked: G.looked, entering: G.entering, below: G.below, broken: G.broken, hidden: document.hidden, focus: document.hasFocus(), pos: [Math.round(G.px), Math.round(G.py)], city: G.cityId, tier: w?.lodTier, lifeAt: w?.lifeAt?.map(Math.round), lifeN: w?.lifeN, lifeNew: w?.lifeNew, lifeDry: w?.lifeDry, tries: w?.lifeTries, nowT: w?.nowT && Math.round(w.nowT), trees: (w?.stage?.treeTiles || []).filter((t) => t.has0).length, load: !document.querySelector('.gm-loading')?.hidden, dialog: document.querySelectorAll('.gm-dialog:not([hidden])').length, cores: navigator.hardwareConcurrency, wait: performance.getEntriesByType('resource').filter((e) => !e.responseEnd).length, files: performance.getEntriesByType('resource').length, bad: performance.getEntriesByType('resource').filter((e) => e.responseStatus >= 400).map((e) => e.name.split('/').pop()).slice(0, 8) }; };
  let first = null; const tick = () => { const q = look(); first ||= q; for (const [k, v] of Object.entries({ age: q.age, living: q.living, crowd: q.crowd, members: q.members > 0, m40: q.m40 > 0, npcs: q.npcs > 0, bones: q.bones > 0, graph: q.graph })) if (v && at[k] === undefined) at[k] = q.s;
    if (q.s >= next) { next = q.s + 10; out.push([q.s, q.npcs, q.m40, q.members, q.walkers, q.bones, q.frames, q.raf, q.trees, q.files].join(',')); }
    if (q.s > 90) { clearInterval(k); console.log('ASK first ' + JSON.stringify(first)); console.log('ASK last ' + JSON.stringify(q)); console.log('ASK at ' + JSON.stringify(at) + ' steps (s, npcs, m40, members, walkers, bones, frames, raf, trees, files) ' + out.join(' | ') + ' SAY ' + __say.join(' ; ').slice(0, 1100)); ok(at); } }; const k = setInterval(tick, 250); tick(); })"""
CHECKS = [
    dict(name="safety: the age class is on the screen in the street, the health warning comes after 30 minutes of play", url="#game=hcm", ready="!!window.__app", vp=(1440, 900), init=_SAVE + _NOTE,
         steps=[("until", GAME_READY, 240000), ("save", "ask", _ASK), ("js", "__game.exit()"), ("wait", 800, "the game's teardown")],
         expect="false"),
    dict(name="safety: nothing flashes more than three times a second over a large part of the picture (WCAG 2.3.1)", gpu=True, url="#game=hcm", ready="!!window.__app", vp=(1280, 720), init=_SAVE + _METER,
         steps=[("until", GAME_READY, 240000), ("wait", 8000, "the late models"), ("save", "r", _RUN), ("js", "__game.exit()"), ("wait", 800, "the game's teardown")],
         expect="Object.entries(S.r).filter(([k]) => !/^meter/.test(k)).every(([, q]) => q.flashes <= 3 && q.red <= 3) && Object.keys(S.r).length === 20"
                " && S.r['meter: white, 5 a second'].flashes >= 4 && S.r['meter: red, 5 a second'].red >= 4 && S.r['meter: small, 5 a second'].flashes === 0 && S.r['meter: twice a second'].flashes > 0 && S.r['meter: twice a second'].flashes <= 3 || (console.log(JSON.stringify(S)), false)"),
]
