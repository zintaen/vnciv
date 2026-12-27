"""tools/regress checks: the jump, the fall and standing on roofs in the role-play (features/jump.js, air.js)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# CI's software GL draws a frame or two a second and the role-play caps a frame at 0.1 s, so the game runs slower than the
# clock: the checks step the game's own time (the window blurred, no drawn frames; the mode's update at 30 Hz with the clock
# skipped along) and read its state (G.leap.peak, the highest feet since it was last reset), never wall time.
_H = ("const G = __game, W = G.world, k = (key) => { for (const t of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(t, { key, bubbles: true })); };"
      " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000; const tick = () => { __skip(1000 / 30); G.update(1 / 30, (ts += 1 / 30)); };"
      " const game = (s) => { for (let i = 0; i < Math.round(s * 30); i++) tick(); }, r2 = (x) => Math.round(x * 100) / 100;"
      " const stepTo = (f, s) => { for (let i = 0; i < s * 30 && !f(); i++) tick(); return f(); }; game(0.2);")
# (settings of the traversal mode that is gone, and keys bound to it: dropped without an error)
_INIT = (CLOCK + "; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn', pos: {city: 'hn', x: 151.2, y: 28.1, yaw: 3.927}}));"
         " localStorage.setItem('vnciv-game-fun', JSON.stringify({v: 2, on: true, toys: {glider: true, charge: true, swing: true}})); localStorage.setItem('vnciv-game-keys', JSON.stringify({glider: 'g', charge: 'k'}))")
_STEPS = lambda js: [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                     ("save", "r", js), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)]

# Beside a scene item (a landmark, a market: the prompt shows) Space jumps 1 m; a second press in the air does nothing; the
# prompt hides in the air (E does nothing there) and shows again on the ground.
_JUMP = ("(async () => { " + _H + " const P = () => !document.querySelector('.gm-prompt').hidden; let spot = null;"
         " for (const it of W.items) { for (let a = 0; a < 16 && !spot; a++) { const x = it.x + Math.cos(a / 2.55) * it.r * 0.3, y = it.y + Math.sin(a / 2.55) * it.r * 0.3; if (it.r >= 20 && !W.solid(x, y, 0.6) && W.block.top(x, y, 0.6) === 0) spot = [x, y]; } if (spot) break; }"
         " if (!spot) return ['no spot']; [G.px, G.py] = spot; stepTo(P, 10); const before = P();"
         " for (const key of ['g', 'k', 'c', 'x', 'r']) k(key); game(0.3); const still = G.air; if (document.querySelector('.gm-set:not([hidden])')) return ['a panel opened'];"
         " G.leap.peak = 0; k(' '); stepTo(() => G.air, 5); let air = [G.air, P()]; const t0 = G.leap.t; stepTo(() => { if (G.feetZ > 0.3) air = [G.air, P(), G.pose]; if (G.leap.b.vz < 0 && G.feetZ > 0.8) k(' '); return !G.air; }, 60);"
         " const s = G.leap.t - t0; stepTo(P, 10); return [before, still, air, r2(G.leap.peak), r2(s), P(), localStorage.getItem('vnciv-game-fun')]; })()")
# The player set on a roof (a building 5 to 14 m tall near the start) stands there 2 game seconds: not pushed out of the
# footprint, and the camera arm starts above the roof (it is not cut to its 1.2 m minimum by the building under the
# player). Walking on, the player falls off its edge down to the ground, never inside a building on the way.
_ROOF = ("(async () => { " + _H + " let roof = null; for (let r = 4; r < 120 && !roof; r += 2) for (let a = 0; a < 64 && !roof; a++) { const x = G.px + Math.cos(a / 10.19) * r, y = G.py + Math.sin(a / 10.19) * r, h = W.block.top(x, y, 0.4); if (h >= 5 && h <= 14 && W.block.top(x, y, 1.5) === h) roof = [x, y, h]; }"
         " if (!roof) return ['no roof']; const set = () => { [G.px, G.py] = roof; Object.assign(G.leap.b, { x: roof[0], y: roof[1], z: roof[2], vz: 0, vx: 0, vy: 0, air: false }); };"
         " set(); game(2); const stay = [r2(Math.hypot(G.px - roof[0], G.py - roof[1])), G.feetZ === roof[2], Math.round(G.camD * 10) / 10]; let down = false, inside = 0, fell = false;"
         " for (let j = 0; j < 8 && !down; j++) { set(); G.yaw = G.ph = j * Math.PI / 4; dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));"
         "  down = stepTo(() => { if (W.block.top(G.px, G.py, 0.35) > G.feetZ + 0.5) inside++; fell ||= G.pose === 'fall'; return !G.air && G.feetZ === 0; }, 25); dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true })); game(0.2); }"
         " return [stay, down, fell, inside]; })()")
CHECKS = [
    dict(name="jump3d: Space jumps 1 m, once a flight; no interaction prompt in the air, back on the ground; keys and settings of the mode that is gone do nothing",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_JUMP),
         expect="S.r[0] === true && S.r[1] === false && S.r[2][0] === true && S.r[2][1] === false && ['jump', 'fall'].includes(S.r[2][2]) && S.r[3] >= 0.9 && S.r[3] <= 1.02 && S.r[4] < 0.75 && S.r[5] === true && S.r[6] === null"
                " || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="jump3d: a roof holds the player and the camera; walking off its edge falls to the ground, never inside a building",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_ROOF),
         expect="S.r[0][0] < 0.01 && S.r[0][1] && S.r[0][2] > 3 && S.r[1] === true && S.r[2] === true && S.r[3] === 0 || (console.log(JSON.stringify(S.r)), false)"),
]
