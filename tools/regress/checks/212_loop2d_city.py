"""tools/regress checks, loop 2D: city art (landmarks at their true point, models at their true size).
The 2D audit loop's merge gates (core/rules.js through web/dev/probe2d.js), one file a theme so that parallel PRs
append to different files (docs/agents/LOOP_2D.md)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # the city art never hides a landmark: each site stands at its true point and the blocks under its base yield
    # (ext/layers/model.js w.siteAt; they used to be pushed off city and spill hexes, Chùa Một Cột drawn ~5 km away in
    # Long Biên, across Sông Hồng): the site labels round Hà Nội, TP.HCM and Cần Thơ at s 10, 25 and 40 are drawn. Sites
    # a few hundred metres apart give way by priority until they part (Hoàng thành from s 25, Lăng beside Chùa Một Cột
    # from s 40); Đại học Cần Thơ's plate stands under the city banner at s 10, so the plates' layout leaves it out there (node render/art/city.test.mjs: every site within 300 m, no block under one)
    dict(name="2D sites: the landmarks round Hà Nội, TP.HCM and Cần Thơ stand at their true point, drawn over the city art (s 10, 25, 40)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const A = __app, cam = A.cam, P = CanvasRenderingContext2D.prototype, ft = P.fillText, R = []; const names = new Set(); for (const n of ['wonders', 'military', 'infrastructure']) { const d = await A.loadData(n); for (const k of ['wonders', 'installations', 'ports', 'airports']) for (const x of d?.[k] || []) { if (x.name) names.add(x.name); if (x.short) names.add(x.short); } } for (const [x, y, s] of [[4131, 1511, 10], [4131, 1511, 25], [4131, 1511, 40], [4586, 7224, 10], [4586, 7224, 25], [4586, 7224, 40], [4090, 7636, 10], [4090, 7636, 25], [4090, 7636, 40]]) { const seen = new Set(); P.fillText = function (t, ...a) { if (names.has(String(t))) seen.add(String(t)); return ft.call(this, t, ...a); }; cam.stop?.(); cam.scale = cam.clampScale(s); cam.x = x; cam.y = y; cam.clamp?.(); A.invalidate(); await new Promise((r) => setTimeout(r, 1500)); await m.settled(); await new Promise((r) => setTimeout(r, 400)); P.fillText = ft; R.push([s, x, [...seen].sort()]); } window.__LM = R; })"),
                ("until", "!!window.__LM", 240000)],
         expect="(() => { const want = [[10, ['Chùa Một Cột', 'Cầu Long Biên', 'Văn Miếu – Quốc Tử Giám', 'ĐHQG Hà Nội']], [25, ['Chùa Một Cột', 'Cầu Long Biên', 'Hoàng thành Thăng Long', 'Văn Miếu – Quốc Tử Giám']], [40, ['Chùa Một Cột', 'Cầu Long Biên', 'Hoàng thành Thăng Long', 'Lăng Chủ tịch Hồ Chí Minh', 'Văn Miếu – Quốc Tử Giám']], [10, ['Dinh Độc Lập', 'Landmark 81']], [25, ['Dinh Độc Lập', 'Landmark 81']], [40, ['Dinh Độc Lập', 'Landmark 81']], [10, []], [25, ['Đại học Cần Thơ']], [40, ['Đại học Cần Thơ']]]; return __LM.every((r, k) => want[k][1].every((n) => r[2].includes(n))); })() || (console.log(JSON.stringify(__LM)), false)"),
    # one entity, drawn once (models mode at street zoom): where the 2.5D layer draws a landmark's model (ext/twofive
    # w.modelled, by Wikidata id), the map site sharing that id draws no glyph, only its name plate (loop 2D: Cầu Long
    # Biên and Dinh Độc Lập drawn as a model and as a site glyph at one point). Every modelled landmark in view, both cities
    dict(name="2D sites (models): a landmark drawn as a model keeps its name plate and draws no site glyph (Hà Nội, TP.HCM s 25)",
         url="?twofive=1",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const A = __app, cam = A.cam, P = CanvasRenderingContext2D.prototype, ft = P.fillText, R = [], L = A.staticLayers().find((l) => l.id === 'wonders'), wd = (it) => /-(Q\\d+)$/.exec(it.data?.id ?? '')?.[1]; for (const [x, y, want] of [[4131, 1506, 'Cầu Long Biên'], [4586.4, 7224.2, 'Dinh Độc Lập']]) { const seen = new Set(); P.fillText = function (t, ...a) { seen.add(String(t)); return ft.call(this, t, ...a); }; cam.stop?.(); cam.scale = cam.clampScale(25); cam.x = x; cam.y = y; cam.clamp?.(); A.invalidate(); for (let i = 0; i < 80 && !L.list(A.w.grid.R * cam.scale).some((it) => it.data.name === want && A.w.modelled?.has(wd(it))); i++) await new Promise((r) => setTimeout(r, 500)); A.invalidate(); for (let i = 0; i < 12; i++) { const v = A.w.modelledV; await new Promise((r) => setTimeout(r, 400)); await m.settled(); if (A.w.modelledV === v && A.mapCurrent()) break; } P.fillText = ft; const mod = A.w.modelled || new Set(), sites = L.list(A.w.grid.R * cam.scale).filter((it) => mod.has(wd(it))); R.push({ mod: mod.size, sites: sites.map((it) => it.data.name), glyph: (L.drawn || []).filter((it) => mod.has(wd(it))).map((it) => it.data.name), plate: sites.filter((it) => seen.has(it.data.short || it.data.name)).map((it) => it.data.name) }); } window.__MS = R; })"),
                ("until", "!!window.__MS", 240000)],
         expect="(__MS[0].sites.includes('Cầu Long Biên') && __MS[1].sites.includes('Dinh Độc Lập') && __MS.every((r) => r.glyph.length === 0 && r.plate.length === r.sites.length)) || (console.log(JSON.stringify(__MS)), false)"),
    # buildings and structures never above their true size, in models mode (the owner's machine runs it; the headless
    # default is the baked sprites, where these models are not baked and nothing showed): over TP.HCM and Hà Nội from the
    # region zoom in, through wheel steps and a pan (loop 2D hotfix: the country plan's tube houses on the figures' size
    # law, 150-200 px each, one blue mass over the city plate)
    dict(name="rules 2D (models): buildings and structures at their true size over TP.HCM and Hà Nội, through zoom steps and a pan",
         url="?twofive=1",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')"),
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
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4784.8, 7443.4, 6], [4784.8, 7443.4, 20], [4762.8, 3751.4, 10], [4124, 1194.7, 40]]) R.push(await m.check({ x, y, s, ms: 700, glyphs: false })); window.__SH = R; })"),
                ("until", "!!window.__SH", 180000)],
         expect="__SH.every((r) => r.lawBuild === 0 && r.bigTrue <= 1.01) || (console.log(JSON.stringify(__SH.map((r) => [r.Rpx, r.figures, r.bigTrue]))), false)"),
    dict(name="rules 2D: regional architecture is a map symbol below its legible true size, its true size above (Đường Lâm s 3, Đồng Văn s 10 and 40, Mỹ Sơn and Kon Tum s 60)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')"),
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
]

CHECKS += models_variants(CHECKS)
