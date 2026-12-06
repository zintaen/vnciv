"""tools/regress checks: the OpenStreetMap lakes on the 2D map (ext/water2d, web/assets/map/lakes2d.json.gz).

Owner, 2026-12-04: every lake of 0.1 km² and more is drawn as water, and every layer treats it as water through the one
land mask (render/art/water.js landAt): Hồ Tây and Hồ Hoàn Kiếm were dry land under Hà Nội's city blocks, Trị An, Dầu
Tiếng and Thác Bà a river through a forest. Points well inside each lake (none on an island), then web/dev/probe2d.js at
Hồ Tây, Hoàn Kiếm and Trị An: no land-based figure and no terrain stamp on the water (overSea, stampsOverSea), with
figures drawn in the view (the precondition). In sprites mode and in models mode (?twofive=1).
"""
from regress.common import *  # noqa: F401,F403

LAKES = {"Hồ Tây": [4116.77, 1499.03], "Hồ Hoàn Kiếm": [4129.94, 1510.91], "Hồ Trị An": [4825.16, 7022.15],
         "Hồ Dầu Tiếng": [4364.4, 6887.74], "Hồ Thác Bà": [3675.27, 1064.19]}
VIEWS = [[4116.8, 1497, 12], [4129.9, 1511, 40], [4825, 7010, 3]]
_PTS = "{" + ",".join(f"'{k}':[{x},{y}]" for k, (x, y) in LAKES.items()) + "}"


def _check(mode):
    return dict(
        name=f"lakes 2D: Hồ Tây, Hoàn Kiếm, Trị An, Dầu Tiếng and Thác Bà are water, with nothing of the land's life on them [{mode}]",
        url=("?twofive=1" if mode == "models" else "") + "#at=4116.8,1497,12",
        steps=[DAY,
               ("until", "!!__app.w.lakeAt", 120000),
               ("js", "(async () => { const WT = await import('./js/render/art/water.js'), P = " + _PTS + ", land = {};"
                      " for (const [k, [x, y]] of Object.entries(P)) land[k] = WT.landAt(__app.w, x, y);"
                      " const m = await import('./dev/probe2d.js'), R = [];"
                      " for (const [x, y, s] of " + str(VIEWS) + ") { const r = await m.check({ x, y, s, ms: 900 }); R.push({ at: [x, y, s], figures: r.figures, sea: r.overSea, seaAt: r.overSeaAt, stamps: r.stamps, st: r.stampsOverSea, stAt: r.stampsOverSeaAt }); }"
                      " window.__LK = { land, R }; })()"),
               ("until", "!!window.__LK", 300000)],
        expect="Object.values(__LK.land).every((v) => v === false) && __LK.R.every((r) => r.sea === 0 && r.st === 0) && __LK.R[0].figures > 50"
               " || (console.log(JSON.stringify(__LK)), false)")


# a lake is the water: no river ribbon, bank or flow dash across it (loop 2D r7: the Đồng Nai's ribbon ran through Trị An's
# reservoir), the map's pixels on a river's line inside a lake (open water 10 css px round) within 30 of the lake 4 css px aside at 65% of them or more (the river's name, a province's line and the shore's trees cross it; the ribbon failed 85-95%) (Trị An, Dầu Tiếng,
# Thác Bà at s 3 and 6); and no city block on a lake (render/art/city.js cityGroundAt 0 at points of Hồ Tây and Trúc Bạch
# at s 12, 20, 40: the layout leaves the lake's lots out, so the city step needs no lake clip, which cut the towers on
# Hồ Tây's shore flat along the water's line)
def _ribbon(mode):
    return dict(
        name=f"lakes 2D: no river ribbon across a lake, no city block on one (Trị An, Dầu Tiếng, Thác Bà, Hồ Tây) [{mode}]",
        url=("?twofive=1" if mode == "models" else "") + "#at=4825,7010,3",
        steps=[DAY,
               ("until", "!!__app.w.lakeAt", 120000),
               ("js", "(async () => { const A = __app, w = A.w, cam = A.cam, cv = document.getElementById('map'), WT = await import('./js/render/art/water.js'), C = await import('./js/render/art/city.js'), m = await import('./dev/probe2d.js'), R = [];"
                      " for (const [x, y, s] of [[4825, 7010, 3], [4825, 7010, 6], [4364.4, 6887.7, 6], [3675.3, 1064.2, 6]]) { cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; A.requestDraw(); await m.settled(20000); for (let i = 0; i < 300 && !A.mapCurrent(); i++) await new Promise((r) => setTimeout(r, 100));"
                      " const k = cv.width / cam.w, g = Object.assign(document.createElement('canvas'), { width: cv.width, height: cv.height }).getContext('2d', { willReadFrequently: true }); g.drawImage(cv, 0, 0); const img = g.getImageData(0, 0, cv.width, cv.height).data;"
                      " const px = (sx, sy) => { const i = (Math.round(sy * k) * cv.width + Math.round(sx * k)) * 4; return [img[i], img[i + 1], img[i + 2]]; }; let n = 0, bad = 0, at = [];"
                      " for (const r of WT.riverLines(w)) { const p = r.pts; for (let j = 0; j + 3 < p.length; j += 2) { const mx = (p[j] + p[j + 2]) / 2, my = (p[j + 1] + p[j + 3]) / 2, L = Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]) || 1, nx = -(p[j + 3] - p[j + 1]) / L, ny = (p[j + 2] - p[j]) / L, d = 4 / s;"
                      " const open = (qx, qy) => { for (let a = 0; a < 8; a++) if (!w.lakeAt(qx + Math.cos(a * 0.785) * 10 / s, qy + Math.sin(a * 0.785) * 10 / s)) return false; return w.lakeAt(qx, qy); }; if (!open(mx, my) || !open(mx + nx * d, my + ny * d)) continue; const [sx, sy] = cam.toScreen(mx, my), [ax, ay] = cam.toScreen(mx + nx * d, my + ny * d); if (sx < 0 || sy < 60 || sx >= cam.w || sy >= cam.h) continue;"
                      " const c0 = px(sx, sy), c1 = px(ax, ay); n++; if (Math.abs(c0[0] - c1[0]) + Math.abs(c0[1] - c1[1]) + Math.abs(c0[2] - c1[2]) > 30) { bad++; if (at.length < 5) at.push([Math.round(sx), Math.round(sy), ...c0, ...c1]); } } }"
                      " R.push({ at: [x, y, s], n, bad, where: at }); }"
                      " const LA = w.lakeAt; w.lakeAt = null; for (const s of [12, 20, 40]) for (let i = 0; i < 400; i += 7) C.cityGroundAt(w, 4108 + (i % 20) * 0.9, 1490 + Math.floor(i / 20) * 0.9, w.grid.R * s); w.lakeAt = LA; const city = []; for (const s of [12, 20, 40]) { let n = 0, on = 0; for (let i = 0; i < 400; i++) { const x = 4108 + (i % 20) * 0.9, y = 1490 + Math.floor(i / 20) * 0.9; let deep = w.lakeAt(x, y); for (let a = 0; deep && a < 8; a++) deep = w.lakeAt(x + Math.cos(a * 0.785) * 0.5, y + Math.sin(a * 0.785) * 0.5); if (!deep) continue; n++; if (C.cityGroundAt(w, x, y, w.grid.R * s) !== 0) { on++; city.at ||= [x, y, s]; } } city.push({ s, n, on }); }"
                      " window.__RB = { R, city, cityAt: city.at }; })()"),
               ("until", "!!window.__RB", 300000)],
        expect="__RB.R.some((r) => r.n > 20) && __RB.R.every((r) => r.bad <= 0.35 * r.n) && __RB.city.every((c) => c.n > 40 && c.on === 0)"
               " || (console.log(JSON.stringify(__RB)), false)")


# a lake's islets are land (loop 2D r8, the coordinator's reading of "city art on lake islands"): the mask (lakeAt) is
# false on each with the lake round it (5 of 8 points at one of 40-180 m: Ngũ Xá is irregular), and the map draws it as
# land at s 40 (no lake colour at its centre; Ngũ Xá's houses are the real footprints, ext/world). Đảo Rùa (Tháp Rùa, 527 m²) was dropped by the lakes' 20 m
# simplification (pipeline/build/ext_water2d.py encode_rings: a hole is now simplified finer, not dropped)
ISLETS = {"Đảo Ngọc": [4129.89, 1509.89], "Đảo Rùa": [4129.82, 1511.44], "Ngũ Xá": [4123.84, 1501.32], "Châu Chử": [4122.9, 1499.91]}
_ISL = "{" + ",".join(f"'{k}':[{x},{y}]" for k, (x, y) in ISLETS.items()) + "}"
ISLETS_CHECK = dict(
    name="lakes 2D: a lake's islets are land (Hoàn Kiếm's Ngọc Sơn and Tháp Rùa, Trúc Bạch's Ngũ Xá and Châu Chử)",
    url="#at=4127,1506,40",
    steps=[DAY,
           ("until", "!!__app.w.lakeAt", 120000),
           ("js", "(async () => { const A = __app, w = A.w, cam = A.cam, cv = document.getElementById('map'), WT = await import('./js/render/art/water.js'), m = await import('./dev/probe2d.js'), P = " + _ISL + ", R = {};"
                  " for (const [k, [x, y]] of Object.entries(P)) { const rings = [0.2, 0.4, 0.6, 0.9].map((r) => { let n = 0; for (let a = 0; a < 8; a++) n += w.lakeAt(x + Math.cos(a * 0.785) * r, y + Math.sin(a * 0.785) * r) ? 1 : 0; return n; }), ring = Math.max(...rings);"
                  " cam.stop?.(); cam.scale = 40; cam.x = x; cam.y = y; A.requestDraw(); await m.settled(20000); for (let i = 0; i < 300 && !A.mapCurrent(); i++) await new Promise((r) => setTimeout(r, 100));"
                  " const d = cv.width / cam.w, [sx, sy] = cam.toScreen(x, y), g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }); g.drawImage(cv, Math.round(sx * d), Math.round(sy * d), 1, 1, 0, 0, 1, 1); const c = [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];"
                  " R[k] = { lake: !!w.lakeAt(x, y), land: WT.landAt(w, x, y), ring, rings, lakeColour: c.every((v, i) => Math.abs(v - WT.LAKE_RGB[i]) <= 12), c }; }"
                  " window.__ISL = R; })()"),
           ("until", "!!window.__ISL", 300000)],
    expect="Object.values(__ISL).every((r) => !r.lake && r.land && r.ring >= 5 && !r.lakeColour)"
           " || (console.log(JSON.stringify(__ISL)), false)")


CHECKS = [_check("sprites"), _check("models"), _ribbon("sprites"), _ribbon("models"), ISLETS_CHECK]
