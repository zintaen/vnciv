"""tools/regress checks: the player's gaits, turns, stops, the jump and swimming, as the figure moves (owner 2026-12-08)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# Game time only: the window blurred (no drawn frames) and the mode's update stepped at 30 Hz. people-air (jump,
# fall, swim: chars.js loadPart) comes with the figure, before any pose is asked for, and is awaited.
_H = ("const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await T(50); /* (wall clock: waits on the figure's clips download) */ return f(); };"
      " const c = G.me.userData.char;"
      " const has = (n) => { try { c.action(n); return true; } catch { return false; } };"
      " G.me.userData.anim(0, 0, false, { v: 0, pose: 'fall' }); if (!await until(() => has('swim'), 180000)) return ['people-air did not come in 180 s']; /* (without its clips the figure keeps the walk: on a slow machine 30 s were not enough) */"
      " await until(() => has('swim'), 30000);"
      " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000; const step = (s, f) => { for (let i = 0; i < Math.round(s * 30); i++) { G.update(1 / 30, (ts += 1 / 30)); f?.(); } };"
      " const stepUntil = (f, s, g) => { for (let i = 0; i < s * 30 && !f(); i++) { G.update(1 / 30, (ts += 1 / 30)); g?.(); } return f(); };"
      # a spot with dist m of open ground ahead along yaw (nothing the player's body stops at)
      " const open = (dist) => { for (let r = 0; r < 300; r += 3) for (let i = 0; i < 64; i++) { const x = G.px + Math.cos(i / 10.19) * r, y = G.py + Math.sin(i / 10.19) * r;"
      "  for (let j = 0; j < 16; j++) { const a = j / 2.55; if (Array.from({ length: dist * 2 }, (_, d) => d / 2).every((d) => !W.solid(x + Math.sin(a) * d, y + Math.cos(a) * d, 0.6, null, null, x, y, true) && W.water(x + Math.sin(a) * d, y + Math.cos(a) * d) == null)) return [x, y, a]; } } return null; };"
      " const put = (p) => { G.px = p[0]; G.py = p[1]; G.ph = G.yaw = p[2]; G.orbitT = -1e9; G.vel = [0, 0]; step(0.3); };")
_INIT = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn', pos: {city: 'hn', x: 151.2, y: 28.1, yaw: 3.927}}))")
_STEPS = lambda js: [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                     ("save", "r", js), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)]

# Swimming (the reference's: the water is swum, 1.5 m/s, the feet 1.25 m under its surface): from the nearest shore the
# player walks into the water, stands there 1.5 s (where the walk used to push it out to a free spot, 64.5 m in a frame),
# swims 1.5 m/s in the "swim" clip with the feet ~1.25 m under the surface, turns and walks out onto the shore; then
# jumps in from the edge (the landing on the water). No step of the player (the map position, or the figure as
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
         " const v = Math.round(Math.hypot(G.px - a[0], G.py - a[1]) / 1.5 * 100) / 100, depth = Math.round((W.water(G.px, G.py) - G.me.position.y) / (G.me.userData.char.spec.scale || 1) * 100) / 100, clip = c.name;"
         " G.me.updateMatrixWorld(true); const hd = G.me.getObjectByName('head').getWorldPosition(G.me.position.clone()), cp = W.camera.position, cam = [Math.round(cp.distanceTo(hd) * 100) / 100, Math.round((cp.y - W.water(G.px, G.py)) * 100) / 100]; k('keyup', 'w');"
         " G.yaw += Math.PI; step(0.2, watch); k('keydown', 'w'); const out = stepUntil(() => !G.swim && G.sink === 0, 30, watch); step(0.5, watch); k('keyup', 'w'); step(0.8, watch);"
         " const back = [out, c.name, !!c.mix], walk = [Math.round(worst * 100) / 100, Math.round(wy * 100) / 100];"
         " put(sp); prev = null; worst = 0; wy = 0; k('keydown', 'w'); stepUntil(() => W.water(G.px + Math.sin(G.yaw) * 1.2, G.py + Math.cos(G.yaw) * 1.2) != null, 15, watch); k('keydown', ' '); k('keyup', ' ');"
         " const flew = stepUntil(() => G.air, 1, watch); stepUntil(() => !G.air, 5, watch); step(0.3, watch); k('keyup', 'w'); step(1.5, watch);"
         " const jump = [flew, G.swim, Math.round(worst * 100) / 100, Math.round(wy * 100) / 100];"
         " return { inn, still, v, depth, clip, cam, back, walk, jump }; })()")

CHECKS = [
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
      "  R.push({ d, f: Math.PI - o.rotation.y, fl: [fl.x, fl.y - y0, fl.z], fr: [fr.x, fr.y - y0, fr.z], hip: hp.y - y0, lean: Math.atan2(-up.z, up.y) * 180 / Math.PI, air: !!G.air, at: [G.px, G.py] }); };"
      " const go = (s) => { for (let i = 0; i < Math.round(s * 60); i++) { G.update(1 / 60, (ts += 1 / 60)); rec(); } };"
      " const fresh = (p) => { put(p); prev = null; R = []; }, r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100;"
      " const wrap = (a) => ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI, mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;"
      # the stance foot's slide (cm): the lower foot, the same as the frame before and within 4 cm of the lowest, its horizontal move
      " const slide = (rows) => { const lo = Math.min(...R.map((x) => Math.min(x.fl[1], x.fr[1]))); let s = 0;"
      "  for (let i = 1; i < rows.length; i++) { const p = rows[i - 1], q = rows[i], a = p.fl[1] < p.fr[1] ? 'fl' : 'fr', b = q.fl[1] < q.fr[1] ? 'fl' : 'fr';"
      "   if (a === b && q[b][1] - lo <= 0.04) s += Math.hypot(q[b][0] - p[b][0], q[b][2] - p[b][2]); } return r1(s * 100); };"
      " let p = open(70); if (!p) return ['no open ground']; const out = {};")

# Turns (the reference's facing: 90 % of a 90° turn in 0.47 s walking, a 180° in 0.67 s; snapping with the walk's heading
# took 0.17 s, a 180° in one frame), no frame turning more than 6°; the stance foot's slide over a walking 180° (the
# reference's 53 cm) and at a stop (its walk 32–39 cm); the hips' height and the lean at speed; no bone over 45° in a
# frame: at 1.4, 5 and 7 m/s (owner 2026-12-23; leaning 2.5°, 9° and 10°, the stops' slide 9, 16 and 17 cm).
_GAIT = ("(async () => { " + _H + _M +
         # (the slides are means over turns and stops started at different points of the stride: one alone varies 2–3×)
         " const turn1 = (run, key, ang, hold) => { fresh(p); if (run) k('keydown', 'Shift'); k('keydown', 'w'); go(hold); const f0 = R.at(-1).f, n0 = R.length; k('keyup', 'w'); k('keydown', key); go(1.2);"
         "  const fs = R.slice(n0).map((x) => Math.abs(wrap(x.f - f0))), i = fs.findIndex((x) => x >= 0.9 * ang), big = Math.max(...R.slice(n0).map((x, j) => (j ? Math.abs(wrap(x.f - R[n0 + j - 1].f)) : 0)));"
         "  const sl = slide(R.slice(n0, n0 + 48)); k('keyup', key); k('keyup', 'Shift'); go(0.8); return [i < 0 ? null : r2((i + 1) / 60), r1(big * 180 / Math.PI), sl]; };"
         " const turn = (run, key, ang) => { const a = [1.2, 1.27, 1.34, 1.41].map((h) => turn1(run, key, ang, h)); return [a[0][0], Math.max(...a.map((x) => x[1])), r1(mean(a.map((x) => x[2])))]; };"
         " out.t = { w90: turn(false, 'd', Math.PI / 2), w180: turn(false, 's', Math.PI), r90: turn(true, 'd', Math.PI / 2), r180: turn(true, 's', Math.PI) };"
         " const stop = (shift, hold) => { fresh(p); if (shift) k('keydown', 'Shift'); k('keydown', 'w'); go(hold); k('keyup', 'w'); k('keyup', 'Shift'); const n1 = R.length; go(1.2); return slide(R.slice(n1)); };"
         " const run = (shift, lead = 1) => { fresh(p); go(0.4); const idle = mean(R.map((x) => x.hip)); if (shift) k('keydown', 'Shift'); k('keydown', 'w'); const n0 = R.length; go(lead + 1);"
         "  const mid = R.slice(n0 + 60 * lead, n0 + 60 * lead + 48), v = r2(Math.hypot(mid.at(-1).at[0] - mid[0].at[0], mid.at(-1).at[1] - mid[0].at[1]) / 47 * 60), jump = Math.max(...R.map((x) => x.d)); k('keyup', 'w'); k('keyup', 'Shift');"
         "  return { v, hip: r2(mean(mid.map((x) => x.hip)) / idle), lean: r1(mean(mid.map((x) => x.lean))), stop: r1(mean([1.5, 1.57, 1.64, 1.71, 1.78, 1.85].map((h) => stop(shift, h + lead - 1)))), jump: r1(jump) }; };"
         # (whoever stands or walks in his way slows him, and slow he leans less: up to three stretches, until he has the speed that is asked about)
         " const free = (want, ...a) => { let x; for (let i = 0; i < 3; i++) { x = run(...a); x.tries = i + 1; if (x.v > want) break; p = open(70) || p; } return x; };"
         " out.walk1 = free(1.3, false); out.run5 = free(4.6, true, 2); out.run7 = free(6.6, true, 6); return out; })()")

# A jump: the bones' turn per 60 Hz frame, 95th percentile while in the air (the reference's 9–11°) and the largest anywhere.
_AIRQ = ("(async () => { " + _H + _M +
         " fresh(p); go(0.3); k('keydown', ' '); k('keyup', ' '); go(1.2); const a = R.filter((x) => x.air).map((x) => x.d).sort((x, y) => x - y);"
         " return [r1(a[Math.floor(0.95 * a.length)] ?? -1), r1(Math.max(...R.map((x) => x.d)))]; })()")

CHECKS += [
    dict(name="move anim: the figure turns at the reference's rate (no snap); the stop's foot slide, the hips' height and the lean at speed",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_GAIT),
         expect="(r => { const t = r.t; return [t.w90, t.r90].every((x) => x[0] > 0.4 && x[0] < 0.6) && [t.w180, t.r180].every((x) => x[0] > 0.55 && x[0] < 0.85)"
                " && Object.values(t).every((x) => x[1] < 6) && t.w180[2] <= 53"
                " && [r.walk1, r.run5, r.run7].every((x) => x.hip >= 0.965 && x.jump < 45 && x.stop <= 32) && r.walk1.v > 1.3 && r.run5.v > 4.6 && r.run7.v > 6.6 && r.walk1.lean < -1 && r.walk1.lean > -5 && r.run5.lean < -7 && r.run5.lean > -12 && r.run7.lean < -8 && r.run7.lean > -13; })(S.r)"
                " && (console.log('move anim gait', JSON.stringify(S.r)), true) || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="move anim: in a jump the bones move calmly (95th percentile per frame), and no bone jumps over 30° in a frame",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_STEPS(_AIRQ),
         expect="S.r[0] > 0 && S.r[0] <= 12 && S.r[1] <= 30 && (console.log('move anim air', JSON.stringify(S.r)), true) || (console.log(JSON.stringify(S.r)), false)"),
]
