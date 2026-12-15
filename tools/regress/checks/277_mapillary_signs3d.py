"""tools/regress checks: separate ODbL Mapillary traffic-sign layer in 3D, Section 11 attribution, and Data Hub download."""
import json
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, RUN_CLOCK, TEARDOWN, …)

# 3 real road points near Hồ Hoàn Kiếm inside `hn` (x_east, y_north ~ 149/52, 138/185, 117/-214 m from origin)
_FIXTURE = json.dumps({
    "type": "FeatureCollection",
    "version": 1,
    "built": "2026-12-15",
    "sources": ["mapillary_points"],
    "license": "ODbL 1.0",
    "license_url": "https://opendatacommons.org/licenses/odbl/1-0/",
    "attribution": "Traffic sign data: Mapillary",
    "mapillary_url": "https://www.mapillary.com",
    "cities": ["hn"],
    "count": 3,
    "features": [
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [105.8538977, 21.0295877]},
            "properties": {"qcvn": "P.127:50", "arch": "prop.sign.prohibit", "v": "regulatory--maximum-speed-limit-50--g1", "city": "hn"},
        },
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [105.8537950, 21.0307801]},
            "properties": {"qcvn": "P.102", "arch": "prop.sign.noentry", "v": "regulatory--no-entry--g1", "city": "hn"},
        },
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [105.8535938, 21.0271953]},
            "properties": {"qcvn": "R.122", "arch": "prop.sign.prohibit", "v": "regulatory--stop--g1", "city": "hn"},
        },
    ],
})

_INIT = (
    "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); "
    + RUN_CLOCK
    + " { const F = window.fetch.bind(window); const FX = " + json.dumps(_FIXTURE) + ";"
    " window.fetch = (u, o) => String(u).split('?')[0].endsWith('data/game/mapillary-signs.json')"
    " ? Promise.resolve(new Response(FX, { status: 200, headers: { 'Content-Type': 'application/json' } })) : F(u, o); }"
)

_CHECK_3D = (
    "(() => { const Q = (s) => document.querySelector(s), seen = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';"
    " const note = Q('.gm-note'), nr = note?.getBoundingClientRect(), ncs = note ? getComputedStyle(note) : null;"
    " const alpha = (c) => { const m = String(c).match(/rgba?\\(([^)]+)\\)/); return m ? +(m[1].split(',')[3] ?? 1) : 1; };"
    " const osmA = note?.querySelector('a[href*=\"openstreetmap.org/copyright\"]'), mlyA = note?.querySelector('a.mly-credit');"
    " const svg = mlyA?.querySelector('svg.mly-logo'), sr = svg?.getBoundingClientRect();"
    " Q('.gm-notesrc')?.click();"
    " const lst = Q('.gm-srclist'), mlyLi = [...(lst?.querySelectorAll('li') || [])].find((li) => /Mapillary/i.test(li.textContent));"
    " const odblA = mlyLi?.querySelector('a[href*=\"opendatacommons.org\"]'), dlA = mlyLi?.querySelector('a[href$=\"mapillary-signs.json\"][download]');"
    " const listOk = seen(lst) && !!mlyLi && !!odblA && !!dlA;"
    " document.querySelector('.gm-c')?.click();"
    " return {"
    "   signs: __game?.world?.stats?.signs?.mapillary || 0,"
    "   noteOk: seen(note) && nr.height <= 20 && alpha(ncs.backgroundColor) === 0 && nr.bottom <= innerHeight && nr.right <= innerWidth,"
    "   osmOk: !!osmA && !/Mapillary/i.test(osmA.textContent),"
    "   mlyOk: !!mlyA && /^https:\\/\\/www\\.mapillary\\.com\\/?$/.test(mlyA.href) && /Mapillary/.test(mlyA.textContent),"
    "   svgOk: !!svg && sr.width > 0 && sr.height > 0,"
    "   listOk,"
    " }; })()"
)

_CHECK_FILE = (
    "(async () => {"
    " const r1 = await fetch('data/game/mapillary-signs.json'), j1 = await r1.json();"
    " const r2 = await fetch('data/data-licences.json'), j2 = await r2.json();"
    " const ent = j2?.files?.['game/mapillary-signs.json'];"
    " return {"
    "   status: r1.status, type: j1?.type, license: j1?.license, attribution: j1?.attribution,"
    "   hasSrc: Array.isArray(j1?.sources) && j1.sources.includes('mapillary_points'),"
    "   lic: ent?.licence, conflicts: ent?.conflicts,"
    " }; })()"
)

CHECKS = [
    dict(
        name="mapillary3d: separate ODbL sign layer places signs on HN roads and shows visible Mapillary logo + link + ODbL download separate from OSM",
        url="#game=hn",
        ready="!!window.__app",
        init=_INIT,
        steps=[
            ("until", "window.__game?.world?.stats?.signs?.mapillary > 0 && !!document.querySelector('.gm-note .mly-credit')", 180000),
            ("save", "r", _CHECK_3D),
            ("js", "__game.exit()"),
            ("wait", 800, TEARDOWN),
        ],
        expect="S.r.signs >= 1 && S.r.noteOk && S.r.osmOk && S.r.mlyOk && S.r.svgOk && S.r.listOk || (console.log(JSON.stringify(S.r)), false)",
    ),
    dict(
        name="mapillary data: shipped data/game/mapillary-signs.json is valid ODbL FeatureCollection with zero licence conflicts",
        url="#an=download",
        ready=READY,
        steps=[
            ("until", "!!document.querySelector('.an-flist')", 20000),
            ("save", "f", _CHECK_FILE),
            ("save", "dl", "!!document.querySelector('.an-flist a[href=\"data/game/mapillary-signs.json\"][download]')"),
        ],
        expect="S.f.status === 200 && S.f.type === 'FeatureCollection' && S.f.license === 'ODbL 1.0'"
               " && S.f.attribution === 'Traffic sign data: Mapillary' && S.f.hasSrc"
               " && JSON.stringify(S.f.lic) === '[\"odbl\"]' && S.f.conflicts.length === 0 && S.dl"
               " || (console.log(JSON.stringify(S)), false)",
    ),
]
