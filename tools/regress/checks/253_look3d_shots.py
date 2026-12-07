"""tools/regress checks: the 3D look never gets worse (owner 2026-12-07: "make it better, never worse").

A fixed shot set of Hà Nội (the scene's own start spot, fixed hours, cameras placed by the check, the game loop held
while drawing) is measured on the frame as the page shows it, and each number is held against a stored baseline:
  sharp   variance of the luma Laplacian over the frame (detail; lower = blurrier)
  ground  the same on the near ground, bottom 20 % minus the player's middle (texture about 5 m away)
  shimmer mean |F1 - (F0 + F2) / 2| over a 0.1°-per-frame pan (a steady pan cancels; aliasing and crawl do not)
  fill    share of the band above the horizon (15 % of the height) that holds content (the skyline)
  haze    share of the height below the horizon that stays flat before content starts (fog wall, empty far ground)
  bands   mean luma and its spread in sky / far (horizon to 10 % below) / near (bottom 35 %)
Baselines are CI's (software GL, 1440×900, DPR 1). A change that improves a number raises its baseline in the same PR
(the failure log prints every value); one that lowers a number past its margin is a visual regression: fix it, or the
owner accepts the trade in writing and the baseline moves with that note. Margins are about 3x the run-to-run spread.
"""
from regress.common import *  # noqa: F401,F403

# the clock is pinned (CI's runs entered at whatever hour they ran: the scene's first haze, its life and its light differ
# by the hour of entry, and the far band was bimodal between runs): Vietnam noon on 2027-01-15, running at real speed
# (after the weather fixture's 12 h, so no live weather applies)
_CLOCK = "{ const T0 = Date.parse('2027-01-15T05:00:00Z'), r0 = Date.now(), D = Date.now.bind(Date); Date.now = () => T0 + (D() - r0); }"
_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))"
# the page's frames can be held: window.__hold queues the callbacks until __resume()
HOLD = ("(()=>{const r=requestAnimationFrame.bind(window);let q=[];window.__hold=false;"
        "window.requestAnimationFrame=cb=>{if(window.__hold){q.push(cb);return 0}return r(cb)};"
        "window.__resume=()=>{window.__hold=false;const z=q;q=[];z.forEach(cb=>r(cb))}})()")
# window.__pm: the picture metrics (also used by the reference comparison: one implementation)
PM = r"""window.__pm = (() => {
  const luma = (im) => { const n = im.width * im.height, L = new Float32Array(n), d = im.data; for (let i = 0; i < n; i++) L[i] = 0.2126 * d[4 * i] + 0.7152 * d[4 * i + 1] + 0.0722 * d[4 * i + 2]; return L; };
  const lapVar = (L, W, x0, x1, y0, y1, skip) => { let s = 0, s2 = 0, n = 0;
    for (let y = Math.max(1, y0); y < Math.min(y1, L.length / W - 1); y++) for (let x = Math.max(1, x0); x < Math.min(x1, W - 1); x++) {
      if (skip && x >= skip[0] && x < skip[1]) continue; const i = y * W + x, v = 4 * L[i] - L[i - 1] - L[i + 1] - L[i - W] - L[i + W]; s += v; s2 += v * v; n++; }
    return n ? s2 / n - (s / n) ** 2 : 0; };
  const band = (L, W, y0, y1) => { let s = 0, s2 = 0, n = 0;
    for (let y = Math.max(0, y0 | 0); y < Math.min(y1 | 0, L.length / W); y++) for (let x = 0; x < W; x++) { const v = L[y * W + x]; s += v; s2 += v * v; n++; }
    return n ? [Math.round(s / n * 10) / 10, Math.round(Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)) * 10) / 10] : [null, null]; };
  const r = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
  return {
    one(im, hRow) {
      const W = im.width, H = im.height, L = luma(im), h = Math.max(0, Math.min(H - 1, Math.round(hRow))), top = Math.max(0, h - Math.round(0.15 * H));
      let fill = 0;
      if (h - top > 4) { for (let x = 0; x < W; x += 2) { let y = top + 1; for (; y < h; y++) if (Math.abs(L[y * W + x] - L[(y - 1) * W + x]) > 3) break; fill += (h - y) / (h - top); } fill /= Math.ceil(W / 2); }
      const hz = []; for (let x = 0; x < W; x += 4) { let y = h + 1; for (; y < H; y++) if (Math.abs(L[y * W + x] - L[(y - 1) * W + x]) > 3) break; hz.push((y - h) / H); }
      hz.sort((a, b) => a - b);
      return { sharp: r(lapVar(L, W, 0, W, 0, H)), ground: r(lapVar(L, W, Math.round(0.05 * W), Math.round(0.95 * W), Math.round(0.8 * H), H, [Math.round(0.35 * W), Math.round(0.65 * W)])),
        fill: h - top > 4 ? r(fill, 3) : null, haze: r(hz[hz.length >> 1], 3), horizon: r(h / H, 3),
        sky: h > 4 ? band(L, W, 0, h) : [null, null], far: band(L, W, h, h + 0.1 * H), near: band(L, W, 0.65 * H, H) };
    },
    shimmer(a, b, c) { const A = luma(a), B = luma(b), C = luma(c); let s = 0; for (let i = 0; i < A.length; i++) s += Math.abs(B[i] - (A[i] + C[i]) / 2); return r(s / A.length, 3); },
    grab(cv) { const w = Math.round(cv.clientWidth * devicePixelRatio), h = Math.round(cv.clientHeight * devicePixelRatio), o = (this.c ||= document.createElement("canvas"));
      o.width = w; o.height = h; const x = o.getContext("2d", { willReadFrequently: true }); x.drawImage(cv, 0, 0, w, h); return x.getImageData(0, 0, w, h); },
    horizonOf(cam) { const e = cam.matrixWorld.elements, p = Math.asin(Math.max(-1, Math.min(1, -e[9]))); return 0.5 * (1 + Math.tan(p) / Math.tan(cam.fov * Math.PI / 360)); },
  };
})();"""
# what was drawn and streamed at the shot (the log tells a missing far tile from a look change)
DIAG = ("window.__warns = 0; { const w = console.warn.bind(console); console.warn = (...a) => { window.__warns++; w(...a); }; }"
        " window.__diag = (C) => { const G = __game, R = G.world.renderer.info.render, f = G.world.scene.fog, s = G.stream?.stats || {};"
        " return { tri: R.triangles, calls: R.calls, fog: f ? [Math.round(f.near), Math.round(f.far)] : null, cfar: Math.round(C.far), tiles: s.tiles, loads: s.loads, builds: s.builds, queued: s.queued, det: G.stream?.detail?.stats?.builds, warns: window.__warns, res: performance.getEntriesByType('resource').length }; };")
# the cameras, in the scene's metres from the player's start (mode.js: x = px, z = -py, yaw from north)
CAMS = {
    "street": "(C) => { const G = __game, g = G.world.surface(G.px, G.py), s = Math.sin(G.yaw), c = Math.cos(G.yaw); C.fov = 55; C.position.set(G.px - s * 5, g + 2.3, -(G.py - c * 5)); C.lookAt(G.px, g + 1.4, -G.py); }",
    "air": "(C) => { const G = __game, g = G.world.surface(G.px, G.py), s = Math.sin(G.yaw), c = Math.cos(G.yaw), d = Math.tan(8 * Math.PI / 180); C.fov = 55; C.position.set(G.px, g + 200, -G.py); C.lookAt(G.px + s * 1000, g + 200 - d * 1000, -(G.py + c * 1000)); }",
}
# one shot: hold the loop, place the camera, draw, measure; two more draws panned 0.1° each for the shimmer
SHOT = ("(set) => { const G = __game, C = G.world.camera, up = new C.up.constructor(0, 1, 0), pan = (a) => { C.rotateOnWorldAxis(up, a); C.updateMatrixWorld(); };"
        " set(C); C.updateMatrixWorld(); C.updateProjectionMatrix(); G.render(); const a = __pm.grab(G.canvas), m = __pm.one(a, __pm.horizonOf(C) * a.height);"
        " pan(0.1 * Math.PI / 180); G.render(); const b = __pm.grab(G.canvas); pan(0.1 * Math.PI / 180); G.render(); const c = __pm.grab(G.canvas);"
        " return { ...m, shimmer: __pm.shimmer(a, b, c), diag: __diag(C) }; }")
_RUN = ("(async () => { const T = (ms) => new Promise((ok) => setTimeout(ok, ms)), G = __game, out = {}, shot = " + SHOT + ";"
        " document.querySelectorAll('.gm > :not(canvas)').forEach((e) => e.style.visibility = 'hidden');"
        " const quiet = () => new Promise((ok) => { /* the scene settled: the fog eased to its hour, no resource, no country tile loaded or built, none queued, no street tile built, for 4 s (max 45 s) */"
        "   const n = () => [Math.round(G.world.scene.fog?.near || 0), Math.round(G.world.scene.fog?.far || 0), performance.getEntriesByType('resource').length, G.stream?.stats.loads, G.stream?.stats.builds, G.stream?.stats.queued, G.stream?.detail?.stats.builds].join(); let k = n(), t = Date.now(), e = t + 45000;"
        "   const i = setInterval(() => { if (n() !== k) { k = n(); t = Date.now(); } if ((Date.now() - t > 4000 && !G.stream?.stats.queued) || Date.now() > e) { clearInterval(i); ok(); } }, 100); });"
        " for (const [tod, h, kinds] of [['noon', 12, ['street', 'air']], ['dusk', 18, ['street']]]) {"
        "   G.setHour(h); window.__resume(); await T(4000); await quiet(); window.__hold = true; await T(150);"
        "   for (const k of kinds) out[k + '-' + tod] = shot(" + "{" + ", ".join(f"{k}: {v}" for k, v in CAMS.items()) + "}" + "[k]); }"
        " window.__resume(); return out; })()")
# CI's numbers (software GL, 1440×900, DPR 1), main at the time of writing; see the module note for moving them
BASE = {  # (CI's two runs of main bdce55f9 + this check, after the country stream's queue drained: the lowest detail, the highest shimmer and haze, the mean luma, the lowest spread; a local software-GL run frames more of the street, sharper and darker: street noon 786 / sky luma 107)
    "street-noon": {"sharp": 421, "ground": 8, "shimmer": 1.94, "fill": 0.71, "haze": 0.003, "sky": [153.4, 60.7], "far": [135.4, 45.7], "near": [158, 28.3]},
    "air-noon": {"sharp": 1376, "ground": 1643, "shimmer": 5.06, "fill": None, "haze": 0.071, "sky": [172.7, 7.3], "far": [201.6, 16.6], "near": [125.3, 45.5]},  # (the hour's fog held, 2026-12-07: CI's figures moved as three local runs moved: detail × 1.93, ground × 1.27, shimmer × 1.44, the far city 15 luma darker, more spread)
    "street-dusk": {"sharp": 266, "ground": 4.1, "shimmer": 1.81, "fill": 0.83, "haze": 0.006, "sky": [74.5, 35], "far": [77.6, 32.9], "near": [74.8, 19.8]},
}
# the margins: a ratio for detail (sharp, ground: at least this share of the baseline; shimmer: at most this multiple),
# absolute steps for shares (fill down, haze up) and for the bands (mean luma moves, spread shrinks)
MARGIN = {"sharp": 0.8, "ground": 0.75, "shimmer": 1.3, "fill": 0.08, "haze": 0.03, "luma": 12, "spread": 0.75}
_EXPECT = ("(() => { const B = %s, M = %s, bad = [];"
           " for (const [k, b] of Object.entries(B)) { const v = S.m[k]; if (!v) { bad.push(k + ': no shot'); continue; }"
           "   if (b.sharp != null && v.sharp < b.sharp * M.sharp) bad.push(`${k} sharp ${v.sharp} < ${b.sharp} × ${M.sharp}`);"
           "   if (b.ground != null && v.ground < b.ground * M.ground) bad.push(`${k} ground ${v.ground} < ${b.ground} × ${M.ground}`);"
           "   if (b.shimmer != null && v.shimmer > b.shimmer * M.shimmer) bad.push(`${k} shimmer ${v.shimmer} > ${b.shimmer} × ${M.shimmer}`);"
           "   if (b.fill != null && v.fill < b.fill - M.fill) bad.push(`${k} fill ${v.fill} < ${b.fill} - ${M.fill}`);"
           "   if (b.haze != null && v.haze > b.haze + M.haze) bad.push(`${k} haze ${v.haze} > ${b.haze} + ${M.haze}`);"
           "   for (const z of ['sky', 'far', 'near']) if (b[z] && b[z][0] != null) { if (Math.abs(v[z][0] - b[z][0]) > M.luma) bad.push(`${k} ${z} luma ${v[z][0]} vs ${b[z][0]}`);"
           "     if (v[z][1] < b[z][1] * M.spread) bad.push(`${k} ${z} spread ${v[z][1]} < ${b[z][1]} × ${M.spread}`); } }"
           " return !bad.length || (console.log(bad.join('; ') + ' | ' + JSON.stringify(S.m)), false); })()")
CHECKS = [
    dict(name="look3d shots: the fixed Hà Nội shot set (street noon and dusk, 200 m up at noon) is no blurrier, no more shimmering, no more fogged-out and no flatter than its baseline",
         url="#game=hn", ready="!!window.__app", init=_CLOCK + ";" + _SAVE + ";" + HOLD + ";" + PM + ";" + DIAG,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the first view"),
                ("save", "m", _RUN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect=_EXPECT),
]


def _bind():  # the baseline and margins go into the expect as literals; LOOK3D_SHOTS_PRINT=1 fails on purpose and prints the values (to set a baseline)
    import json, os
    CHECKS[0]["expect"] = "(console.log(JSON.stringify(S.m)), false)" if os.environ.get("LOOK3D_SHOTS_PRINT") else _EXPECT % (json.dumps(BASE), json.dumps(MARGIN))


_bind()
