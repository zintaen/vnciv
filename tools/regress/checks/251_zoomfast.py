"""tools/regress checks: a fast wheel zoom never shows a frame that mixes two zooms' styles (owner, 2026-12-06).

From s 6 over central TP.HCM, ten wheel notches 60 ms apart while every data request is held back 0-2.5 s (a slow
network: the street tiles land one by one, in any order). The map canvas is sampled every 200 ms for 12 s as a 6 × 4
grid of cells, each cell's share of the real footprints' roof colours (ext/world/footprints.js ROOFS) measured. A frame
is mixed when one cell already shows its roofs (≥ 60% of the settled share) while another still shows none (≤ 20%):
the street tiles drawn in part of the view, the city's block art in the rest (ext/world's all-or-nothing gate). A
cross-fade moves every cell together, so it is not mixed. Precondition: the settled view shows roofs (≥ 8% of a cell) in ≥ 10 cells.
"""
from regress.common import *  # noqa: F401,F403

_RUN = ("(async () => { const U = await import('./js/core/util.js'), [x, y] = U.lonLatToMap(106.6953, 10.7770), A = __app, cv = document.getElementById('map');"
        " A.cam.stop(); A.cam.x = x; A.cam.y = y; A.cam.scale = 6; A.requestDraw();"
        " const wait = async (f, ms) => { const t = performance.now(); while (!f() && performance.now() - t < ms) await new Promise((r) => setTimeout(r, 100)); };"
        " await wait(() => A.mapCurrent(), 60000); await new Promise((r) => setTimeout(r, 1500));"
        " const f0 = window.fetch; window.fetch = (u, o) => new Promise((r) => setTimeout(r, Math.random() * 2500)).then(() => f0(u, o));"
        " const sm = document.createElement('canvas'); sm.width = 96; sm.height = 64; const g = sm.getContext('2d', { willReadFrequently: true });"
        " const roofs = () => { g.drawImage(cv, 0, 0, 96, 64); const d = g.getImageData(0, 0, 96, 64).data, c = new Array(24).fill(0);"
        "   for (let i = 0; i < 96 * 64; i++) { const r = d[4 * i], gg = d[4 * i + 1], b = d[4 * i + 2];"
        "     if (r > 120 && r < 190 && r - gg > 25 && r - b > 40 && gg < 140) c[((i % 96) >> 4) + 6 * (((i / 96) | 0) >> 4)]++; }"
        "   return c.map((n) => n / 256); };"
        " const S = [], r = cv.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;"
        " for (let k = 0; k < 10; k++) { cv.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, deltaMode: 0, clientX: cx, clientY: cy, bubbles: true, cancelable: true })); await new Promise((q) => setTimeout(q, 60)); }"
        " const t0 = performance.now(); while (performance.now() - t0 < 12000) { await new Promise((q) => requestAnimationFrame(q)); S.push(roofs()); await new Promise((q) => setTimeout(q, 200)); }"
        " window.fetch = f0; await wait(() => A.mapCurrent() && A.streets.gate.ok, 60000); await new Promise((q) => setTimeout(q, 800)); const F = roofs();"
        " const on = F.map((v, i) => v >= 0.08 ? i : -1).filter((i) => i >= 0);"
        " const mixed = S.map((c, t) => [t, on.some((i) => c[i] >= 0.6 * F[i]) && on.some((i) => c[i] <= 0.2 * F[i])]).filter((m) => m[1]).map((m) => m[0]);"
        " window.__ZF = { s: +A.cam.scale.toFixed(1), cells: on.length, n: S.length, mixed, F: F.map((v) => +v.toFixed(2)) }; })()")
CHECKS = [
    dict(name="zoom fast: ten quick wheel notches into TP.HCM over a slow network never show the street tiles in part of the view and the block art in the rest",
         url="#at=4124,1513,1",
         steps=[DAY, ("until", "!!(window.__app && __app.streets && __app.mapCurrent())", 120000),
                ("js", _RUN), ("until", "!!window.__ZF", 200000)],
         expect="__ZF.s === 40 && __ZF.cells >= 10 && __ZF.n >= 20 && __ZF.mixed.length === 0 || (console.log(JSON.stringify(__ZF)), false)"),
]
