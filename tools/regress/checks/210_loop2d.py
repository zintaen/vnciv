"""tools/regress checks: loop 2D (the 2D audit loop's merge gates: core/rules.js through web/dev/probe2d.js)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # the country's regional life (ext/people/life2d.js country(): the role-play's plan per z9 tile) never stands a kind on
    # a hex the map draws as a city tile when its catalog habitat leaves cities out (core/rules.js habitatOk; loop 2D
    # round 1: buffalo, herders and village houses on Cà Mau's and Hà Nội's city blocks, a third of the catalog figures
    # drawn there). What remains is the life at places (markets, streets: picked by place, not by land cover).
    dict(name="rules 2D: catalog figures on a city tile's art live in cities (no buffalo grazing on Cà Mau's blocks)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[3731.6, 8112, 40], [4131, 1511, 40], [4131, 1511, 12]]) R.push(await m.check({ x, y, s, ms: 900 })); window.__HB = R; })"),
                ("until", "!!window.__HB", 180000)],
         expect="__HB.every((r) => r.figures > 300 && r.habitat <= 0.13 * r.figures) || (console.log(JSON.stringify(__HB.map((r) => ({ n: r.figures, h: r.habitat, at: r.habitatAt.slice(0, 4) })))), false)"),
    # the country's regional life is thinned to one figure a drawn footprint (life2d.js C_FOOT): from the region zoom on,
    # a tile's whole 3 km life disc of herds and ponds no longer piles into one grey blob (loop 2D round 1: Vinh at
    # s=3.2, 37 catalog figures in one 32 px cell; s=1, 272)
    dict(name="rules 2D: catalog figures never pile up into a blob (one a drawn footprint)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4005, 2663, 3.2], [4005, 2663, 1], [4250, 1700, 2.6]]) R.push(await m.check({ x, y, s, ms: 700, glyphs: false })); window.__CR = R; })"),
                ("until", "!!window.__CR", 180000)],
         expect="__CR.every((r) => r.figures > 3000) && __CR[0].crowd <= 20 && __CR[1].crowd <= 60 && __CR[2].crowd <= 25 || (console.log(JSON.stringify(__CR.map((r) => [r.figures, r.crowd]))), false)"),
    # buildings and structures never above their true size, in models mode (the owner's machine runs it; the headless
    # default is the baked sprites, where these models are not baked and nothing showed): over TP.HCM and Hà Nội from the
    # region zoom in, through wheel steps and a pan (loop 2D hotfix: the country plan's tube houses on the figures' size
    # law, 150-200 px each, one blue mass over the city plate)
    dict(name="rules 2D (models): buildings and structures at their true size over TP.HCM and Hà Nội, through zoom steps and a pan",
         url="?twofive=1",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4575, 7222, 3], [4575, 7222, 6], [4575, 7222, 12], [4600, 7240, 12], [4131, 1511, 6], [4131, 1511, 40], [4150, 1530, 40]]) R.push(await m.check({ x, y, s, ms: 700, glyphs: false })); window.__BG = R; })"),
                ("until", "!!window.__BG", 240000)],
         expect="__BG.every((r) => r.lawBuild === 0 && r.bigTrue <= 3) || (console.log(JSON.stringify(__BG.map((r) => [r.Rpx, r.lawBuild, r.bigTrue]))), false)"),
]

# Every rules-2D gate in models mode too (?twofive=1: the 3D models, the owner's machine), not only the baked sprites the
# headless default draws: the law-sized buildings over TP.HCM were invisible in sprites mode, so no gate saw them.
def _models(checks):
    out = []
    for c in checks:
        if not c["name"].startswith("rules 2D") or "(models" in c["name"] or "twofive=1" in c.get("url", ""):
            continue
        u = c.get("url", "")
        out.append({**c, "name": c["name"] + " [models]", "url": "?twofive=1" + ("&" + u[1:] if u.startswith("?") else u)})
    return out


def _battery():
    import importlib.util
    from pathlib import Path
    spec = importlib.util.spec_from_file_location("regress.checks._battery_for_models", Path(__file__).with_name("020_battery.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m.CHECKS


CHECKS += _models(_battery() + CHECKS)
