"""tools/regress checks: a fast wheel zoom never shows a frame that mixes two zooms' styles (owner, 2026-12-06).

From s 6 over central TP.HCM, ten wheel notches 4 frames apart while every data request is held back 0-2.5 s (a slow
network: the street tiles land one by one, in any order). The map canvas is sampled every 7 frames as a 6 × 4 grid of
cells, until every held request has landed and the view is drawn and still for 5 samples (at least 40, at most 600), each cell's share of the real footprints' roof colours (ext/world/footprints.js ROOFS) measured. A frame
is mixed when one cell already shows its roofs (≥ 60% of the settled share) while another still shows none (≤ 20%):
the street tiles drawn in part of the view, the city's block art in the rest (ext/world's all-or-nothing gate). A
cross-fade moves every cell together, so it is not mixed. Frames are counted, not timed: on a slow machine (software
GL, CI) a 12 s window held 1-17 samples, under the n >= 20 floor, and the settled read came 800 ms after the gate. Precondition: the settled view shows roofs (≥ 6% of a cell: measured 2026-12-26 at 0.08: 13 cells over 130 frames on main, 9 over 45 on wt/next-traffic, neither ever mixed) in ≥ 10 cells.
"""
from regress.common import *  # noqa: F401,F403

_RUN = ("(async () => { const U = await import('./js/core/util.js'), [x, y] = U.lonLatToMap(106.6953, 10.7770), A = __app, cv = document.getElementById('map');"
        " A.cam.stop(); A.cam.x = x; A.cam.y = y; A.cam.scale = 6; A.requestDraw();"
        " const wait = async (f, ms) => { const t = performance.now(); while (!f() && performance.now() - t < ms) await new Promise((r) => setTimeout(r, 100)); };"
        " await wait(() => A.mapCurrent(), 60000); await new Promise((r) => setTimeout(r, 1500));"
        " const f0 = window.fetch; let held = 0; window.fetch = (u, o) => { held++; return new Promise((r) => setTimeout(r, Math.random() * 2500)).then(() => f0(u, o)).finally(() => held--); };"
        " const sm = document.createElement('canvas'); sm.width = 96; sm.height = 64; const g = sm.getContext('2d', { willReadFrequently: true });"
        " const roofs = () => { g.drawImage(cv, 0, 0, 96, 64); const d = g.getImageData(0, 0, 96, 64).data, c = new Array(24).fill(0);"
        "   for (let i = 0; i < 96 * 64; i++) { const r = d[4 * i], gg = d[4 * i + 1], b = d[4 * i + 2];"
        "     if (r > 120 && r < 190 && r - gg > 25 && r - b > 40 && gg < 140) c[((i % 96) >> 4) + 6 * (((i / 96) | 0) >> 4)]++; }"
        "   return c.map((n) => n / 256); };"
        " const S = [], r = cv.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;"
        " const fr = (n) => new Promise((q) => { let k = n; const f = () => (--k > 0 ? requestAnimationFrame(f) : q()); A.requestDraw(); requestAnimationFrame(f); });"
        " for (let k = 0; k < 10; k++) { cv.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, deltaMode: 0, clientX: cx, clientY: cy, bubbles: true, cancelable: true })); await fr(4); }"
        " for (let calm = 0; S.length < 40 || calm < 5 && S.length < 600; ) { await fr(1); S.push(roofs()); calm = !held && A.mapCurrent() && A.streets.gate.ok && !A.cam.moving ? calm + 1 : 0; await fr(6); }"
        " window.fetch = f0; await wait(() => A.mapCurrent() && A.streets.gate.ok, 60000); await fr(30); const F = roofs();"
        " const on = F.map((v, i) => v >= 0.06 ? i : -1).filter((i) => i >= 0);"
        " const mixed = S.map((c, t) => [t, on.some((i) => c[i] >= 0.6 * F[i]) && on.some((i) => c[i] <= 0.2 * F[i])]).filter((m) => m[1]).map((m) => m[0]);"
        " window.__ZF = { s: +A.cam.scale.toFixed(1), cells: on.length, n: S.length, mixed, F: F.map((v) => +v.toFixed(2)) }; })()")
CHECKS = [
    dict(name="zoom fast: ten quick wheel notches into TP.HCM over a slow network never show the street tiles in part of the view and the block art in the rest",
         url="#at=4124,1513,1",
         steps=[DAY, ("until", "!!(window.__app && __app.streets && __app.mapCurrent())", 120000),
                ("js", _RUN), ("until", "!!window.__ZF", 400000), ("save", "zf", "window.__ZF")],  # (saved: printed with a failure, whatever the console)
         expect="S.zf.s === 40 && S.zf.cells >= 10 && S.zf.n >= 20 && S.zf.mixed.length === 0 || (console.log(JSON.stringify(S.zf)), false)"),
]
