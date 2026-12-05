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
         expect="__BG.every((r) => r.lawBuild === 0 && r.bigTrue <= 3) || (console.log(JSON.stringify(__BG.map((r) => [r.Rpx, r.lawBuild, r.bigTrue]))), false)"),
]

CHECKS += models_variants(CHECKS)
