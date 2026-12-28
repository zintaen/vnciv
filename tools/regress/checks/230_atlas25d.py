"""tools/regress checks: the intermediate 2.5D atlas (ext/atlas25d): the 2D map unchanged up to its old closest zoom and
without WebGL models; past it the tilted world, its zoom limit, the street tiles' switch, the 2D map as its ground."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# phố cổ, Hà Nội (lon, lat → map units in the page)
GO = ("import('./js/core/util.js').then((u) => { const [x, y] = u.lonLatToMap(105.851, 21.0345); __app.cam.stop?.(); __app.cam.x = x; __app.cam.y = y; __app.requestDraw(); })")
# (the zoom past 40 open and the nearest street tiles built; not all 48 of the view: a software GL on a busy machine builds
# one in 17 s and ran out of the check's time)
SETTLED = "__app.atlas25d?.stats.max >= 160 && __app.atlas25d.stats.drawn > 2"
ZOOM = "(() => { __app.cam.stop?.(); __app.cam.scale = Math.min(__app.cam.maxScale, %s); __app.requestDraw(); })()"

CHECKS = [
    # no models (headless software GL: the 2.5D layer's baked sprites): nothing of the 2.5D atlas, the 2D zoom limit
    dict(name="atlas25d: without the 2.5D layer's models the map is the 2D map (zoom limit 40, no world)", url="#at=4131.5,1511,1000",
         steps=[("js", GO), ("wait", 6000), ("js", ZOOM % 1000), ("wait", 1500, "without the models nothing of the 2.5D atlas may start: a window")],
         expect="__app.cam.maxScale === 40 && __app.cam.scale === 40 && (__app.atlas25d?.stats.mode ?? 'off') === 'off'"
                " || (console.log(JSON.stringify({ max: __app.cam.maxScale, s: __app.cam.scale, a: __app.atlas25d?.stats })), false)"),
    dict(name="atlas25d: at the old max (40) the world is loaded but not drawn: flat", url="?twofive=1#at=4131.5,1511,1000",
         steps=[("js", GO), ("until", SETTLED, 240000), ("js", ZOOM % 40), ("until", "__app.atlas25d.stats.q === 0 && __app.atlas25d.stats.alpha === 0", 30000)],
         expect="__app.atlas25d.stats.q === 0 && __app.atlas25d.stats.alpha === 0 || (console.log(JSON.stringify(__app.atlas25d.stats)), false)"),
    # (the ground is the 2D map: where there is no street tile, the countryside, nothing of the world covers it)
    dict(name="atlas25d: past it the map zooms on to 160 and tilts; the street tiles stand on the 2D map, their switch takes them away",
         url="?twofive=1#at=4131.5,1511,1000",
         steps=[("js", GO), ("until", SETTLED, 240000), ("js", ZOOM % 160), ("until", SETTLED + " && __app.atlas25d.stats.mode === 'world'", 240000),
                ("until", "Math.abs(__app.atlas25d.q - 0.8) < 1e-9 && __app.atlas25d.stats.drawn > 2", 120000),
                ("save", "on", "(() => { const a = __app.atlas25d, W = a.world, other = W.stream.root.children.filter((g) => g.name !== 'street detail' && g.visible && (g.isMesh || g.children.some((m) => m.visible))).map((g) => g.name || g.userData.part || g.type);"
                               " return { s: __app.cam.scale, q: a.q, mode: a.stats.mode, streets: a.stats.drawn, other, up: W.stream.heightAt(0, 0) }; })()"),
                ("js", "__app.ui.setMapToggle('streets', false)"), ("until", "__app.atlas25d.stats.detail === 0 && __app.atlas25d.stats.mode === 'world'", 60000), ("save", "off", "__app.atlas25d.stats.drawn"),
                ("js", "__app.ui.setMapToggle('streets', true)"),
                ("js", ZOOM % 20), ("until", "__app.cam.maxScale === 40 && __app.atlas25d.stats.q === 0", 30000), ("save", "out", "[__app.cam.maxScale, __app.atlas25d.stats.q]")],
         expect="S.on.s === 160 && Math.abs(S.on.q - 0.8) < 1e-9 && S.on.mode === 'world' && S.on.streets > 2 && S.on.other.length === 0 && S.on.up === 0"
                " && S.off === 0 && S.out[0] === 40 && S.out[1] === 0"
                " || (console.log(JSON.stringify(S)), false)"),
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
                ("save", "dropped", "(__app.atlas25d.drop(), __app.cam.scale)"), # (at once: the limit opens again with the next picture)
                ("until", "__app.cam.scale >= 150 && __app.atlas25d.stats.mode === 'world'", 240000), ("save", "back", "__app.cam.scale")],
         expect="S.r.s === 160 && S.r.cue.includes('2.5D') && S.r.cue.includes('%') && S.r.now === '' && S.r.mode === 'world' && S.dropped === 40 && S.back === 160"
                " || (console.log(JSON.stringify(S)), false)"),
    # 2.5D depth occlusion at zoom 160: a twofive figure placed on the ground behind a tall atlas25d building/tower is
    # occluded by the world's depth buffer rather than drawn over the facade (preserveDrawingBuffer + keepDepth + L.end)
    dict(name="atlas25d: a twofive figure behind a tall 2.5D building at zoom 160 is occluded by depth",
         url="?twofive=1#at=4590,7226.4,1000",
         steps=[("js", "import('./js/core/util.js').then((u) => { const [x, y] = u.lonLatToMap(106.702, 10.773); __app.cam.stop?.(); __app.cam.x = x; __app.cam.y = y; __app.requestDraw(); })"),
                ("until", SETTLED, 240000), ("js", ZOOM % 160),
                ("until", SETTLED + " && __app.atlas25d.stats.mode === 'world' && Math.abs(__app.atlas25d.q - 0.8) < 1e-9 && (__app.atlas25d.world?.stream.detail?.stats.tiles || 0) > 0 && __app.twofive?.layer?.need('veh_bus', 3)", 240000),
                # (layer.js end(): an asset's program is built beside the frames and the asset left out of the picture until it is there. The check
                # draws once, in one go: a bus the map had not shown before was not in it, "ctrl opaque 0"; so it is asked for here first)
                ("until", "(() => { const A = __app, L = A.twofive.layer, c = A.cam; L.begin(c, { w: c.w, h: c.h, dpr: L.renderer.getPixelRatio(), sun: [45, 135], night: 0, tall: 1.5, noShadow: true });"
                          " const put = L.put('veh_bus', 3, c.x, c.y, 0, 0.006, ['#ff00ff', '#ff00ff']), r = L.end(); A.requestDraw(); return put && !r.wait; })()", 60000),
                ("save", "occ", "(() => { const A = __app, a = A.atlas25d, W = a.world, st = W.stream, det = st.detail, L = A.twofive.layer, cam = A.cam, q = a.q, M = 200;"
                              " const vw = cam.w / cam.scale, vh = cam.h / cam.scale;"
                              " let best = null;"
                              " for (let iy = -14; iy <= 14; iy++) for (let ix = -18; ix <= 18; ix++) {"
                              "   const mx = cam.x + (ix / 18) * 0.35 * vw, my = cam.y + (iy / 14) * 0.35 * vh;"
                              "   const [lx, ly] = st.F.toL((mx - W.frame.x) * M, (W.frame.y - my) * M);"
                              "   const h = det.roof(lx, ly, 0.2);"
                              "   if (h < 16 || (best && h <= best.h)) continue;"
                              "   if ([[2, 0], [-2, 0], [0, 2], [0, -2]].some(([dx, dy]) => det.roof(lx + dx, ly + dy, 0.1) < 14)) continue;"
                              "   const sx = Math.round((mx - cam.x) * cam.scale + cam.w / 2);"
                              "   const syBase = (my - cam.y) * cam.scale + cam.h / 2;"
                              "   const syRoof = (my - (q * h) / M - cam.y) * cam.scale + cam.h / 2;"
                              "   const sy = Math.round((syBase + syRoof) / 2);"
                              "   if (sx < 8 || sy < 8 || sx >= cam.w - 8 || sy >= cam.h - 8) continue;"
                              "   const myScr = cam.y + (sy - cam.h / 2) / cam.scale;"
                              "   best = { h, mx, my, sx, sy, myFig: myScr };"
                              " }"
                              " if (!best) return { found: false };"
                              " const dpr = L.renderer.getPixelRatio(), bw = L.canvas.width, bh = L.canvas.height;"
                              " const gx = Math.round(best.sx * dpr), gy = bh - 1 - Math.round(best.sy * dpr);"
                              " const gl = L.renderer.getContext();"
                              " const countMag = () => { const p = new Uint8Array(5 * 5 * 4); gl.readPixels(Math.max(0, gx - 2), Math.max(0, gy - 2), 5, 5, gl.RGBA, gl.UNSIGNED_BYTE, p);"
                              "   let mag = 0, opaque = 0; for (let i = 0; i < p.length; i += 4) { if (p[i+3] > 200) opaque++; if (p[i] - p[i+1] > 60 && p[i+2] - p[i+1] > 60 && p[i+3] > 200) mag++; } return { mag, opaque }; };"
                              " const opt = { w: cam.w, h: cam.h, dpr, sun: [45, 135], night: 0, tall: 1.5, noShadow: true };"
                              " L.begin(cam, opt); L.put('veh_bus', 3, best.mx, best.myFig, 0, 0.006, ['#ff00ff', '#ff00ff']); L.end();"
                              " const ctrl = countMag();"
                              " L.begin(cam, opt); L.put('veh_bus', 3, best.mx, best.myFig, 0, 0.006, ['#ff00ff', '#ff00ff']);"
                              " L.renderer.render(W.scene, W.camera); L.keepDepth((M * 0.8) / q / 4000);"
                              " const c2 = Object.assign(document.createElement('canvas'), { width: bw, height: bh }), x2 = c2.getContext('2d');"
                              " x2.drawImage(L.canvas, 0, 0);"
                              " const facade = countMag();"
                              " L.end();"
                              " const occ = countMag();"
                              " L.begin(cam, opt); L.end(); A.requestDraw();"
                              " return { found: true, h: +best.h.toFixed(1), ctrl, facade, occ }; })()")],
         # (drawn pixels, not magenta ones: the bus has black windows)
         expect="S.occ.found && S.occ.ctrl.opaque > 0 && S.occ.facade.opaque > 0 && S.occ.facade.mag === 0 && S.occ.occ.opaque === 0"
                " || (console.log(JSON.stringify(S.occ)), false)"),
]
