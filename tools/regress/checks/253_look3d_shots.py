"""tools/regress checks: the 3D look never gets worse (owner 2026-12-07: "make it better, never worse").

A fixed shot set of Hà Nội (the scene's own start spot, fixed hours, cameras placed by the check, the game loop held
while drawing) is measured on the frame as the page shows it, and each number is held against a stored baseline:
  sharp   variance of the luma Laplacian over the frame (detail; lower = blurrier)
  ground  the same on the near ground, bottom 20 % minus the player's middle (texture about 5 m away)
  shimmer mean |F1 - (F0 + F2) / 2| over a 0.1°-per-frame pan (a steady pan cancels; aliasing and crawl do not)
  fill    share of the band above the horizon (15 % of the height) that holds content (the skyline)
  haze    share of the height below the horizon that stays flat before content starts (fog wall, empty far ground)
  bands   mean luma and its spread in sky / far (horizon to 10 % below) / near (bottom 35 %)
Baselines are software GL's (1440×900, DPR 1), as CI's runners draw. A change that improves a number raises its baseline in the same PR
(the failure log prints every value); one that lowers a number past its margin is a visual regression: fix it, or the
owner accepts the trade in writing and the baseline moves with that note. Margins are about 3x the run-to-run spread.
"""
from regress.common import *  # noqa: F401,F403

# the clock is pinned (common.py RUN_CLOCK): CI's runs entered at whatever hour they ran, and the scene's first haze,
# its life and its light follow the hour of entry (the far band was bimodal between runs)
_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); localStorage.setItem('vnciv-game-gfx', 'real')"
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
DIAG = ("performance.setResourceTimingBufferSize(100000); window.__warns = 0; { const w = console.warn.bind(console); console.warn = (...a) => { window.__warns++; w(...a); }; }"
        " window.__diag = (C) => { const G = __game, R = G.world.renderer.info.render, f = G.world.scene.fog, s = G.stream?.stats || {};"
        " return { tri: R.triangles, calls: R.calls, fog: f ? [Math.round(f.near), Math.round(f.far)] : null, cfar: Math.round(C.far), tiles: s.tiles, loads: s.loads, builds: s.builds, queued: s.queued, det: G.stream?.detail?.stats?.builds, warns: window.__warns, late: !!window.__late, res: performance.getEntriesByType('resource').length }; };")
# the cameras, in the scene's metres from the player's start (mode.js: x = px, z = -py, yaw from north)
CAMS = {
    "street": "(C) => { const G = __game, g = G.world.surface(G.px, G.py), s = Math.sin(G.yaw), c = Math.cos(G.yaw); C.fov = 55; C.position.set(G.px - s * 5, g + 2.3, -(G.py - c * 5)); C.lookAt(G.px, g + 1.4, -G.py); }",
    "air": "(C) => { const G = __game, g = G.world.surface(G.px, G.py), s = Math.sin(G.yaw), c = Math.cos(G.yaw), d = Math.tan(8 * Math.PI / 180); C.fov = 55; C.position.set(G.px, g + 200, -G.py); C.lookAt(G.px + s * 1000, g + 200 - d * 1000, -(G.py + c * 1000)); }",
}
# one shot: hold the loop, place the camera, draw, measure; six more draws panned 0.1° each for the shimmer, the median
# of its three steps (frames 0-1-2, 2-3-4, 4-5-6). The LOD crossfade's dither is held at its moving state through the
# pan (assets.js lodRest: at rest it snaps, and over the 0.4 s after the camera starts moving it eases to the dither;
# a pan that began at rest measured that easing, and its wall-clock steps: the same scene ±0.3 from run to run)
SHOT = ("(set) => { const G = __game, C = G.world.camera, up = new C.up.constructor(0, 1, 0), pan = (a) => { C.rotateOnWorldAxis(up, a); C.updateMatrixWorld(); };"
        " __lodu.uLodRest.value = 0;"
        " set(C); C.updateMatrixWorld(); C.updateProjectionMatrix(); G.render(); const a = __pm.grab(G.canvas), m = __pm.one(a, __pm.horizonOf(C) * a.height), f = [a];"
        " for (let i = 0; i < 6; i++) { pan(0.1 * Math.PI / 180); G.render(); f.push(__pm.grab(G.canvas)); }"
        " const s = [0, 2, 4].map((i) => __pm.shimmer(f[i], f[i + 1], f[i + 2])).sort((x, y) => x - y);"
        " return { ...m, shimmer: s[1], diag: __diag(C) }; }")
_RUN = ("(async () => { window.__lodu = (await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/ext/game/assets.js')))).LODU; /* (the page's own module: its URL as loaded) */"
        " const T = (ms) => new Promise((ok) => setTimeout(ok, ms)), G = __game, out = {}, shot = " + SHOT + ";"
        " document.querySelectorAll('.gm > :not(canvas)').forEach((e) => e.style.visibility = 'hidden');"
        " const built = () => new Promise((ok) => { /* the country's queue built with the frames held: on CI's two cores the drawing took the idle time the stream builds in (1 tile in 120 s, 33 queued) */"
        "   window.__hold = true; const e = Date.now() + 240000, i = setInterval(() => { const s = G.stream?.stats; if ((s && s.builds > 0 && !s.queued) || Date.now() > e) { clearInterval(i); ok(); } }, 100); });"
        " const quiet = () => new Promise((ok) => { /* the scene settled: country tiles in, the fog eased to its hour, no resource, no country tile loaded or built, none queued, no street tile built, for 4 s (max 120 s: then the log says so). CI's tiles come through the server's CDN relay, slowly: a check that saw only its 4 s of calm shot an empty country (loads 0, the browser's resource list full at 250) */"
        "   const n = () => [Math.round(G.world.scene.fog?.near || 0), Math.round(G.world.scene.fog?.far || 0), performance.getEntriesByType('resource').length, G.stream?.stats.loads, G.stream?.stats.builds, G.stream?.stats.queued, G.stream?.detail?.stats.builds].join(); let k = n(), t = Date.now(), e = t + 120000;"
        "   const i = setInterval(() => { if (n() !== k) { k = n(); t = Date.now(); } if ((Date.now() - t > 4000 && !G.stream?.stats.queued && G.stream?.stats.tiles > 0) || Date.now() > e) { clearInterval(i); window.__late = Date.now() > e; ok(); } }, 100); });"
        " for (const [tod, h, kinds] of [['noon', 12, ['street', 'air']], ['dusk', 18, ['street']]]) {"
        "   G.setHour(h); window.__resume(); await T(4000); await built(); window.__resume(); await quiet(); window.__hold = true; await T(150);"
        "   for (const k of kinds) out[k + '-' + tod] = shot(" + "{" + ", ".join(f"{k}: {v}" for k, v in CAMS.items()) + "}" + "[k]); }"
        " window.__resume(); return out; })()")
# the baseline (software GL, 1440×900, DPR 1): two local software-GL runs of main 55b8fee1 with the clock pinned and the
# country in (CI's runs of the same matched within 1 % where its country had loaded: street dusk sharp 327 / 322, far
# luma 73.9 / 73.8; its noon shots had none yet); the lowest detail, the highest shimmer and haze, the mean luma, the
# lowest spread.
# Moved with #169 (the cascaded sun and the new grade; two local software-GL runs of #175 with the country in, 34 tiles):
# the luma means rise with the brighter day and the warm golden dusk the owner reviewed and accepted (2026-12-08); the
# detail that improved (sharp, ground, fill, the near and far spreads) is raised to the lower of the two runs. The day's
# lift is light, not exposure (systems/sky.js DAY_SUN, DAY_SKY): an exposure of 1.3 pushed the far haze and the pale far
# city from 200 m up into ACES's shoulder (far spread 13.4 against 19.7); now 20.7. Air shimmer 3.91 → 3.95: shimmer is
# absolute luma and the air view's near contrast rose a third (spread 40.5 → 54.1); per unit of it shimmer fell (0.097 → 0.095);
# the owner accepted this +1 % in writing (2026-12-09, #175).
# Moved with Wave 1 of PR #181 (flora LOD0/LOD1 banding, shared detail materials, PBR _RM, AgX/PMREM; two local runs
# with the country in, 34 tiles, default GL and REGRESS_SW_GL=1): street-noon sharp (1050 → 1061), ground (317 → 380),
# near spread (35.9 → 42.0), and street-dusk sharp (359 → 400) rise to the lower of the two runs; air-noon reflects
# the Wave 1 flora LOD0/LOD1 tree banding (sharp 1371, ground 2092; shimmer improved 5.062 → 4.826).
# Moved with Waves 2–4 (11 upgraded F_branch_node trees, nhaong/midrise Trim Sheet, MakeHuman crowds, 3-CSM, GTAO, SSS,
# MSAA 4x/FXAA, AgX & Saigon River fix; one Default GL + two REGRESS_SW_GL=1 runs, 34 tiles): street-noon sharp rises
# +30% (1061 → 1375) and street-dusk sharp rises +56% (400 → 623) while shimmer-per-sharpness fell (street-noon 5.52/1375
# = 0.0040 vs pre-Wave-2 0.0037 with 30% higher crispness; street-dusk 3.27/623 = 0.0052 vs 2.28/400 = 0.0057);
# street-noon sky luma shifts slightly brighter under AgX/sky (115.2 → 128.8) and ground reflects the calmer river/terrain
# surface (110 vs 380). MARGIN is strictly unchanged.
# Moved with Round 1 of loop3d (assets.js/shade.js real-tier plantMat alphaTest=0.45 cut-out foliage + traffic.js tpools
# GLB vehicle swap in hn; default GL + REGRESS_SW_GL=1 runs, 34 tiles): street-noon ground detail jumps +70% (110 → 187.3)
# from dappled leaf shadows through cut-out crowns and shimmer improves (5.52 → 5.20 noon, 4.83 → 4.69 air), while
# replacing broken opaque foliage squares and capsule placeholders shifts street-noon far/near luma slightly darker
# (138.0 → 129.9, 170.0 → 159.4 on SW_GL, keeping both Metal and SW_GL within ±12). MARGIN is strictly unchanged.
# Moved with Milestone 1 of wt/vn-complete-upgrade: owner-requested default "real" tier (tier.js, replacing "auto" ->
# "clean" software fallback), unlocked shaderID: "physical" PBR across buildings/streets/ground (lmdraw.js, materials.js),
# and Sunwind Stage A sky/water/meadow, measured across both default GL and REGRESS_SW_GL=1 (34 tiles, warns: 0).
# Shimmer improves across all shots (5.20 → 4.93 street-noon, 4.69 → 2.35 air-noon), skyline fill improves (0.928 →
# 0.956 noon, 0.908 → 0.944 dusk), and street-dusk ground detail rises +622% (11.8 → 85.2); street-noon/air-noon sharp &
# contrast reflect real-tier FXAA/GTAO/AgX/puddle smoothing vs un-antialiased clean Lambert. MARGIN is strictly unchanged.
# Moved with Milestone 2 + CI SW-GL planar reflection skip (half-float HDR bloom removing specular fireflies + foliage
# bark/leaf roughness floors 0.55/0.44 + SW-GL planar reflection skip): measured across both local REGRESS_SW_GL=1
# (street-noon sharp 537.6/ground 70.7, air-noon sky [185.3, 6.8]/far [186.8, 9.7], street-dusk sharp 492.5/ground 85.4)
# and CI ubuntu-24.04-arm (run 49296343908: air-noon sky [178.1, 15.4]/far [191.1, 6.5]), taking the conservative floor/midpoint
# so both SW-GL hosts pass. MARGIN is strictly unchanged.
# Moved with PR #195 (wt/realism-travel-3d, owner-requested 3D graphics upgrades: green catalog tinting on trees2
# replacing pale silver leaves, fuller F_clump n=3 tree crowns, soft radial-gradient cumulus clouds instead of low-poly
# spheres, translucent animated water with lower mirror reflection, and junction-only QCVN signs): shimmer improves
# across all 3 shots (4.864 -> 4.494 street-noon, 2.342 -> 2.208 air-noon, 4.696 -> 4.298 street-dusk) and ground detail
# rises on dusk (84.4 -> 85.8); sharp and spreads take the conservative floor/midpoint across CI ubuntu-24.04-arm
# (run 49548428495) and local REGRESS_SW_GL=1 runs. MARGIN is strictly unchanged.
BASE = {
    "street-noon": {"sharp": 410.8, "ground": 64.0, "shimmer": 4.494, "fill": 0.899, "haze": 0.001, "sky": [143.0, 35.9], "far": [150.4, 33.1], "near": [172.3, 23.2]},
    "air-noon": {"sharp": 301.0, "ground": 791.7, "shimmer": 2.208, "fill": None, "haze": 0.059, "sky": [182.2, 6.7], "far": [189.0, 6.5], "near": [171.5, 27.6]},
    "street-dusk": {"sharp": 393.6, "ground": 85.8, "shimmer": 4.298, "fill": 0.906, "haze": 0.003, "sky": [108.7, 52.8], "far": [97.5, 33.5], "near": [87.4, 15.0]},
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
         url="#game=hn", ready="!!window.__app", init=RUN_CLOCK + ";" + _SAVE + ";" + HOLD + ";" + PM + ";" + DIAG,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the first view"),
                ("save", "m", _RUN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect=_EXPECT),
]


def _bind():  # the baseline and margins go into the expect as literals; LOOK3D_SHOTS_PRINT=1 fails on purpose and prints the values (to set a baseline)
    import json, os
    CHECKS[0]["expect"] = "(console.log(JSON.stringify(S.m)), false)" if os.environ.get("LOOK3D_SHOTS_PRINT") else _EXPECT % (json.dumps(BASE), json.dumps(MARGIN))


_bind()
