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
                " && JSON.stringify(__ZS) === JSON.stringify([3, 13, 40, true, 13])"
                " || (console.log(JSON.stringify({ ZT: __ZT, ZS: __ZS })), false)"),
    # the real buildings in a square at s 8 (Rpx 200: the veil whole) draw once their module and tiles land: the module's
    # arrival moved no layer's sig, so a view that settled before it never drew them (main: none at s 8 over Hà Nội)
    dict(name="zoom tiers: a square's real buildings draw at s 8 over Hà Nội within 30 s, the view left still",
         url="#at=4120,1510,4",
         steps=[("until", READY, 120000),
                ("js", "(() => { const c = __app.cam; c.stop(); c.x = 4120; c.y = 1510; c.scale = 8; __app.requestDraw(); })()"),
                ("js", "window.__t0 = performance.now()"),
                ("until", "__app.streets?.bldDrawn > 0 || performance.now() - __t0 > 30000", 40000),
                ("save", "r", "[__app.streets?.bldDrawn, Math.round(__app.w.grid.R * __app.cam.scale), __app.streets?.gate?.ok, __app.streets?.gate?.keys.length, Math.round(performance.now() - __t0)]")],
         expect="S.r[0] > 0 || (console.log(JSON.stringify(S)), false)"),
]
