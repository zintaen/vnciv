"""tools/regress checks: the night's lamps (3D visual quality, phase 1; owner 2026-12-08: "no shadow when standing under
a lamp", lamps on all streets, nearby real lamps plus pools for the rest, shop-front light).

The game's own time is stepped (the window blurred; G.update and G.render at a fixed 30 Hz), the hour fixed at 21:30 and
the look "real"; the drawn frame is read back right after a draw.
- all streets: in Hàng Đào (a tertiary street of the Old Quarter, unlit before: lamps stood on the arterials only) a
  real lamp light shines within 40 m of the player.
- a lamp lights a person: the player 2.5 m from under the nearest lamp; their chest is at least 1.5 × as bright with the
  night's real lights on as with them at 0 (before, a lamp was only a disc of light on the ground).
- a lamp casts the person's shadow: the darkest spot of the player's shadow from that lamp, on the lit ground beyond
  them, is at most 0.6 of the ground's light without the player.
"""
from regress.common import *  # noqa: F401,F403

_SAVE = lambda x, y, yaw: ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn',"
                           f" pos: {{city: 'hn', x: {x}, y: {y}, yaw: {yaw}}}}})); localStorage.setItem('vnciv-game-gfx', 'real')")
_LOADED = ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000)
_COMMON = ("const G = __game, w = G.world, gl = w.renderer.getContext(), T = (ms) => new Promise((ok) => setTimeout(ok, ms));"
           " dispatchEvent(new Event('blur')); let ts = performance.now();"
           " const step = (n, d = 2) => { for (let i = 0; i < n; i++) { ts += 1000 / 30; G.update(1 / 30, ts / 1000); if (i >= n - d) G.render(); } }; /* (game time steps every frame; only the last d are drawn: setHour places lamps synchronously and grab() cycles all shadowed lamps) */"
           " let W, H; const size = () => { W = gl.drawingBufferWidth; H = gl.drawingBufferHeight; }; /* (asked at each use: the picture begins at 0.85 of its size on a slow start and grows back, and the spots were then read beside the shadow) */"
           " const grab = () => { for (let i = 0; i < 4; i++) G.render(); size(); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; }; /* (four draws: the sun's and the two lamps' shadow maps redraw every second draw) */"
           " const luma = (px, i) => 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];"
           " const lights = () => { const a = []; w.scene.traverse((o) => { if ((o.isSpotLight || o.isPointLight) && o.visible) a.push(o); }); return a; };"
           " G.look?.force('real'); G.setHour(21.5); step(30); await T(500); step(2);")
_NEAR = ("(async () => { " + _COMMON +
         " const p = new w.camera.position.constructor(G.px, w.surface(G.px, G.py), -G.py);"
         " return lights().filter((l) => l.isSpotLight && l.intensity > 0 && Math.hypot(l.position.x - p.x, l.position.z - p.z) < 40).length; })()")
_UNDER = ("(async () => { " + _COMMON +
          " const spot = lights().filter((l) => l.isSpotLight && l.castShadow && l.intensity > 0).sort((a, b) => Math.hypot(a.position.x - G.px, a.position.z + G.py) - Math.hypot(b.position.x - G.px, b.position.z + G.py))[0];"
          " if (!spot) return { none: true };"
          " const cam = w.camera, scr = (x, y, z) => { size(); const v = cam.position.clone().set(x, y, z).project(cam); return [(v.x + 1) / 2 * W, (v.y + 1) / 2 * H]; };"
          " const patch = (px, pts, r) => pts.map(([x, y]) => { let s = 0, n = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { s += luma(px, ((Math.round(y) + j) * W + Math.round(x) + i) * 4); n++; } return s / n; });"
          " for (const a of [0, 1.571, 3.142, 4.712, 0.785, 2.356, 3.927, 5.498]) { /* (round the lamp's foot, 2.5 m out: the first spot on open, lit ground) */"
          "  G.px = spot.position.x + Math.cos(a) * 2.5; G.py = -(spot.position.z + Math.sin(a) * 2.5); G.yaw = a; G.pitch = 0.9; G.dist = 6; G.camD = 6; step(40); await T(300); step(2);"
          "  const gy = w.surface(G.px, G.py), f = [G.px, gy, -G.py], L = spot.position, dx = f[0] - L.x, dz = f[2] - L.z, dh = Math.hypot(dx, dz), ux = dx / dh, uz = dz / dh;"
          "  const fa = scr(...f), fb = scr(f[0], gy + 1.75, f[2]);"
          "  const seg = (p) => { const vx = fb[0] - fa[0], vy = fb[1] - fa[1], t = Math.max(0, Math.min(1, ((p[0] - fa[0]) * vx + (p[1] - fa[1]) * vy) / (vx * vx + vy * vy))); return Math.hypot(p[0] - fa[0] - t * vx, p[1] - fa[1] - t * vy); };"
          "  /* (a body point h up, seen from the lamp L.y − gy above the ground, lands dh · h / (L.y − gy − h) beyond the feet) */"
          "  const pts = [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3].map((h) => { const s = dh * h / (L.y - gy - h); return scr(f[0] + ux * s, gy, f[2] + uz * s); }).filter((p) => seg(p) > 0.03 * H && p[0] > 4 && p[1] > 4 && p[0] < W - 4 && p[1] < H - 4);"
          "  const chest = [scr(f[0], gy + 1.25, f[2])];"
          "  if (pts.length < 5) continue;"
          "  G.me.visible = false; const off = patch(grab(), pts, 1); G.me.visible = true;"
          "  if (Math.min(...off) < 25) continue; /* (the lamp's light does not reach here: the next side) */"
          "  const px1 = grab(), on = patch(px1, pts, 1), lit = patch(px1, chest, 2)[0];"
          "  const all = lights(), keep = all.map((l) => l.intensity); all.forEach((l) => { l.intensity = 0; }); const dark = patch(grab(), chest, 2)[0]; all.forEach((l, i) => { l.intensity = keep[i]; });"
          "  return { shadow: Math.round(Math.min(...on.map((v, i) => v / off[i])) * 1000) / 1000, chest: Math.round(lit / Math.max(1, dark) * 100) / 100, at: a };"
          " } return { none: 'no open spot' }; })()")
_END = [("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)]
CHECKS = [
    dict(name="lamps3d: an Old Quarter street is lit at night (a real lamp light within 40 m in Hàng Đào)",
         url="#game=hn", ready="!!window.__app", init=_SAVE(-140, 445, -0.4),
         steps=[_LOADED, ("wait", 2500, "the player's first view after the load"), ("save", "n", _NEAR)] + _END,
         expect="S.n >= 1 || (console.log(JSON.stringify(S)), false)"),
    dict(name="lamps3d: a lamp lights the person under it (chest ≥ 1.5 × with the lights) and casts their shadow (≤ 0.6)",
         url="#game=hn", ready="!!window.__app", init=_SAVE(133, -77, -1.95),
         steps=[_LOADED, ("wait", 2500, "the player's first view after the load"), ("save", "r", _UNDER)] + _END,
         expect="S.r.chest >= 1.5 && S.r.shadow <= 0.6 || (console.log(JSON.stringify(S)), false)"),
]
