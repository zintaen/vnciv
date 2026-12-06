"""tools/regress checks: the intermediate 2.5D atlas (ext/atlas25d): the 2D map unchanged up to its old closest zoom and
without WebGL models; past it the tilted world, its zoom limit, the map switches and the label lift."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# phố cổ, Hà Nội (lon, lat → map units in the page)
GO = ("import('./js/core/util.js').then((u) => { const [x, y] = u.lonLatToMap(105.851, 21.0345); __app.cam.stop?.(); __app.cam.x = x; __app.cam.y = y; __app.requestDraw(); })")
SETTLED = "__app.atlas25d?.stats.max >= 160 && __app.atlas25d.stats.queued === 0"
ZOOM = "(() => { __app.cam.stop?.(); __app.cam.scale = Math.min(__app.cam.maxScale, %s); __app.requestDraw(); })()"

CHECKS = [
    # no models (headless software GL: the 2.5D layer's baked sprites): nothing of the 2.5D atlas, the 2D zoom limit
    dict(name="atlas25d: without the 2.5D layer's models the map is the 2D map (zoom limit 40, no lift, no world)", url="#at=4131.5,1511,1000",
         steps=[("js", GO), ("wait", 6000), ("js", ZOOM % 1000), ("wait", 1500, "without the models nothing of the 2.5D atlas may start: a window")],
         expect="__app.cam.maxScale === 40 && __app.cam.scale === 40 && !__app.lift && (__app.atlas25d?.stats.mode ?? 'off') === 'off'"
                " || (console.log(JSON.stringify({ max: __app.cam.maxScale, s: __app.cam.scale, a: __app.atlas25d?.stats })), false)"),
    dict(name="atlas25d: at the old max (40) the world is loaded but not drawn: flat, no lift", url="?twofive=1#at=4131.5,1511,1000",
         steps=[("js", GO), ("until", SETTLED, 240000), ("js", ZOOM % 40), ("until", "__app.atlas25d.stats.q === 0 && __app.atlas25d.stats.alpha === 0 && !__app.lift", 30000)],
         expect="__app.atlas25d.stats.q === 0 && __app.atlas25d.stats.alpha === 0 && !__app.lift || (console.log(JSON.stringify(__app.atlas25d.stats)), false)"),
    dict(name="atlas25d: past it the map zooms on to 160 and tilts into the world; switches decide its parts; labels stand on its ground",
         url="?twofive=1#at=4131.5,1511,1000",
         steps=[("js", GO), ("until", SETTLED, 240000), ("js", ZOOM % 160), ("until", SETTLED + " && __app.atlas25d.stats.mode === 'world'", 240000),
                ("until", "Math.abs(__app.atlas25d.q - 0.8) < 1e-9 && __app.atlas25d.stats.tiles > 4 && __app.atlas25d.stats.detail > 2 && !!__app.lift", 60000),
                ("save", "on", "(() => { const a = __app.atlas25d, W = a.world, c = __app.cam, parts = {};"
                               " for (const g of W.stream.root.children) for (const m of g.children) { const p = m.userData.part; if (p) parts[p] = (parts[p] || 0) + (m.visible ? 1 : 0); }"
                               " const L = __app.lift, x = c.x + 1, y = c.y + 1, up = L ? L(x, y) : NaN, back = L ? L.ground(x, y - up) : [NaN, NaN];"
                               " return { s: c.scale, q: a.q, mode: a.stats.mode, tiles: a.stats.tiles, streets: a.stats.detail, parts, lift: !!L, ground: Math.abs(back[1] - y) }; })()"),
                ("js", "__app.ui.setMapToggle('roads', false)"),
                ("until", "(() => { let n = 0, v = 0; for (const g of __app.atlas25d.world.stream.root.children) for (const m of g.children) if (m.userData.part === 'line1') { n++; v += m.visible ? 1 : 0; } return n > 0 && v === 0; })()", 20000),
                ("save", "off", "(() => { let n = 0, v = 0; for (const g of __app.atlas25d.world.stream.root.children) for (const m of g.children) if (m.userData.part === 'line1') { n++; v += m.visible ? 1 : 0; } return [n, v]; })()"),
                ("js", "__app.ui.setMapToggle('roads', true)"),
                ("js", ZOOM % 20), ("until", "__app.cam.maxScale === 40 && !__app.lift && __app.atlas25d.stats.q === 0", 30000), ("save", "out", "[__app.cam.maxScale, !!__app.lift, __app.atlas25d.stats.q]")],
         expect="S.on.s === 160 && Math.abs(S.on.q - 0.8) < 1e-9 && S.on.mode === 'world' && S.on.tiles > 4 && S.on.streets > 2 && S.on.lift && S.on.ground < 1e-3"
                " && (S.on.parts.line1 || 0) > 0 && S.off[0] > 0 && S.off[1] === 0 && S.out[0] === 40 && !S.out[1] && S.out[2] === 0"
                " || (console.log(JSON.stringify(S)), false)"),
    # the world shows only on loaded ground: through the band's first frames and a fast zoom-in to a place it has not
    # loaded, the drawn world's share of the view without a tile under it stays ≤ 5 % (the 2D map shows meanwhile), and
    # the blank sea plane never draws
    dict(name="atlas25d: an unloaded world never shows (band entry and a fast zoom-in to new ground: ≤ 5 % of the view without a tile)",
         url="?twofive=1#at=4131.5,1511,1000",
         steps=[("js", GO), ("until", SETTLED, 240000), ("js", ZOOM % 40), ("wait", 1500, "the band entered at 40 before the fast zoom; the zoom's cover is what is measured"),
                ("js", "import('./js/core/util.js').then(async (u) => { const A = __app, a = A.atlas25d, [x, y] = u.lonLatToMap(105.80, 21.06); let worst = 0, n = 0, sea = 0;"
                       " A.cam.x = x; A.cam.y = y; for (let k = 0; k <= 30; k++) { A.cam.stop?.(); A.cam.scale = Math.min(A.cam.maxScale, 40 * 4 ** (k / 30)); A.requestDraw();"
                       " await new Promise((r) => setTimeout(r, 150)); if (a.stats.alpha > 0.05) { n++; worst = Math.max(worst, 1 - a.stats.cover); }"
                       " for (const g of a.world?.stream.root.children || []) if (g.userData.part === 'sea' && g.visible) sea++; } window.__AZ = { worst, n, sea }; })"),
                ("until", "!!window.__AZ", 120000), ("save", "z", "window.__AZ")],
         expect="S.z.worst <= 0.05 && S.z.sea === 0 || (console.log(JSON.stringify(S.z)), false)"),
    # a deep link (or a reload) past the old max: at load the map's limit is still 40; the view waits there with a cue
    # and its progress ("Đang tải góc nhìn 2.5D… n%"), then takes up the link's zoom once the world is in (the live
    # report of 2026-12-02: #at=…,160 at phố cổ stayed on the 2D map at 40 with no sign)
    dict(name="atlas25d: a deep link past the old max waits at 40 with a loading cue, then opens at the link's zoom (160)",
         url="?twofive=1#at=4124,1513.5,160",
         init="window.__CUE = ''; setInterval(() => { const c = window.__app?.atlas25dCue?.(); if (c) window.__CUE = c; }, 100)",
         steps=[("until", "__app.cam.scale >= 150 && __app.atlas25d?.stats.mode === 'world'", 240000), ("until", "__app.cam.scale === 160 && __app.atlas25dCue() === ''", 30000),
                ("save", "r", "({ s: __app.cam.scale, cue: window.__CUE, now: __app.atlas25dCue(), mode: __app.atlas25d.stats.mode })"),
                # the world let go (an idle drop, a slow device: the limit back to 40) and built again: the link's zoom again
                # (the deploy smoke of fdfa678 on a slow runner stayed at 40 after such a drop)
                ("js", "__app.atlas25d.drop()"), ("until", "__app.cam.scale <= 40", 10000), ("save", "dropped", "__app.cam.scale"),
                ("until", "__app.cam.scale >= 150 && __app.atlas25d.stats.mode === 'world'", 240000), ("save", "back", "__app.cam.scale")],
         expect="S.r.s === 160 && S.r.cue.includes('2.5D') && S.r.cue.includes('%') && S.r.now === '' && S.r.mode === 'world' && S.dropped === 40 && S.back === 160"
                " || (console.log(JSON.stringify(S)), false)"),
]
