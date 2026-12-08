"""tools/regress checks: the fun toys on the reference's keys (owner 2026-12-08): the glider X, the charge jump C; the view's
right turn and the photo moved to G and K; a player's own bindings kept."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# The checks wait on the game's own time (features/fun.js F.t) and highest feet (F.peak), never on wall time, except the
# charge, which the player holds by the clock (as 251_fun3d).
_H = ("const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); return f(); };"
      " const game = async (s) => { const t1 = (G.fun.t || 0) + s; await until(() => G.fun.t >= t1, 120000); };"
      " const Q = (s) => document.querySelector(s);"
      # (the Controls tab's key caps: {action: shown key}, and whether any key shows twice)
      " const caps = async () => { Q('.gm-gear').click(); Q('.gm-tab[data-tab=controls]').click(); await T(100);"
      " const m = Object.fromEntries([...document.querySelectorAll('.gm-tabbody [data-rebind]')].map((b) => [b.dataset.rebind, b.textContent.trim()])); Q('.gm-gear').click();"
      " const v = Object.values(m).filter((x) => x !== '—'); return { m, twice: v.length !== new Set(v).size }; };"
      " const pick = (c) => ['glider', 'charge', 'orbitR', 'photo'].map((a) => c.m[a]).join() + (c.twice ? ' twice' : '');")
_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
_FUN = " localStorage.setItem('vnciv-game-fun', JSON.stringify({v: 2, on: true, toys: {swing: true, wallrun: true, double: true, glider: true, ledge: true, charge: true}}));"
_STEPS = lambda js: [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                     ("save", "r", js), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)]

# A new player: the Controls tab shows X, C, G, K; the welcome card names Z / G; X in a jump opens the glider and a held C
# launches past 10 m (before: G, K, X, C, and X turned the view).
_NEW = ("(async () => { " + _H +
        " const card = Q('.gm-card')?.textContent || ''; const c = pick(await caps());"
        " await until(() => G.fun, 20000); await game(0.3); k('keydown', ' '); k('keyup', ' '); await until(() => G.fun.b?.air && G.fun.b.vz < 1, 60000);"
        " k('keydown', 'x'); k('keyup', 'x'); await game(0.1); const glide = G.fun.b.glide; await until(() => !G.fun.b.air, 120000);"
        " G.fun.peak = 0; k('keydown', 'c'); await T(1100); k('keyup', 'c'); await until(() => G.fun.b?.air, 20000); await until(() => !G.fun.b.air, 120000);"
        " return [c, card.includes('Z / G'), glide, Math.round(G.fun.peak)]; })()")
CHECKS = [
    dict(name="fun keys: a new player has the glider on X, the charge jump on C, the view's right turn on G and the photo on K; X and C work in play",
         url="#game=hn", ready="!!window.__app", init=_SAVE + _FUN + " localStorage.removeItem('vnciv-game-keys')", steps=_STEPS(_NEW),
         expect="S.r[0] === 'X,C,G,K' && S.r[1] && S.r[2] === true && S.r[3] > 10 || (console.log(JSON.stringify(S.r)), false)"),
    # A player who rebound the jump only takes the new defaults.
    dict(name="fun keys: a player who rebound another key gets the new defaults",
         url="#game=hn", ready="!!window.__app", init=_SAVE + " localStorage.setItem('vnciv-game-keys', JSON.stringify({jump: 'u'}))",
         steps=_STEPS("(async () => { " + _H + " return pick(await caps()); })()"),
         expect="S.r === 'X,C,G,K' || (console.log(JSON.stringify(S.r)), false)"),
    # A player who put the photo on X (the right turn swapped onto C) keeps both; the glider and the charge jump keep G and K,
    # so no key is bound twice.
    dict(name="fun keys: a player who chose X and C keeps them; the toys keep their old keys, no key twice",
         url="#game=hn", ready="!!window.__app", init=_SAVE + " localStorage.setItem('vnciv-game-keys', JSON.stringify({photo: 'x', orbitR: 'c'}))",
         steps=_STEPS("(async () => { " + _H + " return pick(await caps()); })()"),
         expect="S.r === 'G,K,C,X' || (console.log(JSON.stringify(S.r)), false)"),
]
