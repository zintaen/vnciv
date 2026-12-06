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

# Space jumps 1.0 m; a 1 s charge on Q launches past 10 m; the player set on a roof (a building 5–14 m tall near the start)
# stands there 2 game seconds: not pushed out of the footprint by the mode, and the camera arm starts above the roof (it
# is not cut to its 1.2 m minimum by the building under the player). With the master switch off Space does nothing.
_FUN = ("(async () => { " + _H +
        " G.fun.peak = 0; k('keydown', ' '); k('keyup', ' '); const jump = await flight();"
        " G.fun.peak = 0; k('keydown', 'q'); await T(1100); k('keyup', 'q'); const charge = await flight();"
        " let roof = null; for (let r = 4; r < 120 && !roof; r += 2) for (let a = 0; a < 64 && !roof; a++) { const x = G.px + Math.cos(a / 10.19) * r, y = G.py + Math.sin(a / 10.19) * r, h = W.block.top(x, y, 0.4); if (h >= 5 && h <= 14 && W.block.top(x, y, 1.5) === h) roof = [x, y, h]; }"
        " if (!roof) return ['no roof'];"
        " G.px = roof[0]; G.py = roof[1]; Object.assign(G.fun.b = G.fun.m.body(roof[0], roof[1]), { z: roof[2] }); await game(2);"
        " const stay = [Math.round(Math.hypot(G.px - roof[0], G.py - roof[1]) * 100) / 100, G.funZ, roof[2], Math.round(G.camD * 10) / 10];"
        " G.fun.b = null; G.fun.s.on = false; G.px = roof[0] + 0; const f0 = G.frames; await until(() => G.frames > f0 + 2, 60000); k('keydown', ' '); k('keyup', ' ');"
        " const f1 = G.frames; let off = 0; await until(() => (off = Math.max(off, G.funZ)) > 0 || G.frames > f1 + 6, 60000);"
        " return [jump, charge, stay, off]; })()")
CHECKS = [
    dict(name="fun3d: fun mode on: Space jumps 1 m, a held Q launches past 10 m, a roof holds the player and the camera; off, Space does nothing",
         url="#game=hn", ready="!!window.__app", init=_INIT % "{double: true, charge: true}", steps=_STEPS(_FUN),
         expect="S.r[0] >= 0.9 && S.r[0] <= 1.02 && S.r[1] > 10 && S.r[2][0] < 0.01 && S.r[2][1] === S.r[2][2] && S.r[2][3] > 3 && S.r[3] === 0 || (console.log(JSON.stringify(S.r)), false)"),
]
