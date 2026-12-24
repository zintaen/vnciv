"""tools/regress checks: fun mode's run, air poses, glider, web line and swimming as the reference's (owner 2026-12-08)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# Game time only: the window blurred (no drawn frames) and the mode's update stepped at 30 Hz (as 251_fun3d's glide); the
# charge alone is held by the clock (fun.js reads the key's time). people-fun (the poses, the glider, the dash: chars.js
# loadPart) is fetched first, by asking the figure for a pose, and awaited.
_H = ("const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); /* (wall clock: waits on the fun module's import and the figure's clips download) */ return f(); };"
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

# The run key: 12.0 m/s with fun mode on (the reference's 12.0), over the 3rd game second of a run on open ground; with it
# off 5 (owner 2026-12-23: true to life), and 7 once held on (the sprint, over the 8th second); the figure plays the dash clip at 12 (chars.js gaitMix: sprint → dash).
_RUN = ("(async () => { " + _H +
        " const p = open(45); if (!p) return ['no open ground'];"
        " const run = () => { put(p); k('keydown', 'Shift'); k('keydown', 'w'); step(2); const a = [G.px, G.py]; step(1); const v = Math.round(Math.hypot(G.px - a[0], G.py - a[1]) * 10) / 10;"
        "  const top = [...(c.mix || [])].reduce((b, x) => (x.weight > (b?.weight ?? -1) ? x : b), null)?.getClip().name; step(4); const e = [G.px, G.py]; if (!G.fun.s.on) step(1); const spr = Math.round(Math.hypot(G.px - e[0], G.py - e[1]) * 10) / 10; k('keyup', 'w'); k('keyup', 'Shift'); step(1); return [v, top, spr]; };"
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
# drawn) is over 1 m in a frame, in or out (out: at rest within 0.8 s, the stop ending in step with the feet, live.js STOP). The camera follows the swimmer as the reference's: ~4.8 m from the head, ~1 m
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
         " G.yaw += Math.PI; step(0.2, watch); k('keydown', 'w'); const out = stepUntil(() => !G.swim && G.sink === 0, 30, watch); step(0.5, watch); k('keyup', 'w'); step(0.8, watch);"
         " const back = [out, c.name, !!c.mix], walk = [Math.round(worst * 100) / 100, Math.round(wy * 100) / 100];"
         " put(sp); prev = null; worst = 0; wy = 0; k('keydown', 'w'); stepUntil(() => W.water(G.px + Math.sin(G.yaw) * 1.2, G.py + Math.cos(G.yaw) * 1.2) != null, 15, watch); k('keydown', ' '); k('keyup', ' ');"
         " const flew = stepUntil(() => G.fun.b.air, 1, watch); stepUntil(() => !G.fun.b.air, 5, watch); step(0.3, watch); k('keyup', 'w'); step(1.5, watch);"
         " const jump = [flew, G.swim, Math.round(worst * 100) / 100, Math.round(wy * 100) / 100];"
         " return { inn, still, v, depth, clip, cam, back, walk, jump }; })()")

CHECKS = [
    dict(name="fun: the run key runs 12 m/s with fun mode on (the reference's), in the dash clip; 5 m/s with it off, a sprint of 7 when held on",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_RUN),
         expect="Math.abs(S.r[0][0] - 12) < 0.3 && S.r[0][1] === 'dash' && Math.abs(S.r[1][0] - 5) < 0.2 && Math.abs(S.r[1][2] - 7) < 0.2 || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="fun: the figure's clip follows its air state (jump, fall, glide with the glider, hang, climb; the gait on landing); the web line is thick, from the hand",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_AIR),
         expect="S.r[0].join() === 'jump,jump' && S.r[1].join() === 'fall,fall' && S.r[2].join() === 'glide,glide,true' && S.r[3][0] === null && S.r[3][2] === false && S.r[3][3] === true"
                " && S.r[4].join() === 'hang,hang' && S.r[5].join() === 'climb,climb' && S.r[6] && S.r[6][0] >= 0.04 && S.r[6][1] < 0.05 || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="swim: the player walks into the water and swims (1.5 m/s, the swim clip, feet ~1.25 m under, the camera ~4.8 m behind the head just over the water), stays there, walks out; a jump in lands swimming; never a step over 1 m, nor down over 0.25 m, in a frame",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_SWIM),
         expect="S.r.inn && S.r.still.join() === 'true,1' && Math.abs(S.r.v - 1.5) < 0.1 && Math.abs(S.r.depth - 1.25) < 0.1 && S.r.clip === 'swim' && S.r.cam[0] > 4.3 && S.r.cam[0] < 5.4 && S.r.cam[1] > 0.5 && S.r.cam[1] < 1.6 && S.r.back.join() === 'true,idle,true'"
                " && S.r.walk[0] < 1 && S.r.walk[1] < 0.25 && S.r.jump[0] && S.r.jump[1] && S.r.jump[2] < 1 || (console.log(JSON.stringify(S.r)), false)"),
]

# --- the player's animation quality (acceptance 2026-12-08, against the reference measured on its own avatar's bones) ---
# Game time at 60 Hz (the window blurred, G.update stepped), per frame: the figure's bones in its own frame (heading turns
# don't count), its facing (π − rotation.y), feet, hips and hips → head lean. _M: the recorder and its helpers.
_M = (" const o = G.me, Q = o.quaternion.constructor, V = o.position.constructor, B = {}, bone = (n) => (B[n] ??= o.getObjectByName(n));"
      " const NB = ['hips', 'spine', 'head', 'upperarm_L', 'forearm_L', 'upperarm_R', 'forearm_R', 'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R']; let prev = null, R = [];"
      # (the bones' rotations in the figure's own frame from their local ones: the world matrix decomposed under the figure's
      # non-uniform build scale read a still pose as turning 5–6° a frame)
      " const mq = (b) => { const q = b.quaternion.clone(); for (let a = b.parent; a && a.isBone; a = a.parent) q.premultiply(a.quaternion); return q; };"
      " const rec = () => { o.updateMatrixWorld(true); const iq = o.getWorldQuaternion(new Q()).invert(), qs = NB.map((n) => mq(bone(n))); let d = 0;"
      "  if (prev) qs.forEach((q, i) => { const e = 2 * Math.acos(Math.min(1, Math.abs(q.dot(prev[i])))) * 180 / Math.PI; if (e > d) d = e; }); prev = qs;"
      "  const w = (n) => bone(n).getWorldPosition(new V()), fl = w('foot_L'), fr = w('foot_R'), hp = w('hips'), up = w('head').sub(hp).applyQuaternion(iq), y0 = o.position.y;"
      "  R.push({ d, f: Math.PI - o.rotation.y, fl: [fl.x, fl.y - y0, fl.z], fr: [fr.x, fr.y - y0, fr.z], hip: hp.y - y0, lean: Math.atan2(-up.z, up.y) * 180 / Math.PI, air: !!G.air }); };"
      " const go = (s) => { for (let i = 0; i < Math.round(s * 60); i++) { G.update(1 / 60, (ts += 1 / 60)); rec(); } };"
      " const fresh = (p) => { put(p); prev = null; R = []; }, r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100;"
      " const wrap = (a) => ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI, mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;"
      # the stance foot's slide (cm): the lower foot, the same as the frame before and within 4 cm of the lowest, its horizontal move
      " const slide = (rows) => { const lo = Math.min(...R.map((x) => Math.min(x.fl[1], x.fr[1]))); let s = 0;"
      "  for (let i = 1; i < rows.length; i++) { const p = rows[i - 1], q = rows[i], a = p.fl[1] < p.fr[1] ? 'fl' : 'fr', b = q.fl[1] < q.fr[1] ? 'fl' : 'fr';"
      "   if (a === b && q[b][1] - lo <= 0.04) s += Math.hypot(q[b][0] - p[b][0], q[b][2] - p[b][2]); } return r1(s * 100); };"
      " const p = open(70); if (!p) return ['no open ground']; const out = {};")

# Turns (the reference's facing, triton.player.facing: 90 % of a 90° turn in 0.47 s walking, 0.93 s at 12 m/s; a 180° in
# 0.67 / 1.08 s; origin/main snapped with the walk's heading: 0.17 s, a 180° in one frame; now 0.48 / 0.98, 0.65 / 1.02),
# no frame turning more than 6°; the stance foot's slide over a walking 180° (the reference's 53 cm; main 68, now 16) and
# at a stop (the reference's walk 32–39 cm, 12 m/s 56; main 34 / 46, now 3 / 2: pose.js's foot lock); the hips' height and
# the lean at speed (the reference's hips at their standing height, leaning 9° / 11° / 11° at 4.7 / 12 / 9.3 m/s; main 5–7
# % low, 7° / 6° / 5°); no bone over 45° in a frame (main: a run's shin flipped 176°; the reference's own feet pop 42–65°
# at a run, ours 31–39 at 12 m/s): walking, running at 12 (fun mode), and with it off at 1.4, 5
# and 7 m/s (owner 2026-12-23; leaning 2.5°, 9° and 10°, the stops' slide 9, 16 and 17 cm).
_GAIT = ("(async () => { " + _H + _M +
         # (the slides are means over turns and stops started at different points of the stride: one alone varies 2–3×)
         " const turn1 = (run, key, ang, hold) => { fresh(p); if (run) k('keydown', 'Shift'); k('keydown', 'w'); go(hold); const f0 = R.at(-1).f, n0 = R.length; k('keyup', 'w'); k('keydown', key); go(1.2);"
         "  const fs = R.slice(n0).map((x) => Math.abs(wrap(x.f - f0))), i = fs.findIndex((x) => x >= 0.9 * ang), big = Math.max(...R.slice(n0).map((x, j) => (j ? Math.abs(wrap(x.f - R[n0 + j - 1].f)) : 0)));"
         "  const sl = slide(R.slice(n0, n0 + 48)); k('keyup', key); k('keyup', 'Shift'); go(0.8); return [i < 0 ? null : r2((i + 1) / 60), r1(big * 180 / Math.PI), sl]; };"
         " const turn = (run, key, ang) => { const a = [1.2, 1.27, 1.34, 1.41].map((h) => turn1(run, key, ang, h)); return [a[0][0], Math.max(...a.map((x) => x[1])), r1(mean(a.map((x) => x[2])))]; };"
         " out.t = { w90: turn(false, 'd', Math.PI / 2), w180: turn(false, 's', Math.PI), r90: turn(true, 'd', Math.PI / 2), r180: turn(true, 's', Math.PI) };"
         " const stop = (shift, hold) => { fresh(p); if (shift) k('keydown', 'Shift'); k('keydown', 'w'); go(hold); k('keyup', 'w'); k('keyup', 'Shift'); const n1 = R.length; go(1.2); return slide(R.slice(n1)); };"
         " const run = (shift, lead = 1) => { fresh(p); go(0.4); const idle = mean(R.map((x) => x.hip)); if (shift) k('keydown', 'Shift'); k('keydown', 'w'); const n0 = R.length; go(lead + 1);"
         "  const mid = R.slice(n0 + 60 * lead, n0 + 60 * lead + 48), jump = Math.max(...R.map((x) => x.d)); k('keyup', 'w'); k('keyup', 'Shift');"
         "  return { hip: r2(mean(mid.map((x) => x.hip)) / idle), lean: r1(mean(mid.map((x) => x.lean))), stop: r1(mean([1.5, 1.57, 1.64, 1.71, 1.78, 1.85].map((h) => stop(shift, h + lead - 1)))), jump: r1(jump) }; };"
         " out.walk = run(false); out.run = run(true); G.fun.s.on = false; out.walk1 = run(false); out.run5 = run(true, 2); out.run7 = run(true, 6); G.fun.s.on = true; return out; })()")

# The air (a charged jump, the glider opened and closed, a jump with W held into a wall run along a 6–60 m wall): bone turn
# per 60 Hz frame, 95th percentile while in the air (the reference's 9–11° in a jump, 15 on a wall; main 16 / 97, now 8 /
# 21) and the largest anywhere (main: 36° as a clip restarted while still fading out, 177 off the wall run; now 8 / 32;
# the reference's own wall run pops 54).
_AIRQ = ("(async () => { " + _H + _M +
         " const air = () => { const a = R.filter((x) => x.air).map((x) => x.d).sort((x, y) => x - y); return [r1(a[Math.floor(0.95 * a.length)] ?? -1), r1(Math.max(...R.map((x) => x.d)))]; };"
         " fresh(p); go(0.3); k('keydown', 'c'); await T(1100); k('keyup', 'c'); go(0.9); k('keydown', 'x'); k('keyup', 'x'); k('keydown', 'w'); go(1.5); k('keydown', 'x'); k('keyup', 'x'); k('keyup', 'w');"
         " for (let i = 0; i < 600 && G.air; i++) go(1 / 60); go(0.6); out.charge = air();"
         " let s = null; for (let r = 3; r < 250 && !s; r += 1.5) for (let i = 0; i < 96 && !s; i++) { const x = G.px + Math.cos(i / 15.28) * r, y = G.py + Math.sin(i / 15.28) * r, e = W.block.wall(x, y, 0.85);"
         "  if (!e || e.d < 0.6 || e.h < 6 || e.h > 60 || W.solid(x, y, 0.5)) continue; const tx = -e.ny, ty = e.nx; let ok = true;"
         "  for (let q = 1; q < 10 && ok; q++) ok = !W.solid(x + tx * q, y + ty * q, 0.45) && !!W.block.wall(x + tx * q, y + ty * q, 0.9); if (ok) s = [x, y, Math.atan2(tx, ty)]; }"
         " if (s) { fresh(s); go(0.3); k('keydown', 'Shift'); k('keydown', ' '); k('keyup', ' '); go(0.1); const wall = []; for (let i = 0; i < 120; i++) { go(1 / 60); wall.push(!!G.fun.b.wall); } k('keyup', 'Shift'); go(1.5); out.wall = [...air(), wall.filter(Boolean).length]; }"
         " return out; })()")

CHECKS += [
    dict(name="fun anim: the figure turns at the reference's rate (no snap); the stop's foot slide, the hips' height and the lean at speed as the reference's",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_GAIT),
         expect="(r => { const t = r.t; return t.w90[0] > 0.4 && t.w90[0] < 0.55 && t.w180[0] > 0.55 && t.w180[0] < 0.8 && t.r90[0] > 0.8 && t.r90[0] < 1.1 && t.r180[0] > 0.9 && t.r180[0] < 1.2"
                " && Object.values(t).every((x) => x[1] < 6) && t.w180[2] <= 53 && r.walk.stop <= 32 && r.run.stop <= 56"
                " && [r.walk, r.run, r.walk1, r.run5, r.run7].every((x) => x.hip >= 0.965 && x.jump < 45) && [r.walk1, r.run5, r.run7].every((x) => x.stop <= 32) && r.walk.lean < -7.5 && r.walk.lean > -11 && r.run.lean < -9.5 && r.run.lean > -13.5 && r.walk1.lean < -1 && r.walk1.lean > -5 && r.run5.lean < -7 && r.run5.lean > -12 && r.run7.lean < -8 && r.run7.lean > -13; })(S.r)"
                " && (console.log('fun anim gait', JSON.stringify(S.r)), true) || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="fun anim: in the air the bones move as calmly as the reference's (95th percentile per frame), and no bone jumps over 30° in a frame (45 on a wall run; jump, glider, wall run)",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_AIRQ),
         expect="S.r.charge && S.r.charge[0] > 0 && S.r.charge[0] <= 12 && S.r.charge[1] <= 30 && S.r.wall && S.r.wall[2] > 10 && S.r.wall[0] <= 25 && S.r.wall[1] <= 45"
                " && (console.log('fun anim air', JSON.stringify(S.r)), true) || (console.log(JSON.stringify(S.r)), false)"),
]
