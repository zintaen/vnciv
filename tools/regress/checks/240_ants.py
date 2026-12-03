"""tools/regress checks: the focused region's outline marches (render/art/ants.js, owner 2026-12-03)."""
from regress.common import *  # noqa: F401,F403

# A province, then a commune, focused at Trảng Bàng (s 4: the fine land border's zoom, so water.js strokeOnLand's cut
# to it runs too), then nothing. probe(kick): the strokes drawn and the dash offset (css px) before and after 0.4 s;
# without a kick the frames must come by themselves (main.js "selection-flow"), with Effects off a redraw is asked for.
ANTS = ("(async (kick) => { const A = __app, a = (await import('./js/render/art/ants.js')).ants, w = A.w, g = w.grid, cam = A.cam;"
        " const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), X = 4360, Y = 7085;"
        " const probe = async () => { await sleep(600); const n0 = a.n, o0 = a.offset; await sleep(400); if (kick) { A.requestDraw(); await sleep(150); } return { d: a.n - n0, o0, o1: a.offset }; };"
        " cam.stop?.(); cam.scale = 4; cam.x = X; cam.y = Y;"
        " A.selectState(w.raw.owner[g.cellAt(X, Y)], { fly: false }); A.requestDraw();"
        " const P = await probe(); A.clearSelection();"
        " A.ui.setMapToggle('communes', true); await A.communes.load();"
        " for (let i = 0; i < 100 && !A.communes.state.model; i++) await sleep(200);"
        " const c = A.communes.at(X, Y); A.communes.state.sel = c?.commune || c; A.requestDraw();"
        " const C = await probe(); A.communes.state.sel = null; A.requestDraw(); await sleep(500);"
        " const n0 = a.n; await sleep(600); A.requestDraw(); await sleep(300);"
        " window.__ANTS = { P, C, none: a.n - n0, on: a.on, sel: !!c }; })")
SHOW = " || (console.log(JSON.stringify(__ANTS)), false)"

CHECKS = [
    dict(name="2D focus: a focused province's and commune's outline marches; nothing drawn when nothing is focused",
         steps=[("js", ANTS + "(false)"), ("until", "!!window.__ANTS", 60000)],
         expect="__ANTS.sel && __ANTS.P.d > 0 && __ANTS.P.o0 !== __ANTS.P.o1 && __ANTS.C.d > 0 && __ANTS.C.o0 !== __ANTS.C.o1"
                " && __ANTS.none === 0 && !__ANTS.on" + SHOW),
    dict(name="2D focus: the outline stands still under reduced motion",
         reduced=True,
         steps=[("js", ANTS + "(true)"), ("until", "!!window.__ANTS", 60000)],
         expect="__ANTS.sel && __ANTS.P.d > 0 && __ANTS.C.d > 0 && [__ANTS.P.o0, __ANTS.P.o1, __ANTS.C.o0, __ANTS.C.o1].every((o) => o === 0)"
                " && __ANTS.none === 0" + SHOW),
]
