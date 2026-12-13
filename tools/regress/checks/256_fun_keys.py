"""tools/regress checks: the fun toys on the reference's keys (owner 2026-12-08): the glider X, the charge jump C; a player's
own bindings kept; the keys of the actions cut with the extras (the view's turn, the photo) freed."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# The checks wait on the game's own time (features/fun.js F.t) and highest feet (F.peak), never on wall time, except the
# charge, which the player holds by the clock (as 251_fun3d).
_H = ("const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); /* (wall clock: waits only on the fun module's lazy import, not on frames) */ return f(); };"
      " const Q = (s) => document.querySelector(s);"
      # (the Controls tab's key caps: {action: shown key}, and whether any key shows twice)
      " const caps = async () => { Q('.gm-gear').click(); Q('.gm-tab[data-tab=controls]').click(); await T(100);"
      " const m = Object.fromEntries([...document.querySelectorAll('.gm-tabbody [data-rebind]')].map((b) => [b.dataset.rebind, b.textContent.trim()])); Q('.gm-gear').click();"
      " const v = Object.values(m).filter((x) => x !== '—'); return { m, twice: v.length !== new Set(v).size }; };"
      " const pick = (c) => ['glider', 'charge'].map((a) => c.m[a]).join() + (c.twice ? ' twice' : '');")
_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
_FUN = " localStorage.setItem('vnciv-game-fun', JSON.stringify({v: 2, on: true, toys: {swing: true, wallrun: true, double: true, glider: true, ledge: true, charge: true}}));"
_STEPS = lambda js: [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                     ("save", "r", js), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)]

# A new player: the Controls tab shows X and C; X in a jump opens the glider and a held C launches past 10 m (before: G,
# K, and X turned the view).
_NEW = ("(async () => { " + _H +
        " const c = pick(await caps());"
        " await until(() => G.fun, 20000); dispatchEvent(new Event('blur')); let tsH = performance.now() / 1000;"
        " const tick = () => { __skip(1000 / 30); G.update(1 / 30, (tsH += 1 / 30)); };"
        " const game = (s) => { for (let i = 0; i < Math.round(s * 30); i++) tick(); };"
        " const stepTo = (f, s) => { for (let i = 0; i < s * 30 && !f(); i++) tick(); return f(); };"
        " game(0.3); k('keydown', ' '); k('keyup', ' '); stepTo(() => G.fun.b?.air && G.fun.b.vz < 1, 10);"
        " k('keydown', 'x'); k('keyup', 'x'); game(0.1); const glide = G.fun.b.glide; stepTo(() => !G.fun.b.air, 60);"
        " G.fun.peak = 0; k('keydown', 'c'); game(1.1); k('keyup', 'c'); stepTo(() => G.fun.b?.air, 5); stepTo(() => !G.fun.b.air, 60);"
        " dispatchEvent(new Event('focus')); return [c, true, glide, Math.round(G.fun.peak)]; })()")
CHECKS = [
    dict(name="fun keys: a new player has the glider on X, the charge jump on C, X and C work in play",
         url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _SAVE + _FUN + " localStorage.removeItem('vnciv-game-keys')", steps=_STEPS(_NEW),
         expect="S.r[0] === 'X,C' && S.r[1] && S.r[2] === true && S.r[3] > 10 || (console.log(JSON.stringify(S.r)), false)"),
    # A player who rebound the jump only takes the new defaults.
    dict(name="fun keys: a player who rebound another key gets the new defaults",
         url="#game=hn", ready="!!window.__app", init=_SAVE + " localStorage.setItem('vnciv-game-keys', JSON.stringify({jump: 'u'}))",
         steps=_STEPS("(async () => { " + _H + " return pick(await caps()); })()"),
         expect="S.r === 'X,C' || (console.log(JSON.stringify(S.r)), false)"),
    # A player who put Next view on X and First person on C keeps both; the glider and the charge jump keep G and K, so no
    # key is bound twice.
    dict(name="fun keys: a player who chose X and C keeps them; the toys keep their old keys, no key twice",
         url="#game=hn", ready="!!window.__app", init=_SAVE + " localStorage.setItem('vnciv-game-keys', JSON.stringify({view: 'x', first: 'c'}))",
         steps=_STEPS("(async () => { " + _H + " const c = await caps(); return pick(c) + ',' + c.m.view + ',' + c.m.first; })()"),
         expect="S.r === 'G,K,X,C' || (console.log(JSON.stringify(S.r)), false)"),
    # The photo and the view's right turn are gone (owner 2026-12-08): a player who had them on X and C has the toys there.
    dict(name="fun keys: the keys of the cut actions (the photo, the view's turn) go to the toys",
         url="#game=hn", ready="!!window.__app", init=_SAVE + " localStorage.setItem('vnciv-game-keys', JSON.stringify({photo: 'x', orbitR: 'c'}))",
         steps=_STEPS("(async () => { " + _H + " return pick(await caps()); })()"),
         expect="S.r === 'X,C' || (console.log(JSON.stringify(S.r)), false)"),
]
