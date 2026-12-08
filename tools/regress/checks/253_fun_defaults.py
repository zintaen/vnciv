"""tools/regress checks: fun mode as the reference has it (owner 2026-12-08): every toy on once the master switch is, and the toys' touch buttons."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# The checks wait on the game's own time (features/fun.js F.t) and highest feet (F.peak), never on wall time, except the
# charge, which the player holds by the clock (as 251_fun3d).
_H = ("const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); return f(); };"
      " const game = async (s) => { const t1 = (G.fun.t || 0) + s; await until(() => G.fun.t >= t1, 120000); };"
      " const flight = async () => { await until(() => G.fun.b?.air, 20000); await until(() => !G.fun.b.air, 120000); return Math.round(G.fun.peak * 100) / 100; };"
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
       " await until(() => G.fun, 20000); await game(0.3); G.fun.peak = 0; k('keydown', 'c'); await T(1100); k('keyup', 'c'); const charge = await flight();"
       " return [ticked, charge]; })()")
CHECKS = [
    dict(name="fun: the master switch alone turns every toy on (7 ticked); a held C then launches past 10 m",
         url="#game=hn", ready="!!window.__app", init=_SAVE + " localStorage.removeItem('vnciv-game-fun')", steps=_STEPS(_UI),
         expect="S.r[0] === 7 && S.r[1] > 10 || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="fun: a browser that saved the old default (master on, each toy off) has every toy on",
         url="#game=hn", ready="!!window.__app",
         init=_SAVE + " localStorage.setItem('vnciv-game-fun', JSON.stringify({on: true, toys: {swing: false, wallrun: false, double: false, glider: false, ledge: false, charge: false}}))",
         steps=_STEPS("(async () => { " + _H + " await until(() => G.fun, 20000); return Object.values(G.fun.s.toys).filter(Boolean).length; })()"),
         expect="S.r === 6 || (console.log(JSON.stringify(S.r)), false)"),
]

# A phone in fun mode: round buttons for the web swing and the glider beside the jump (the reference's touch screen), on
# screen and clear of the jump; ⤒ then the glider's button in the air opens the glider; the web swing's button is held while
# pressed and let go on lifting; with the master off both buttons hide.
_PHONE = ("(async () => { " + _H +
          " await until(() => G.fun, 20000); await game(0.3); const B = (a) => Q('.gm-fun-' + a), box = (e) => e.getBoundingClientRect();"
          " const vis = ['swing', 'glider'].map((a) => !!B(a) && !B(a).hidden && box(B(a)).width >= 44 && box(B(a)).right <= innerWidth && box(B(a)).bottom <= innerHeight);"
          " const j = box(Q('.gm-jumpbtn')), clear = ['swing', 'glider'].every((a) => { const r = box(B(a)); return r.right <= j.left || r.top >= j.bottom; });"
          " const P = (e, t) => e.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1 }));"
          " P(Q('.gm-jumpbtn'), 'pointerdown'); await until(() => G.fun.b?.air && G.fun.b.vz < 1, 60000); P(B('glider'), 'pointerdown'); P(B('glider'), 'pointerup'); await game(0.1);"
          " const glide = G.fun.b.glide; await until(() => !G.fun.b.air, 120000);"
          " P(B('swing'), 'pointerdown'); const held = G.fun.held.has('swing'); P(B('swing'), 'pointerup'); const lifted = !G.fun.held.has('swing');"
          " G.fun.s.on = false; await game(0.2); const off = ['swing', 'glider'].map((a) => B(a).hidden);"
          " return [vis, clear, glide, held, lifted, off]; })()")
CHECKS.append(dict(name="fun: a phone shows the web swing and glider buttons in fun mode; the glider's opens the glider in a jump; off, they hide",
                   url="#game=hn", ready="!!window.__app", phone=True, init=_SAVE + " localStorage.setItem('vnciv-game-fun', JSON.stringify({v: 2, on: true, toys: {swing: true, wallrun: true, double: true, glider: true, ledge: true, charge: true}}))",
                   steps=_STEPS(_PHONE),
                   expect="S.r[0].join() === 'true,true' && S.r[1] && S.r[2] === true && S.r[3] && S.r[4] && S.r[5].join() === 'true,true' || (console.log(JSON.stringify(S.r)), false)"))
