"""tools/regress checks: the map's five zoom tiers (owner, 2026-12-06: "5 tiers, one style"; core/tiers.js, ext/zoombar).

The indicator names the tier at each bound (Quốc gia < 0.4 ≤ Vùng < 1.5 ≤ Tỉnh < 6 ≤ Thành phố < 30 ≤ Phố) and its
scale bar matches the scale; + and − (the buttons and the keys) jump one tier, eased, to the tier's own scale, and stop
at either end.
"""
from regress.common import *  # noqa: F401,F403

_EDGES = [0.39, 0.4, 1.49, 1.5, 5.9, 6, 29.9, 30]
_SET = ("(async () => { const A = __app, R = []; const tick = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 150)));"
        " for (const s of " + str(_EDGES) + ") { A.cam.stop(); A.cam.scale = s; A.requestDraw(); await tick(); await tick();"
        " R.push([s, document.querySelector('.zb-tier').textContent, document.querySelector('.zb-bar b').textContent, document.querySelector('#zoombar').dataset.tier]); }"
        " window.__ZT = R; })()")
_WAIT = "!__app.cam.zoomTarget && !__app.cam.flight"
# Every figure the 2.5D seam draws through a wheel zoom, frame by frame (its trace: twofive/run.js stats.trace), against
# the size law's upper bound at that frame's scale: core/scale.js uprightFit (an upright thing at most UPRIGHT_MAX_M tall
# on the law) and FIGURE_MAX_PX; off the law only what it draws at true size ("true": structures, stalls, poles). Frames
# are counted (requestAnimationFrame), not timed: ten notches three frames apart, then until the camera rests 20 frames.
_GESTURE = ("(async () => { const U = await import('./js/core/util.js'), SC = await import('./js/core/scale.js'), MD = await import('./js/ext/twofive/models.js');"
            " const A = __app, cam = A.cam, cv = document.getElementById('map'), st = A.twofive.stats, fr = () => new Promise((r) => requestAnimationFrame(() => r()));"
            " const R = A.w.grid.R, out = { n: 0, frames: 0, bad: [], worst: 0, s: [+cam.scale.toFixed(2)] };"
            " st.trace = { push(e) { if (e[6] === 'true') return; const law = MD.BOOST.m * SC.symbolPxPerM(R * cam.scale), w = e[4] || 0, len = e[5] || 0, h = e[7] || 0;"
            "   const r = e[2] / Math.min(SC.uprightFit(law, [w, h, len]), SC.FIGURE_MAX_PX / Math.max(1, w, len)); out.n++; out.worst = Math.max(out.worst, r);"
            "   if (r > 1.02 && out.bad.length < 400) out.bad.push([e[0] + ':' + e[1], +cam.scale.toFixed(2), +(e[2] * h).toFixed(1), +r.toFixed(2)]); } };"
            " const b = cv.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2;"
            " for (let k = 0; k < 10; k++) { cv.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, deltaMode: 0, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));"
            "   for (let j = 0; j < 3; j++) { A.requestDraw(); await fr(); out.frames++; } }"
            " for (let calm = 0, i = 0; calm < 20 && i < 3000; i++) { A.requestDraw(); await fr(); out.frames++; calm = !cam.moving && !cam.zoomTarget ? calm + 1 : 0; }"
            " st.trace = null; out.s.push(+cam.scale.toFixed(2)); out.worst = +out.worst.toFixed(3); const by = {};"
            " for (const q of out.bad) by[q[0]] = Math.max(by[q[0]] || 0, q[3]); out.kinds = by; out.nBad = out.bad.length; out.bad = out.bad.slice(0, 4); window.__ZG = out; })()")
_DDL = "(async () => { const U = await import('./js/core/util.js'), [x, y] = U.lonLatToMap(106.6953, 10.7770), c = __app.cam; c.stop(); c.x = x; c.y = y; c.scale = 3; __app.requestDraw(); })()"
CHECKS = [
    dict(name="zoom tiers: the indicator names the tier at each bound, + and − (buttons and keys) jump one tier to its scale",
         url="#at=4124,1513,1",
         steps=[("until", "!!document.querySelector('#zoombar .zb-tier')", 60000),
                ("js", _SET), ("until", "!!window.__ZT", 30000),
                ("js", "(() => { __app.cam.stop(); __app.cam.scale = 1; __app.requestDraw(); __app.zoombar.show(); window.__ZS = []; document.querySelector('.zb-in').click(); })()"),
                ("until", _WAIT, 60000),
                ("js", "(() => { __ZS.push(+__app.cam.scale.toFixed(3)); document.querySelector('.zb-in').click(); })()"),
                ("until", _WAIT, 60000),
                ("js", "(() => { __ZS.push(+__app.cam.scale.toFixed(3)); document.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })); })()"),
                ("until", _WAIT, 60000),
                ("js", "(() => { __ZS.push(+__app.cam.scale.toFixed(3), document.querySelector('.zb-in').disabled); window.dispatchEvent(new KeyboardEvent('keydown', { key: '-' })); })()"),
                ("until", _WAIT, 60000),
                ("js", "__ZS.push(+__app.cam.scale.toFixed(3))")],
         expect="JSON.stringify(__ZT.map((r) => r[3])) === JSON.stringify(['country', 'region', 'region', 'province', 'province', 'city', 'city', 'street'])"
                " && __ZT[1][1] === 'Vùng' && __ZT[7][1] === 'Phố' && __ZT[0][2] === '20 km' && __ZT[7][2] === '200 m'"
                " && JSON.stringify(__ZS) === JSON.stringify([3, 13, 40, false, 13])"  # (false: at the last level + is not greyed, it goes on down to the street, 290)
                " || (console.log(JSON.stringify({ ZT: __ZT, ZS: __ZS })), false)"),
    # the real buildings at s 30 (Rpx 750: theirs alone; the country tiles' houses stand below it) draw once their module and tiles land: the module's
    # arrival moved no layer's sig, so a view that settled before it never drew them (main: none at s 8 over Hà Nội)
    # (the limit is patience, not a speed: the whole check took 30 to 43 s in ten 8-core sandboxes with software GL, main 87292d39 and f05e99d3 alike;
    # the wait was 30 s until 2026-12-28 and was missed there now and then; on a Mac the buildings came in 13 s. The line TOOK says it each time)
    # (raised 0: the blocks came at the height of s 30; made at another, 7 to 9 pictures were begun and thrown away, 5 to 9 s, before they stood)
    dict(name="zoom tiers: a square's real buildings draw at s 30 over Hà Nội, the view left still",
         url="#at=4120,1510,4",
         steps=[("until", READY, 120000),
                ("js", "(() => { const c = __app.cam; c.stop(); c.x = 4120; c.y = 1510; c.scale = 30; __app.requestDraw(); })()"),
                ("js", "window.__t0 = performance.now()"),
                ("until", "__app.streets?.bldDrawn > 0 || performance.now() - __t0 > 90000", 100000),
                ("save", "r", "[__app.streets?.bldDrawn, Math.round(__app.w.grid.R * __app.cam.scale), __app.streets?.gate?.ok, __app.streets?.gate?.keys.length, Math.round(performance.now() - __t0), __app.streets?.raised]")],
         expect="(console.log(`TOOK ${(S.r[4] / 1000).toFixed(1)} s: buildings at s 30`), S.r[0] > 0 && S.r[5] === 0) || (console.log(JSON.stringify(S)), false)"),
    # (BACKLOG loop2d, after hotfix 2ff4dae: "an upright dark slab ~25x70 px near Dinh Độc Lập and an upright spindle"
    # mid-scroll in models mode: the street lamps, flags and TV antennas drawn on the figures' law, up to 68 px tall at s
    # 27; fixed by 2bc513f9 uprightFit and e47bb83d's poles at true size, with no check through a gesture until this one)
    dict(name="zoom: through a wheel zoom from s 3 into Dinh Độc Lập (models) no figure is drawn over the size law in any frame (upright things at most 2.2 m tall on it)",
         url="?twofive=1#at=4124,1513,1",
         steps=[("until", "!!(window.__app && __app.streets && __app.mapCurrent())", 120000), DAY, ("js", _DDL),
                ("until", "__app.mapCurrent() && !!__app.twofive?.layer?.tableIn", 120000),
                ("js", _GESTURE), ("until", "!!window.__ZG", 200000), ("save", "zg", "window.__ZG")],
         expect="S.zg.nBad === 0 && S.zg.n > 5000 && S.zg.s[1] > 20 || (console.log(JSON.stringify(S.zg)), false)"),
]
