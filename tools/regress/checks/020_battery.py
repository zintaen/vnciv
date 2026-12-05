"""tools/regress checks: battery."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- battery ---
    idle("idle: home stops drawing when the window loses focus and wakes on focus", ""),
    # the system's reduced-motion setting is the Effects default (off, still map); turning Effects on is honoured
    dict(name="reduced motion: Effects start off and still; switching Effects on brings the motion back", url="", reduced=True, init=CLOCK,
         steps=[("wait", 3000, "a load's own frames end before the still map is counted"), ("save", "off", "__app.ui.mapToggles().find((x) => x.id === 'motion').on"),
                ("js", f"({FRAMES})(2000).then((n) => window.__R0 = n)"), ("until", "window.__R0 != null", 10000),
                ("js", "__app.ui.setMapToggle('motion', true)"), ("until", "!document.documentElement.classList.contains('no-motion')", 10000),
                ("js", f"({FRAMES})(2000).then((n) => window.__R1 = n)"), ("until", "window.__R1 != null", 10000)],
         expect="S.off === false && window.__R0 <= 1 && window.__R1 >= 20 && document.documentElement.classList.contains('no-motion') === false || (console.log(S.off, __R0, __R1), false)"),
    # opened from the address bar the document has no focus yet (hasFocus() false): motion still runs with no input
    dict(name="first load moves with no input even while the address bar holds focus", url="",
         init=CLOCK + ";Document.prototype.hasFocus = () => false",
         steps=[("wait", 3000, "a load's own frames end before the motion's are counted"), ("js", f"({FRAMES})(2000).then((n) => window.__F = n)"), ("until", "window.__F != null", 10000)],
         expect="window.__F >= 20 || (console.log('frames', __F), false)"),
    # traffic (planes, ships, trains) is what animates over a lens (on by default)
    idle("idle: a lens stops drawing when unfocused and wakes on focus", "#lens=density&layers=traffic"),
    idle("idle: wildlife (close, migrating flocks) stops drawing when unfocused and wakes on focus", "#layers=wildlife&at=4480,1940,3"),
    idle("idle: the streets' shared traffic (world core, Hà Nội close up) stops drawing when unfocused and wakes on focus", "#at=4131.5,1511,1000", live="__app.streets.shown > 1"),
    dict(name="world core: inside a scene square at street zoom the city art fades under the veil (smoothly by zoom) and the real streets and shared traffic show",
         url="#at=4131.5,1511,1000",
         steps=[("until", "__app.streets?.scenes.get('hn')?.state === 2 && Math.max(__app.streets.shown, __app.twofive?.shown ?? 0) > 100"),  # (past the sim's catch-up, when one placeholder counts)
                ("js", "import('./js/ext/world/index.js').then((m) => { window.__V = [100, 110, 140, 170, 1000].map(m.veilAlpha); })"), ("until", "!!window.__V")],
         expect="__app.staticLayers().find((l) => l.id === 'streets').z > 60 && __V[0] === 0 && __V[1] === 0 && __V[2] > 0 && __V[2] < 1 "
                "&& __V[3] === 1 && __V[4] === 1 && Math.max(__app.streets.shown, __app.twofive?.shown ?? 0) > 100 || (console.log(JSON.stringify(window.__V), __app.streets?.shown), false)"),  # (the 2.5D layer, ext/twofive, draws the shared traffic where it runs)
    # the world's invariants (web/js/core/rules.js) through the 2D probe (web/dev/probe2d.js) at the sweep's zooms (tools/
    # sweep2d.py L2–L5) over coasts, islets, a highway and Hà Nội's square, at the evening rush: no land vehicle off the
    # roads drawn at that zoom, no land figure or terrain stamp over the sea (owner 2026-11-30: cars through fields, trees
    # in the sea, Nam Du's trees), and a varied traffic, not a two-colour conveyor (catalog kinds only, gaps and platoons);
    # no baked figure blown up into a blurred block (a food stall at icon size between Mỹ Hào and Hải Phòng)
    dict(name="rules 2D: land vehicles on drawn roads, nothing land-based over the sea, a varied catalog mix in platoons",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T10:30:00Z'); __app.emit?.('clock')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4164.9, 1777.2, 1.6], [4763.7, 1553.1, 1], [4763.7, 1553.1, 3.2], "
                       "[4797.7, 7449.5, 10], [3309.4, 7819.4, 3.2], [4190, 7878.4, 2], [4131, 1511, 40]]) R.push(await m.check({ x, y, s, ms: 900 })); window.__RU = R; })"),
                ("until", "!!window.__RU", 240000)],
         expect="__RU.every((r) => r.offRoad === 0 && r.overSea === 0 && r.stampsOverSea === 0 && r.blurred === 0 && r.unexpected.length === 0) && __RU[0].kinds >= 15 && __RU[0].headwayCv > 0.5 && __RU[5].kinds >= 10"
                " || (console.log(JSON.stringify(__RU.map((r) => ({ Rpx: r.Rpx, off: r.offRoad, sea: r.overSea, st: r.stampsOverSea, k: r.kinds, cv: r.headwayCv, u: r.unexpected, bl: r.blurred, at: [...r.offRoadAt, ...r.overSeaAt, ...r.stampsOverSeaAt].slice(0, 3) })))), false)"),
    # figures follow the zoom frame by frame (core/rules.js scaleContinuity through web/dev/probe2d.js zoomCheck): a wheel
    # zoom and a two-finger pinch, each figure followed from frame to frame at the 2.5D seam (the size every layer hands
    # it), on the baked sprites and on the models (?twofive=1: forced on the headless software renderer); no size that
    # steps while the zoom rests (owner 2026-11-30: figures kept their size through a pinch and snapped at its end); a
    # trackpad stream (small deltas, momentum, stop) over the cached map's symbol-scale stamps (icons, trees past
    # GROW_RPX), which no longer grow with the scaled bitmap and shrink back at the settle (main.js drawSymbols)
    *[dict(name=f"rules 2D: figure sizes follow a {how} zoom continuously ({path})", url=url, vp=vp, phone=phone,
           steps=[DAY, ("js", f"import('./dev/probe2d.js').then(async (m) => {{ const R = []; for (const s of {zs}) R.push(await m.zoomCheck({{ x: 4131, y: 1511, s, how: '{how}' }})); window.__ZC = R; }})"),
                  ("until", "!!window.__ZC", 120000)],
           expect=f"__ZC.every((r) => r.nBad === 0 && r.followed > 1000 && r.s1 > r.s0 * 1.3) && __ZC.at(-1).symbols >= {nsym} || (console.log(JSON.stringify(__ZC.map((r) => ({{ f: r.followed, sym: r.symbols, n: r.nBad, s: [r.s0, r.s1], bad: r.bad }})))), false)")
      for how, path, url, vp, phone, zs, nsym in [("wheel", "baked sprites", "", (1440, 900), False, [0.9, 3], 0), ("pinch", "baked sprites, phone", "", (390, 844), True, [0.9, 3], 0),
                                                  ("wheel", "models", "?twofive=1", (1440, 900), False, [0.9, 3], 0),
                                                  ("trackpad", "the cached map's icons and upright art", "", (1440, 900), False, [3, 10], 50)]],
    # the wheel (owner 2026-12-06, the Google Maps way): a trackpad's two-finger scroll (small pixel deltas, sideways too)
    # pans and keeps the zoom; a pinch (ctrlKey wheel) zooms; a mouse wheel (tens of px a notch, or lines) zooms
    dict(name="wheel: a trackpad scroll pans, a pinch and a mouse wheel zoom (2D map)", url="#at=4131,1511,6",
         steps=[("settle",), ("js", "(async () => { const cam = __app.cam, cv = document.getElementById('map'), r = cv.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, T = (ms) => new Promise((ok) => setTimeout(ok, ms));"
                       " const wh = (o) => cv.dispatchEvent(new WheelEvent('wheel', { deltaMode: 0, clientX: cx, clientY: cy, bubbles: true, cancelable: true, ...o })); const at = () => [cam.x, cam.y, cam.scale]; const R = {};"
                       " cam.stop?.(); let a = at(); for (let k = 0; k < 10; k++) { wh({ deltaX: 20, deltaY: 10 }); await T(16); } await T(400); let b = at(); R.scroll = [b[0] - a[0], b[1] - a[1], b[2] / a[2], a[2]];"
                       " a = at(); for (let k = 0; k < 10; k++) { wh({ deltaY: -10, ctrlKey: true }); await T(16); } await T(400); b = at(); R.pinch = b[2] / a[2];"
                       " a = at(); for (let k = 0; k < 3; k++) { wh({ deltaY: -100 }); await T(40); } await T(400); b = at(); R.wheel = b[2] / a[2];"
                       " a = at(); for (let k = 0; k < 3; k++) { wh({ deltaY: -3, deltaMode: 1 }); await T(40); } await T(400); b = at(); R.lines = b[2] / a[2];"
                       " window.__WH = R; })()"),
                ("until", "!!window.__WH", 20000)],
         expect="Math.abs(__WH.scroll[0] * __WH.scroll[3] - 200) < 2 && Math.abs(__WH.scroll[1] * __WH.scroll[3] - 100) < 2 && __WH.scroll[2] === 1 && __WH.pinch > 1.1 && __WH.wheel > 1.3 && __WH.lines > 1.3 || (console.log(JSON.stringify(__WH)), false)"),
    # a Mac trackpad pinch (ctrlKey wheel events at ~60 Hz): every kind of figure stays drawn through it, as many as the
    # same view shows at rest (owner 2026-11-30: the buffalo vanished while pinching and came back on release; core/rules.js
    # countKept by catalog domain), and sizes stay continuous; the gesture and its views at rest under one held clock
    # (probe2d.js zoomCheck: else platoons driving in and out of view meanwhile read as vehicles lost, 1 run in 3)
    dict(name="rules 2D: figures stay drawn through a Mac trackpad pinch (no buffalo vanishing until release)",
         steps=[DAY, ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4250, 1700, 2.6], [4131, 1511, 3]]) R.push(await m.zoomCheck({ x, y, s, how: 'macpinch' })); window.__MP = R; })"),
                ("until", "!!window.__MP", 180000)],
         expect="__MP.every((r) => r.lostShare <= 0.1 && r.nBad === 0 && r.s1 > r.s0 * 1.3) || (console.log(JSON.stringify(__MP.map((r) => ({ share: r.lostShare, n: r.nBad, still: r.still, lost: r.lost })))), false)"),
    # one size law for every figure (core/scale.js = the catalog's scale.symbol_px_by_zoom): people, animals and road
    # vehicles are drawn at css px per true metre that grows with the zoom (owner: a buffalo kept one size at every zoom)
    # free figures on the law; movers on a carrier (vehicles on their lanes, boats on their rivers) fitted to it and
    # never wider than 0.8 of it (core/rules.js vehicleFitsLane, core/scale.js carrierFit)
    dict(name="rules 2D: every figure layer is on the catalog's size law (free figures), every mover fits its carrier (vehicles, boats)",
         steps=[DAY, ("js", "__app.ui.setMapToggle?.('wildlife', true); import('./dev/probe2d.js').then(async (m) => { window.__SL = [...await m.sizeLaw({ x: 4250, y: 1700, zooms: [1, 2.6, 4, 10] }),"
                       " ...await m.sizeLaw({ x: 4480, y: 1940, zooms: [3, 8] }), ...await m.sizeLaw({ x: 4131, y: 1511, zooms: [12, 40] })]; })"),
                ("until", "!!window.__SL", 180000)],
         expect="__SL.every((r) => !r.error && r.n > 50 && r.offFit === 0 && r.overLane === 0 && Object.values(r.layers).every(([a, b]) => a > 0.98 && b < 1.02)) && ['people', 'hexlife', 'wildlife', 'regions'].every((l) => __SL.some((r) => r.layers[l])) && __SL.some((r) => r.bound > 100)"
                " && __SL.slice(0, 4).every((r, i) => !i || r.want > __SL[i - 1].want) || (console.log(JSON.stringify(__SL)), false)"),
    # seamless map (tools/sweep2d.py): the scene square's veil and streets fade out (no box edge), terrain stamps and
    # close-zoom animals stop growing past hex radius 90 px, the shallows round Hoàng Sa and the shelf have no hex outline,
    # the national view has no label on a label, and the country-zoom render stays fast (it was 1.6 s: a dangling else)
    sweep("the closest zooms over Hà Nội's scene square: no straight seams, no stamp or animal bigger than its zoom calls for",
          [dict(x=4131, y=1511, s=40), dict(x=4131, y=1511, s=12), dict(x=4339.2, y=602.2, s=10)],
          "F.every((f) => !f.error && f.seams.length === 0 && G(f) <= 220 && (f.biggest.hexlife ?? 0) <= 96)"),
    sweep("Hoàng Sa and the shelf: no hex outline round the islands, no blank blocks on the shelf and coast (fewer than 6 flat 24 px blocks; open sea far out may be flat between wave marks); the world's edge fades",
          [dict(x=7608, y=3571, s=3.2), dict(x=7109, y=2934, s=0.3), dict(x=4056.6, y=7751.2, s=0.3)],
          "F.every((f) => !f.error && f.seams.length === 0) && F.slice(1).every((f) => f.holes.flat < 6)"),
    sweep("the national view: no label on another label; the country zoom renders the static map well under a second",
          [dict(x=5921.4, y=4500, s=0.0907), dict(x=4056.6, y=3416.2, s=0.3)],
          "F.every((f) => !f.error) && F[0].overlaps.labels.length === 0 && F[1].staticMs < 600"),
    sweep("icons of different layers never sit on each other (the shared declutter, app/declutter.js)",
          [dict(x=4056.6, y=1248.8, s=0.3), dict(x=4131, y=1511, s=3.2), dict(x=4550, y=7199, s=3.2)],
          "F.every((f) => !f.error) && F.reduce((n, f) => n + f.overlaps.markers.length, 0) <= 6"),
    sweep("Hoàng Sa's islets are drawn from their OpenStreetMap outlines (islands2d), not as hex pills",
          [dict(x=7560, y=3702, s=3.2)],
          "!F[0].error && F[0].seams.length === 0 && (__app.islands2d?.count ?? 0) > 1000"),
    # progressive static paint on a phone (main.js renderStaticSoon / pan prefetch, render/map.js glyph and city steps,
    # STATIC_DPR 2): a fast drag over the region zoom never blocks the main thread for long (origin/main: ~340 ms)
    dict(name="phone: a drag at region zoom never blocks the main thread for long (progressive static paint)", vp=(390, 844), phone=True,
         url="#at=4131,1511,25",
         steps=[("wait", 4000, "the load's own long tasks end before the drag's are counted"),
                ("js", "(async () => { const cam = __app.cam, lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) lt.push(e.duration); }).observe({ type: 'longtask' });"
                       " const raf = () => new Promise((r) => requestAnimationFrame(r)); for (let k = 0; k < 24; k++) { cam.x += 50 / cam.scale; __app.requestDraw(); await raf(); await raf(); }"
                       " await new Promise((r) => setTimeout(r, 1500)); window.__LT = Math.max(0, ...lt); })()"),
                ("until", "window.__LT != null", 30000)],
         expect="window.__LT < 200 || (console.log('longest task', __LT), false)"),
    idle("idle: an advisor stops drawing when unfocused and wakes on focus", "#advisor=land"),
    # round 20: the overlay states (all 0 frames unfocused then)
    idle("idle: a journey stops drawing when unfocused and wakes on focus", "#journey=tet&js=3"),
    idle("idle: the flight over Vietnam stops drawing when unfocused and wakes on focus", "#journey=fly"),
    # phase J: old links open the journeys and are rewritten (story=… step=…, tour=1); the present (Anh 2026-11-30): a
    # removed history journey's link (story=, journey=), borders=… and year=… open the map at now, the key dropped, no error
    dict(name="journeys: old story / tour links open the journey and are rewritten; removed history links (story=, journey=, borders=, year=) open the map at now",
         url="#story=rice&step=2", steps=[("until", "__app.journeys?.current?.id==='rice' && !location.hash.includes('story=')", 20000),
             ("save", "s", "[__app.journeys.shot, location.hash.includes('journey=rice'), location.hash.includes('story=')]"),
             ("goto", "#tour=1"), ("until", "__app.journeys?.current?.id==='fly' && !location.hash.includes('tour=')", 20000),
             ("save", "t", "[location.hash.includes('journey=fly'), location.hash.includes('tour=')]"),
             ("goto", "#lens=income&story=yagi&step=2&borders=1976&year=2019"), ("until", "__app.state.lens?.id==='income' && !/story=|step=|borders=|year=/.test(location.hash)", 20000),
             ("save", "gone", "[__app.mode, __app.journeys.current, __app.state.lens?.id, location.hash]"),
             ("goto", "#journey=bao2025&js=3"), ("until", "!/journey=|js=/.test(location.hash)", 20000)],
         expect="S.s.join()==='1,true,false' && S.t.join()==='true,false' && S.gone[0]===null && S.gone[1]===null && S.gone[2]==='income' "
                "&& S.gone[3]==='#lens=income' && __app.mode===null && !/journey=|js=/.test(location.hash) && !document.querySelector('#turn') "
                "|| (console.log(JSON.stringify(S), location.hash), false)"),
    dict(name="journeys: the library filters by category and search; Esc closes the journey, puts the theme back, focus returns",
         url="#lens=density", steps=[("settle",), ("click", "#btn-journeys"), ("wait", 400), ("click", ".jr-cat[data-cat=occasion]"),
             ("save", "cat", "[...document.querySelectorAll('.jr-card-btn')].map((b) => b.dataset.j).sort().join()"),
             ("save", "cats", "[...document.querySelectorAll('.jr-cat')].map((b) => b.dataset.cat).join()"),
             ("js", "const q = document.querySelector('.jr-q'); q.value = 'me kong'; q.dispatchEvent(new Event('input'))"),
             ("click", ".jr-cat[data-cat='']"), ("save", "q", "[...document.querySelectorAll('.jr-card-btn')].map((b) => b.dataset.j).join()"),
             ("click", ".jr-card-btn[data-j=mekong]"), ("until", "__app.journeys.current?.id==='mekong' && __app.mode==='story' && !__app.state.lens", 20000),
             ("save", "on", "[__app.mode, __app.state.lens?.id ?? '']"), ("key", "Escape"), ("until", "__app.mode===null && __app.state.lens?.id==='density' && document.activeElement?.id==='btn-journeys' && !location.hash.includes('journey=')", 20000)],
         expect="S.cat==='rice,tet' && S.cats===',fly,occasion' && S.q==='mekong' && S.on.join()==='story,' && __app.mode===null && __app.state.lens?.id==='density' "
                "&& document.activeElement?.id==='btn-journeys' && !location.hash.includes('journey=') || (console.log(JSON.stringify(S)), false)"),
    idle("idle: city view stops drawing when unfocused and wakes on focus", "#city=HN&view=city"),
]
