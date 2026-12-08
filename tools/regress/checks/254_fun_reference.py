"""tools/regress checks: fun mode's toys behave as the reference's (owner 2026-12-08; its numbers measured on its own player state)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# The checks step the game's own time (_H, as 251_fun3d: the window blurred, the mode's update at 30 Hz with the clock
# skipped along, so a held charge counts game time) and read its highest feet (F.peak), never wall time.
_H = ("const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); return f(); };"
      " await until(() => G.fun, 20000);"
      " dispatchEvent(new Event('blur')); let tsH = performance.now() / 1000; const tick = () => { __skip(1000 / 30); G.update(1 / 30, (tsH += 1 / 30)); };"
      " const game = async (s) => { for (let i = 0; i < Math.round(s * 30); i++) tick(); };"
      " const stepTo = (f, s) => { for (let i = 0; i < s * 30 && !f(); i++) tick(); return f(); };"
      " const flight = async () => { stepTo(() => G.fun.b?.air, 5); stepTo(() => !G.fun.b.air, 60); return Math.round(G.fun.peak * 100) / 100; };"
      " await game(0.2);")
_INIT = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
         " localStorage.setItem('vnciv-game-fun', JSON.stringify({v: 2, on: true, toys: {swing: true, wallrun: true, double: true, glider: true, ledge: true, charge: true}}))")
_STEPS = lambda js: [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                     ("save", "r", js), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)]

# A double jump pressed near the first one's apex: 2.4 m (the reference: +1.44 m; before: 2.2). A charge held past
# full (1.1 s): 17.3 m (the reference 17.4; before: 12). The web on open ground, the view at rest (the reticle on screen):
# a shot hooks the ground ~57 m ahead, then a launch at 40 m/s across the ground lands by the hook (a line with no post
# or trunk on it: the ground's things are solid to 8 m, world.js solidAt) (before: nothing
# without a building 35–65° up ahead).
_REF = ("(async () => { " + _H +
        " const pitch = G.pitch; G.fun.peak = 0; k('keydown', ' '); k('keyup', ' '); stepTo(() => G.fun.b?.air && G.fun.b.vz < 1, 2); k('keydown', ' '); k('keyup', ' ');"
        " const dbl = await flight(); await game(0.3);"
        " G.fun.peak = 0; k('keydown', 'c'); await game(1.3); k('keyup', 'c'); const charge = await flight(); await game(0.3);"
        " let s = null; for (let r = 0; r < 300 && !s; r += 3) for (let i = 0; i < 64 && !s; i++) { const x = G.px + Math.cos(i / 10.19) * r, y = G.py + Math.sin(i / 10.19) * r; if (W.solid(x, y, 0.8)) continue;"
        "  for (let j = 0; j < 16 && !s; j++) { const a = j / 2.55, f = W.block.ray(x, y, 1.7, x + Math.sin(a) * 64, y + Math.cos(a) * 64, 0);"
      "   if (f >= 1 && Array.from({ length: 130 }, (_, d) => d / 2).every((d) => !W.solidAt(x + Math.sin(a) * d, y + Math.cos(a) * d, 0.5, 1))) s = [x, y, a]; } }"
        " if (!s) return ['no open ground'];"
        " G.px = s[0]; G.py = s[1]; G.fun.b = null; G.ph = G.yaw = s[2]; G.pitch = pitch; await game(0.5);"
        " const ring = document.querySelector('.gm-aim:not([hidden]) .gm-aimring')?.getBoundingClientRect(), aim = !!ring && ring.width > 0 && ring.top > 0 && ring.bottom < innerHeight;"
        " const n0 = G.fun.shots || 0; k('keydown', 'r'); stepTo(() => G.fun.shots > n0 && G.fun.b.launch, 2); k('keyup', 'r');"
        " const v = Math.round(Math.hypot(G.fun.b.vx, G.fun.b.vy) * 10) / 10, hook = G.fun.hook, far = Math.round(Math.hypot(hook.x - s[0], hook.y - s[1]));"
        " stepTo(() => !G.fun.b.air, 60); const miss = Math.round(Math.hypot(G.fun.b.x - hook.x, G.fun.b.y - hook.y) * 10) / 10;"
        " return [dbl, charge, aim, v, far, miss]; })()")
CHECKS = [
    dict(name="fun: as the reference: a double jump 2.4 m, a full charge 17.3 m, the web on open ground hooks ~57 m ahead and launches 40 m/s to it",
         url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT, steps=_STEPS(_REF),
         expect="S.r[0] >= 2.3 && S.r[0] <= 2.5 && Math.abs(S.r[1] - 17.3) < 0.3 && S.r[2] && Math.abs(S.r[3] - 40) < 0.5 && S.r[4] >= 50 && S.r[4] <= 60 && S.r[5] < 2.5"
                " || (console.log(JSON.stringify(S.r)), false)"),
]

# The frame cap follows the toys (acceptance 2026-12-08): the auto cap ran the toys at 30 fps (the reference: 60) unless a
# walk key was held, as a toy's key was no input and a flight no motion. Game time stepped (the window blurred, the
# mode's update at 60 Hz) and the clock skipped past the 3 s idle (CLOCK's __skip): in a full charge's flight with no key
# held for 4 s the cap is 60; back on the ground and idle 4 s, still 60 while fun mode is on (acceptance 2026-12-08: the
# reference draws 60 at rest too; ours fell to 30 for 1–3 s after each landing); a toy's key (X, on the ground): 60.
_CAP = ("(async () => { " + _H +
        " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000; const fps = () => Math.round(G.frameMs * 10) / 10;"
        " const stepUntil = (f, s) => { for (let i = 0; i < s * 60 && !f(); i++) { __skip(1000 / 60); G.update(1 / 60, (ts += 1 / 60)); } return f(); };"
        " k('keydown', 'c'); __skip(1300); k('keyup', 'c'); stepUntil(() => G.fun.b?.air && G.fun.b.vz < 5, 10); __skip(4000);"
        " const air = [G.air, fps()]; stepUntil(() => !G.fun.b.air, 30); __skip(4000); const idle = [G.air, fps()];"
        " k('keydown', 'x'); k('keyup', 'x'); const key = fps(); dispatchEvent(new Event('focus')); return [air, idle, key]; })()")
CHECKS.append(dict(name="fun: the auto frame cap is 60 fps while fun mode is on: in a toy's flight, idle on the ground, after a toy's key",
                   url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT, steps=_STEPS(_CAP),
                   expect="S.r[0].join() === 'true,16.7' && S.r[1].join() === 'false,16.7' && S.r[2] === 16.7 || (console.log(JSON.stringify(S.r)), false)"))
# The web held re-fires each second from one shot to the next (the reference's cooldown 1.0 s, counted from the shot;
# acceptance 2026-12-08: it was 1.17, the cooldown counted after the line's 0.17 s flight). Game time stepped (window
# blurred, the mode's update at 60 Hz): R held 3.5 s on open ground; the game times of the shots.
_REFIRE = ("(async () => { " + _H +
           " let s = null; for (let r = 0; r < 300 && !s; r += 3) for (let i = 0; i < 64 && !s; i++) { const x = G.px + Math.cos(i / 10.19) * r, y = G.py + Math.sin(i / 10.19) * r; if (W.solid(x, y, 0.8)) continue;"
           "  for (let j = 0; j < 16 && !s; j++) { const a = j / 2.55; if (W.block.ray(x, y, 1.7, x + Math.sin(a) * 64, y + Math.cos(a) * 64, 0) >= 1) s = [x, y, a]; } }"
           " if (!s) return ['no open ground'];"
           " const pitch = G.pitch; G.px = s[0]; G.py = s[1]; G.fun.b = null; G.ph = G.yaw = s[2]; G.pitch = pitch; await game(0.3);"
           " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000; const at = [];"
           " k('keydown', 'r'); for (let i = 0, n = G.fun.shots || 0; i < 210; i++) { G.update(1 / 60, (ts += 1 / 60)); if ((G.fun.shots || 0) > n) { n = G.fun.shots; at.push(G.fun.t); } }"
           " k('keyup', 'r'); dispatchEvent(new Event('focus'));"
           " return at.slice(1).map((t, i) => Math.round((t - at[i]) * 100) / 100); })()")
CHECKS.append(dict(name="fun: the web held re-fires every 1.0 s from shot to shot, as the reference",
                   url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT, steps=_STEPS(_REFIRE),
                   expect="S.r.length >= 2 && S.r.every((d) => Math.abs(d - 1) <= 0.02) || (console.log(JSON.stringify(S.r)), false)"))
# The web hooks no open water (acceptance 2026-12-08: aimed over Hồ Gươm it hooked the lake, the launch landed in it and
# the mode moved the player 64 m to the shore half a second later; swimming is its own work). On the shore facing the
# lake (open water 20–55 m ahead, nothing in between), R held: the hook is on dry ground, and the player stays where the
# launch lands (or no shot at all). Game time stepped (window blurred, the mode's update at 60 Hz).
_WATER = ("(async () => { " + _H +
          " const B = W.block; let s = null; for (let r = 0; r < 400 && !s; r += 3) for (let i = 0; i < 64 && !s; i++) { const x = G.px + Math.cos(i / 10.19) * r, y = G.py + Math.sin(i / 10.19) * r; if (W.solid(x, y, 0.8)) continue;"
          "  for (let j = 0; j < 32 && !s; j++) { const a = j / 5.09, ax = x + Math.sin(a) * 40, ay = y + Math.cos(a) * 40; if (B.water(ax, ay) && B.water(x + Math.sin(a) * 25, y + Math.cos(a) * 25) && B.ray(x, y, 1.7, ax, ay, 0) >= 1) s = [x, y, a]; } }"
          " if (!s) return ['no shore'];"
          " const pitch = G.pitch; G.px = s[0]; G.py = s[1]; G.fun.b = null; G.ph = G.yaw = s[2]; G.pitch = pitch; G.orbitT = -1e9; await game(0.3);"
          " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000; const step = (n) => { for (let i = 0; i < n; i++) G.update(1 / 60, (ts += 1 / 60)); };"
          " const n0 = G.fun.shots || 0; k('keydown', 'r'); step(20); k('keyup', 'r'); const shot = (G.fun.shots || 0) > n0, hook = G.fun.hook;"
          " for (let i = 0; i < 600 && (G.fun.b.air || G.fun.b.zip); i++) step(1); const land = [G.px, G.py]; step(60);"
          " dispatchEvent(new Event('focus'));"
          " return [shot, shot ? B.water(hook.x, hook.y) : false, Math.round(Math.hypot(G.px - land[0], G.py - land[1]) * 10) / 10]; })()")
CHECKS.append(dict(name="fun: the web hooks no open water: on the shore aiming over the lake, the hook is on dry ground and the player stays where they land",
                   url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT, steps=_STEPS(_WATER),
                   expect="S.r[1] === false && S.r[2] < 1 || (console.log(JSON.stringify(S.r)), false)"))
# The camera follows as the reference's (acceptance 2026-12-08, its own camera read each frame): it trails ~0.075 s, so
# the web's 40 m/s launch on open ground puts it at most ~8 m from the player (the reference 8.3; it trailed 19 m at
# CAM_LAG 0.35) and a glide at 12 m/s ~6 m (the reference 6.2; was 9.7). Game time stepped (window blurred, the mode's
# update at 60 Hz), the camera read each frame.
_CAMERA = ("(async () => { " + _H +
           " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000; const cam = W.camera.position, P = G.me.position; let far = 0;"
           " const step = (s) => { for (let i = 0; i < Math.round(s * 60); i++) { __skip(1000 / 60); G.update(1 / 60, (ts += 1 / 60)); far = Math.max(far, cam.distanceTo(P)); } };"
           " let s = null; for (let r = 0; r < 300 && !s; r += 3) for (let i = 0; i < 64 && !s; i++) { const x = G.px + Math.cos(i / 10.19) * r, y = G.py + Math.sin(i / 10.19) * r; if (W.solid(x, y, 0.8)) continue;"
           "  for (let j = 0; j < 16 && !s; j++) { const a = j / 2.55; if (W.block.ray(x, y, 1.7, x + Math.sin(a) * 64, y + Math.cos(a) * 64, 0) >= 1) s = [x, y, a]; } }"
           " if (!s) return ['no open ground'];"
           " const pitch = G.pitch, home = () => { G.px = s[0]; G.py = s[1]; G.fun.b = null; G.ph = G.yaw = s[2]; G.pitch = pitch; G.orbitT = -1e9; step(0.5); far = 0; }, out = {};"
           " home(); k('keydown', 'r'); step(0.5); k('keyup', 'r'); step(1.5); out.web = Math.round(far * 10) / 10;"
           " home(); k('keydown', 'c'); __skip(2000); k('keyup', 'c'); for (let i = 0; i < 300 && !(G.fun.b.air && G.fun.b.vz < 1); i++) step(1 / 60); k('keydown', 'x'); k('keyup', 'x'); k('keydown', 'w'); step(2); far = 0; step(2); k('keyup', 'w');"
           " out.glide = Math.round(far * 10) / 10; dispatchEvent(new Event('focus')); return out; })()")
CHECKS.append(dict(name="fun: the camera trails as the reference's: ≤ 9 m from the player on the web, ≤ 7 m gliding",
                   url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT, steps=_STEPS(_CAMERA),
                   expect="S.r.web <= 9 && S.r.glide <= 7 || (console.log(JSON.stringify(S.r)), false)"))
# A phone draws 60 fps while fun mode is on (owner 2026-12-08: the toys as smooth as the reference's 60), its 30 otherwise:
# on with the saved switch; the master switch off in the "Chế độ vui" tab: 30; on again: 60.
_PHONE60 = ("(async () => { " + _H +
            " const fps = () => Math.round(G.frameMs * 10) / 10, Q = (s) => document.querySelector(s), on = fps();"
            " Q('.gm-gear').click(); Q('.gm-tab[data-tab=fun]').click(); for (let i = 0; i < 40 && !Q('.gm-tabbody [data-fun=on]'); i++) await T(100);"
            " Q('.gm-tabbody [data-fun=on]').click(); const off = fps(); Q('.gm-tabbody [data-fun=on]').click(); const again = fps(); Q('.gm-gear').click();"
            " return [on, off, again]; })()")
CHECKS.append(dict(name="fun: a phone draws 60 fps while fun mode is on, 30 when it is off",
                   url="#game=hn", vp=(390, 844), phone=True, ready="!!window.__app", init=CLOCK + "; " + _INIT, steps=_STEPS(_PHONE60),
                   expect="S.r.join() === '16.7,33.3,16.7' || (console.log(JSON.stringify(S.r)), false)"))
# The joystick: the reference's floating, invisible one (owner 2026-12-08; before, a glass disc, and before that a dark
# box with a gold border). Phone only (the stick's).
_GLASS = ("(async () => { " + _H +
          " const look = (s) => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return [c.backgroundColor, /blur/.test(c.backdropFilter || c.webkitBackdropFilter || '')].join(); };"
          " return { glass: look('.gm-gear'), stick: look('.gm-stick'), card: !!document.querySelector('.gm-card') }; })()")
CHECKS.append(dict(name="fun: the joystick floats unseen (no disc); no welcome card (phone)",
                   url="#game=hn", vp=(390, 844), phone=True, ready="!!window.__app", init=CLOCK + "; " + _INIT, steps=_STEPS(_GLASS),
                   expect="S.r.stick === 'rgba(0, 0, 0, 0),false' && S.r.glass.endsWith('true') && !S.r.card || (console.log(JSON.stringify(S.r)), false)"))
          " const glass = look('.gm-gear'), card = look('.gm-card'), stick = look('.gm-stick'), open = !document.querySelector('.gm-card').hidden;"
          " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000; k('keydown', 'c'); __skip(600); k('keyup', 'c');"
          " for (let i = 0; i < 30; i++) { __skip(1000 / 60); G.update(1 / 60, (ts += 1 / 60)); } const air = [G.air, document.querySelector('.gm-card').hidden];"
          " dispatchEvent(new Event('focus')); return { glass, card, stick, open, air }; })()")
for _vp, _ph in (((1440, 900), False), ((390, 844), True)):
    CHECKS.append(dict(name=f"fun: the welcome card and the joystick in the HUD's glass; the card goes once a toy lifts the player ({'phone' if _ph else 'desktop'})",
                       url="#game=hn", vp=_vp, phone=_ph, ready="!!window.__app", init=CLOCK + "; " + _INIT, steps=_STEPS(_GLASS),
                       expect="S.r.open && S.r.card === S.r.glass && S.r.glass.endsWith('true') && (" + ("S.r.stick === S.r.glass" if _ph else "true") + ") && S.r.air.join() === 'true,true' || (console.log(JSON.stringify(S.r)), false)"))
# The toys' physics as the reference's (acceptance 2026-12-08, its player state read per frame). Game time stepped at
# 30 Hz (window blurred, the clock skipped with it). On open ground: (1) the glider opened rising at 7.7 m/s climbs
# ≤ 1.6 m more (the reference 1.4; was 3.3); (2) a jump while the web's line flies calls the shot off: a plain jump, no
# launch (was a 40 m/s launch); (3) the charge held while walking creeps at ≤ 2 m/s (the reference 1.4; was 4.7) and
# launches along the walk at 7.4 m/s (was 4.7); (4) landed with the walk held, it keeps 7.4 m/s on the ground (the
# reference holds it ~4.1 s, then eases to the walk; was 4.7) while a plain walk stays 4.7; (5) a glider stowed with no
# walk input slows with a 0.83 s time constant (the reference: 11.7 → 8.2 m/s in 0.3 s; was held ~0.4 s, then 0.33 s).
# launches along the walk at 7.4 m/s (was 4.7); (4) a web flight lands in a ~0.6 s roll (was a dead stop).
_PHYS = ("(async () => { " + _H +
         " let s = null; for (let r = 0; r < 300 && !s; r += 3) for (let i = 0; i < 64 && !s; i++) { const x = G.px + Math.cos(i / 10.19) * r, y = G.py + Math.sin(i / 10.19) * r; if (W.solid(x, y, 0.8)) continue;"
         "  for (let j = 0; j < 16 && !s; j++) { const a = j / 2.55, f = W.block.ray(x, y, 1.7, x + Math.sin(a) * 64, y + Math.cos(a) * 64, 0);"
         "   if (f >= 1 && Array.from({ length: 130 }, (_, d) => d / 2).every((d) => !W.solidAt(x + Math.sin(a) * d, y + Math.cos(a) * d, 0.5, 1))) s = [x, y, a]; } }"
         " if (!s) return ['no open ground'];"
         " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000; const step = (n) => { for (let i = 0; i < n; i++) { __skip(1000 / 30); G.update(1 / 30, (ts += 1 / 30)); } };"
         " const pitch = G.pitch, home = () => { G.px = s[0]; G.py = s[1]; G.fun.b = null; G.ph = G.yaw = s[2]; G.pitch = pitch; G.orbitT = -1e9; G.vel[0] = G.vel[1] = 0; step(15); }, b = () => G.fun.b, out = {};"
         " home(); k('keydown', 'c'); __skip(1300); k('keyup', 'c'); for (let i = 0; i < 90 && !(b().air && b().vz < 7.7); i++) step(1);"
         " k('keydown', 'x'); k('keyup', 'x'); const z0 = b().z; let top = z0; for (let i = 0; i < 60; i++) { step(1); top = Math.max(top, b().z); } out.rise = Math.round((top - z0) * 100) / 100;"
         " k('keydown', 'x'); k('keyup', 'x'); for (let i = 0; i < 300 && b().air; i++) step(1);"
         " home(); k('keydown', 'r'); step(1); k('keyup', 'r'); const zip = !!b().zip; k('keydown', ' '); k('keyup', ' '); step(1); out.zipJump = [zip, !!b().zip, !!b().launch, b().air];"
         " for (let i = 0; i < 60 && b().air; i++) step(1); step(10);"
         " home(); k('keydown', 'w'); k('keydown', 'c'); step(9); const p0 = [G.px, G.py]; step(30); out.creep = Math.round(Math.hypot(G.px - p0[0], G.py - p0[1]) * 100) / 100;"
         " __skip(200); k('keyup', 'c'); step(2); out.launch = Math.round(Math.hypot(b().vx, b().vy) * 10) / 10; k('keyup', 'w'); for (let i = 0; i < 300 && b().air; i++) step(1); step(10);"
         " const speed = (n) => { const p = [G.px, G.py]; step(n); return Math.round(Math.hypot(G.px - p[0], G.py - p[1]) / n * 300) / 10; };"
         " home(); k('keydown', 'w'); k('keydown', 'c'); step(39); k('keyup', 'c'); for (let i = 0; i < 150 && !(b().air); i++) step(1); for (let i = 0; i < 150 && b().air; i++) step(1);"
         " step(45); out.carry = speed(15); k('keyup', 'w'); step(30); home(); k('keydown', 'w'); step(30); out.walk = speed(15); k('keyup', 'w'); step(30);"
         " home(); k('keydown', 'c'); __skip(1300); k('keyup', 'c'); for (let i = 0; i < 90 && !(b().air && b().vz < 1); i++) step(1); k('keydown', 'x'); k('keyup', 'x'); k('keydown', 'w'); step(75);"
         " k('keyup', 'w'); k('keydown', 'x'); k('keyup', 'x'); const v0 = Math.hypot(b().vx, b().vy); step(9); out.drag = [Math.round(v0 * 10) / 10, Math.round(Math.hypot(b().vx, b().vy) * 10) / 10]; for (let i = 0; i < 300 && b().air; i++) step(1);"
         " dispatchEvent(new Event('focus')); return out; })()")
CHECKS.append(dict(name="fun: as the reference: the glider kills a climb in ~0.5 s, a jump calls off the web's shot, the charge creeps, launches along the walk and carries its speed on landing, a stowed glider drags slowly",
                   url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT, steps=_STEPS(_PHYS),
                   expect="S.r.rise <= 1.6 && S.r.zipJump.join() === 'true,false,false,true' && S.r.creep <= 2 && Math.abs(S.r.launch - 7.4) < 0.3 && Math.abs(S.r.carry - 7.4) < 0.3 && Math.abs(S.r.walk - 4.7) < 0.2 && S.r.drag[0] > 10 && Math.abs(S.r.drag[1] / S.r.drag[0] - Math.exp(-0.3 / 0.83)) < 0.08 || (console.log(JSON.stringify(S.r)), false)"))
         " home(); k('keydown', 'r'); step(6); k('keyup', 'r'); for (let i = 0; i < 300 && (b().air || b().zip); i++) step(1); let n = 0; for (; n < 60 && b().roll > 0; n++) step(1); out.roll = Math.round(n / 30 * 100) / 100;"
         " dispatchEvent(new Event('focus')); return out; })()")
CHECKS.append(dict(name="fun: as the reference: the glider kills a climb in ~0.5 s, a jump calls off the web's shot, the charge creeps and launches along the walk, a web flight lands rolling",
                   url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _INIT, steps=_STEPS(_PHYS),
                   expect="S.r.rise <= 1.6 && S.r.zipJump.join() === 'true,false,false,true' && S.r.creep <= 2 && Math.abs(S.r.launch - 7.4) < 0.3 && Math.abs(S.r.roll - 0.6) < 0.1 || (console.log(JSON.stringify(S.r)), false)"))
