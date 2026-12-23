"""tools/regress checks: motion (stream 'motion'): the role-play's locals face where they walk, their clip covers the ground (no."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- motion (stream "motion"): the role-play's locals face where they walk, their clip covers the ground (no
    # moonwalk, no foot slide), animals face the way they stroll; game/motion.test.mjs checks the position functions.
    # Over 0.3 s windows of a member moving > 0.3 m/s: its heading (the target) within 20° of where it goes and the drawn
    # (smoothed, turning) yaw within 30°, each in ≥ 96 % (a crowd's sidestep round another walker, world/place.js separate,
    # and turning round at a sidewalk's end are the rest), facing back ≤ 1 %; clip × timeScale / ground speed 10th–90th
    # percentile in 0.9–1.1 outside turns (turning, the stride shortens by design: chars.js Crowd); animals ≤ 2 % off
    # 35°. The probe steps the scene itself at 30 fps (world.tick + live.frame, no drawing: headless software GL draws
    # ~1 fps, and the role-play caps dt at 0.1 s) ---
    # --- gait transitions (p3d-gait): the player's figure through starts, walk → run → sprint → walk → stop, and a run from rest
    # (1.4, 5, 7 m/s), six rounds of different lengths (so the stops fall at different phases), stepped at 60 fps of game
    # time with the role-play's build-up and inertia (logic.js footPace, glide TAU 0.083 s); no drawing. Each frame
    # the foot nearer the ground, if it was that foot the frame before and both frames ≤ 2 cm over the idle foot height,
    # adds its horizontal move to the slip. chars.js gaitMix keeps every striding clip in one phase and eases the weights:
    # a start ends the slide of the stop before it (standing between them, the idle sway decided by its phase whether the
    # support foot changed: worst 41.6 or, both added up, 45.3 on the same walk).
    # 525 cm over the 41 s (start 20, stop 18-31 per transition: the idle pose settling in), 635 (worst 36) with the sprint clip's
    # run ↔ sprint blend; 829 over 59 s (worst 42) at the paces of 2026-12-23; before it, cross-fades from clip time 0 at the old clip's timeScale: 1012 cm ---
    dict(name="motion3d: the player's gait starts, stops and switches walk / run with planted feet (support-foot slip)",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.me && __game.me.userData.char", 60000),
                ("js", "window.dispatchEvent(new Event('blur'))"), ("wait", 300),  # (no drawn frames: the probe moves the figure itself)
                ("save", "g", "(async () => { const L = await import('./js/ext/game/logic.js'), G = __game, o = G.me, c = o.userData.char, dt = 1 / 60, TAU = 0.083, S = [], r = { v: 0, t: 0 };"
                              " const foot = (n) => { const b = o.getObjectByName(n); b.updateWorldMatrix(true, false); const e = b.matrixWorld.elements; return [e[12], e[13], e[14]]; };"
                              " o.rotation.set(0, 0, 0); c.play('idle', 0); const y0 = o.position.y; let z = o.position.z, v = 0;"
                              " const plan = [1.5, 1.37, 1.21, 1.13, 1.43, 1.29].flatMap((w) => [[0, 0.6], ['walk', w], ['run', w + 3], ['walk', w * 0.9], [0, 0.6], ['run', w], [0, 0.5]]);"
                              " for (const [want, secs] of plan) for (let i = 0; i < Math.round(secs / dt); i++) {"
                              "  const sp = want ? L.footPace(r, [1.4, 5, 7], want === 'run', v, dt) : (r.v = r.t = 0); v += (sp - v) * (1 - Math.exp(-dt / TAU)); if (v < 0.05 && !want) v = 0;"
                              "  z += v * dt; o.position.z = z; c.move(v); c.update(dt); S.push([foot('foot_L'), foot('foot_R'), v]); }"
                              " const rest = Math.min(S[0][0][1], S[0][1][1]) - y0; let tot = 0, worst = 0, run = 0, last = -1;"
                              " for (let i = 1; i < S.length; i++) { const a = S[i - 1], b = S[i]; if (!a[2] && b[2]) last = -1; const f = b[0][1] <= b[1][1] ? 0 : 1, fa = a[0][1] <= a[1][1] ? 0 : 1;"
                              "  if (f === fa && a[f][1] - y0 < rest + 0.02 && b[f][1] - y0 < rest + 0.02) { const d = Math.hypot(b[f][0] - a[f][0], b[f][2] - a[f][2]); tot += d; run = last === f ? run + d : d; worst = Math.max(worst, run); last = f; } else last = -1; }"
                              " return { frames: S.length, slip: +(100 * tot).toFixed(1), worst: +(100 * worst).toFixed(1) }; })()"),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.g.frames > 2400 && S.g.slip < 900 && S.g.worst < 45 && (console.log('gait', JSON.stringify(S.g)), true) || (console.log(JSON.stringify(S.g)), false)"),
    # --- gait cadence (p3d-gait): the player's walk (1.4 m/s) steps about twice a second, the run (5 m/s), the sprint
    # (7 m/s) and fun mode's walk (4.7) 3 to 4 times, with a stride that grows with the speed, as people's do, not a clip
    # sped up (9.3 m/s was 6.5 steps/s of 1.4 m before the sprint clip, chars.py k_sprint). 3 s at each speed after 1 s to settle, 60 fps of
    # game time; a step = the support foot changing (the lower foot ≤ 2 cm over the idle foot height) ---
    dict(name="motion3d: the player steps ~2 times a second walking, 3 to 4 running; the stride grows with the speed",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.me && __game.me.userData.char", 60000),
                ("js", "window.dispatchEvent(new Event('blur'))"), ("wait", 300),
                ("save", "c", "(() => { const G = __game, o = G.me, c = o.userData.char, dt = 1 / 60, out = {};"
                              " const fy = (n) => { const b = o.getObjectByName(n); b.updateWorldMatrix(true, false); return b.matrixWorld.elements[13]; };"
                              " o.rotation.set(0, 0, 0); c.play('idle', 0); c.update(dt); const y0 = o.position.y, rest = Math.min(fy('foot_L'), fy('foot_R')) - y0;"
                              " for (const v of [1.4, 4.7, 5, 7]) { let n = 0, last = -1, t0 = null, t1 = 0;"
                              "  for (let i = 0; i < 240; i++) { o.position.z += v * dt; c.move(v); c.update(dt); if (i < 60) continue;"
                              "   const l = fy('foot_L') - y0, r = fy('foot_R') - y0, f = l <= r ? 0 : 1;"
                              "   if (Math.min(l, r) < rest + 0.02 && f !== last) { if (last >= 0) { n++; t0 ??= i * dt; t1 = i * dt; } else t0 = i * dt; last = f; } }"
                              "  const sps = n / (t1 - t0); out[v] = { sps: +sps.toFixed(2), step: +(v / sps).toFixed(2) }; } return out; })()"),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.c[1.4].sps > 1.6 && S.c[1.4].sps < 2.3 && [4.7, 5, 7].every((v) => S.c[v].sps > 2.9 && S.c[v].sps < 4) && S.c[1.4].step < S.c[5].step && S.c[7].step > S.c[5].step + 0.3"
                " && (console.log('cadence', JSON.stringify(S.c)), true) || (console.log(JSON.stringify(S.c)), false)"),
]

# --- fun mode's run key, 12 m/s (the reference's: 3.5 steps a second of 3.4 m, measured on its own feet): with people-fun
# loaded (chars.js loadPart: the dash) the sprint lengthens into the dash, feet planted. 9.3 → 12 → 9.3 m/s and a stop,
# stepped at 60 fps of game time as above: the support-foot slip, and the cadence over 3 s at 12 ---
CHECKS.append(dict(name="motion3d: at fun mode's 12 m/s the player's dash steps ~3.5 times a second, the support foot planted",
     url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
     steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.me && __game.me.userData.char", 60000),
            ("js", "window.dispatchEvent(new Event('blur'))"), ("wait", 300),
            ("save", "d", "(async () => { const G = __game, o = G.me, c = o.userData.char, dt = 1 / 60, TAU = 0.083, S = [];"
                          " o.userData.anim(0, 0, false, { v: 12 }); for (let i = 0; i < 300; i++) { try { c.action('dash'); break; } catch { await new Promise((ok) => setTimeout(ok, 100)); } }"
                          " const foot = (n) => { const b = o.getObjectByName(n); b.updateWorldMatrix(true, false); const e = b.matrixWorld.elements; return [e[12], e[13], e[14]]; };"
                          " o.rotation.set(0, 0, 0); c.play('idle', 0); c.update(dt); const y0 = o.position.y; let z = o.position.z, v = 0, n = 0, last = -1, t0 = null, t1 = 0, i = 0;"
                          " const rest = Math.min(foot('foot_L')[1], foot('foot_R')[1]) - y0;"
                          " for (const [want, secs] of [[9.3, 1.5], [12, 4], [9.3, 1.5], [0, 1]]) for (let j = 0; j < Math.round(secs / dt); j++, i++) {"
                          "  v += (want - v) * (1 - Math.exp(-dt / TAU)); if (v < 0.05 && want === 0) v = 0; z += v * dt; o.position.z = z; c.move(v); c.update(dt); const f = [foot('foot_L'), foot('foot_R')]; S.push(f);"
                          "  if (want === 12 && j >= 60) { const l = f[0][1] - y0, r = f[1][1] - y0, s = l <= r ? 0 : 1; if (Math.min(l, r) < rest + 0.02 && s !== last) { if (last >= 0) { n++; t0 ??= i * dt; t1 = i * dt; } else t0 = i * dt; last = s; } } }"
                          " let tot = 0, worst = 0, run = 0, lf = -1;"
                          " for (let q = 1; q < S.length; q++) { const a = S[q - 1], b = S[q], f = b[0][1] <= b[1][1] ? 0 : 1, fa = a[0][1] <= a[1][1] ? 0 : 1;"
                          "  if (f === fa && a[f][1] - y0 < rest + 0.02 && b[f][1] - y0 < rest + 0.02) { const d = Math.hypot(b[f][0] - a[f][0], b[f][2] - a[f][2]); tot += d; run = lf === f ? run + d : d; worst = Math.max(worst, run); lf = f; } else lf = -1; }"
                          " const sps = n / (t1 - t0); return { dash: [...c.mix].some((a) => a.getClip().name === 'dash'), sps: +sps.toFixed(2), step: +(12 / sps).toFixed(2), slip: +(100 * tot).toFixed(1), worst: +(100 * worst).toFixed(1) }; })()"),
            ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
     expect="S.d.sps > 3.2 && S.d.sps < 3.9 && S.d.slip < 200 && S.d.worst < 45 && (console.log('dash', JSON.stringify(S.d)), true) || (console.log(JSON.stringify(S.d)), false)"))
