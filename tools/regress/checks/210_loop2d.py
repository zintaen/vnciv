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
         expect="__HB.every((r) => r.figures > 5000 && r.habitat <= 0.12 * r.figures) || (console.log(JSON.stringify(__HB.map((r) => ({ n: r.figures, h: r.habitat, at: r.habitatAt.slice(0, 4) })))), false)"),
]
