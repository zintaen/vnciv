"""tools/regress checks: does the picture stutter on the move (owner 2026-12-26)? Along a fixed route on real roads, through squares that are
not loaded yet: on foot 1.4 and 5 m/s, a motorbike and a car at the road's limit, a camera 60 m up at 25 m/s; STUTTER_S (60) seconds each.
Reported: the frames' median, 95th, 99th percentile and longest; how many over 50 and over 100 ms; what ran in the longest ones. The player is
carried along the line, so a parked cart or a red light never changes the route: the traffic, the squares, the people and the picture are the
game's own. It measures the machine too: it runs only with STUTTER=1, on a real graphics chip, alone (HEAVY_ALONE=1); elsewhere there is nothing to say."""
import json
import os

from regress.common import *  # noqa: F401,F403

_S = float(os.environ.get("STUTTER_S", "60"))
_TIER = os.environ.get("STUTTER_TIER", "clean")  # (the weak level; "real": the strong one)
# (from OpenStreetMap, map units of 200 m: Nam Kỳ Khởi Nghĩa from Võ Văn Kiệt north; the road south out of Diên Lâm)
_ROUTES = {
    "Tôn Thất Thiệp": ("4590.25,7226.15", 60, [[4589.168, 7226.624], [4588.955, 7226.138], [4588.444, 7224.922], [4588.153, 7224.624], [4587.438, 7223.951], [4586.726, 7223.288], [4585.656, 7222.287]]),
    "Diên Lâm": ("5836.18,6376.88", 50, [[5834.202, 6375.244], [5834.257, 6374.013], [5834.262, 6373.899], [5834.27, 6373.565], [5834.293, 6373.281], [5834.277, 6373.194], [5834.211, 6373.098], [5833.945, 6372.956], [5833.817, 6372.978], [5833.5, 6373.012], [5833.208, 6373.017], [5833.22, 6372.75], [5833.238, 6372.263], [5833.267, 6371.716], [5833.303, 6370.993], [5833.34, 6370.195], [5833.389, 6369.235], [5833.412, 6368.809]]),
}
# (count: the time the page spends in the calls that hand things to the graphics chip, and in reading data)
_COUNT = r"""(() => { const C = window.__cost = { upload: 0, program: 0, parse: 0 }, W = WebGL2RenderingContext.prototype;
  const wrap = (o, k, c) => { const f = o[k]; if (f) o[k] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { C[c] += performance.now() - t; } }; };
  for (const k of ['bufferData', 'bufferSubData', 'texImage2D', 'texSubImage2D', 'texSubImage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'compressedTexSubImage3D', 'generateMipmap', 'texStorage2D', 'texStorage3D']) wrap(W, k, 'upload');
  for (const k of ['compileShader', 'linkProgram', 'getProgramParameter', 'getProgramInfoLog', 'getUniformLocation']) wrap(W, k, 'program');
  wrap(JSON, 'parse', 'parse'); })()"""
_RUN = r"""(async (route, v, up, sec, kind) => { const G = window.__game, F = await import('./js/ext/game/logic/frame.js');
  const P = route.map(([x, y]) => F.toLocal(G.C, x, y)), L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const at = (s) => { s = Math.min(s, L[L.length - 1] - 0.01); let i = 1; while (L[i] < s) i++; const u = (s - L[i - 1]) / (L[i] - L[i - 1]), a = P[i - 1], b = P[i]; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, Math.atan2(b[0] - a[0], b[1] - a[1])]; };
  if (kind) { const p = { id: 'stutter', kind, x: G.px, y: G.py, h: 0, rideable: true }; G.live.parked.push(p); if (!G.live.getOn(p, G.me)) return { frames: 0, error: 'could not get on the ' + kind }; }
  const u0 = G.update, r0 = G.render, loaf = [], left0 = G.fps; let s = 0, pace = 20, on = true; G.fps = 60; dispatchEvent(new Event('focus'));
  const O = new PerformanceObserver((l) => loaf.push(...l.getEntries())); try { O.observe({ type: 'long-animation-frame' }); } catch { /* an older browser: no names */ }
  G.update = function (dt, ts) { s += pace * dt; const [x, y, yaw] = at(s), c = this.live.car; if (c) Object.assign(c.st, { x, y, h: Math.PI / 2 - yaw, v: pace }); this.px = x; this.py = y; this.ph = this.face = yaw; this.yaw += Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) * Math.min(1, dt * 3); return u0.call(this, dt, ts); };
  if (up) G.render = function (...a) { const c = this.world.camera; c.position.y += 57; c.lookAt(this.px + Math.sin(this.yaw) * 60, 0, -this.py - Math.cos(this.yaw) * 60); c.updateMatrixWorld(); return r0.apply(this, a); };
  // first to 40 m before new squares are asked for (every 200 m), or a walk would never meet one
  await new Promise((ok) => { const f = () => (s >= 160 ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }); pace = v;
  const squares0 = G.stream.detail?.stats.builds || 0, T = [], K = []; let last = null, c0 = { ...__cost };
  await new Promise((ok) => { let t0 = null; const f = (t) => { t0 ??= t; if (last != null) { T.push(t - last); K.push([last, { upload: __cost.upload - c0.upload, program: __cost.program - c0.program, parse: __cost.parse - c0.parse }]); c0 = { ...__cost }; } last = t; if (t - t0 < sec * 1000) requestAnimationFrame(f); else ok(); }; requestAnimationFrame(f); });
  G.update = u0; G.render = r0; G.fps = left0; O.disconnect();
  const q = [...T].sort((a, b) => a - b), pc = (p) => Math.round(q[Math.min(q.length - 1, Math.floor(p * q.length))] * 10) / 10;
  const worst = T.map((ms, i) => [ms, i]).sort((a, b) => b[0] - a[0]).slice(0, 5).map(([ms, i]) => { const [t, k] = K[i], e = loaf.filter((x) => x.startTime < t + ms && x.startTime + x.duration > t).flatMap((x) => x.scripts).sort((a, b) => b.duration - a.duration).slice(0, 3).map((x) => `${Math.round(x.duration)} ms ${x.sourceFunctionName || x.invoker} ${(x.sourceURL || '').split('/').pop().split('?')[0]}`);
    return { ms: Math.round(ms), upload: Math.round(k.upload), program: Math.round(k.program), parse: Math.round(k.parse), ran: e }; });
  return { rode: G.live.car?.st.kind || null, frames: T.length, median: pc(0.5), p95: pc(0.95), p99: pc(0.99), max: Math.round(q[q.length - 1]), over50: T.filter((v) => v > 50).length, over100: T.filter((v) => v > 100).length, squares: (G.stream.detail?.stats.builds || 0) - squares0, worst }; })"""
_WAYS = lambda limit: [("walk", 1.4, 0, None), ("run", 5, 0, None), ("motorbike", limit / 3.6, 0, "scooter"), ("car", limit / 3.6, 0, "sedan"), ("camera 60 m up", 25, 1, None)]  # noqa: E731
_WHEEL = "(() => { const t = setInterval(() => window.__game?.flight?.go ? clearInterval(t) : document.elementFromPoint(innerWidth / 2, innerHeight / 2 + 20).dispatchEvent(new WheelEvent('wheel', {deltaY: -60, clientX: innerWidth / 2, clientY: innerHeight / 2 + 20, bubbles: true, cancelable: true})), 60); })()"  # (a wheel that keeps turning until the way down has begun)

_URL = "?twofive=1&seamless=1&hour=10#at=%s,10.79"
_DOWN = [("until", "__app.cam.scale >= 158", 120000), ("js", _WHEEL), ("until", "window.__game && !__game.below && !__game.flight", 200000), ("wait", 3000, "the first view has come in")]
_OK = "(q) => q.frames > 0 && q.median <= 33.4 && q.over100 === 0 && q.over50 <= q.frames / 200"

CHECKS = [] if os.environ.get("STUTTER") != "1" else [dict(
    name=f"stutter: {way} at {place}, {_TIER} level, cold and warm cache",
    url=_URL % at, ready="Boolean(window.__app?.cam)", init=f"try {{ localStorage.setItem('vnciv-game-gfx', '{_TIER}'); }} catch {{ /* a frame without storage */ }} " + _COUNT,
    steps=[*_DOWN, ("save", "cold", go := f"{_RUN}({json.dumps(route)}, {v}, {up}, {_S}, {json.dumps(kind)})"), ("goto", _URL % at), *_DOWN, ("save", "warm", go)],
    # the limits (30 pictures a second, none over 100 ms, over 50 ms rare: 1 in 200): to be settled from three lone runs
    expect=f"(console.log('STUTTER ' + JSON.stringify(S)), [S.cold, S.warm].every({_OK}))",
) for place, (at, limit, route) in _ROUTES.items() for way, v, up, kind in _WAYS(limit)]
