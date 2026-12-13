"""tools/regress checks: fun mode as the reference has it (owner 2026-12-08): every toy on once the master switch is, and the toys' touch buttons."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# The checks wait on the game's own time (features/fun.js F.t) and highest feet (F.peak), never on wall time, except the
# charge, which the player holds by the clock (as 251_fun3d).
_H = ("const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); /* (wall clock: waits only on the fun module's lazy import, not on frames) */ return f(); };"
      " const Q = (s) => document.querySelector(s);")
_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
_STEPS = lambda js: [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                     ("save", "r", js), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)]

# A new player turns fun mode on in ⚙️ → "Chế độ vui" (the master switch only) and holds C: the charge jump launches past
# 10 m, as every toy is on under the master (before: each toy off too, so nothing happened). A browser that saved the old
# default (master on, every toy off) reads as every toy on.
_UI = ("(async () => { " + _H +
       " Q('.gm-gear').click(); Q('.gm-tab[data-tab=fun]').click(); for (let i = 0; i < 40 && !Q('.gm-tabbody [data-fun=on]'); i++) await T(100);"
       " Q('.gm-tabbody [data-fun=on]').click(); const ticked = [...document.querySelectorAll('.gm-tabbody [data-fun]')].filter((e) => e.checked).length; Q('.gm-gear').click();"
       " await until(() => G.fun, 20000); dispatchEvent(new Event('blur')); let tsH = performance.now() / 1000;"
       " const tick = () => { __skip(1000 / 30); G.update(1 / 30, (tsH += 1 / 30)); };"
       " const game = (s) => { for (let i = 0; i < Math.round(s * 30); i++) tick(); };"
       " const stepTo = (f, s) => { for (let i = 0; i < s * 30 && !f(); i++) tick(); return f(); };"
       " const flight = () => { stepTo(() => G.fun.b?.air, 5); stepTo(() => !G.fun.b.air, 60); return Math.round(G.fun.peak * 100) / 100; };"
       " game(0.3); G.fun.peak = 0; k('keydown', 'c'); game(1.1); k('keyup', 'c'); const charge = flight();"
       " dispatchEvent(new Event('focus')); return [ticked, charge]; })()")
CHECKS = [
    dict(name="fun: the master switch alone turns every toy on (7 ticked); a held C then launches past 10 m",
         url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _SAVE + " localStorage.removeItem('vnciv-game-fun')", steps=_STEPS(_UI),
         expect="S.r[0] === 7 && S.r[1] > 10 || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="fun: a browser that saved the old default (master on, each toy off) has every toy on",
         url="#game=hn", ready="!!window.__app",
         init=_SAVE + " localStorage.setItem('vnciv-game-fun', JSON.stringify({on: true, toys: {swing: false, wallrun: false, double: false, glider: false, ledge: false, charge: false}}))",
         steps=_STEPS("(async () => { " + _H + " await until(() => G.fun, 20000); return Object.values(G.fun.s.toys).filter(Boolean).length; })()"),
         expect="S.r === 6 || (console.log(JSON.stringify(S.r)), false)"),
]

