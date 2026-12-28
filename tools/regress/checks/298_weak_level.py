"""tools/regress checks: the light level ("Nhẹ", what an ordinary computer gets: look/tier.js) against the realistic one, the
same place, hour and moment: the picture has the same light and colours, and what stands near the player stands there on both
(owner: one light for the whole game; nothing near the player vanishes). The costs of both are printed ("WEAK": draw calls,
triangles, textures). On the machine's own graphics chip only (STUTTER=1): a software renderer draws the light level without
the post chain. Its frame times: 291_stutter3d.py."""
from regress.common import *  # noqa: F401,F403

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: %s, y: %s, yaw: %s}})); localStorage.setItem('vnciv-game-gfx', 'real')"
_RUN = r"""(async () => { const G = __game, w = G.world, R = w.renderer, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), W = 32, H = 20, out = {};
  dispatchEvent(new Event('blur')); cancelAnimationFrame(G.raf); G.kick = () => {}; /* (only the steps below move anything; the traffic goes by the clock) */ const now = Date.now(); Date.now = () => now; Object.defineProperty(G.live.sim, 'agents', { get: () => [] }); /* (and none of it on the road: which of the nearest are drawn in full differs by level, and one close to the eye fills a tenth of the picture) */ G.applyClock = async () => {}; G.rainFix = 0; let ts = performance.now(); const step = (n, dt = 1 / 30) => { for (let i = 0; i < n; i++) { ts += dt * 1000; G.update(dt, ts / 1000); } };
  const k = document.createElement('canvas'); k.width = W; k.height = H; const x = k.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; const grab = () => { x.drawImage(G.canvas, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data, px = []; for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]); return px; };
  const look = async (tier) => { G.look.force(tier); G.drs?.setDisabled(true); const during = []; let t = performance.now(), left = 1;
    for (let i = 0; i < 240; i++) { step(1, 0); G.render(); during.push(grab()); await T(16); } /* (as in play: every frame of the change is looked at) */
    for (let i = 0; i < 900 && (left || w.owed()); i++) { step(1, 0); G.render(); left = w.warm(16); /* (how many meshes still wait for their new program: admit.js) */ await T(30); } t = performance.now() - t;
    R.info.autoReset = false; R.info.reset(); G.render(); G.render(); const c = [R.info.render.calls / 2, R.info.render.triangles / 2]; R.info.autoReset = true; /* (two: the sun's shadows are drawn every second frame) */
    const px = grab();
    (window.__shots ||= {})[G.hour + tier] = G.canvas.toDataURL('image/jpeg', 0.9); return { px, during, calls: Math.round(c[0]), tris: Math.round(c[1]), textures: R.info.memory.textures, geometries: R.info.memory.geometries, programs: R.info.programs.length, settleMs: Math.round(t), left: left + w.owed() }; };
  const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2], mid = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
  for (const hour of [10, 17.6, 20]) { G.setHour(hour); w.setWeather({ rain: 0, cloud: 15 }); G.hour = hour; step(30); const a = await look('real'), b = await look('clean'), c = hour === 10 ? await look('real') : null;
    const dl = a.px.map((p, i) => lum(b.px[i]) - lum(p)), dc = a.px.map((p, i) => (b.px[i][0] - b.px[i][2]) - (p[0] - p[2]));
    const cost = ({ px, during, ...o }) => o; out[hour] = { light: Math.round(mid(dl) * 10) / 10, warmth: Math.round(mid(dc) * 10) / 10, mean: Math.round(dl.reduce((s, v) => s + v, 0) / dl.length * 10) / 10, far: dl.filter((v) => Math.abs(v) > 45).length, gone: Math.max(...[[a, b], c && [b, c]].filter(Boolean).flatMap(([p, q]) => q.during.map((f) => f.filter((v, i) => Math.abs(lum(v) - lum(p.px[i])) > 45 && Math.abs(lum(v) - lum(q.px[i])) > 45).length))), real: cost(a), clean: cost(b) }; }
  console.log('WEAK ' + JSON.stringify(out)); return out; })()"""
CHECKS = [dict(
    name=f"light level: the same light and colours as the realistic one by day, at dusk and at night, nothing near gone ({where})", gpu=True,
    url="#game=hcm", ready="!!window.__app", vp=(1280, 720), init=_SAVE % at,
    steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 240000), ("wait", 12000, "the late models and the street squares"), ("save", "r", _RUN),
           ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, "the game's teardown")],
    # (light: 0 to 255; far: of 640 places in the picture, those of another lightness, as where a tree or a house is missing; gone: the most in any frame of the change, there and back, that look like neither level)
    expect="Object.values(S.r).every((q) => Math.abs(q.light) <= 8 && Math.abs(q.warmth) <= 8 && Math.abs(q.mean) <= 4 && q.far <= 26 && q.gone <= 6)")
    for where, at in (("Tôn Thất Thiệp", (477.9, 107.1, 0)), ("the square's own streets", (0, 60, 0.6)))]
