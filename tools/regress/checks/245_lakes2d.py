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


CHECKS = [_check("sprites"), _check("models")]
