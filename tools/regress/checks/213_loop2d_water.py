"""tools/regress checks, loop 2D: rivers, canals, streams and roads over water.
The 2D audit loop's merge gates (core/rules.js through web/dev/probe2d.js), one file a theme so that parallel PRs
append to different files (docs/agents/LOOP_2D.md)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # one river, one colour, one edge: the Hậu at Cần Thơ's square edge (s 40) sampled across and along its ribbon, inside
    # the square and out (loop 2D round 5: the provinces' colour bands, drawn over the rivers, tinted each half of a
    # border river by its province, and the square's veil faded the half inside it; now the bands go under the rivers and
    # the veil leaves them out)
    dict(name="2D water: one river reads as one colour across a province border and a scene square's edge (the Hậu at Cần Thơ)",
         url="#at=4098.7,7635.8,40",
         # (read once the map on screen is the current one, main.js mapCurrent: on a slow runner, CI's SwiftShader, the
         # picture before the startup batch's render stood for 8 s and more, a land field without the river ribbon yet)
         # (and the mapped shores are in: the islets in the river, Cồn Ấu, are land and no sample)
         steps=[DAY, ("until", "__app.w.shoreWater?.(4098.7, 7635.8) !== undefined && __app.w.shoresIn?.([4080, 7625, 4118, 7647])", 90000),
                ("until", "__app.mapCurrent()", 90000), ("wait", 500), ("until", "__app.mapCurrent()", 90000),
                ("js", "(() => { const cam = __app.cam, w = __app.w, cv = document.getElementById('map'), d = cv.width / cam.w, img = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height), px = (x, y) => { const i = (Math.round(y * d) * cv.width + Math.round(x * d)) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };"
                       " const r = w.raw.rivers.find((q) => q.name === 'Sông Hậu' && q.pts.some((v, k) => !(k % 2) && Math.hypot(v - cam.x, q.pts[k + 1] - cam.y) < 15)); const p = r.pts, out = [];"
                       " for (let k = 0; k + 3 < p.length; k += 2) for (const f of [0.25, 0.5, 0.75]) { const x = p[k] + (p[k + 2] - p[k]) * f, y = p[k + 1] + (p[k + 3] - p[k + 1]) * f, L = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]) || 1, nx = -(p[k + 3] - p[k + 1]) / L, ny = (p[k + 2] - p[k]) / L;"
                       " for (const o of [-1.2, 1.2]) { const [sx, sy] = cam.toScreen(x + nx * o, y + ny * o); if (sx < 20 || sy < 60 || sx > cam.w - 20 || sy > cam.h - 20 || w.shoreWater?.(x + nx * o, y + ny * o) === false) continue; out.push(px(sx, sy)); } }"
                       " let worst = 0; for (const u of out) for (const v of out) worst = Math.max(worst, Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2])); window.__RV = { n: out.length, worst: Math.round(worst), sample: out.slice(0, 6) }; })()")],
         expect="__RV.n >= 8 && __RV.worst < 16 || (console.log(JSON.stringify(__RV)), false)"),
    # waterways by class and size, under the roads (ext/sacred "sacred-waterways", a static layer with the rivers): the
    # canals and streams cover <= 8% of the map at Cần Thơ and Long An from the region zoom to 5 m/px (loop 2D: every
    # canal from Rpx 10 as a 2.5 px line over the roads, 14-15% of the view at s 3.2)
    dict(name="2D water: canals and streams cover at most 8% of the map round Cần Thơ and Long An (s 3.2, 10, 40)",
         steps=[DAY, ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y] of [[4098.7, 7635.8], [4420, 7180]]) for (const s of [3.2, 10, 40]) R.push(await m.strokeCover({ x, y, s })); window.__WC = R; })"),
                ("until", "!!window.__WC", 240000)],
         expect="__WC.some((r) => r.strokes > 0) && __WC.every((r) => r.cover <= 0.08) || (console.log(JSON.stringify(__WC)), false)"),
    # no road over water but on a mapped bridge (render/art/improvements.js roadGround: land, or within BRIDGE_REACH of a
    # long bridge's span; bridgeSpans draws the span itself on the road it carries): every road line sampled, the
    # water points the map draws road on all lie on a bridge, and the bay off Đà Nẵng is not road ground (loop 2D: half a
    # hex round any bridge ran the hex roads out over the bay beside the Nam Ô bridge)
    dict(name="rules 2D: no road over water but on a mapped bridge (every road; the bay off Đà Nẵng)",
         steps=[("js", "Promise.all(['render/art/improvements.js', 'render/art/water.js', 'ext/street/geom.js', 'core/util.js'].map((p) => import('./js/' + p))).then(async ([IMP, WT, G, U]) => { const infra = await G.loadRoads(__app), B = infra.bridges || [], w = __app.w, gr = IMP.roadGround(w, B), reach = IMP.BRIDGE_REACH * w.grid.R; let n = 0, bad = 0; for (const c of [0, 1]) for (const pl of G.roadLines(infra, c)) { const xy = pl.xy; for (let k = 0; k + 3 < xy.length; k += 2) for (let t = 0; t < 8; t++) { const x = xy[k] + (xy[k + 2] - xy[k]) * t / 8, y = xy[k + 1] + (xy[k + 3] - xy[k + 1]) * t / 8; if (WT.landAt(w, x, y) || !gr(x, y)) continue; n++; if (!B.some((b) => U.segDist(x, y, b[0], b[1], b[2], b[3]) <= reach + 1e-9)) bad++; } } window.__BR = { n, bad, bay: gr(5343.4, 4233.2), bridges: B.length }; })"),
                ("until", "!!window.__BR", 60000)],
         expect="__BR.bridges > 100 && __BR.bad === 0 && __BR.bay === false || (console.log(JSON.stringify(__BR)), false)"),
    # the big rivers through a city read as water, not under its blocks (render/art/city.js: a lot whose cell touches
    # water.js waterDrawnAt is left out, and the hex's pale base with it; loop 2D: Sông Hồng hidden through central Hà Nội
    # at s 25 and 40, Sông Sài Gòn under TP.HCM's blocks at s 14-25): the pixels on each river's centreline inside a city
    # hex are river blue (after 83-97%, before 11-28%). A river-name label, a mapped bridge or a landmark's medallion and plaque (a site: Cầu Long Biên at
    # Hà Nội s 40, 40/62 blue on CI) sits right on the centreline, so samples within 70 px of a river name (geo st.shown sx,
    # sy), 60 px of a bridge span, 60 px of a site's base (w.siteAt) are left out; the rest read strict blue, the bar stays 75 % of n >= 20.
    # Under reduced motion: the river boats (ext/street, rivers of rank <= 6, the same ones sampled here) and the ferries
    # (ext/sacred) move on the river with the page's running time, so where they stood at the capture depended on the
    # runner's speed (Hà Nội s 40 at 40-42/62 and 53-54/77 on CI, a ferry over the sampled line at Cầu Long Biên in a CI
    # canvas; 77/77 here, the boats elsewhere by then). The movers are not what this check is about: the city art is.
    dict(name="2D water: Sông Hồng through Hà Nội and Sông Sài Gòn through TP.HCM show over the city art (s 14-40)", reduced=True,
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')"),
                ("js", "Promise.all([import('./dev/probe2d.js'), import('./js/render/art/city.js'), import('./js/render/art/improvements.js'), __app.loadData('infrastructure')]).then(async ([m, C, IM, inf]) => { const BR = inf?.bridges || []; const A = __app, w = A.w, g = w.grid, cam = A.cam, cv = document.getElementById('map'), R = [];"
                       " for (const [x, y, s] of [[4131, 1511, 25], [4131, 1511, 40], [4586, 7224, 14], [4586, 7224, 25]]) { cam.stop?.(); cam.scale = cam.clampScale(s); cam.x = x; cam.y = y; cam.clamp?.(); A.requestDraw(); await new Promise((r) => setTimeout(r, 2500)); await m.settled(); for (let i = 0; i < 300 && !A.mapCurrent(); i++) await new Promise((r) => setTimeout(r, 100));"
                       " const H = C.cityHexes(w, g.R * s), d = cv.width / cam.w, cp = Object.assign(document.createElement('canvas'), { width: cv.width, height: cv.height }), cx = cp.getContext('2d', { willReadFrequently: true }); cx.drawImage(cv, 0, 0); const img = cx.getImageData(0, 0, cv.width, cv.height); let n = 0, blue = 0; const L = A.geo.st.shown || [], br = IM.BRIDGE_REACH * g.R + 60 / cam.scale, sd = (x, y, b) => { const dx = b[2] - b[0], dy = b[3] - b[1], u = Math.max(0, Math.min(1, ((x - b[0]) * dx + (y - b[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - b[0] - u * dx, y - b[1] - u * dy); };"
                       " for (const rv of w.raw.rivers) { if (rv.rank > 6) continue; const p = rv.pts; for (let k = 0; k + 3 < p.length; k += 2) for (let t = 0; t < 1; t += 0.02) { const px = p[k] + (p[k + 2] - p[k]) * t, py = p[k + 1] + (p[k + 3] - p[k + 1]) * t; if (!H.built.has(g.cellAt(px, py))) continue; const [sx, sy] = cam.toScreen(px, py); if (sx < 20 || sy < 120 || sx > cam.w - 20 || sy > cam.h - 60) continue; if (L.some((l) => Math.hypot(sx - l.sx, sy - l.sy) < 70) || BR.some((b) => sd(px, py, b) <= br) || w.siteAt?.(px, py, cam.scale, 60 / cam.scale)) continue; const i = (Math.round(sy * d) * cv.width + Math.round(sx * d)) * 4; n++; if (img.data[i + 2] > img.data[i] + 40) blue++; } }"
                       " R.push({ s, n, blue }); } window.__RW = R; })"),
                ("until", "!!window.__RW", 240000)],
         expect="__RW.every((r) => r.n >= 20 && r.blue >= 0.75 * r.n) || (console.log(JSON.stringify(__RW)), false)"),
    # every river drawn (ext/sacred "sacred-waterways" draws the OSM rivers the base map leaves out, in the rivers'
    # colour; world.json keeps only the 47 with a Wikidata link): Sông Hương through Huế, Sông Chảy, Sông Kỳ Cùng at
    # Lạng Sơn, Sông Vàm Cỏ Đông at Tây Ninh each strokes a river line at s 10 (loop 2D: 83% of the OSM river km, Sông
    # Hương among them, were drawn nowhere in 2D). Each view waits up to 20 s for its first river stroke: the first view
    # pays for loading sacred_rivers and its tier's lines (a fixed 6 s read 0 at Huế on CI and under 4x CPU throttling,
    # 6 strokes when Huế was revisited after the others)
    dict(name="2D water: the rivers the base map leaves out are drawn (Hương, Chảy, Kỳ Cùng, Vàm Cỏ Đông, s 10)",
         steps=[DAY, ("js", "(async () => { const A = __app, D = (globalThis.__mapDebug ??= { layer: null, rec: null }), Pr = CanvasRenderingContext2D.prototype, st = Pr.stroke, R = []; for (const [x, y] of [[5049.5, 4032.5], [3423, 837], [4542, 1037.5], [4344, 7048.5]]) { let n = 0; Pr.stroke = function (...a) { if (D.layer === 'sacred-waterways' && /^rgba\\((63, ?140, ?196|70, ?144, ?198)/.test(this.strokeStyle)) n++; return st.apply(this, a); }; A.cam.stop?.(); A.cam.scale = 10; A.cam.x = x; A.cam.y = y; A.invalidate(); for (let t = 0; t < 40 && !n; t++) { await new Promise((r) => setTimeout(r, 500)); A.invalidate(); } Pr.stroke = st; R.push(n); } window.__RV = R; })()"),
                ("until", "!!window.__RV", 180000)],
         expect="__RV.every((n) => n > 0) || (console.log(JSON.stringify(__RV)), false)"),
    # a river's name once per view, again only where it runs on far across it (ext/geo RIVER_NAME_APART, 600 css px), and
    # whole on the view, at the big rivers of TP.HCM, Hà Nội, Cần Thơ and Đà Nẵng from the region zoom to the street
    # (owner: "Sông Sài Gòn" five times in one TP.HCM view; a name every 520 px of each joined run, the runs counted
    # apart: 12 of these 15 views had two names of one river closer than 600 px, down to 78 px)
    dict(name="rules 2D: one river name per view, again only 600 px apart (TP.HCM, Hà Nội, Cần Thơ, Đà Nẵng; s 10-40)",
         steps=[("until", "!!(window.__app && __app.geo && __app.geo.st.rivers)", 90000),
                ("js", "(async () => { const R = []; for (const [x, y, s] of [[4626, 7232, 10], [4626, 7232, 14], [4630, 7232, 25], [4626, 7232, 40], [4131, 1511, 10], [4131, 1511, 14], [4131, 1511, 25],"
                       " [4098.7, 7635.8, 10], [4098.7, 7635.8, 14], [4098.7, 7635.8, 25], [4098.7, 7635.8, 40], [5390, 4272, 25], [5390, 4272, 40], [4500, 6950, 10], [4560, 7100, 25]]) {"
                       " const c = __app.cam; c.stop?.(); c.scale = s; c.x = x - c.w / 2 / s; c.y = y - c.h / 2 / s; __app.requestDraw();"
                       " const t0 = performance.now(); await new Promise((r) => setTimeout(r, 400)); while (!__app.mapCurrent() && performance.now() - t0 < 60000) await new Promise((r) => setTimeout(r, 200));"
                       " const L = __app.geo.st.shown || [], near = []; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) if (L[i].name === L[j].name && Math.hypot(L[i].x - L[j].x, L[i].y - L[j].y) < 600) near.push([L[i].name, Math.round(Math.hypot(L[i].x - L[j].x, L[i].y - L[j].y))]);"
                       " R.push({ at: [x, y, s], n: L.length, near }); } window.__RN = R; })()"),
                ("until", "!!window.__RN", 600000)],
         expect="__RN.reduce((a, r) => a + r.n, 0) >= 12 && __RN.every((r) => !r.near.length) || (console.log(JSON.stringify(__RN)), false)"),
]

CHECKS += models_variants(CHECKS)
