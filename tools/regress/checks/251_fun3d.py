"""tools/regress checks: fun mode (feature 3D play): jumps, rooftops and the traversal toys in the role-play."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# Fun mode (owner 2026-12-06: off by default, a master switch and one per toy; fun.js, features/fun.js). CI's software GL
# draws a frame or two a second and the role-play caps a frame at 0.1 s, so the game runs slower than the clock: the
# checks wait on the game's own state and time (features/fun.js F.t, the game seconds fun has run; F.peak, the highest
# feet since it was last reset), never on wall time, except the charge, which the player holds by the clock.
_H = ("const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); return f(); };"
      " const game = async (s) => { const t1 = (G.fun.t || 0) + s; await until(() => G.fun.t >= t1, 120000); };"
      " const flight = async () => { await until(() => G.fun.b?.air, 20000); await until(() => !G.fun.b.air, 120000); return Math.round(G.fun.peak * 100) / 100; };"
      " await until(() => G.fun, 20000); await game(0.2);")
_INIT = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); localStorage.setItem('vnciv-game-fun', JSON.stringify({on: true, toys: %s}))"
_STEPS = lambda js: [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                     ("save", "r", js), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)]

# Space jumps 1.0 m; a 1 s charge on K launches past 10 m; the player set on a roof (a building 5–14 m tall near the start)
# stands there 2 game seconds: not pushed out of the footprint by the mode, and the camera arm starts above the roof (it
# is not cut to its 1.2 m minimum by the building under the player). With the master switch off Space does nothing.
_FUN = ("(async () => { " + _H +
        " G.fun.peak = 0; k('keydown', ' '); k('keyup', ' '); const jump = await flight();"
        " G.fun.peak = 0; k('keydown', 'k'); await T(1100); k('keyup', 'k'); const charge = await flight();"
        " let roof = null; for (let r = 4; r < 120 && !roof; r += 2) for (let a = 0; a < 64 && !roof; a++) { const x = G.px + Math.cos(a / 10.19) * r, y = G.py + Math.sin(a / 10.19) * r, h = W.block.top(x, y, 0.4); if (h >= 5 && h <= 14 && W.block.top(x, y, 1.5) === h) roof = [x, y, h]; }"
        " if (!roof) return ['no roof'];"
        " G.px = roof[0]; G.py = roof[1]; Object.assign(G.fun.b = G.fun.m.body(roof[0], roof[1]), { z: roof[2] }); await game(2);"
        " const stay = [Math.round(Math.hypot(G.px - roof[0], G.py - roof[1]) * 100) / 100, G.funZ, roof[2], Math.round(G.camD * 10) / 10];"
        " G.fun.b = null; G.fun.s.on = false; G.px = roof[0] + 0; const f0 = G.frames; await until(() => G.frames > f0 + 2, 60000); k('keydown', ' '); k('keyup', ' ');"
        " const f1 = G.frames; let off = 0; await until(() => (off = Math.max(off, G.funZ)) > 0 || G.frames > f1 + 6, 60000);"
        " return [jump, charge, stay, off]; })()")
CHECKS = [
    dict(name="fun3d: fun mode on: Space jumps 1 m, a held K launches past 10 m, a roof holds the player and the camera; off, Space does nothing",
         url="#game=hn", ready="!!window.__app", init=_INIT % "{double: true, charge: true}", steps=_STEPS(_FUN),
         expect="S.r[0] >= 0.9 && S.r[0] <= 1.02 && S.r[1] > 10 && S.r[2][0] < 0.01 && S.r[2][1] === S.r[2][2] && S.r[2][3] > 3 && S.r[3] === 0 || (console.log(JSON.stringify(S.r)), false)"),
]
# The glider (G, in the air) goes 10 m/s ahead sinking 2 m/s (measured over 1 s of wall time after a charge's apex; CI's
# slow frames still integrate the same motion); a jump toward a 2.6–3.4 m wall with W held catches its edge (ledge grab:
# hanging with the feet 1.8 m under it) and Space climbs onto the roof.
_FUN2 = ("(async () => { const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
         " for (let t0 = Date.now(); !G.fun && Date.now() - t0 < 20000;) await T(200);"
         " k('keydown', 'k'); await T(1100); k('keyup', 'k'); for (let t0 = Date.now(); !(G.fun.b.air && G.fun.b.vz < 1) && Date.now() - t0 < 6000;) await T(30);"
         " k('keydown', 'g'); k('keyup', 'g'); await T(100); const a = [G.px, G.py, G.funZ, performance.now()]; await T(1000); const e = [G.px, G.py, G.funZ, performance.now()], s = (e[3] - a[3]) / 1000;"
         " const glide = [Math.round(Math.hypot(e[0] - a[0], e[1] - a[1]) / s * 10) / 10, Math.round((a[2] - e[2]) / s * 10) / 10, G.fun.b.glide];"
         " for (let t0 = Date.now(); G.fun.b.air && Date.now() - t0 < 15000;) await T(100);"
         " let t = null; for (let r = 3; r < 150 && !t; r += 1.5) for (let i = 0; i < 96 && !t; i++) { const x = G.px + Math.cos(i / 15.28) * r, y = G.py + Math.sin(i / 15.28) * r, w = W.block.wall(x, y, 1.2); if (w && w.d > 0.8 && w.h >= 2.6 && w.h <= 3.4 && !W.solid(x, y, 0.5)) t = [x, y, w]; }"
         " if (!t) return [glide, 'no wall'];"
         " G.px = t[0]; G.py = t[1]; G.fun.b = null; G.ph = G.yaw = Math.atan2(-t[2].nx, -t[2].ny); await T(800);"
         " k('keydown', 'w'); k('keydown', ' '); k('keyup', ' '); for (let t0 = Date.now(); !G.fun.b?.hang && Date.now() - t0 < 4000;) await T(30); k('keyup', 'w');"
         " const hang = [!!G.fun.b.hang, Math.round((t[2].h - G.funZ) * 100) / 100]; k('keydown', ' '); k('keyup', ' '); await T(600);"
         " return [glide, hang, [!!G.fun.b.hang, G.fun.b.air, G.funZ, t[2].h]]; })()")
CHECKS.append(dict(name="fun3d: the glider flies 10 m/s sinking 2 m/s; a jump at a low wall catches its edge and Space climbs onto the roof",
                   url="#game=hn", ready="!!window.__app",
                   init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); localStorage.setItem('vnciv-game-fun', JSON.stringify({on: true, toys: {charge: true, glider: true, ledge: true}}))",
                   steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                          ("save", "r", _FUN2), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="Math.abs(S.r[0][0] - 10) < 0.6 && Math.abs(S.r[0][1] - 2) < 0.3 && S.r[0][2] && S.r[1][0] && Math.abs(S.r[1][1] - 1.8) < 0.01 && !S.r[2][0] && !S.r[2][1] && S.r[2][2] >= S.r[2][3] || (console.log(JSON.stringify(S.r)), false)"))
