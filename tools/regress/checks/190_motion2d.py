"""tools/regress checks: motion (2D): every moving map figure faces where it goes and walkers step with the ground (web/dev/motion.js)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- motion (2D): every moving map figure faces where it goes and walkers step with the ground (web/dev/motion.js) ---
    *[dict(name=f"motion2d: map figures face their velocity, walkers step with the ground ({when})", url=f"?{q}daynight=t2026-02-10T{hh}",
           steps=[("js", f"import('./dev/motion.js').then(async (m) => {{ const F = []; for (const o of {views}) F.push(await m.frame(o)); window.__MO = F; }})"),
                  ("until", "!!window.__MO", 180000)],
           expect="((F) => { const mv = F.reduce((a, f) => a + f.moving, 0), wk = F.reduce((a, f) => a + f.walkers, 0), pr = F.reduce((a, f) => a + f.pairs, 0) || 1, bad = F.flatMap((f) => f.bad);"
                  f" return mv / pr > {mv} && wk / pr > {wk} && bad.length <= Math.max(2, mv * 0.003) && (console.log('motion2d', mv, wk, pr, bad.length), true)"
                  " || (console.log(JSON.stringify({ mv, wk, pr, bad: bad.slice(0, 20) })), false); })(window.__MO)")
      # (the floors against #48's rep rule, core/scale.js figureRep: life at places draws every S-th member, S 16-32 at
      # these zooms, and the country's plans their people and animals by 1 / rep. Floor' = floor x ((1 - f) + f / S), f
      # the moving figures' share those two draw. Measured on the PR #47 tree, sprites, Mac GPU, two runs each: with the
      # rule (REP_POW 0.75) morning mv 20683 / 21239, wk 5245 / 5292, evening mv 2386 / 2794, wk 1724 / 1763; with it
      # off (REP_POW 0, S = 1) morning 20819 / 21146, wk 5285 / 5291, evening 2392 / 2621, wk 1731 / 1763. The movers
      # here are traffic, boats, commuters, strollers and herds, none of them thinned: f (1 - 1/S) is within the run
      # noise (< 5%), so the floors stay. CI's mv 2593 and 1178 on #47 came from its first view (Hà Nội s 3) drawing at
      # half main's frame rate, render/art/water.js riverHalfWidthAt scanning every river for the city art's lots)
      # (models mode, the owner's machine: the probe matches each figure mutually nearest, web/dev/motion.js; one way
      # only it paired herd mates and the two lanes' motorbikes, ~1% bad there)
      # (floors per compared frame pair, moving and walking: a machine's frame rate sets how many pairs a run compares, so
      # absolute floors failed on software GL, CI's runners, at 1-5 pairs. Measured per pair, Mac GPU / software GL, two
      # runs each, and a third on software GL: morning 345-361 / 113-159 moving, 82-84 / 4-156 walking; evening 152-154
      # / 64-82, 62 / 13-58; models 331-334 / 32-160, 84 / 12-50. The evening check stays a known failure: at 1-5 pairs
      # a run on software GL compares frames ~1 s apart and finds 3 bad of ~200, over its max(2, 0.3%))
      for when, q, hh, views, mv, wk in [
          ("morning: traffic, boats, fields, buffalo", "", "07:30", "[{x: 4131, y: 1511, s: 3}, {x: 4131, y: 1511, s: 7}, {x: 4180, y: 1600, s: 4}, {x: 4250, y: 1700, s: 2.6}]", 50, 3),
          ("evening: strollers, parks, night markets", "", "19:30", "[{x: 4131, y: 1511, s: 5}, {x: 4131, y: 1511, s: 10}]", 30, 10),
          ("morning, models", "twofive=1&", "07:30", "[{x: 4131, y: 1511, s: 3}, {x: 4131, y: 1511, s: 7}, {x: 4180, y: 1600, s: 4}, {x: 4250, y: 1700, s: 2.6}]", 15, 5)]],
    dict(name="motion3d: role-play walkers and animals face their velocity; walk clip speed matches ground speed",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         # (at 10:00: the catalog's animals by the hour; at night only a still heron stands by the lake, the moving ones
         # sleep, and the check failed whenever the run fell at night: am 0)
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.live.crowd && __game.live.crowd.members.size > 4", 180000),
                ("js", "__game.setHour(10)"), ("wait", 1500),
                ("js", "window.dispatchEvent(new Event('blur'))"), ("wait", 300),  # (no drawn frames: the probe steps the scene at 30 fps itself)
                ("js", "fetch('assets/game/chars/chars.json').then((r) => r.json()).then((m) => { window.__cm = m; const T = [], A = [], G = __game, eye = G.world.camera.position, c0 = (Date.now() / 1000) % 86400;"
                       " for (let k = 0; k <= 120; k++) { const t = k / 30; G.world.tick(c0 + t); G.live.frame(1 / 30, c0 + t, eye);"
                       " for (const h of G.live.crowd.members) T.push([h, t, h.x, h.z, h.ry, h.speed, h.ts, h.name, h.char, h.yaw]); } window.__mt = { T, A }; })"),
                ("until", "window.__mt", 60000),
                # the animals where they are: at the start there may be one cat (the plan follows the houses and the water), so the
                # life is planned round one place of the square after another till six that walk are there with their models
                ("js", "(() => { const W = __game.world, H = __game.C.half_m - 150, P = [], c0 = performance.now() / 1000; for (let x = -H; x <= H; x += 260) for (let y = -H; y <= H; y += 260) P.push([x, y]); P.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));"
                       " let i = 0, next = 0; window.__herd = () => { const now = performance.now(); if (now > next) { next = now + 4000; window.__hp = P[i++ % P.length]; } W.view(...__hp, 2); W.tick(c0 + now / 1000);"
                       " return W.life().animals.filter((o) => o.pose && o.slot !== 'egret' && !/_lying$/.test(o.kind)).length >= 6; }; })()"),
                ("until", "__herd()", 240000),
                # (four seconds unmeasured first: the clock jumps to 10:00 here, and ducks set beside their round by it swim over to it sideways)
                ("js", "(() => { const W = __game.world, c0 = 36000; W.tick(c0); for (let k = -120; k <= 240; k++) { const t = k / 30; W.tick(c0 + t); if (k > 0) for (const o of W.life().animals) if (o.pose) __mt.A.push([o, t, ...o.pose]); } })()"),
                ("save", "r", "(() => { const D = 180 / Math.PI, ad = (a, b) => Math.abs(((((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI) * D, by = new Map();"
                              " for (const r of __mt.T) (by.get(r[0]) || by.set(r[0], []).get(r[0])).push(r);"
                              " let mov = 0, bad = 0, tbad = 0, back = 0, worst = 0, sl = [];"
                              " for (const rs of by.values()) for (let i = 0, j = 0; i < rs.length; i++) { while (j < rs.length && rs[j][1] - rs[i][1] < 0.3) j++; if (j >= rs.length) break;"
                              "  const a = rs[i], b = rs[j], dt = b[1] - a[1], dx = b[2] - a[2], dz = b[3] - a[3], v = Math.hypot(dx, dz) / dt; if (v < 0.3) continue; mov++;"
                              "  const hv = Math.atan2(dx, dz), d = ad(b[4], hv); worst = Math.max(worst, d); if (d > 30) bad++; if (ad(b[9], hv) > 20) tbad++; if (d > 90) back++;"
                              "  const c = __cm.clips[b[7]]; if (c && c.speed && ad(b[4], b[9]) < 30) sl.push((b[6] * c.speed * __cm.characters[b[8]].scale) / v); }"
                              " sl.sort((p, q) => p - q); const q = (f) => +(sl[Math.floor(f * (sl.length - 1))] || 0).toFixed(2);"
                              " let am = 0, abad = 0; const who = new Map(), at = (r) => [r[1], ...r.slice(2, 5)].map((v) => +v.toFixed(2)), ab = new Map(); for (const r of __mt.A) (ab.get(r[0]) || ab.set(r[0], []).get(r[0])).push(r);"
                              " for (const rs of ab.values()) for (let i = 0, j = 0; i < rs.length; i++) { while (j < rs.length && rs[j][1] - rs[i][1] < 0.5) j++; if (j >= rs.length) break;"
                              "  const a = rs[i], b = rs[j], dx = b[2] - a[2], dy = b[3] - a[3]; if (Math.hypot(dx, dy) / (b[1] - a[1]) < 0.1) continue; am++; if (ad(b[4], Math.atan2(dy, dx)) > 35) { abad++; const w = who.get(a[0]) || { kind: a[0].kind, n: 0, from: at(a) }; w.n++; w.to = at(b); who.set(a[0], w); } }"  # (who: which animal, how many frames, from and to [s, x, y, heading])
                              " return { members: by.size, mov, bad, back, worst: Math.round(worst), tbad, slide: [q(0.1), q(0.5), q(0.9)], animals: ab.size, am, abad, who: [...who.values()] }; })()"),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.mov > 200 && S.r.tbad <= S.r.mov * 0.04 && S.r.bad <= S.r.mov * 0.04 && S.r.back <= S.r.mov * 0.01 && S.r.slide[0] > 0.9 && S.r.slide[2] < 1.1 && S.r.am > 50 && S.r.abad <= S.r.am * 0.02"
                " && (console.log('motion3d', JSON.stringify(S.r)), true) || (console.log(JSON.stringify(S.r)), false)"),
]
