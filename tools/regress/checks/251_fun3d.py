"""tools/regress checks: fun mode (feature 3D play): jumps and rooftops in the role-play."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# Fun mode on (owner 2026-12-06: off by default, a master switch and one per toy, fun.js): Space jumps 1.0 m (sampled per
# frame: CI's slow frames may miss the apex itself, so ≥ 0.8), a 1 s charge on Q launches past 10 m, and the player
# set on a roof (a building 5–14 m tall near the start) stands there 2 s: not pushed out of the footprint by the mode, and
# the camera arm starts above the roof (it is not cut to its 1.2 m minimum by the building under the player). With the
# master switch off Space does nothing.
_FUN = ("(async () => { const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
        " const peak = async (ms) => { let z = 0; for (const t0 = performance.now(); performance.now() - t0 < ms; await new Promise((ok) => requestAnimationFrame(ok))) z = Math.max(z, G.funZ || 0); return Math.round(z * 100) / 100; };"
        " for (let t0 = Date.now(); !G.fun && Date.now() - t0 < 20000;) await T(200);"
        " k('keydown', ' '); k('keyup', ' '); const jump = await peak(1500);"
        " k('keydown', 'q'); await T(1100); k('keyup', 'q'); const charge = await peak(4000); await T(500);"
        " let roof = null; for (let r = 4; r < 120 && !roof; r += 2) for (let a = 0; a < 64 && !roof; a++) { const x = G.px + Math.cos(a / 10.19) * r, y = G.py + Math.sin(a / 10.19) * r, h = W.block.top(x, y, 0.4); if (h >= 5 && h <= 14 && W.block.top(x, y, 1.5) === h) roof = [x, y, h]; }"
        " if (!roof) return ['no roof'];"
        " G.px = roof[0]; G.py = roof[1]; Object.assign(G.fun.b = G.fun.m.body(roof[0], roof[1]), { z: roof[2] }); await T(2000);"
        " const stay = [Math.round(Math.hypot(G.px - roof[0], G.py - roof[1]) * 100) / 100, G.funZ, roof[2], Math.round(G.camD * 10) / 10];"
        " G.fun.b = null; G.fun.s.on = false; G.px = roof[0] + 0; await T(300); k('keydown', ' '); k('keyup', ' '); const off = await peak(800);"
        " return [jump, charge, stay, off]; })()")
CHECKS = [
    dict(name="fun3d: fun mode on: Space jumps 1 m, a held Q launches past 10 m, a roof holds the player and the camera; off, Space does nothing",
         url="#game=hn", ready="!!window.__app",
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); localStorage.setItem('vnciv-game-fun', JSON.stringify({on: true, toys: {double: true, charge: true}}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                ("save", "r", _FUN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r[0] >= 0.8 && S.r[0] <= 1.02 && S.r[1] > 10 && S.r[2][0] < 0.01 && S.r[2][1] === S.r[2][2] && S.r[2][3] > 3 && S.r[3] === 0 || (console.log(JSON.stringify(S.r)), false)"),
]
