"""tools/regress checks: loop 2D (the 2D audit loop's merge gates: core/rules.js through web/dev/probe2d.js)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # the country's regional life (ext/people/life2d.js country(): the role-play's plan per z9 tile) never stands a kind on
    # a hex the map draws as a city tile when its catalog habitat leaves cities out (core/rules.js habitatOk; loop 2D
    # round 1: buffalo, herders and village houses on Cà Mau's and Hà Nội's city blocks, a third of the catalog figures
    # drawn there). Life at places is exempt (markets, streets: an activity's members, picked by place); a city tile
    # stands for the catalog's "city" and "town" (render/art/city.js CITY_COVER).
    dict(name="rules 2D: catalog figures on a city tile's art live in cities (no buffalo grazing on Cà Mau's blocks)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[3731.6, 8112, 40], [4131, 1511, 40], [4131, 1511, 12]]) R.push(await m.check({ x, y, s, ms: 900 })); window.__HB = R; })"),
                ("until", "!!window.__HB", 180000)],
         expect="__HB.every((r) => r.figures > 5000 && r.habitat <= 0.01 * r.figures) || (console.log(JSON.stringify(__HB.map((r) => ({ n: r.figures, h: r.habitat, at: r.habitatAt.slice(0, 4) })))), false)"),
    # the country's regional life is thinned to one figure a drawn footprint (life2d.js C_FOOT): from the region zoom on,
    # a tile's whole 3 km life disc of herds and ponds no longer piles into one grey blob (loop 2D round 1: Vinh at
    # s=3.2, 37 catalog figures in one 32 px cell; s=1, 272)
    dict(name="rules 2D: catalog figures never pile up into a blob (one a drawn footprint)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4005, 2663, 3.2], [4005, 2663, 1], [4250, 1700, 2.6]]) R.push(await m.check({ x, y, s, ms: 700, glyphs: false })); window.__CR = R; })"),
                ("until", "!!window.__CR", 180000)],
         expect="__CR.every((r) => r.figures > 3000) && __CR[0].crowd <= 20 && __CR[1].crowd <= 60 && __CR[2].crowd <= 25 || (console.log(JSON.stringify(__CR.map((r) => [r.figures, r.crowd]))), false)"),
    # road vehicles on drawn roads at the zooms between the hex roads and the square's streets too (loop 2D round 2: the
    # regional layer's cyclos circled a ring over Hà Nội's blocks at s=10–12, outside the scene square; from MID_RPX on
    # they come from the street layer's VEH mix on the drawn roads)
    dict(name="rules 2D: no road vehicle off the drawn roads round Hà Nội's old quarter (s 10, 12)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const s of [10, 12]) R.push(await m.check({ x: 4131, y: 1511, s, ms: 900, glyphs: false })); window.__OQ = R; })"),
                ("until", "!!window.__OQ", 120000)],
         expect="__OQ.every((r) => r.vehicles > 50 && r.offRoad === 0) || (console.log(JSON.stringify(__OQ.map((r) => [r.vehicles, r.offRoad, r.offRoadAt.slice(0, 3)]))), false)"),
    # planes and ships pass under the city plates too (render/map.js seeds every frame's motion declutter with the plates'
    # boxes; loop 2D round 3: traffic icons over the plates at the national and country zooms, 13 in a sweep)
    sweep("no traffic icon over a city plate at the national and country zooms",
          [dict(x=5921.4, y=4500, s=0.0907), dict(x=4056.6, y=5583.8, s=0.3), dict(x=7786.3, y=5583.8, s=0.3)],
          "F.every((f) => !f.error && f.overlaps.markers.length === 0)"),
]
