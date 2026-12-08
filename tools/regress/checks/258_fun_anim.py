"""tools/regress checks: fun mode's run, air poses, glider, web line and swimming as the reference's (owner 2026-12-08)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# Game time only: the window blurred (no drawn frames) and the mode's update stepped at 30 Hz (as 251_fun3d's glide); the
# charge alone is held by the clock (fun.js reads the key's time). people-fun (the poses, the glider, the dash: chars.js
# loadPart) is fetched first, by asking the figure for a pose, and awaited.
_H = ("const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); return f(); };"
      " await until(() => G.fun, 20000); const c = G.me.userData.char;"
      " const has = (n) => { try { c.action(n); return true; } catch { return false; } };"
      " G.me.userData.anim(0, 0, false, { v: 0, pose: 'fall' }); await until(() => has('swim') && has('dash'), 30000);"
      " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000; const step = (s, f) => { for (let i = 0; i < Math.round(s * 30); i++) { G.update(1 / 30, (ts += 1 / 30)); f?.(); } };"
      " const stepUntil = (f, s, g) => { for (let i = 0; i < s * 30 && !f(); i++) { G.update(1 / 30, (ts += 1 / 30)); g?.(); } return f(); };"
      # a spot with dist m of open ground ahead along yaw (nothing the player's body stops at)
      " const open = (dist) => { for (let r = 0; r < 300; r += 3) for (let i = 0; i < 64; i++) { const x = G.px + Math.cos(i / 10.19) * r, y = G.py + Math.sin(i / 10.19) * r;"
      "  for (let j = 0; j < 16; j++) { const a = j / 2.55; if (Array.from({ length: dist * 2 }, (_, d) => d / 2).every((d) => !W.solid(x + Math.sin(a) * d, y + Math.cos(a) * d, 0.6, null, null, x, y, true) && W.water(x + Math.sin(a) * d, y + Math.cos(a) * d) == null)) return [x, y, a]; } } return null; };"
      " const put = (p) => { G.px = p[0]; G.py = p[1]; G.fun.b = null; G.ph = G.yaw = p[2]; G.orbitT = -1e9; G.vel = [0, 0]; step(0.3); };")
_INIT = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
         " localStorage.setItem('vnciv-game-fun', JSON.stringify({v: 2, on: true, toys: {swing: true, wallrun: true, double: true, glider: true, ledge: true, charge: true}}))")
_STEPS = lambda js: [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                     ("save", "r", js), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)]

# The run key: 12.0 m/s with fun mode on (the reference's 12.0), 9.3 with it off (unchanged; the reference's 9.5), over
# the 3rd game second of a run on open ground; the figure plays the dash clip at 12 (chars.js gaitMix: sprint → dash).
_RUN = ("(async () => { " + _H +
        " const p = open(45); if (!p) return ['no open ground'];"
        " const run = () => { put(p); k('keydown', 'Shift'); k('keydown', 'w'); step(2); const a = [G.px, G.py]; step(1); const v = Math.round(Math.hypot(G.px - a[0], G.py - a[1]) * 10) / 10;"
        "  const top = [...(c.mix || [])].reduce((b, x) => (x.weight > (b?.weight ?? -1) ? x : b), null)?.getClip().name; k('keyup', 'w'); k('keyup', 'Shift'); step(1); return [v, top]; };"
        " const on = run(); G.fun.s.on = false; const off = run(); G.fun.s.on = true; return [on, off]; })()")

# The clip per air state (fun.js poseOf → the figure, chars.py's people-fun clips): a charged jump rises in "jump", falls in
# "fall"; the glider (X) plays "glide" with the glider prop shown, stowed again on landing (the gait back); a jump at a
# 2.6–3.4 m wall with W held hangs in "hang" from its edge and Space plays "climb" onto the roof. The web (R) at a building
# draws its line WEB_R thick from the right hand.
_AIR = ("(async () => { " + _H +
        " const p = open(40); if (!p) return ['no open ground']; put(p); const name = () => c.name, prop = () => !!c.propObjs.get('glider')?.visible;"
        " k('keydown', 'c'); await T(1100); k('keyup', 'c'); stepUntil(() => G.fun.b.air && G.fun.b.vz > 3, 3); step(0.1); const rise = [G.pose, name()];"
        " stepUntil(() => G.fun.b.vz < -3, 10); step(0.1); const fall = [G.pose, name()];"
        " k('keydown', 'x'); k('keyup', 'x'); step(0.5); const glide = [G.pose, name(), prop()];"
        " stepUntil(() => !G.fun.b.air, 30); step(0.6); const land = [G.pose, name(), prop(), !!c.mix];"
        " let t = null, best = Infinity; for (const row of G.C.buildings || []) { if (row[0] < 26 || row[0] > 34) continue; for (let q = 2; q + 3 < row.length; q += 2) { const mx = (row[q] + row[q + 2]) / 2, my = (row[q + 1] + row[q + 3]) / 2, ex = row[q + 2] - row[q], ey = row[q + 3] - row[q + 1], L = Math.hypot(ex, ey); if (L < 3) continue; for (const sg of [1, -1]) { const x = mx + ey / L * sg, y = my - ex / L * sg, w = W.block.wall(x, y, 1.2), d = Math.hypot(x - p[0], y - p[1]); if (d < best && w && w.d > 0.8 && w.h >= 2.6 && w.h <= 3.4 && !W.solid(x, y, 0.5)) { best = d; t = [x, y, w]; } } } }"
        " if (!t) return [rise, fall, glide, land, 'no wall'];"
        " put([t[0], t[1], Math.atan2(-t[2].nx, -t[2].ny)]); k('keydown', 'w'); k('keydown', ' '); k('keyup', ' '); stepUntil(() => G.fun.b?.hang, 5); k('keyup', 'w'); step(0.3); const hang = [G.pose, name()];"
        " k('keydown', ' '); k('keyup', ' '); step(0.25); const climb = [G.pose, name()]; step(0.8);"
        " let s = null; for (let r = 0; r < 300 && !s; r += 3) for (let i = 0; i < 64 && !s; i++) { const x = G.px + Math.cos(i / 10.19) * r, y = G.py + Math.sin(i / 10.19) * r; if (W.solid(x, y, 0.8)) continue;"
        "  for (let j = 0; j < 32 && !s; j++) { const a = j / 5.09, ax = x + Math.sin(a) * 20, ay = y + Math.cos(a) * 20, h = W.block.top(ax, ay, 0.3); if (h >= 14 && h <= 50 && W.block.ray(x, y, 1.7, ax, ay, 1.7) > 0.5) s = [x, y, a]; } }"
        " if (!s) return [rise, fall, glide, land, hang, climb, 'no tower'];"
        " put(s); G.pitch = 0.02; k('keydown', 'r'); let web = null; stepUntil(() => G.fun.line?.visible, 3, () => {}); step(0.1);"
        " if (G.fun.line?.visible) { const h = G.me.getObjectByName('hand_R').getWorldPosition(G.fun.line.position.clone()); web = [Math.round(G.fun.line.scale.x * 1000) / 1000, Math.round(h.distanceTo(G.fun.line.position) * 100) / 100]; }"
        " k('keyup', 'r'); stepUntil(() => !G.fun.b.air, 30);"
        " return [rise, fall, glide, land, hang, climb, web]; })()")

# Swimming (the reference's: the water is swum, 1.5 m/s, the feet 1.25 m under its surface): from the nearest shore the
# player walks into the water, stands there 1.5 s (where the walk used to push it out to a free spot, 64.5 m in a frame),
# swims 1.5 m/s in the "swim" clip with the feet ~1.25 m under the surface, turns and walks out onto the shore; then
# jumps in from the edge (fun mode's landing on the water). No step of the player (the map position, or the figure as
# drawn) is over 1 m in a frame, in or out. The camera follows the swimmer as the reference's: ~4.8 m from the head, ~1 m
# over the water.
_SWIM = ("(async () => { " + _H +
         " let sp = null; for (let r = 5; r < 600 && !sp; r += 5) for (let i = 0; i < 72 && !sp; i++) { const a = i / 11.46, x = G.px + Math.cos(a) * r, y = G.py + Math.sin(a) * r; if (W.water(x, y) == null || W.water(x + Math.cos(a) * 8, y + Math.sin(a) * 8) == null) continue;"
         "  for (let d = 1; d < 40; d++) { const qx = x - Math.cos(a) * d, qy = y - Math.sin(a) * d; if (W.water(qx, qy) != null) continue; const ox = qx - Math.cos(a) * 8, oy = qy - Math.sin(a) * 8;"
         "   if (Array.from({ length: 24 }, (_, e) => e / 2).every((e) => !W.solid(ox + Math.cos(a) * e, oy + Math.sin(a) * e, 0.6, null, null, ox, oy, true)) && W.water(ox, oy) == null) sp = [ox, oy, Math.atan2(Math.cos(a), Math.sin(a))]; break; } }"
         " if (!sp) return ['no shore'];"
         " let worst = 0, wy = 0, prev = null; const watch = () => { const q = [G.px, G.py, G.me.position.x, G.me.position.y, G.me.position.z]; if (prev) { worst = Math.max(worst, Math.hypot(q[0] - prev[0], q[1] - prev[1]), Math.hypot(q[2] - prev[2], q[3] - prev[3], q[4] - prev[4])); wy = Math.max(wy, Math.abs(q[3] - prev[3])); } prev = q; };"
         " put(sp); k('keydown', 'w'); const inn = stepUntil(() => G.swim && G.sink > 0.99, 15, watch); step(1, watch); k('keyup', 'w'); step(1.5, watch);"
         " const still = [G.swim, Math.round(G.sink * 100) / 100]; k('keydown', 'w'); step(1.5, watch); const a = [G.px, G.py]; step(1.5, watch);"
         " const v = Math.round(Math.hypot(G.px - a[0], G.py - a[1]) / 1.5 * 100) / 100, depth = Math.round((W.water(G.px, G.py) - G.me.position.y) * 100) / 100, clip = c.name;"
         " G.me.updateMatrixWorld(true); const hd = G.me.getObjectByName('head').getWorldPosition(G.me.position.clone()), cp = W.camera.position, cam = [Math.round(cp.distanceTo(hd) * 100) / 100, Math.round((cp.y - W.water(G.px, G.py)) * 100) / 100]; k('keyup', 'w');"
         " G.yaw += Math.PI; step(0.2, watch); k('keydown', 'w'); const out = stepUntil(() => !G.swim && G.sink === 0, 30, watch); step(0.5, watch); k('keyup', 'w'); step(0.5, watch);"
         " const back = [out, c.name, !!c.mix], walk = [Math.round(worst * 100) / 100, Math.round(wy * 100) / 100];"
         " put(sp); prev = null; worst = 0; wy = 0; k('keydown', 'w'); stepUntil(() => W.water(G.px + Math.sin(G.yaw) * 1.2, G.py + Math.cos(G.yaw) * 1.2) != null, 15, watch); k('keydown', ' '); k('keyup', ' ');"
         " const flew = stepUntil(() => G.fun.b.air, 1, watch); stepUntil(() => !G.fun.b.air, 5, watch); step(0.3, watch); k('keyup', 'w'); step(1.5, watch);"
         " const jump = [flew, G.swim, Math.round(worst * 100) / 100, Math.round(wy * 100) / 100];"
         " return { inn, still, v, depth, clip, cam, back, walk, jump }; })()")

CHECKS = [
    dict(name="fun: the run key runs 12 m/s with fun mode on (the reference's), in the dash clip; 9.3 m/s with it off",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_RUN),
         expect="Math.abs(S.r[0][0] - 12) < 0.3 && S.r[0][1] === 'dash' && Math.abs(S.r[1][0] - 9.3) < 0.3 || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="fun: the figure's clip follows its air state (jump, fall, glide with the glider, hang, climb; the gait on landing); the web line is thick, from the hand",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_AIR),
         expect="S.r[0].join() === 'jump,jump' && S.r[1].join() === 'fall,fall' && S.r[2].join() === 'glide,glide,true' && S.r[3][0] === null && S.r[3][2] === false && S.r[3][3] === true"
                " && S.r[4].join() === 'hang,hang' && S.r[5].join() === 'climb,climb' && S.r[6] && S.r[6][0] >= 0.04 && S.r[6][1] < 0.05 || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="swim: the player walks into the water and swims (1.5 m/s, the swim clip, feet ~1.25 m under, the camera ~4.8 m behind the head just over the water), stays there, walks out; a jump in lands swimming; never a step over 1 m in a frame",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_SWIM),
         expect="S.r.inn && S.r.still.join() === 'true,1' && Math.abs(S.r.v - 1.5) < 0.1 && Math.abs(S.r.depth - 1.25) < 0.1 && S.r.clip === 'swim' && S.r.cam[0] > 4.3 && S.r.cam[0] < 5.4 && S.r.cam[1] > 0.5 && S.r.cam[1] < 1.6 && S.r.back.join() === 'true,idle,true'"
                " && S.r.walk[0] < 1 && S.r.jump[0] && S.r.jump[1] && S.r.jump[2] < 1 || (console.log(JSON.stringify(S.r)), false)"),
]
