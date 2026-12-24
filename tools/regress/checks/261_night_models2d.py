"""tools/regress checks: the 2D map's models at dusk and night are never darker than the map under them (loop 2D: people,
trucks and boxy vehicles read as near-black silhouettes at dusk and night).

Models mode (?twofive=1). At each view and hour the 2.5D layer's own canvas is read right after it renders
(twofive/layer.js end), its opaque pixels' luminance taken (p10, p50): as drawn, and with the light of 10:00 on the very
same models (layer.js begin's sun and night). The map's night shade dims the map to 1 − NIGHT_A × nightness at the view
(ext/daynight/sun.js); the models' p10 and p50 must keep at least that share of their day values, less 0.05. (The day's
picture was another hour's street before, 10:00's, with other vehicles and people in it: the same models passed or failed
by the mix, 2026-12-24.) Frames are counted (requestAnimationFrame), not timed; the pictures wait until every model the
view asks for is in (the layer's need() turned none away for 6 frames in a row), and are taken again, up to 40 s, until
they hold the 1000 pixels the check asks for (the streets' data late).
"""
from regress.common import *  # noqa: F401,F403

_RUN = ("(async () => { const U = await import('./js/core/util.js'), SUN = await import('./js/ext/daynight/sun.js'), A = __app, cam = A.cam;"
        " const fr = () => new Promise((r) => { A.requestDraw(); requestAnimationFrame(() => r()); }), out = [];"
        " const clock = (iso) => { Date.now = () => Date.parse(iso); A.emit?.('clock'); };"
        " const grab = async () => { const L = A.twofive.layer, end = L.end; let got = null;"
        "   L.end = function () { const r = end.apply(this, arguments); const c = document.createElement('canvas'); c.width = L.canvas.width; c.height = L.canvas.height;"
        "     const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(L.canvas, 0, 0); got = g.getImageData(0, 0, c.width, c.height).data; return r; };"
        "   for (let i = 0; i < 4 || (!got && i < 300); i++) await fr(); L.end = end; const v = [];"
        "   for (let i = 0; got && i < got.length; i += 4) if (got[i + 3] > 240) v.push(0.2126 * got[i] + 0.7152 * got[i + 1] + 0.0722 * got[i + 2]);"
        "   v.sort((a, b) => a - b); const q = (f) => v[Math.floor(f * (v.length - 1))] || 0; return { n: v.length, p10: q(0.1), p50: q(0.5) }; };"
        " while (!A.twofive?.layer) await fr();"
        " for (const [lon, lat, s, iso] of [[105.8522, 21.0285, 10, '2026-06-15T11:40:00Z'], [105.8522, 21.0285, 10, '2026-06-15T14:30:00Z'], [106.6953, 10.777, 27, '2026-06-15T14:30:00Z']]) {"
        "   const [x, y] = U.lonLatToMap(lon, lat); cam.stop(); cam.x = x; cam.y = y; cam.scale = s;"
        "   const L = A.twofive.layer, begin = L.begin; let noon = null;"
        "   clock('2026-06-15T03:00:00Z'); L.begin = function (c, o) { noon = { sun: o.sun, night: o.night }; return begin.call(this, c, o); }; while (!noon) await fr(); L.begin = begin; clock(iso);"
        "   const byDay = async () => { L.begin = function (c, o) { return begin.call(this, c, { ...o, ...noon }); }; const r = await grab(); L.begin = begin; return r; }, need = L.need; let miss = 0; L.need = (...q) => { const r = need(...q); if (!r) miss++; return r; };"
        "   for (let i = 0, k = 0; k < 3 && i < 3000; i++) { miss = 0; await fr(); await fr(); k = A.mapCurrent() && !miss && A.twofive.stats.drawn >= 300 ? k + 1 : 0; if (!k) await new Promise((r) => setTimeout(r, 50)); }"
        "   L.need = need;"
        "   let d = await byDay(); for (let i = 0; i < 40 && !(d.n > 1000); i++) { await new Promise((r) => setTimeout(r, 1000)); d = await byDay(); } const h = await grab(), night = SUN.nightness(SUN.elevationAt(lat, lon, SUN.sunState(Date.now())));"
        "   out.push({ at: [lon, lat, s, iso], keep: +(1 - SUN.NIGHT_A * night).toFixed(3), n: [d.n, h.n], p10: +(h.p10 / d.p10).toFixed(3), p50: +(h.p50 / d.p50).toFixed(3) }); }"
        " window.__NL = out; })()")
CHECKS = [
    dict(name="night 2D (models): at dusk and night the models keep at least the map's own light share (Hà Nội s 10 dusk and night, TP.HCM s 27 night)",
         url="?twofive=1#at=4124,1513,1",
         steps=[("until", "!!(window.__app && __app.streets && __app.mapCurrent())", 120000), DAY,
                ("js", _RUN), ("until", "!!window.__NL", 300000), ("save", "nl", "window.__NL")],
         expect="S.nl.length === 3 && S.nl.every((r) => r.n[0] > 1000 && r.n[1] > 1000 && r.p10 >= r.keep - 0.05 && r.p50 >= r.keep - 0.05) || (console.log(JSON.stringify(S.nl)), false)"),
]
