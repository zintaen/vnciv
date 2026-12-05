"""tools/regress checks: loop 2D (the 2D audit loop's merge gates: core/rules.js through web/dev/probe2d.js)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # the land border up close is one geometry (ext/islands2d/border.js, owner 2026-12-03 Trảng Bàng): the line drawn
    # (border2d_*.json) is the edge of the land's fill, and nothing of Vietnam's life stands beyond it, though the layers
    # place their figures, houses and trees by the grid's 5 km hexes (whose Natural Earth border can lie hexes off the
    # line). Views along the whole land border (every ~1/7 of its length, from the 100 m file) and Trảng Bàng, at s 4
    # (both levels in): no figure drawn through the 2.5D seam and no terrain stamp on the neighbour's side (probe2d.js
    # beyondBorder), and the map strokes the fine line (w.borderFine), not admin_geo's 0.3 km one.
    dict(name="rules 2D: nothing of Vietnam's life beyond the land border's line (views along the whole land border, s 4)",
         steps=[("js", "Date.now = () => Date.parse('2026-12-03T09:14:00Z')"),
                ("js", "(async () => { const d = await fetch('data/border2d_100.json').then((r) => r.json()), q = d.q, xy = []; let x = 0, y = 0;"
                       " for (let k = 0; k < d.ring.length; k += 2) { x += d.ring[k]; y += d.ring[k + 1]; xy.push([x / q, y / q]); }"
                       " const land = d.land.flatMap(([a, b]) => xy.slice(a, b + 1)), V = [[4360, 7085]];"
                       " for (let k = 1; k < 7; k++) V.push(land[Math.floor((k * land.length) / 7)]);"
                       " const c = __app.cam; c.stop?.(); c.scale = 4; [c.x, c.y] = V[0]; __app.requestDraw();"
                       " for (let i = 0; i < 100 && (__app.w.borderV || 0) < 2; i++) await new Promise((r) => setTimeout(r, 300));"
                       " const m = await import('./dev/probe2d.js'), R = [];"
                       " for (const [vx, vy] of V) R.push({ ...(await m.check({ x: vx, y: vy, s: 4, ms: 900 })), at: [Math.round(vx), Math.round(vy)] });"
                       " window.__BB = { R, fine: !!__app.w.borderFine, v: __app.w.borderV }; })()"),
                ("until", "!!window.__BB", 300000)],
         expect="__BB.fine && __BB.v >= 2 && __BB.R.every((r) => r.beyondBorder === 0) && __BB.R.reduce((a, r) => a + r.figures + r.stamps, 0) > 200"
                " || (console.log(JSON.stringify({ fine: __BB.fine, v: __BB.v, R: __BB.R.map((r) => ({ at: r.at, n: r.beyondBorder, f: r.figures, st: r.stamps, a: r.beyondBorderAt.slice(0, 3) })) })), false)"),
    # the country's regional life (ext/people/life2d.js country(): the role-play's plan per z9 tile) never stands a kind on
    # a hex the map draws as a city tile when its catalog habitat leaves cities out (core/rules.js habitatOk; loop 2D
    # round 1: buffalo, herders and village houses on Cà Mau's and Hà Nội's city blocks, a third of the catalog figures
    # drawn there). Life at places is exempt (markets, streets: an activity's members, picked by place); a city tile
    # stands for the catalog's "city" and "town" (render/art/city.js CITY_COVER).
    dict(name="rules 2D: catalog figures on a city tile's art live in cities (no buffalo grazing on Cà Mau's blocks)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[3731.6, 8112, 40], [4131, 1511, 40], [4131, 1511, 12]]) R.push(await m.check({ x, y, s, ms: 900 })); window.__HB = R; })"),
                ("until", "!!window.__HB", 180000)],
         expect="__HB.every((r) => r.figures > 300 && r.habitat <= 0.13 * r.figures) || (console.log(JSON.stringify(__HB.map((r) => ({ n: r.figures, h: r.habitat, at: r.habitatAt.slice(0, 4) })))), false)"),
    # the country's regional life is thinned to one figure a drawn footprint (life2d.js C_FOOT): from the region zoom on,
    # a tile's whole 3 km life disc of herds and ponds no longer piles into one grey blob (loop 2D round 1: Vinh at
    # s=3.2, 37 catalog figures in one 32 px cell; s=1, 272); the v2 street tiles' things too (round 5: Hà Nội's mapped
    # stalls, lamps and signs, 315 in one cell at s 3.2); the precondition (the page drew figures) at a floor models mode
    # meets under load too (it draws fewer a frame: 3000 failed it)
    dict(name="rules 2D: catalog figures never pile up into a blob (one a drawn footprint)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4005, 2663, 3.2], [4005, 2663, 1], [4250, 1700, 2.6], [4131, 1511, 3.2], [4131, 1511, 2]]) R.push(await m.check({ x, y, s, ms: 700, glyphs: false })); window.__CR = R; })"),
                ("until", "!!window.__CR", 180000)],
         expect="__CR.every((r) => r.figures > 300) && __CR[0].crowd <= 20 && __CR[1].crowd <= 60 && __CR[2].crowd <= 25 && __CR[3].crowd <= 25 && __CR[4].crowd <= 25 || (console.log(JSON.stringify(__CR.map((r) => [r.figures, r.crowd]))), false)"),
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
    # one river, one colour, one edge: the Hậu at Cần Thơ's square edge (s 40) sampled across and along its ribbon, inside
    # the square and out (loop 2D round 5: the provinces' colour bands, drawn over the rivers, tinted each half of a
    # border river by its province, and the square's veil faded the half inside it; now the bands go under the rivers and
    # the veil leaves them out)
    dict(name="2D water: one river reads as one colour across a province border and a scene square's edge (the Hậu at Cần Thơ)",
         url="#at=4098.7,7635.8,40",
         # (read once the map on screen is the current one, main.js mapCurrent: on a slow runner, CI's SwiftShader, the
         # picture before the startup batch's render stood for 8 s and more, a land field without the river ribbon yet)
         steps=[DAY, ("until", "__app.mapCurrent()", 90000), ("wait", 500), ("until", "__app.mapCurrent()", 90000),
                ("js", "(() => { const cam = __app.cam, w = __app.w, cv = document.getElementById('map'), d = cv.width / cam.w, img = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height), px = (x, y) => { const i = (Math.round(y * d) * cv.width + Math.round(x * d)) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };"
                       " const r = w.raw.rivers.find((q) => q.name === 'Sông Hậu' && q.pts.some((v, k) => !(k % 2) && Math.hypot(v - cam.x, q.pts[k + 1] - cam.y) < 15)); const p = r.pts, out = [];"
                       " for (let k = 0; k + 3 < p.length; k += 2) for (const f of [0.25, 0.5, 0.75]) { const x = p[k] + (p[k + 2] - p[k]) * f, y = p[k + 1] + (p[k + 3] - p[k + 1]) * f, L = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]) || 1, nx = -(p[k + 3] - p[k + 1]) / L, ny = (p[k + 2] - p[k]) / L;"
                       " for (const o of [-1.2, 1.2]) { const [sx, sy] = cam.toScreen(x + nx * o, y + ny * o); if (sx < 20 || sy < 60 || sx > cam.w - 20 || sy > cam.h - 20) continue; out.push(px(sx, sy)); } }"
                       " let worst = 0; for (const u of out) for (const v of out) worst = Math.max(worst, Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2])); window.__RV = { n: out.length, worst: Math.round(worst), sample: out.slice(0, 6) }; })()")],
         expect="__RV.n >= 8 && __RV.worst < 16 || (console.log(JSON.stringify(__RV)), false)"),
    # through a wheel zoom and a pinch the figures stay where they stand and who is drawn stays drawn (probe2d.js
    # gestureChurn): every layer's figures on the map's own camera (anchorDrift <= 1 px), and per layer the share of
    # figures that came or went a frame, over what the layer churns at rest, <= 1.5% (loop 2D "sliding": the people's
    # one-a-bin grid sat on the screen and re-picked 1% of the crowd a frame; the traffic hid under the moving crowds'
    # boxes, 3-5% a frame, 9% through a pinch; its density followed last frame's count; at rest it blinked out at the
    # labels' box edges, a third of it every frame, instead of sliding under them)
    dict(name="rules 2D: figures stay put at rest and through a wheel zoom and a pinch (drift <= 1 px, churn <= 2.5% at rest, over rest <= 1.5% a frame)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y] of [[4575, 7222], [4131, 1511]]) { const o = {}; for (const how of ['rest', 'wheel', 'pinch']) o[how] = await m.gestureChurn({ x, y, s: 3, how }); R.push(o); } window.__GC = R; })"),
                ("until", "!!window.__GC", 240000)],
         expect="__GC.every((r) => Object.values(r.rest.churn).every((c) => c.n < 50 || c.in + c.out <= 0.025) && ['wheel', 'pinch'].every((h) => r[h].drift.max <= 1 && Object.entries(r[h].churn).every(([l, c]) => c.n < 50 || c.in + c.out - (r.rest.churn[l] ? r.rest.churn[l].in + r.rest.churn[l].out : 0) <= 0.015))) || (console.log(JSON.stringify(__GC.map((r) => Object.fromEntries(Object.entries(r).map(([h, v]) => [h, [v.drift.max, Object.fromEntries(Object.entries(v.churn).filter(([, c]) => c.n >= 50).map(([l, c]) => [l, +(c.in + c.out).toFixed(3)]))]]))))), false)"),
    # waterways by class and size, under the roads (ext/sacred "sacred-waterways", a static layer with the rivers): the
    # canals and streams cover <= 8% of the map at Cần Thơ and Long An from the region zoom to 5 m/px (loop 2D: every
    # canal from Rpx 10 as a 2.5 px line over the roads, 14-15% of the view at s 3.2)
    dict(name="2D water: canals and streams cover at most 8% of the map round Cần Thơ and Long An (s 3.2, 10, 40)",
         steps=[DAY, ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y] of [[4098.7, 7635.8], [4420, 7180]]) for (const s of [3.2, 10, 40]) R.push(await m.strokeCover({ x, y, s })); window.__WC = R; })"),
                ("until", "!!window.__WC", 240000)],
         expect="__WC.some((r) => r.strokes > 0) && __WC.every((r) => r.cover <= 0.08) || (console.log(JSON.stringify(__WC)), false)"),
    # life by the people who live there (ext/people life2d.js popK: the commune's density; the country's life by mapped
    # houses), each drawn figure standing for figureRep people (core/scale.js, #48: exaggeration^0.75, ~16-18 at these
    # zooms) and at most one a 14 px footprint over the C_TILES nearest life discs, C_CAP (700) things a frame. The targets
    # follow from the population in view (communes.json, the 2025 census, communes whose centre is in view) and that rule:
    # outdoors C_OUT (0.15) of them, one figure per rep, so P * 0.15 / rep figures, until the footprint rule saturates at
    # C_CAP. Côn Đảo (6 502 residents, rep 17.5 at s 8: ~56 people-figures, plus its boats, props and animals) stays
    # sparse, at most 200 a frame; TP.HCM's and Hà Nội's cores (millions in view: the rule saturates) draw at least 40%
    # of min(C_CAP, P * 0.15 / rep) (the discs' water, the view's edge and the true-size houses take the rest; measured
    # 53-75%) and at least 3 times the island's. (The targets before were 1000 / 1200 a frame, set on 2026-12-01 when
    # life at places drew every member; #48's rep rule, owner-approved, made that ~16 times sparser: 374 / 524 at low load.)
    dict(name="rules 2D: life follows population: Côn Đảo sparse, the big cities full (16:30, figures a frame)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T09:30:00Z')"), ("js", "Promise.all([import('./dev/probe2d.js'), import('./js/core/scale.js'), __app.loadData('communes')]).then(async ([m, S, C]) => { const R = []; for (const [x, y, s] of [[4541.9, 8385, 8], [4575, 7222, 6], [4131, 1511, 6]]) { const r = await m.gestureChurn({ x, y, s, how: 'rest', ms: 1500 }), v = __app.cam.view(), P = C.communes.filter((q) => q.x > v.x0 && q.x < v.x1 && q.y > v.y0 && q.y < v.y1).reduce((a, q) => a + (q.population || 0), 0), rep = S.figureRep(S.exaggeration(__app.w.grid.R * __app.cam.scale)); R.push({ n: Object.entries(r.churn).filter(([l]) => l.startsWith('people/')).reduce((a, [, c]) => a + c.n, 0), P, rep: +rep.toFixed(1), want: Math.round(0.4 * Math.min(700, P * 0.15 / rep)) }); } window.__PD = R; })"),
                ("until", "!!window.__PD", 180000)],
         expect="__PD[0].n <= 200 && __PD[0].P < 2e4 && __PD.slice(1).every((r) => r.P > 1e6 && r.n >= r.want && r.n >= 3 * __PD[0].n) || (console.log(JSON.stringify(__PD)), false)"),
    # no road over water but on a mapped bridge (render/art/improvements.js roadGround: land, or within BRIDGE_REACH of a
    # long bridge's span; bridgeSpans draws the span itself on the road it carries): every hex road chain sampled, the
    # water points the map draws road on all lie on a bridge, and the bay off Đà Nẵng is not road ground (loop 2D: half a
    # hex round any bridge ran the hex roads out over the bay beside the Nam Ô bridge)
    dict(name="rules 2D: no road over water but on a mapped bridge (every hex road; the bay off Đà Nẵng)",
         steps=[("js", "Promise.all(['render/art/improvements.js', 'render/art/water.js', 'ext/street/geom.js', 'core/util.js'].map((p) => import('./js/' + p))).then(async ([IMP, WT, G, U]) => { const infra = await __app.loadData('infrastructure'), B = infra.bridges || [], w = __app.w, gr = IMP.roadGround(w, B), reach = IMP.BRIDGE_REACH * w.grid.R; let n = 0, bad = 0; for (const c of [0, 1]) for (const pl of G.chainRoads(w.grid, infra.roads, c)) { const xy = pl.xy; for (let k = 0; k + 3 < xy.length; k += 2) for (let t = 0; t < 8; t++) { const x = xy[k] + (xy[k + 2] - xy[k]) * t / 8, y = xy[k + 1] + (xy[k + 3] - xy[k + 1]) * t / 8; if (WT.landAt(w, x, y) || !gr(x, y)) continue; n++; if (!B.some((b) => U.segDist(x, y, b[0], b[1], b[2], b[3]) <= reach + 1e-9)) bad++; } } window.__BR = { n, bad, bay: gr(5343.4, 4233.2), bridges: B.length }; })"),
                ("until", "!!window.__BR", 60000)],
         expect="__BR.bridges > 100 && __BR.bad === 0 && __BR.bay === false || (console.log(JSON.stringify(__BR)), false)"),
    # the ambient hex-road traffic steps aside where a scene square's veil hides the hex road (ext/world veiledAt; the
    # square's own streets carry it there): Quy Nhơn at s 6 (loop 2D: hex-road motorbikes through the veiled middle)
    dict(name="rules 2D: no road vehicle off the drawn roads under a scene square's veil (Quy Nhơn, s 6)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { window.__QN = await m.check({ x: 5820, y: 5600, s: 6, ms: 900, glyphs: false }); })"),
                ("until", "!!window.__QN", 120000)],
         expect="__QN.vehicles > 20 && __QN.offRoad === 0 || (console.log(JSON.stringify([__QN.vehicles, __QN.offRoad, __QN.offRoadAt.slice(0, 3)])), false)"),
    # vessels only on water the map draws (render/art/water.js waterDrawnAt: the sea, a lake's cells, a river's ribbon):
    # a boat of a place's life or of the country plan on a canal the 2D does not draw is left out (loop 2D round 5:
    # xuồng and ghe 24-160 px off any drawn water round Cần Thơ)
    dict(name="rules 2D: boats only on water the map draws (Cần Thơ, a highway view, the Mekong)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4098.7, 7635.8, 40], [4098.7, 7635.8, 12], [3309.4, 7819.4, 3.2], [4763.7, 1553.1, 1], [4797.7, 7449.5, 1], [4190, 7878.4, 1]]) R.push(await m.check({ x, y, s, ms: 700, glyphs: false })); window.__BT = R; })"),
                ("until", "!!window.__BT", 180000)],
         expect="__BT.every((r) => r.boatsOnLand === 0) || (console.log(JSON.stringify(__BT.map((r) => [r.boatsOnLand, r.boatsOnLandAt.slice(0, 2)]))), false)"),
    # people read as a scene, not a swarm, and never stand on drawn water (loop 2D, owner 2026-12-03: at TP.HCM's zoom 14
    # rings of thirty schoolchildren a block wide and figures as tall as 3-4 storey houses; at Vũng Tàu "people like a
    # dense swarm of ants among the houses"; at Cần Thơ a group burning incense on the Hậu): the size law keeps a person
    # about a storey of the city art (core/scale.js), a drawn figure stands for figureRep people, life at places is laid
    # out round its own point, and every land figure of the people layer stands off the river ribbons but on a bridge
    # (people/index.js ground). swarm: the most people in a 128 px cell; peopleDens: people a frame per 100k px².
    # (16:14 on a school day: the school run, the busiest hour; before: swarm 28-61, 35-70 people per 100k px²)
    dict(name="rules 2D: people read as a scene, not a swarm, and stand on no drawn water or building (TP.HCM, Vũng Tàu, Cần Thơ, Hà Nội)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T09:14:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4626, 7232, 14], [4660, 7230, 25], [4805, 7452, 20], [4098.7, 7635.8, 12], [4098.7, 7635.8, 40], [4131, 1511, 12]]) R.push(await m.check({ x, y, s, ms: 700, glyphs: false })); window.__SW = R; })"),
                ("until", "!!window.__SW", 240000)],
         expect="__SW.some((r) => r.people > 20) && __SW.every((r) => r.swarm <= 20 && r.peopleDens <= 25 && r.overWater === 0 && r.onBuilt === 0) || (console.log(JSON.stringify(__SW.map((r) => [r.Rpx, r.people, r.swarm, r.peopleDens, r.overWater, r.onBuilt, r.overWaterAt.slice(0, 2), r.onBuiltAt.slice(0, 2)]))), false)"),
    # the big rivers through a city read as water, not under its blocks (render/art/city.js: a lot whose cell touches
    # water.js waterDrawnAt is left out, and the hex's pale base with it; loop 2D: Sông Hồng hidden through central Hà Nội
    # at s 25 and 40, Sông Sài Gòn under TP.HCM's blocks at s 14-25): the pixels on each river's centreline inside a city
    # hex are river blue (labels, bridges and boats cover a few: after 83-97%, before 11-28%)
    dict(name="2D water: Sông Hồng through Hà Nội and Sông Sài Gòn through TP.HCM show over the city art (s 14-40)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "Promise.all([import('./dev/probe2d.js'), import('./js/render/art/city.js')]).then(async ([m, C]) => { const A = __app, w = A.w, g = w.grid, cam = A.cam, cv = document.getElementById('map'), R = [];"
                       " for (const [x, y, s] of [[4131, 1511, 25], [4131, 1511, 40], [4586, 7224, 14], [4586, 7224, 25]]) { cam.stop?.(); cam.scale = cam.clampScale(s); cam.x = x; cam.y = y; cam.clamp?.(); A.requestDraw(); await new Promise((r) => setTimeout(r, 2500)); await m.settled(); await new Promise((r) => setTimeout(r, 500));"
                       " const H = C.cityHexes(w, g.R * s), d = cv.width / cam.w, cp = Object.assign(document.createElement('canvas'), { width: cv.width, height: cv.height }), cx = cp.getContext('2d', { willReadFrequently: true }); cx.drawImage(cv, 0, 0); const img = cx.getImageData(0, 0, cv.width, cv.height); let n = 0, blue = 0;"
                       " for (const rv of w.raw.rivers) { if (rv.rank > 6) continue; const p = rv.pts; for (let k = 0; k + 3 < p.length; k += 2) for (let t = 0; t < 1; t += 0.05) { const px = p[k] + (p[k + 2] - p[k]) * t, py = p[k + 1] + (p[k + 3] - p[k + 1]) * t; if (!H.built.has(g.cellAt(px, py))) continue; const [sx, sy] = cam.toScreen(px, py); if (sx < 20 || sy < 120 || sx > cam.w - 20 || sy > cam.h - 60) continue; const i = (Math.round(sy * d) * cv.width + Math.round(sx * d)) * 4; n++; if (img.data[i + 2] > img.data[i] + 40) blue++; } }"
                       " R.push({ s, n, blue }); } window.__RW = R; })"),
                ("until", "!!window.__RW", 240000)],
         expect="__RW.every((r) => r.n >= 20 && r.blue >= 0.75 * r.n) || (console.log(JSON.stringify(__RW)), false)"),
    # the city art never hides a landmark: each site stands at its true point and the blocks under its base yield
    # (ext/layers/model.js w.siteAt; they used to be pushed off city and spill hexes, Chùa Một Cột drawn ~5 km away in
    # Long Biên, across Sông Hồng): the site labels round Hà Nội, TP.HCM and Cần Thơ at s 10, 25 and 40 are drawn. Sites
    # a few hundred metres apart give way by priority until they part (Hoàng thành from s 25, Lăng beside Chùa Một Cột
    # from s 40); Đại học Cần Thơ's plate stands under the city banner at s 10, so the plates' layout leaves it out there (node render/art/city.test.mjs: every site within 300 m, no block under one)
    dict(name="2D sites: the landmarks round Hà Nội, TP.HCM and Cần Thơ stand at their true point, drawn over the city art (s 10, 25, 40)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const A = __app, cam = A.cam, P = CanvasRenderingContext2D.prototype, ft = P.fillText, R = []; const names = new Set(); for (const n of ['wonders', 'military', 'infrastructure']) { const d = await A.loadData(n); for (const k of ['wonders', 'installations', 'ports', 'airports']) for (const x of d?.[k] || []) { if (x.name) names.add(x.name); if (x.short) names.add(x.short); } } for (const [x, y, s] of [[4131, 1511, 10], [4131, 1511, 25], [4131, 1511, 40], [4586, 7224, 10], [4586, 7224, 25], [4586, 7224, 40], [4090, 7636, 10], [4090, 7636, 25], [4090, 7636, 40]]) { const seen = new Set(); P.fillText = function (t, ...a) { if (names.has(String(t))) seen.add(String(t)); return ft.call(this, t, ...a); }; cam.stop?.(); cam.scale = cam.clampScale(s); cam.x = x; cam.y = y; cam.clamp?.(); A.invalidate(); await new Promise((r) => setTimeout(r, 1500)); await m.settled(); await new Promise((r) => setTimeout(r, 400)); P.fillText = ft; R.push([s, x, [...seen].sort()]); } window.__LM = R; })"),
                ("until", "!!window.__LM", 240000)],
         expect="(() => { const want = [[10, ['Chùa Một Cột', 'Cầu Long Biên', 'Văn Miếu – Quốc Tử Giám', 'ĐHQG Hà Nội']], [25, ['Chùa Một Cột', 'Cầu Long Biên', 'Hoàng thành Thăng Long', 'Văn Miếu – Quốc Tử Giám']], [40, ['Chùa Một Cột', 'Cầu Long Biên', 'Hoàng thành Thăng Long', 'Lăng Chủ tịch Hồ Chí Minh', 'Văn Miếu – Quốc Tử Giám']], [10, ['Dinh Độc Lập', 'Landmark 81']], [25, ['Dinh Độc Lập', 'Landmark 81']], [40, ['Dinh Độc Lập', 'Landmark 81']], [10, []], [25, ['Đại học Cần Thơ']], [40, ['Đại học Cần Thơ']]]; return __LM.every((r, k) => want[k][1].every((n) => r[2].includes(n))); })() || (console.log(JSON.stringify(__LM)), false)"),
    # one entity, drawn once (models mode at street zoom): where the 2.5D layer draws a landmark's model (ext/twofive
    # w.modelled, by Wikidata id), the map site sharing that id draws no glyph, only its name plate (loop 2D: Cầu Long
    # Biên and Dinh Độc Lập drawn as a model and as a site glyph at one point). Every modelled landmark in view, both cities
    dict(name="2D sites (models): a landmark drawn as a model keeps its name plate and draws no site glyph (Hà Nội, TP.HCM s 25)",
         url="?twofive=1",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const A = __app, cam = A.cam, P = CanvasRenderingContext2D.prototype, ft = P.fillText, R = [], L = A.staticLayers().find((l) => l.id === 'wonders'), wd = (it) => /-(Q\\d+)$/.exec(it.data?.id ?? '')?.[1]; for (const [x, y] of [[4131, 1506], [4586.4, 7224.2]]) { const seen = new Set(); P.fillText = function (t, ...a) { seen.add(String(t)); return ft.call(this, t, ...a); }; cam.stop?.(); cam.scale = cam.clampScale(25); cam.x = x; cam.y = y; cam.clamp?.(); A.invalidate(); for (let i = 0; i < 40 && !(A.w.modelled?.size); i++) await new Promise((r) => setTimeout(r, 500)); A.invalidate(); await new Promise((r) => setTimeout(r, 1500)); await m.settled(); await new Promise((r) => setTimeout(r, 600)); P.fillText = ft; const mod = A.w.modelled || new Set(), sites = L.list(A.w.grid.R * cam.scale).filter((it) => mod.has(wd(it))); R.push({ mod: mod.size, sites: sites.map((it) => it.data.name), glyph: (L.drawn || []).filter((it) => mod.has(wd(it))).map((it) => it.data.name), plate: sites.filter((it) => seen.has(it.data.short || it.data.name)).map((it) => it.data.name) }); } window.__MS = R; })"),
                ("until", "!!window.__MS", 240000)],
         expect="(__MS[0].sites.includes('Cầu Long Biên') && __MS[1].sites.includes('Dinh Độc Lập') && __MS.every((r) => r.glyph.length === 0 && r.plate.length === r.sites.length)) || (console.log(JSON.stringify(__MS)), false)"),
    # buildings and structures never above their true size, in models mode (the owner's machine runs it; the headless
    # default is the baked sprites, where these models are not baked and nothing showed): over TP.HCM and Hà Nội from the
    # region zoom in, through wheel steps and a pan (loop 2D hotfix: the country plan's tube houses on the figures' size
    # law, 150-200 px each, one blue mass over the city plate)
    dict(name="rules 2D (models): buildings and structures at their true size over TP.HCM and Hà Nội, through zoom steps and a pan",
         url="?twofive=1",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4575, 7222, 3], [4575, 7222, 6], [4575, 7222, 12], [4600, 7240, 12], [4131, 1511, 6], [4131, 1511, 40], [4150, 1530, 40]]) R.push(await m.check({ x, y, s, ms: 700, glyphs: false })); window.__BG = R; })"),
                ("until", "!!window.__BG", 240000)],
         expect="__BG.every((r) => r.lawBuild === 0 && r.bigTrue <= 1.01) || (console.log(JSON.stringify(__BG.map((r) => [r.Rpx, r.lawBuild, r.bigTrue]))), false)"),
    # regional architecture (ext/regions: phố cổ, stilt houses, nhà rông, Cham towers) never over its true size (owner
    # 2026-12-05: drawn up to 30x at the region zoom): a map symbol, not a building, below the zoom where the house stands
    # TRUE_MIN_PX (4 px) tall at its true size; its model at exactly its true size above it (the map's limit raised to 160
    # for the views past it: a Cham tower, 16 m, from s 50; a nhà rông, 19.9 m, from s 40). Every regional building handed
    # to the 2.5D seam is measured against its catalog true height.
    # the same law for the heritage and lighthouse layers (ext/sacred, off by default: a lighthouse model stood 390x its
    # true 18 m at s 6, a flag tower 192x at s 10): over its true size and under 4 px there, the layer's dot instead
    dict(name="rules 2D: lighthouses and heritage never over their true size (Gành Rái s 6 and 20, Hiền Lương s 10, Hà Nội s 40)",
         url="#layers=lighthouses,heritage",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4784.8, 7443.4, 6], [4784.8, 7443.4, 20], [4762.8, 3751.4, 10], [4124, 1194.7, 40]]) R.push(await m.check({ x, y, s, ms: 700, glyphs: false })); window.__SH = R; })"),
                ("until", "!!window.__SH", 180000)],
         expect="__SH.every((r) => r.lawBuild === 0 && r.bigTrue <= 1.01) || (console.log(JSON.stringify(__SH.map((r) => [r.Rpx, r.figures, r.bigTrue]))), false)"),
    dict(name="rules 2D: regional architecture is a map symbol below its legible true size, its true size above (Đường Lâm s 3, Đồng Văn s 10 and 40, Mỹ Sơn and Kon Tum s 60)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "(async () => { const A = __app, cam = A.cam, H = await import('./js/ext/twofive/hook.js'), MD = await import('./js/ext/twofive/models.js'), E = await import('./js/core/entities.js'), SC = await import('./js/core/scale.js'); await E.loadDomain('building'); cam.maxScale = 160; const R = []; let seen = [];  H.setProbe((sh, ctx, id, v, dx, dy, px, py, unit) => { if (sh !== 'r') return; const m = MD.modelFor(sh, id, v), h = E.buildingHeight(m?.asset); if (!(h > 0)) return; const T = ctx.getTransform(); seen.push((unit * Math.hypot(T.a, T.b)) / (ctx.canvas.width / cam.w) / (h * SC.trueScale(A.w.grid.R * cam.scale))); });  for (const [x, y, s] of [[3933.6, 1440.8, 3], [3869.3, 275.7, 10], [3869.3, 275.7, 40], [5334.7, 4438.5, 60], [5287, 5226.3, 60]]) { cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; seen = []; A.requestDraw(); await new Promise((r) => setTimeout(r, 2500));   R.push({ s, n: seen.length, big: +Math.max(0, ...seen).toFixed(3) }); }  H.setProbe(null); cam.maxScale = 40; window.__AR = R; })()"),
                ("until", "!!window.__AR", 120000)],
         expect="__AR.slice(0, 3).every((r) => r.n === 0) && __AR.slice(3).every((r) => r.n > 0 && r.big <= 1.01) || (console.log(JSON.stringify(__AR)), false)"),
    # no building-like art over its true size in any 2D layer (owner 2026-12-05, (c)): the seam's buildings (regions,
    # heritage, lighthouses: bigTrue <= 1.01) at s 3, 10 and 40 over a village, the uplands, a wonder and the delta's fields
    # (the terrain's homes and the suburbs are map symbols, render/art/terrain.js and city.js; the wonders medallions,
    # render/art/sites.js), and from s 30 the real buildings: the street tiles' footprints at their true size round
    # Đường Lâm (ext/world "footprints": street tiles with footprints in view)
    dict(name="rules 2D: no building-like art over its true size in any 2D layer (s 3, 10, 40), the real footprints up close (Đường Lâm, Sa Pa, Mỹ Sơn, Hưng Yên)",
         steps=[DAY,
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y] of [[3933.6, 1440.8], [3093, 779.8], [5334.7, 4438.5], [4200, 1700]]) for (const s of [3, 10, 40]) R.push(await m.check({ x, y, s, ms: 700, glyphs: false })); window.__BT = R; })"),
                ("until", "!!window.__BT", 300000),
                ("js", "(async () => { const A = __app, cam = A.cam, S = A.streets, U = 4; cam.stop?.(); cam.scale = 40; cam.x = 3933.6; cam.y = 1440.8; A.requestDraw();"
                       " const settle = async () => { for (let i = 0; i < 200; i++) { await new Promise((r) => setTimeout(r, 150)); if (A.mapCurrent()) break; } await new Promise((r) => setTimeout(r, 600)); };"
                       " const inView = () => [...S.bldTiles].filter(([k, e]) => { const [x, y] = k.split('/').map(Number); return e && e.n && Math.abs((x + 0.5) * U - cam.x) < cam.w / 80 && Math.abs((y + 0.5) * U - cam.y) < cam.h / 80; }).length;"
                       " for (let i = 0; i < 120 && !inView(); i++) await settle(); window.__FP = { tiles: inView() }; })()"),
                ("until", "!!window.__FP", 120000)],
         expect="__BT.every((r) => r.lawBuild === 0 && r.bigTrue <= 1.01) && __FP.tiles > 0 || (console.log(JSON.stringify([__BT.map((r) => [r.Rpx, r.buildings, r.bigTrue]), __FP])), false)"),
    # the surf follows the coast (ext/islands2d coast.js: the wash's smoothed copy of the OSM coast; motion/ambient.js and
    # land/index.js: its reach): along the whole mainland coast, every wash point in the coast's band lies within 0.1 R
    # (500 m) of the 10 m coast, and the reach stays a surf zone's (owner, Vũng Tàu and Cần Giờ at s 6: white zig-zag
    # lines 2-5 km out over open water, the average cutting across bays and estuaries, pushed out 1.5-3 km)
    dict(name="rules 2D: the surf stays on the coast: every wash point in the OSM coast's band within 500 m of it (whole mainland coast)",
         steps=[("js", "(() => { const c = __app.cam; c.stop?.(); c.scale = 4; c.x = 4760; c.y = 7445; __app.requestDraw(); })()"),
                ("until", "!!(__app.w.coastClip && __app.w.coastV >= 2)", 120000),
                ("js", "Promise.all([import('./js/render/art/water.js'), __app.loadData('coast2d_10')]).then(([W, d]) => { const w = __app.w, R = w.grid.R, q = d.q || 20, B = new Map(), K = 10, key = (i, j) => i * 65536 + j, segs = [];"
                       " for (const o of d.chains) { let x = 0, y = 0, px = null, py = null; for (let k = 0; k < o.p.length; k += 2) { x += o.p[k]; y += o.p[k + 1]; const X = x / q, Y = y / q; if (px != null) { const s = segs.length; segs.push(px, py, X, Y); for (let i = Math.floor(Math.min(px, X) / K); i <= Math.floor(Math.max(px, X) / K); i++) for (let j = Math.floor(Math.min(py, Y) / K); j <= Math.floor(Math.max(py, Y) / K); j++) (B.get(key(i, j)) || B.set(key(i, j), []).get(key(i, j))).push(s); } px = X; py = Y; } }"
                       " const dist = (x, y) => { let bd = Infinity; const bi = Math.floor(x / K), bj = Math.floor(y / K); for (let i = bi - 1; i <= bi + 1; i++) for (let j = bj - 1; j <= bj + 1; j++) for (const s of B.get(key(i, j)) || []) { const ax = segs[s], ay = segs[s + 1], dx = segs[s + 2] - ax, dy = segs[s + 3] - ay, l2 = dx * dx + dy * dy, u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0; bd = Math.min(bd, Math.hypot(x - ax - u * dx, y - ay - u * dy)); } return bd; };"
                       " const A = W.surfArcs(w); let n = 0, far = 0, worst = 0, at = null; for (let p = 0; p < A.x.length; p++) { const c = w.grid.cellAt(A.x[p], A.y[p]); if (c < 0 || !w.coastCells[c]) continue; n++; const dd = dist(A.x[p], A.y[p]); if (dd > 0.1 * R + 0.5) { far++; if (dd > worst) { worst = dd; at = [Math.round(A.x[p]), Math.round(A.y[p])]; } } }"
                       " window.__SF = { n, far, worst: +(worst * 0.2).toFixed(2), at }; })"),
                ("until", "!!window.__SF", 60000)],
         expect="__SF.n > 2000 && __SF.far === 0 || (console.log(JSON.stringify(__SF)), false)"),
    # one coast a zoom (render/art/water.js coastLive): below COAST_RPX the map draws the grid's smoothed shore and every
    # layer's land (landAt, the land clips, the surf) is that shore's; from it on, the OSM coast's in its band. Every
    # band hex of the whole mainland coast sampled at both zooms after the OSM coast has loaded, and the grid's own
    # shore drawn beside the OSM coast (within 1.5 R of it, outside the band) at most 2 short stretches, where the
    # OSM coast ends at the land borders (owner, Cần Giờ: TP.HCM's outline on the OSM coast and the drawn shore 2 km
    # out at the country zoom; Hà Tiên and Móng Cái: the neighbours' shores cut in hex steps). The OpenStreetMap lakes
    # (ext/water2d w.lakeAt) are water at every zoom on either shore: the expected land is the shore's minus them
    dict(name="rules 2D: one coast a zoom: below the OSM coast's zoom every layer follows the drawn grid shore, from it the OSM coast (whole mainland coast)",
         steps=[("js", "(() => { const c = __app.cam; c.stop?.(); c.scale = 4; c.x = 4710; c.y = 7425; __app.requestDraw(); })()"),
                ("until", "!!(__app.w.coastClip && __app.w.coastV >= 2)", 120000), ("wait", 1500),
                ("js", "Promise.all([import('./js/render/art/water.js'), import('./js/ext/islands2d/coast.js'), __app.loadData('coast2d_10')]).then(([W, CO, d]) => { const A = __app, w = A.w, g = w.grid, R = g.R, c = A.cam, q = d.q || 20;"
                       " const chains = d.chains.map((o) => { const n = o.p.length / 2, xs = new Float64Array(n), ys = new Float64Array(n); let x = 0, y = 0; for (let k = 0; k < n; k++) { x += o.p[2 * k]; y += o.p[2 * k + 1]; xs[k] = x / q; ys[k] = y / q; } return { xs, ys, side: o.side }; }), near = CO.segIndex(chains, 3 * R);"
                       " const ctx = new OffscreenCanvas(1, 1).getContext('2d'), GL = W.shoreRegions(w).land, P = [];"
                       " for (let i = 0; i < g.size; i++) if (w.coastCells[i] && !w.isletCells?.[i]) for (const [u, v] of [[0, 0], [0.4, 0.2], [-0.3, 0.35], [0.1, -0.45]]) P.push([g.cx(i) + u * R, g.cy(i) + v * R]);"
                       " const out = { n: P.length }; c.scale = 0.7; out.liveFar = W.coastLive(w); out.offGrid = P.filter(([x, y]) => W.landAt(w, x, y) !== (ctx.isPointInPath(GL, x, y, 'evenodd') && !w.lakeAt?.(x, y))).length;"
                       " c.scale = 4; out.liveNear = W.coastLive(w); out.offCoast = P.filter(([x, y]) => W.landAt(w, x, y) !== (w.coastAt(x, y) && !w.lakeAt?.(x, y))).length; out.lakes = P.filter(([x, y]) => w.lakeAt?.(x, y)).length;"
                       " const CS = w.coastShore(4 * R); let dup = 0; for (const ch of CS.chunks || []) { let k = 0; for (const qq of ch.ix) if ((near(ch.L.x[qq], ch.L.y[qq], 'd2') ?? Infinity) < (1.5 * R) ** 2) k++; if (k >= 3) dup++; } out.dup = dup; out.chunks = !!CS.chunks; window.__OC = out; })"),
                ("until", "!!window.__OC", 60000)],
         expect="__OC.n > 2000 && __OC.liveFar === false && __OC.liveNear === true && __OC.offGrid === 0 && __OC.offCoast === 0 && __OC.chunks && __OC.dup <= 2 || (console.log(JSON.stringify(__OC)), false)"),
    # the commune borders the layer draws are its own (ext/communes decode: an arc between two communes of one province):
    # none runs along the province borders or the land border, which the map draws from border2d's 10 m lines, so the
    # 120 m commune line never zig-zags across the fine one; every arc of the country, an arc on that line when 80% of its
    # middle lies within 160 m of it (owner: commune borders zig-zag at close zoom against the fine geometry)
    dict(name="rules 2D: commune borders never redraw the fine province or land border (every commune arc)",
         steps=[("js", "__app.ui.setMapToggle('communes', true); __app.communes.load?.()"), ("until", "!!__app.communes.state.model", 60000),
                ("js", "fetch('data/border2d_10.json').then((r) => r.json()).then((d) => { const q = d.q, K = 4, B = new Map(), key = (i, j) => i * 65536 + j, segs = [];"
                       " const dec = (p) => { const o = []; let x = 0, y = 0; for (let k = 0; k < p.length; k += 2) { x += p[k]; y += p[k + 1]; o.push(x / q, y / q); } return o; }, ring = dec(d.ring);"
                       " const add = (o) => { for (let k = 0; k + 3 < o.length; k += 2) { const s = segs.length; segs.push(o[k], o[k + 1], o[k + 2], o[k + 3]); for (let i = Math.floor(Math.min(o[k], o[k + 2]) / K); i <= Math.floor(Math.max(o[k], o[k + 2]) / K); i++) for (let j = Math.floor(Math.min(o[k + 1], o[k + 3]) / K); j <= Math.floor(Math.max(o[k + 1], o[k + 3]) / K); j++) (B.get(key(i, j)) || B.set(key(i, j), []).get(key(i, j))).push(s); } };"
                       " for (const p of d.inner) add(dec(p)); for (const [a, b] of d.land) add(ring.slice(2 * a, 2 * b + 2));"
                       " const near = (x, y) => { const bi = Math.floor(x / K), bj = Math.floor(y / K); for (let i = bi - 1; i <= bi + 1; i++) for (let j = bj - 1; j <= bj + 1; j++) for (const s of B.get(key(i, j)) || []) { const ax = segs[s], ay = segs[s + 1], dx = segs[s + 2] - ax, dy = segs[s + 3] - ay, l2 = dx * dx + dy * dy, u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0; if (Math.hypot(x - ax - u * dx, y - ay - u * dy) < 0.8) return true; } return false; };"
                       " const m = __app.communes.state.model; let drawn = 0, on = 0; const at = [];"
                       " for (const a of m.arcs) { if (!a.inner) continue; drawn++; const p = a.pts, n = p.length / 2; if (n < 4) continue; let k = 0, t = 0; for (let i = 1; i < n - 1; i++) { t++; if (near(p[2 * i], p[2 * i + 1])) k++; } if (t >= 3 && k >= 0.8 * t) { on++; if (at.length < 5) at.push([Math.round(p[2]), Math.round(p[3])]); } }"
                       " window.__CB = { arcs: m.arcs.length, drawn, on, at }; })"),
                ("until", "!!window.__CB", 60000)],
         expect="__CB.drawn > 5000 && __CB.on <= 3 || (console.log(JSON.stringify(__CB)), false)"),
    # hover: a figure under the pointer wins over the thin line or area under it (main.js hitLayer asks the static layers
    # from the top z down; the canals' and ferry routes' hit sits at z 50 with the waterways, under the figure layers):
    # every person and animal the people layer drew, hovered at its own point, answers as a point thing (a figure, an
    # icon), never as a line or an area (owner, Mekong rice fields: a person's hover read "Canal / Canal", 26 of 26
    # figures standing on a canal at Cần Thơ s 12). The sample: the floor of 20 figures a view was set when life at places
    # drew every member; since #48 (core/scale.js figureRep, owner-approved) a group of n draws every S-th member, S =
    # figureRep(exaggeration) rounded to a power of two (life2d.js; 16 at s 12-40), so the same view hovers ~S times fewer
    # (measured 11-15 at the Mekong s 25 and Hà Nội s 40). Each view keeps the old floor's share, ceil(20 / S) figures, and
    # the four views together at least 60: 0 bad of 60 bounds the share of figures a line or area steals below 5% (95%,
    # the rule of three). The figures standing on a line likewise: Cần Thơ s 12 had 26 before #48, ~26 / S now (0-4
    # measured), so more than 3 over the four views (TP.HCM s 12 adds its canals: 4-7). bad stays 0 everywhere.
    dict(name="rules 2D: hover: figures win over the canal, stream, ferry or area under them (Cần Thơ, the Mekong, TP.HCM, Hà Nội)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z')"),
                ("js", "(async () => { const Sc = await import('./js/core/scale.js'), A = __app, cam = A.cam, POINT = new Set(['people', 'traffic', 'regions', 'wildlife', 'now', 'sacred']), lines = () => A.staticLayers().find((l) => l.id === 'sacred-lines-hit'), out = [];"
                       " for (const [x, y, s] of [[4098.7, 7635.8, 12], [4000, 7500, 25], [4575, 7222, 12], [4131, 1511, 40]]) { cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; A.requestDraw();"
                       " for (let i = 0, last = -1, calm = 0; calm < 3 && i < 40; i++) { await new Promise((r) => setTimeout(r, 400)); const h = A.people.state.hits; calm = h > 0 && h === last ? calm + 1 : 0; last = h; }"
                       " const Rpx = A.w.grid.R * cam.scale, st = A.people.state, L = lines(); let n = 0, onLine = 0, bad = 0, ex = null;"
                       " for (let k = 0; k < st.hits; k++) { const p = A.people.at(k); if (!p) continue; const [sx, sy] = cam.toScreen(p.x, p.y); if (sx < 10 || sy < 70 || sx > cam.w - 10 || sy > cam.h - 10) continue; n++;"
                       " if (L && L.visible() && L.hit(p.x, p.y, Rpx)) onLine++; const g = A.hitLayer(sx, sy); if (g && !(POINT.has(g.layer) && (g.layer !== 'sacred' || g.item.x != null))) { bad++; ex ??= [Math.round(sx), Math.round(sy), g.layer]; } }"
                       " out.push({ n, S: 2 ** Math.max(0, Math.round(Math.log2(Sc.figureRep(Sc.exaggeration(Rpx))))), onLine, bad, ex }); } window.__HV = out; })()"),
                ("until", "!!window.__HV", 180000)],
         expect="__HV.every((r) => r.n >= Math.ceil(20 / r.S) && r.bad === 0) && __HV.reduce((a, r) => a + r.n, 0) >= 60 && __HV.reduce((a, r) => a + r.onLine, 0) > 3 || (console.log(JSON.stringify(__HV)), false)"),
    # the high peaks' snow only when it is cold there (owner 2026-12-05: Hoàng Liên drew snow caps in June): snow-white
    # pixels of the map over Sa Pa and Fansipan (s 3 and 10) with the clock in June, then January, then June again
    # (render/art/terrain.js snowAt: the cold season Dec-Feb, or a summit the live weather freezes; the live weather is
    # the fixture's, so only the season moves). June: none at s 10 and next to none at s 3 (labels); January: thousands.
    dict(name="2D snow: the high peaks are snow-capped in January and bare rock in June (Sa Pa, Fansipan)",
         steps=[DAY, ("js", "(async () => { const cam = __app.cam, R = []; const wait = async () => { for (let i = 0; i < 200; i++) { await new Promise((r) => setTimeout(r, 150)); if (__app.mapCurrent()) break; } await new Promise((r) => setTimeout(r, 400)); };"
                       " const white = () => { const m = document.getElementById('map'), cv = Object.assign(document.createElement('canvas'), { width: m.width, height: m.height }), g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(m, 0, 0); const d = g.getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] >= 232 && d[i + 1] >= 232 && d[i + 2] >= 232) n++; return n; };"
                       " for (const s of [3, 10]) { cam.stop?.(); cam.scale = s; cam.x = 3093; cam.y = 779.8; const o = { s };"
                       " for (const [k, iso] of [['jun', '2026-06-15T03:00:00Z'], ['jan', '2026-01-15T03:00:00Z'], ['jun2', '2026-06-15T03:00:00Z']]) { const t0 = Date.parse(iso); Date.now = () => t0; __app.invalidate(); await wait(); o[k] = white(); } R.push(o); }"
                       " window.__SN = R; })()"),
                ("until", "!!window.__SN", 120000)],
         expect="__SN.every((r) => r.jan > 2000 && r.jan > 5 * Math.max(r.jun, r.jun2, 100)) && __SN[1].jun < 100 || (console.log(JSON.stringify(__SN)), false)"),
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
