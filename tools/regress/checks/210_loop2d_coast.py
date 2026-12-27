"""tools/regress checks, loop 2D: the land border, the coast and its surf, the commune border band, the high peaks' snow.
The 2D audit loop's merge gates (core/rules.js through web/dev/probe2d.js), one file a theme so that parallel PRs
append to different files (docs/agents/LOOP_2D.md)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # the land border up close is one geometry (ext/islands2d/border.js, owner 2026-12-03 Trảng Bàng): the line drawn
    # (border2d_*.json) is the edge of the land's fill, and nothing of Vietnam's life stands beyond it, though the layers
    # place their figures, houses and trees by the grid's 5 km hexes (whose Natural Earth border can lie hexes off the
    # line). Views along the whole land border (every ~1/7 of its length, from the 100 m file) and Trảng Bàng, at s 4
    # (both levels in): no figure drawn through the 2.5D seam and no terrain stamp on the neighbour's side (probe2d.js
    # beyondBorder), and the map strokes the fine line (w.borderFine), not admin_geo's 0.3 km one.
    dict(name="rules 2D: nothing of Vietnam's life beyond the land border's line (views along the whole land border, s 4)",
         steps=[("js", "Date.now = () => Date.parse('2026-12-03T09:14:00Z'); __app.emit?.('clock')"),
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
    # the surf follows the coast (ext/islands2d coast.js: the wash's smoothed copy of the OSM coast; motion/ambient.js and
    # land/index.js: its reach): along the whole mainland coast, every wash point in the coast's band lies within 0.1 R
    # (500 m) of the 10 m coast, and the reach stays a surf zone's (owner, Vũng Tàu and Cần Giờ at s 6: white zig-zag
    # lines 2-5 km out over open water, the average cutting across bays and estuaries, pushed out 1.5-3 km)
    dict(name="rules 2D: the surf stays on the coast: every wash point in the OSM coast's band within 500 m of it (whole mainland coast)",
         steps=[("js", "(() => { const c = __app.cam; c.stop?.(); c.scale = 4; c.x = 4760; c.y = 7445; __app.requestDraw(); })()"),
                ("until", "!!(__app.w.coastClip && __app.w.coastV >= 2)", 120000),
                # (the shore's kinds come after the coast: till they are in, the surf stands on a sixth of it)
                ("js", "(async () => { const W = await import('./js/render/art/water.js'); for (let i = 0, n = 0, m; i < 60; i++, n = m) { await new Promise((r) => setTimeout(r, 500)); m = W.surfArcs(__app.w).x.length; if (m > 20000 && m === n) break; } window.__KI = 1; })()"),
                ("until", "!!window.__KI", 60000),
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
                # (the band's shore chunks are filled by the next shore draw and reset when the coast kinds arrive:
                # redraw until they are there, not a fixed wait; and once more before they are read: on a slow machine the
                # kinds came in between, and the read found none)
                ("until", "(() => { const w = __app.w; if (w.coastShore(4 * w.grid.R)?.chunks) return true; __app.requestDraw(); return false; })()", 60000),
                ("js", "Promise.all([import('./js/render/art/water.js'), import('./js/ext/islands2d/coast.js'), __app.loadData('coast2d_10')]).then(async ([W, CO, d]) => { const A = __app, w = A.w, g = w.grid, R = g.R, c = A.cam, q = d.q || 20;"
                       " const chains = d.chains.map((o) => { const n = o.p.length / 2, xs = new Float64Array(n), ys = new Float64Array(n); let x = 0, y = 0; for (let k = 0; k < n; k++) { x += o.p[2 * k]; y += o.p[2 * k + 1]; xs[k] = x / q; ys[k] = y / q; } return { xs, ys, side: o.side }; }), near = CO.segIndex(chains, 3 * R);"
                       " const ctx = new OffscreenCanvas(1, 1).getContext('2d'), GL = W.shoreRegions(w).land, P = [];"
                       " for (let i = 0; i < g.size; i++) if (w.coastCells[i] && !w.isletCells?.[i]) for (const [u, v] of [[0, 0], [0.4, 0.2], [-0.3, 0.35], [0.1, -0.45]]) P.push([g.cx(i) + u * R, g.cy(i) + v * R]);"
                       " const out = { n: P.length }; c.scale = 0.7; out.liveFar = W.coastLive(w); out.offGrid = P.filter(([x, y]) => W.landAt(w, x, y) !== (ctx.isPointInPath(GL, x, y, 'evenodd') && !w.lakeAt?.(x, y))).length;"
                       " c.scale = 4; out.liveNear = W.coastLive(w); out.offCoast = P.filter(([x, y]) => W.landAt(w, x, y) !== (w.coastAt(x, y) && !w.lakeAt?.(x, y))).length; out.lakes = P.filter(([x, y]) => w.lakeAt?.(x, y)).length;"
                       " let CS = w.coastShore(4 * R); for (let i = 0; i < 200 && !CS.chunks; i++) { A.requestDraw(); await new Promise((r) => setTimeout(r, 100)); CS = w.coastShore(4 * R); } let dup = 0; for (const ch of CS.chunks || []) { let k = 0; for (const qq of ch.ix) if ((near(ch.L.x[qq], ch.L.y[qq], 'd2') ?? Infinity) < (1.5 * R) ** 2) k++; if (k >= 3) dup++; } out.dup = dup; out.chunks = !!CS.chunks; window.__OC = out; })"),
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
    # every islet the map draws from its OpenStreetMap outline is land, filled (ext/islands2d coast.js takes the islands
    # its band brings in, Cát Bà's box included; loop 2D r3: 37 of the 133 islets of Lan Hạ in view were sea-filled
    # rings, 27 of 39 up close) — probe2d.js islets: a point inside each ring in view, render/art/water.js landAt
    dict(name="rules 2D: Lan Hạ's and Hạ Long's islets are land, not sea-filled rings (s 6, 10, 40)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[4752.2, 1675.7, 10], [4752.2, 1675.7, 40], [4803.7, 1580.9, 6]]) R.push(await m.islets({ x, y, s })); window.__IS = R; })"),
                ("until", "!!window.__IS", 180000)],
         expect="__IS.every((r) => r.n > 30 && r.unfilled <= 0.02 * r.n) || (console.log(JSON.stringify(__IS)), false)"),
    # the land border's band paints the neighbour's ground beyond the line on land only (ext/islands2d border.js; loop 2D
    # r3: Móng Cái's and Hà Tiên's bays took it in the hexes' shapes, 282 of 448 sea points at Móng Cái s 10) —
    # probe2d.js borderSea: the band's sea points drawn with the layer and without it
    dict(name="rules 2D: the land border's band leaves the sea alone (Móng Cái, Hà Tiên)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')"),
                ("js", "import('./dev/probe2d.js').then(async (m) => { const R = []; for (const [x, y, s] of [[5226.3, 1233.2, 10], [5226.3, 1233.2, 4], [3374.4, 7442.4, 10]]) R.push(await m.borderSea({ x, y, s })); window.__BS = R; })"),
                ("until", "!!window.__BS", 300000)],
         expect="__BS.some((r) => r.cover) && __BS.every((r) => r.n > 50 && r.notSea <= 0.02 * r.n) || (console.log(JSON.stringify(__BS)), false)"),
    # nothing of the band's paint ends on a straight line across the neighbour's land (loop 2D r6: at Móng Cái s 10 the
    # coast's land clip, closed straight north from the Beilun's mouth, cut the paint over China's land on a vertical
    # line, x ≈ 1295 px, a step of 8): each column's median step to the column 3 px on, over China's land north of the coast (y 50
    # to 220, x 960 to 1430: no river, label or coast there); a straight seam steps every row the same way
    dict(name="rules 2D: the land border's paint has no straight seam across the neighbour's land (Móng Cái)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')"),
                ("js", "(async () => { const cam = __app.cam; cam.stop?.(); cam.x = 5226.3; cam.y = 1233.2; cam.scale = 10; __app.requestDraw();"
                       " const m = await import('./dev/probe2d.js'); await m.settled(25000); for (let i = 0; i < 300 && !__app.mapCurrent(); i++) await new Promise((r) => setTimeout(r, 100));"
                       " const cv = document.getElementById('map'), k = cv.width / innerWidth, g = Object.assign(document.createElement('canvas'), { width: cv.width, height: cv.height }).getContext('2d', { willReadFrequently: true });"
                       " g.drawImage(cv, 0, 0); const px = (x, y) => { const d = g.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data; return d[0] + d[1] + d[2]; };"
                       " let worst = 0, at = 0; for (let x = 960; x < 1427; x++) { const D = []; for (let y = 50; y <= 220; y += 2) D.push(px(x + 3, y) - px(x, y)); D.sort((a, b) => a - b); const md = D[D.length >> 1]; if (Math.abs(md) > Math.abs(worst)) { worst = md; at = x; } }"
                       " window.__SEAM = { worst, at }; })()"),
                ("until", "!!window.__SEAM", 120000)],
         expect="Math.abs(__SEAM.worst) <= 4 || (console.log(JSON.stringify(__SEAM)), false)"),
    # the high peaks' snow only when it is cold there (owner 2026-12-05: Hoàng Liên drew snow caps in June): snow-white
    # pixels of the map over Sa Pa and Fansipan (s 3 and 10) with the clock in June, then January, then June again
    # (render/art/terrain.js snowAt: the cold season Dec-Feb, or a summit the live weather freezes; the live weather is
    # the fixture's, so only the season moves). June: none at s 10 and next to none at s 3 (labels); January: thousands.
    dict(name="2D snow: the high peaks are snow-capped in January and bare rock in June (Sa Pa, Fansipan)",
         steps=[DAY, ("js", "(async () => { const cam = __app.cam, R = []; const wait = async () => { for (let i = 0; i < 200; i++) { await new Promise((r) => setTimeout(r, 150)); if (__app.mapCurrent()) break; } await new Promise((r) => setTimeout(r, 400)); };"
                       " const white = () => { const m = document.getElementById('map'), cv = Object.assign(document.createElement('canvas'), { width: m.width, height: m.height }), g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(m, 0, 0); const d = g.getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] >= 232 && d[i + 1] >= 232 && d[i + 2] >= 232) n++; return n; };"
                       " for (const s of [3, 10]) { cam.stop?.(); cam.scale = s; cam.x = 3093; cam.y = 779.8; const o = { s };"
                       " for (const [k, iso] of [['jun', '2026-06-15T03:00:00Z'], ['jan', '2026-01-15T03:00:00Z'], ['jun2', '2026-06-15T03:00:00Z']]) { const t0 = Date.parse(iso); Date.now = () => t0; __app.emit?.('clock'); __app.invalidate(); await wait(); o[k] = white(); } R.push(o); }"
                       " window.__SN = R; })()"),
                ("until", "!!window.__SN", 120000)],
         expect="__SN.every((r) => r.jan > (r.s < 8 ? 2000 : 600) && r.jan > 5 * Math.max(r.jun, r.jun2, 100)) && __SN[1].jun < 100 || (console.log(JSON.stringify(__SN)), false)"),
]

CHECKS += models_variants(CHECKS)
