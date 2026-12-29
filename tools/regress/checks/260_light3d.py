"""tools/regress checks: the role-play's light (3D visual quality, phase 1; owner 2026-12-08: "chất lượng hình ảnh xấu
quá, nhìn như lego" and "no shadow when standing under a lamp or in the sun").

Each check steps the game's own time (the window blurred: no drawn frames of its own; G.update and G.render called at a
fixed 30 Hz), fixes the hour and the look ("real"), then reads the drawn frame back (readPixels right after a draw).
- the sun: the darkest spot of the player's own shadow on sunlit ground (a frame with the player against one without)
  is at most 0.6 of the ground's light (the old single 2048 shadow box over 240 m, blurred by radius 4 and a 0.5 m
  normal bias, smeared a person's shadow to 0.84); the sun is three's cascaded SunLight.
- the night's lit windows: at the lake at 21:30, at most 0.3 % of the band of facades over the water (10 … 30 % from the
  top of the frame) is brighter than 180 of 255 (the windows' glow 1.15 through a bloom threshold of 0.75 × 1.1 made white
  blocks).
- the day and the dusk (owner 2026-12-08: "a saturated palette and our own grade"; the reference's airy noon and golden
  dusk): the street's mid-tones (the frame's lower 60 %) at 10:00 at least as bright as main's (main 106.5; the first
  cut of the sharper sun, its sky fill down 45 %, made 91), and with the sun 4° up golden where it falls, at least as
  bright as main's (main 66.7). (Until December 2026 the whole street had to be warm, red − blue ≥ 25; but a sun that low
  stands behind the houses: the street lies in the sky's cool light, and only what stands high is gold.)
- the night's fill: an unlit street at 21:30 is dark warm purple, not navy and not black (its red at least its green,
  its blue above both, its light 12 … 70).
"""
from regress.common import *  # noqa: F401,F403

_SAVE = lambda x, y, yaw: ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn',"
                           f" pos: {{city: 'hn', x: {x}, y: {y}, yaw: {yaw}}}}})); localStorage.setItem('vnciv-game-gfx', 'real')")
_LOADED = ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000)
# the stepped clock and the frame read back (the drawing buffer's rows run from the bottom)
_COMMON = ("const G = __game, w = G.world, gl = w.renderer.getContext(), T = (ms) => new Promise((ok) => setTimeout(ok, ms));"
           " dispatchEvent(new Event('blur')); let ts = performance.now();"
           " const step = (n) => { for (let i = 0; i < n; i++) { ts += 1000 / 30; G.update(1 / 30, ts / 1000); if (i >= n - 2) G.render(); } }; /* (game time steps every frame; only the last 2 are drawn: the sun's CSM shadow map updates every 2nd draw. Drawing extra frames cost ~25 s a frame on CI's software GL) */"
           " let W, H; const size = () => { W = gl.drawingBufferWidth; H = gl.drawingBufferHeight; }; size(); /* (asked again at each picture: it begins at 0.85 of its size on a slow start and grows back) */"
           " const grab = () => { G.render(); G.render(); size(); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; }; /* (two draws: the sun's shadow map is redrawn every second one) */"
           " const luma = (px, i) => 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];")
_SHADOW = ("(async () => { " + _COMMON +
           " G.look?.force('real'); G.setHour(15); G.pitch = 1.05; G.dist = 6; G.camD = 6;"
           " const sun = w.look.sun, d = sun.position.clone(); if (!sun.isSunLight) d.sub(sun.target.position); d.normalize();"
           " const x0 = G.px, y0 = G.py, cam = w.camera, scr = (x, y, z) => { size(); const v = cam.position.clone().set(x, y, z).project(cam); return [(v.x + 1) / 2 * W, (v.y + 1) / 2 * H]; };"
           " for (const [dx, dy] of [[0, 0], [0, 10], [0, -10], [10, 0], [-10, 0], [0, 20], [0, -20], [20, 0], [-20, 0]]) for (const yaw of [0, 1.571, 3.142, 4.712]) {"
           "  G.px = x0 + dx; G.py = y0 + dy; G.yaw = yaw; step(40); await T(300); step(2);"
           "  const gy = w.surface(G.px, G.py), f = [G.px, gy, -G.py], a = scr(...f), b = scr(f[0], gy + 1.75, f[2]);"
           "  const seg = (p) => { const vx = b[0] - a[0], vy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / (vx * vx + vy * vy))); return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy); };"
           "  /* (where the body's points 0.6 … 1.5 m up fall on the ground, off the figure itself on screen) */"
           "  const pts = [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5].map((h) => scr(f[0] - d.x * h / d.y, gy, f[2] - d.z * h / d.y)).filter((p) => seg(p) > 0.03 * H && p[0] > 4 && p[1] > 4 && p[0] < W - 4 && p[1] < H - 4);"
           "  if (pts.length < 6) continue;"
           "  const patch = (px) => pts.map(([x, y]) => { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += luma(px, ((Math.round(y) + j) * W + Math.round(x) + i) * 4); return s / 9; });"
           "  G.me.visible = false; const off = patch(grab()); G.me.visible = true;"
           "  if (Math.min(...off) < 115) break; /* (Wave 2-4 AgX/PMREM shaded paving luma ~89-105 vs sunlit ~154+: skip shaded crown/house spot) */"
           "  const on = patch(grab());"
           "  return { ratio: Math.round(Math.min(...on.map((v, i) => v / off[i])) * 1000) / 1000, at: [dx, dy, yaw], cascades: sun.isSunLight ? sun.shadow.getViewportCount() : 1 };"
           " } return { ratio: null }; })()")
_NIGHT = ("(async () => { " + _COMMON +
          " G.look?.force('real'); G.setHour(21.5); step(900); await T(600); step(2); /* (the clouds are painted anew one by one and fade in over 5 s: a day's white cloud stood over the night) */"
          " G.live.sim.agents = []; let tries = 0; for (; tries < 20 && (w.agents().length || G.live.heroes.size); tries++) { await T(30); step(15); } step(30); await T(100); step(2); /* (the street is emptied: a headlight on the road is no unlit street and no lit window. Waiting for a gap in the traffic took 17 minutes at the rush of today's streets and never found one) */"
          " const px = grab(); let n180 = 0, nTop = 0, r = 0, g = 0, b = 0, n = 0;"
          " for (let y = Math.floor(H * 0.7); y < Math.floor(H * 0.9); y++) for (let x = 0; x < W; x++) { nTop++; if (luma(px, (y * W + x) * 4) >= 180) n180++; } /* (the band 10 … 30 % from the top: the facades over the water, not the lamp's head above them nor its pool on the road below) */"
          " for (let y = 0; y < Math.floor(H * 0.35); y += 2) for (let x = Math.floor(W * 0.2); x < W * 0.8; x += 2) { const i = (y * W + x) * 4; r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; } /* (the street in the lower third, the view's middle) */"
          " return { hot: Math.round(n180 / nTop * 1e5) / 1e3, low: [r / n, g / n, b / n].map(Math.round), tries, left: w.agents().length + G.live.heroes.size }; })()")
# the mid-tones under the sky line (the frame's lower 60 %: road, sidewalk, facades) at an hour: mean light and colour
_MID = lambda hour: ("(async () => { " + _COMMON +
                     f" G.look?.force('real'); G.applyClock = async () => {{}}; G.rainFix = 0; G.setHour({hour}); w.setWeather({{ rain: 0, cloud: 15 }}); /* (a clear sky: today's real clouds would grey the dusk) */ step(45); await T(600); step(2);"
                     " const px = grab(); let l = 0, r = 0, g = 0, b = 0, n = 0;"
                     " for (let y = Math.floor(H * 0.05); y < Math.floor(H * 0.65); y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 4; l += luma(px, i); r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; }"
                     " return { luma: Math.round(l / n * 10) / 10, rgb: [r / n, g / n, b / n].map(Math.round) }; })()")
# the surfaces the sun reaches: the pixels that lose light when the scene's own sun is put out (its direction, its shadows; a
# lamp stays the same in both), over four ways round; their middle red − blue, with the sun's colour and with a white sun
# (the walls' own yellow gives 26 there: the check asks what the sun adds, 73 − 26; a sun turned white fails it with 0; a flame tree in
# flower is orange under any sun and hides its colour: only surfaces with red − blue under 50 in white light count)
_GOLD = ("(async () => { " + _COMMON + " const sun = w.look.sun, I = sun.intensity, C = sun.color.clone(), all = [], white = []; let share = 0;"
         " G.px = -105; G.py = 60; step(40); await T(400); /* (not where the shade was read: since 2026.12.7 the trees there leave 0.24 % of the picture as sunlit wall, live 0.23 %; here the sun reaches 5 %) */"
         " for (const yaw of [0, 1.571, 3.142, 4.712]) { G.yaw = yaw; step(20); await T(200);"
         "  w.scene.traverse((o) => { if (o.geometry?.attributes?.wind) o.layers.mask = 0; }); step(2); /* (without the near trees: they come in minutes after the opening or not yet, and a lit crown takes on less red than a wall: 20 with them, 31 without, on the same light) */"
         "  sun.intensity = 0; const off = grab(); sun.intensity = I; const on = grab(); sun.color.set('#ffffff'); const wh = grab(); sun.color.copy(C);"
         "  for (let i = 0; i < W * H * 4; i += 20) if (luma(on, i) - luma(off, i) > 12 && Math.abs(wh[i] - wh[i + 2]) < 50) { share += 20 / (W * H * 16); all.push(on[i] - on[i + 2]); white.push(wh[i] - wh[i + 2]); } }"
         " const mid = (a) => a.sort((x, y) => x - y)[a.length >> 1] ?? null; return { gold: mid(all), white: mid(white), share: Math.round(share * 1e4) / 1e4 }; })()")
# the afternoon's hour with the sun this high (degrees): it sets between 17:15 and 18:40 with the day of the year
_LOW = "await (async () => { const { sunAt } = await import('/js/ext/game/systems/sky.js'); let h = 19; while (sunAt(Date.now(), h, G.world.C?.origin).elev < 4) h -= 0.02; return h; })()"
_END = [("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)]
CHECKS = [
    dict(name="light3d: the player casts a sharp sun shadow (the cascaded sun: its darkest spot ≤ 0.6 of the sunlit ground)",
         url="#game=hn", ready="!!window.__app", init=_SAVE(133, -77, -1.95),
         steps=[_LOADED, ("wait", 2500, "the player's first view after the load"), ("save", "r", _SHADOW)] + _END,
         expect="S.r.ratio != null && S.r.ratio <= 0.6 && S.r.cascades === 3 || (console.log(JSON.stringify(S)), false)"),
    dict(name="light3d: the night's lit windows glow without white blocks (≤ 0.3 % of the facades over the lake brighter than 180)",
         url="#game=hn", ready="!!window.__app", init=_SAVE(133, -77, -1.95),
         steps=[_LOADED, ("wait", 2500, "the player's first view after the load"),
                ("js", "__game.pitch = 0.3; __game.dist = 7; __game.camD = 7; __game.yaw = -1.95"), ("save", "r", _NIGHT)] + _END,
         expect="S.r.left === 0 && S.r.hot <= 0.3 || (console.log(JSON.stringify(S)), false)"),
    dict(name="light3d: the day is bright: the street's mid-tones at 10:00 at least main's (luma ≥ 106)",
         url="#game=hn", ready="!!window.__app", init=_SAVE(-140, 445, -0.4),
         steps=[_LOADED, ("wait", 2500, "the player's first view after the load"),
                ("js", "__game.pitch = 0.16; __game.dist = 7; __game.camD = 7; __game.yaw = -0.4"), ("save", "r", _MID(10))] + _END,
         expect="S.r.luma >= 106 || (console.log(JSON.stringify(S)), false)"),
    dict(name="light3d: the dusk is golden where the sun falls (the sunlit pixels' middle red − blue at least 25 over the same under a white sun), the street in its shade is not (≤ 12) nor darker than main's (luma ≥ 66)",
         url="#game=hn", ready="!!window.__app", init=_SAVE(-140, 445, -0.4),
         steps=[_LOADED, ("wait", 2500, "the player's first view after the load"),
                ("js", "__game.pitch = 0.16; __game.dist = 7; __game.camD = 7; __game.yaw = -0.4"), ("save", "r", _MID(_LOW)), ("save", "g", _GOLD)] + _END,
         expect="S.g.share >= 0.003 && S.g.gold - S.g.white >= 25 && S.r.rgb[0] - S.r.rgb[2] <= 12 && S.r.luma >= 66 || (console.log(JSON.stringify(S)), false)"),
    dict(name="light3d: an unlit street at night is dark warm purple, not navy, not black",
         url="#game=hn", ready="!!window.__app", init=_SAVE(-140, 445, -0.4),
         steps=[_LOADED, ("wait", 2500, "the player's first view after the load"),
                ("js", "__game.pitch = 0.16; __game.dist = 7; __game.camD = 7; __game.yaw = -0.4"), ("save", "r", _NIGHT)] + _END,
         expect="(([r, g, b]) => r >= g && b > r && b > g && 0.2126 * r + 0.7152 * g + 0.0722 * b >= 12 && 0.2126 * r + 0.7152 * g + 0.0722 * b <= 70)(S.r.low) || (console.log(JSON.stringify(S)), false)"),
]
