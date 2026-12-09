"""tools/regress checks: fun mode (feature 3D play): jumps, rooftops and the traversal toys in the role-play."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# Fun mode (owner 2026-12-06: off by default, a master switch and one per toy, each on under it since 2026-12-08; fun.js, features/fun.js). CI's software GL
# draws a frame or two a second and the role-play caps a frame at 0.1 s, so the game runs slower than the clock: the
# checks step the game's own time (_H: the window blurred, no drawn frames; the mode's update at 30 Hz with the clock
# skipped along, CLOCK's __skip, so a held key's charge counts game time too) and read its state (features/fun.js F.peak,
# the highest feet since it was last reset), never wall time: a slow or loaded machine runs the same game.
_H = ("const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); /* (wall clock: waits only on the fun module's lazy import, not on frames) */ return f(); };"
      " await until(() => G.fun, 20000);"
      " dispatchEvent(new Event('blur')); let tsH = performance.now() / 1000; const tick = () => { __skip(1000 / 30); G.update(1 / 30, (tsH += 1 / 30)); };"
      " const game = async (s) => { for (let i = 0; i < Math.round(s * 30); i++) tick(); };"
      " const stepTo = (f, s) => { for (let i = 0; i < s * 30 && !f(); i++) tick(); return f(); };"
      " const flight = async () => { stepTo(() => G.fun.b?.air, 5); stepTo(() => !G.fun.b.air, 60); return Math.round(G.fun.peak * 100) / 100; };"
      " await game(0.2);")
_INIT = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); localStorage.setItem('vnciv-game-fun', JSON.stringify({on: true, toys: %s}))"
_STEPS = lambda js: [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                     ("save", "r", js), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)]

# Space jumps 1.0 m; a 1 s charge on C launches past 10 m; the player set on a roof (a building 5–14 m tall near the start)
# stands there 2 game seconds: not pushed out of the footprint by the mode, and the camera arm starts above the roof (it
# is not cut to its 1.2 m minimum by the building under the player). With the master switch off Space still jumps the plain
# 1 m (owner 2026-12-07: the jump is everyone's) and K, a toy's key, does nothing.
_FUN = ("(async () => { " + _H +
        " const home = [G.px, G.py]; G.fun.peak = 0; k('keydown', ' '); k('keyup', ' '); const jump = await flight();"
        " G.fun.peak = 0; k('keydown', 'c'); await game(1.1); k('keyup', 'c'); const charge = await flight();"
        " let roof = null; for (let r = 4; r < 120 && !roof; r += 2) for (let a = 0; a < 64 && !roof; a++) { const x = G.px + Math.cos(a / 10.19) * r, y = G.py + Math.sin(a / 10.19) * r, h = W.block.top(x, y, 0.4); if (h >= 5 && h <= 14 && W.block.top(x, y, 1.5) === h) roof = [x, y, h]; }"
        " if (!roof) return ['no roof'];"
        " G.px = roof[0]; G.py = roof[1]; Object.assign(G.fun.b = G.fun.m.body(roof[0], roof[1]), { z: roof[2] }); await game(2);"
        " const stay = [Math.round(Math.hypot(G.px - roof[0], G.py - roof[1]) * 100) / 100, G.funZ, roof[2], Math.round(G.camD * 10) / 10];"
        " G.fun.b = null; G.fun.s.on = false; [G.px, G.py] = home; await game(0.3); G.fun.peak = 0; k('keydown', ' '); k('keyup', ' '); const off = await flight();"
        " G.fun.peak = 0; k('keydown', 'c'); await game(1.1); k('keyup', 'c'); stepTo(() => G.fun.peak > 0, 0.2);"
        " return [jump, charge, stay, off, G.fun.peak]; })()")
CHECKS = [
    dict(name="fun3d: fun mode on: Space jumps 1 m, a held C launches past 10 m, a roof holds the player and the camera; off, Space still jumps 1 m and C does nothing",
         url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT % "{double: true, charge: true}", steps=_STEPS(_FUN),
         expect="S.r[0] >= 0.9 && S.r[0] <= 1.02 && S.r[1] > 10 && S.r[2][0] < 0.01 && S.r[2][1] === S.r[2][2] && S.r[2][3] > 3 && S.r[3] >= 0.9 && S.r[3] <= 1.02 && S.r[4] === 0 || (console.log(JSON.stringify(S.r)), false)"),
]
# The glider (X, in the air) eases to 12 m/s ahead sinking 2.2 m/s (the reference; over the 4th game second after opening
# at a charge's apex); a jump toward a 2.6–3.4 m wall (the scene's mapped buildings that tall: the one nearest the start)
# with W held catches its edge (ledge grab: hanging with the feet 1.9 m under it) and Space climbs onto the roof (0.55 s).
_FUN2 = ("(async () => { " + _H +
         # (game time stepped, as 210's camera views: the window blurred (no drawn frames), the mode's update at 30 Hz; a
         # software-drawn runner's 2 frames a second at a 0.1 s cap left the glide and the jump at the wall to its pacing)
         " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000;"
         " const step = (s) => { for (let i = 0; i < Math.round(s * 30); i++) G.update(1 / 30, (ts += 1 / 30)); };"
         " const stepUntil = (f, s) => { for (let i = 0; i < s * 30 && !f(); i++) G.update(1 / 30, (ts += 1 / 30)); return f(); };"
         " const p0 = [G.px, G.py]; k('keydown', 'c'); __skip(1100); k('keyup', 'c'); stepUntil(() => G.fun.b.air && G.fun.b.vz < 1, 10);"
         " k('keydown', 'x'); k('keyup', 'x'); step(3); const a = [G.px, G.py, G.funZ, G.fun.t]; step(1); const e = [G.px, G.py, G.funZ, G.fun.t], s = e[3] - a[3];"
         " const glide = [Math.round(Math.hypot(e[0] - a[0], e[1] - a[1]) / s * 10) / 10, Math.round((a[2] - e[2]) / s * 10) / 10, G.fun.b.glide];"
         " stepUntil(() => !G.fun.b.air, 30);"
         " let t = null, best = Infinity; for (const row of G.C.buildings || []) { if (row[0] < 26 || row[0] > 34) continue; for (let q = 2; q + 3 < row.length; q += 2) { const mx = (row[q] + row[q + 2]) / 2, my = (row[q + 1] + row[q + 3]) / 2, ex = row[q + 2] - row[q], ey = row[q + 3] - row[q + 1], L = Math.hypot(ex, ey); if (L < 3) continue; for (const sg of [1, -1]) { const x = mx + ey / L * sg, y = my - ex / L * sg, w = W.block.wall(x, y, 1.2), d = Math.hypot(x - p0[0], y - p0[1]); if (d < best && w && w.d > 0.8 && w.h >= 2.6 && w.h <= 3.4 && !W.solid(x, y, 0.5)) { best = d; t = [x, y, w]; } } } }"
         " if (!t) { dispatchEvent(new Event('focus')); return [glide, 'no wall']; }"
         " G.px = t[0]; G.py = t[1]; G.fun.b = null; G.ph = G.yaw = Math.atan2(-t[2].nx, -t[2].ny); step(0.3);"
         " G.fun.peak = 0; k('keydown', 'w'); k('keydown', ' '); k('keyup', ' '); stepUntil(() => G.fun.b?.hang || (G.fun.b && !G.fun.b.air && G.fun.peak > 0.5 && G.fun.b.z === 0), 5); k('keyup', 'w');"
         " const hang = [!!G.fun.b.hang, Math.round((t[2].h - G.funZ) * 100) / 100]; k('keydown', ' '); k('keyup', ' '); step(0.8);"
         " const r = [glide, hang, [!!G.fun.b.hang, G.fun.b.air, G.funZ, t[2].h]]; dispatchEvent(new Event('focus')); return r; })()")
CHECKS.append(dict(name="fun3d: the glider eases to 12 m/s sinking 2.2 m/s; a jump at a low wall catches its edge and Space climbs onto the roof",
                   url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT % "{charge: true, glider: true, ledge: true}", steps=_STEPS(_FUN2),
                   expect="Math.abs(S.r[0][0] - 12) < 0.4 && Math.abs(S.r[0][1] - 2.2) < 0.1 && S.r[0][2] && S.r[1][0] && Math.abs(S.r[1][1] - 1.9) < 0.01 && !S.r[2][0] && !S.r[2][1] && S.r[2][2] >= S.r[2][3] || (console.log(JSON.stringify(S.r)), false)"))
# Web swing (R held, facing a 14–50 m building ~20 m ahead, the view tilted up as far as it goes): the web hooks its face
# and the launch lifts the player (≥ 3 m within 1.5 game seconds); never inside a building on the way (each frame: the roof under the body is never above its feet + 0.5). Wall
# run (the run key, Shift, held in a jump beside a ≥ 6 m wall, facing along it): along the wall; Space kicks off it.
_FUN3 = ("(async () => { " + _H +
         " let s = null; for (let r = 0; r < 300 && !s; r += 3) for (let i = 0; i < 64 && !s; i++) { const x = G.px + Math.cos(i / 10.19) * r, y = G.py + Math.sin(i / 10.19) * r; if (W.solid(x, y, 0.8)) continue;"
         "  for (let j = 0; j < 32 && !s; j++) { const a = j / 5.09, ax = x + Math.sin(a) * 20, ay = y + Math.cos(a) * 20, h = W.block.top(ax, ay, 0.3); if (h >= 14 && h <= 50 && W.block.ray(x, y, 1.7, ax, ay, 1.7) > 0.5) s = [x, y, a]; } }"
         " if (!s) return ['no tower'];"
         " G.px = s[0]; G.py = s[1]; G.fun.b = null; G.ph = G.yaw = s[2]; G.pitch = 0.02; G.orbitT = -1e9; await game(0.3);"
         " G.fun.peak = 0; k('keydown', 'r'); const t1 = G.fun.t + 1.5; let inside = 0; while (G.fun.t < t1) { if (W.block.top(G.px, G.py, 0.35) > G.funZ + 0.5) inside++; tick(); }"
         " const swing = [G.fun.shots > 0, Math.round(G.fun.peak * 10) / 10, inside]; k('keyup', 'r'); stepTo(() => !G.fun.b.air, 60);"
         " let w = null; for (let r = 3; r < 200 && !w; r += 1.5) for (let i = 0; i < 96 && !w; i++) { const x = G.px + Math.cos(i / 15.28) * r, y = G.py + Math.sin(i / 15.28) * r, e = W.block.wall(x, y, 0.85);"
         "  if (e && e.d > 0.6 && e.h >= 6 && !W.solid(x, y, 0.45)) { const tx = -e.ny, ty = e.nx; let ok = true; for (let q = 1; q < 10 && ok; q++) ok = !W.solid(x + tx * q, y + ty * q, 0.45) && !!W.block.wall(x + tx * q, y + ty * q, 0.9); if (ok) w = [x, y, Math.atan2(tx, ty)]; } }"
         " if (!w) return [swing, 'no wall'];"
         " G.px = w[0]; G.py = w[1]; G.fun.b = null; G.ph = G.yaw = w[2]; await game(0.3);"
         " k('keydown', 'Shift'); k('keydown', ' '); k('keyup', ' '); stepTo(() => G.fun.b?.wall, 3);"
         " const run = !!G.fun.b.wall; k('keydown', ' '); k('keyup', ' '); await game(0.05); const kick = [!!G.fun.b.wall, G.fun.b.fly]; k('keyup', 'Shift');"
         " return [swing, run, kick]; })()")
CHECKS.append(dict(name="fun3d: the web hooks the building ahead and launches the player up, never into one; wall run along a wall, Space kicks off",
                   url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT % "{swing: true, wallrun: true}", steps=_STEPS(_FUN3),
                   expect="S.r[0][0] && S.r[0][1] >= 3 && S.r[0][2] === 0 && S.r[1] === true && S.r[2][0] === false && S.r[2][1] === true || (console.log(JSON.stringify(S.r)), false)"))

# The "Chế độ vui" settings tab (registry "tab", order 20; its keys are keys.js bindings, listed in Controls too): an
# old browser's fun keys (charge on U, before the key registry) move into keys.js once; the master switch shows the toys
# with their key caps (listed, dimmed, while it is off; its own card carries no key since the reference's, owner 2026-12-08); a cap rebinds (Y); after Controls and back the tab still toggles once per click.
_TAB = ("(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
        " const Q = (s) => document.querySelector(s), caps = () => [...document.querySelectorAll('.gm-tabbody [data-key]')].map((b) => b.textContent).join();"
        " const stored = JSON.parse(localStorage.getItem('vnciv-game-fun')); const moved = [!('keys' in stored), JSON.parse(localStorage.getItem('vnciv-game-keys') || '{}').charge];"
        " Q('.gm-gear').click(); Q('.gm-tab[data-tab=fun]').click(); for (let i = 0; i < 40 && !Q('.gm-tabbody [data-fun=on]'); i++) await T(100);"
        " const off = [Q('.gm-tabbody [data-fun=on]').checked, document.querySelectorAll('.gm-tabbody [data-fun]').length];"
        " Q('.gm-tabbody [data-fun=on]').click(); const on = [document.querySelectorAll('.gm-tabbody [data-fun]').length, caps()];"
        " Q('.gm-tabbody [data-key=charge]').click(); k('keydown', 'y'); k('keyup', 'y'); const rebound = caps();"
        " Q('.gm-tab[data-tab=controls]').click(); const listed = [...document.querySelectorAll('[data-rebind]')].filter((b) => ['jump', 'charge', 'glider', 'swing'].includes(b.dataset.rebind)).map((b) => b.textContent).join();"
        " Q('.gm-tab[data-tab=fun]').click(); for (let i = 0; i < 40 && !Q('.gm-tabbody [data-fun=glider]'); i++) await T(100);"
        " Q('.gm-tabbody [data-fun=glider]').click(); const glider = [JSON.parse(localStorage.getItem('vnciv-game-fun')).toys.glider, !!G.fun];"
        " Q('.gm-gear').click(); return { moved, off, on, rebound, listed, glider }; })()")
CHECKS.append(dict(name="fun3d: the \"Chế độ vui\" tab: old fun keys move into the key registry; the toys always listed under the master switch (the reference's), with their keys; a key rebinds; Controls lists them",
                   url="#game=hn", ready="!!window.__app",
                   init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); localStorage.removeItem('vnciv-game-keys'); localStorage.setItem('vnciv-game-fun', JSON.stringify({on: false, toys: {}, keys: {jump: ' ', charge: 'u', glider: 'g', swing: 'r'}}))",
                   steps=_STEPS(_TAB),
                   expect="S.r.moved.join() === 'true,u' && S.r.off.join() === 'false,7' && S.r.on[0] === 7 && S.r.on[1] === 'R,X,U' && S.r.rebound === 'R,X,Y'"
                          " && S.r.listed.split(',').length === 4 && S.r.listed.includes('Y') && S.r.glider.join() === 'false,true' || (console.log(JSON.stringify(S)), false)"))

# No interaction prompt off the ground (features/fun.js S.air: a jump, the glider, the swing, a wall run; mode.js
# checkNear): beside a scene item (a landmark, a market: the prompt shows), a charged jump hides the prompt in the air,
# the glider keeps it hidden while still within the item's reach, and it shows again on the ground there.
_PROMPT = ("(async () => { " + _H +
           " const P = () => !document.querySelector('.gm-prompt').hidden; let spot = null;"
           " for (const it of W.items) { for (let a = 0; a < 16 && !spot; a++) { const x = it.x + Math.cos(a / 2.55) * it.r * 0.3, y = it.y + Math.sin(a / 2.55) * it.r * 0.3; if (it.r >= 20 && !W.solid(x, y, 0.6) && W.block.top(x, y, 0.6) === 0) spot = [x, y, it]; } if (spot) break; }"
           " if (!spot) return ['no spot'];"
           " const home = async () => { G.px = spot[0]; G.py = spot[1]; G.fun.b = null; await game(0.6); stepTo(P, 10); return P(); };"
           " const before = await home();"
           " k('keydown', 'c'); await game(1.1); k('keyup', 'c'); stepTo(() => G.fun.b?.air && G.funZ > 1, 3); await game(0.4); const jump = [G.air, P()];"
           " k('keydown', 'x'); k('keyup', 'x'); stepTo(() => G.fun.b.glide, 1); await game(0.4);"
           " const glide = [G.fun.b.glide, P(), Math.hypot(G.px - spot[2].x, G.py - spot[2].y) < spot[2].r];"
           " stepTo(() => !G.fun.b.air, 60); const after = await home();"
           " return [before, jump, glide, after]; })()")
CHECKS.append(dict(name="fun3d: no interaction prompt in the air (a jump, the glider); it shows again on the ground",
                   url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT % "{charge: true, glider: true}", steps=_STEPS(_PROMPT),
                   expect="S.r[0] === true && S.r[1].join() === 'true,false' && S.r[2].join() === 'true,false,true' && S.r[3] === true || (console.log(JSON.stringify(S.r)), false)"))

# The plain jump without fun mode (owner 2026-12-07): a player who never opened the "Chế độ vui" tab jumps 1 m on Space (a
# touch screen: the ⤒ button), fun.js fetched at the first press; beside a scene item the interaction prompt hides in
# the air (E does nothing there, as on main) and shows again on the ground. The height is the game's own peak (F.peak,
# every step): a poll of the feet on the clock misses the apex frame on CI's slow software GL
_PLAIN = lambda press: ("(async () => { const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms));"
          " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); /* (wall clock: waits only on the fun module's lazy import, not on frames) */ return f(); };"
          " const P = () => !document.querySelector('.gm-prompt').hidden; let spot = null;"
          " for (const it of W.items) { for (let a = 0; a < 16 && !spot; a++) { const x = it.x + Math.cos(a / 2.55) * it.r * 0.3, y = it.y + Math.sin(a / 2.55) * it.r * 0.3; if (it.r >= 20 && !W.solid(x, y, 0.6) && W.block.top(x, y, 0.6) === 0) spot = [x, y, it]; } if (spot) break; }"
          " dispatchEvent(new Event('blur')); let tsH = performance.now() / 1000; const tick = () => { __skip(1000 / 30); G.update(1 / 30, (tsH += 1 / 30)); };"
          " const stepTo = (f, s) => { for (let i = 0; i < s * 30 && !f(); i++) tick(); return f(); };"
          " if (!spot) return ['no spot']; G.px = spot[0]; G.py = spot[1]; stepTo(P, 10);"
          " const before = [P(), !!G.fun, !!document.querySelector('.gm-jumpbtn')]; " + press + ";"
          " await until(() => G.fun, 20000); stepTo(() => G.fun.b?.air, 5); let air = [G.air, P()]; stepTo(() => { if (G.funZ > 0.3) air = [G.air, P()]; return !G.fun.b.air; }, 60);"
          " stepTo(P, 10); return [before, air, Math.round(G.fun.peak * 100) / 100, P(), G.fun.s.on]; })()")
for phone in (False,):  # (the 3D is desktop-only, owner 2026-12-08: no touch ⤒ button)
    CHECKS.append(dict(name=f"fun3d: without fun mode {'the ⤒ button' if phone else 'Space'} jumps 1 m{' (a phone)' if phone else ''}; no interaction prompt in the air, back on the ground",
                       url="#game=hn", ready="!!window.__app", **({"phone": True} if phone else {}),
                       init=CLOCK + "; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); localStorage.removeItem('vnciv-game-fun')",
                       steps=_STEPS(_PLAIN("document.querySelector('.gm-jumpbtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))" if phone
                                           else "dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }))")),
                       expect=f"S.r[0].join() === 'true,false,{'true' if phone else 'false'}' && S.r[1].join() === 'true,false' && S.r[2] >= 0.9 && S.r[2] <= 1.02 && S.r[3] === true && S.r[4] === false"
                              " || (console.log(JSON.stringify(S.r)), false)"))
