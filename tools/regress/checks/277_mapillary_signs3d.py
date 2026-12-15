"""tools/regress checks: unmocked nationwide sharded ODbL Mapillary layer in 3D, Section 11 attribution, and Data Hub download."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, RUN_CLOCK, TEARDOWN, …)

_INIT = (
    "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); "
    + RUN_CLOCK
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
    " const firstShard = Array.isArray(j1?.shards) ? j1.shards[0] : null;"
    " let s0 = null;"
    " if (firstShard) {"
    "   const rs = await fetch('data/game/' + firstShard.file);"
    "   const ab = await rs.arrayBuffer(), u8 = new Uint8Array(ab);"
    "   const dec = (u8[0] === 0x1f && u8[1] === 0x8b)"
    "     ? await new Response(new Blob([ab]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()"
    "     : ab;"
    "   s0 = JSON.parse(new TextDecoder().decode(dec));"
    " }"
    " const r2 = await fetch('data/data-licences.json'), j2 = await r2.json();"
    " const ent = j2?.files?.['game/mapillary-signs.json'];"
    " return {"
    "   status: r1.status, type: j1?.type, license: j1?.license, attribution: j1?.attribution,"
    "   count: j1?.count || 0, shardCount: j1?.shards?.length || 0,"
    "   s0Ok: !!s0 && s0.type === 'FeatureCollection' && s0.license === 'ODbL 1.0' && s0.count === s0.features?.length && s0.count > 0,"
    "   hasSrc: Array.isArray(j1?.sources) && j1.sources.includes('mapillary_points'),"
    "   lic: ent?.licence, conflicts: ent?.conflicts,"
    " }; })()"
)

CHECKS = [
    dict(
        name="mapillary3d: unmocked sharded ODbL layer places real signs on HN roads and shows Mapillary logo + link + ODbL download separate from OSM",
        url="#game=hn",
        ready="!!window.__app",
        init=_INIT,
        steps=[
            ("until", "window.__game?.world?.stats?.signs?.mapillary >= 50 && !!document.querySelector('.gm-note .mly-credit')", 180000),
            ("save", "r", _CHECK_3D),
            ("js", "__game.exit()"),
            ("wait", 800, TEARDOWN),
        ],
        expect="S.r.signs >= 50 && S.r.noteOk && S.r.osmOk && S.r.mlyOk && S.r.svgOk && S.r.listOk || (console.log(JSON.stringify(S.r)), false)",
    ),
    dict(
        name="mapillary data: shipped sharded mapillary-signs.json + .geojson.gz decompresses to valid ODbL FeatureCollection with zero licence conflicts",
        url="#an=download",
        ready=READY,
        steps=[
            ("until", "!!document.querySelector('.an-flist')", 20000),
            ("save", "f", _CHECK_FILE),
            ("save", "dl", "!!document.querySelector('.an-flist a[href=\"data/game/mapillary-signs.json\"][download]')"),
        ],
        expect="S.f.status === 200 && S.f.type === 'FeatureCollection' && S.f.license === 'ODbL 1.0'"
               " && S.f.attribution === 'Traffic sign data: Mapillary' && S.f.hasSrc"
               " && S.f.count > 100000 && S.f.shardCount >= 50 && S.f.s0Ok"
               " && JSON.stringify(S.f.lic) === '[\"odbl\"]' && S.f.conflicts.length === 0 && S.dl"
               " || (console.log(JSON.stringify(S)), false)",
    ),
]
