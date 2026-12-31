"""tools/regress checks: feet and wheels stand on the ground one sees (world.js off, detail/draw.js floorMesh). The scene is drawn from straight above and its
depth read back; the ground asked for (W.surface) lies within 3 cm of it on squares, yards and streets. (The painted ground lies 3 to 6 cm over the bare
plane and nobody stood on it: every tyre on a square was that deep in it.)"""
from regress.common import *  # noqa: F401,F403

# What gives way to a look from above goes first (people, vehicles); the paint writes no depth of its own, so it is made to, where it is painted at all.
DEPTH = r"""(async () => { const G = __game, W = G.world, T = await import('/js/vendor/three/three.module.js'), r = W.renderer, N = 512, R = 30, cy = W.surface(G.px, G.py) + 2.2, made = [], hid = [];
  const cam = new T.OrthographicCamera(-R, R, R, -R, 0.05, 6); cam.position.set(G.px, cy, -G.py); cam.up.set(0, 0, -1); cam.lookAt(G.px, cy - 1, -G.py); cam.updateMatrixWorld(true); cam.layers.mask = W.camera.layers.mask;
  W.scene.traverse((o) => { if (o.visible && (o.userData?.spec || o.userData?.char || o.isSkinnedMesh)) { hid.push(o); o.visible = false; } if (o.isMesh && /^(floor|street detail)$/.test(o.parent?.name || o.parent?.parent?.name || '') && o.material.transparent && o.material.map && !o.material.depthWrite) made.push(o.material); });
  const set = (on) => { for (const m of made) { m.depthWrite = on; m.alphaTest = on ? 0.5 : 0; m.needsUpdate = true; } }, D = new T.DepthTexture(N, N, T.FloatType), A = new T.WebGLRenderTarget(N, N, { depthTexture: D }), F = new T.WebGLRenderTarget(N, N, { type: T.FloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter }), was = r.getRenderTarget(), auto = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false; set(true); r.setRenderTarget(A); r.clear(); r.render(W.scene, cam); set(false); for (const o of hid) o.visible = true;
  const q = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: { t: { value: D } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'uniform sampler2D t; varying vec2 u; void main(){ gl_FragColor = vec4(texture2D(t, u).r, 0., 0., 1.); }', depthTest: false })), s = new T.Scene(), b = new Float32Array(N * N * 4);
  q.frustumCulled = false; s.add(q); r.setRenderTarget(F); r.render(s, new T.Camera()); r.readRenderTargetPixels(F, 0, 0, N, N, b); r.setRenderTarget(was); r.shadowMap.autoUpdate = auto; A.dispose(); F.dispose(); D.dispose();
  const d = []; for (let j = 4; j < N; j += 8) for (let i = 4; i < N; i += 8) { const h = W.surface(G.px - R + ((i + 0.5) * 2 * R) / N, G.py - R + ((j + 0.5) * 2 * R) / N), v = cy - 0.05 - b[(j * N + i) * 4] * 5.95 - h; if (h < cy - 0.1 && Math.abs(v) < 0.3) d.push(v); } // (what stands on it is no ground)
  d.sort((x, y) => x - y); return { painted: made.length, n: d.length, middle: +d[d.length >> 1].toFixed(3), off: +(d.filter((v) => Math.abs(v) > 0.03).length / d.length).toFixed(3) }; })()"""
_RUN = ("(async () => { let ts = performance.now() / 1000; const run = async (done, s) => { const t0 = performance.now(); while (!done() && performance.now() - t0 < s * 1000) {"
        " for (let i = 0; i < 4; i++) __game.update(1 / 30, (ts += 1 / 30)); await new Promise((ok) => setTimeout(ok, 40)); } };"
        " await run(() => __game.stream?.detail?.stats.floors > 0 && __game.stream.detail.stats.tiles > 0, 300); await run(() => false, 8); return 1; })()")

CHECKS = [
    dict(name=f"ground as drawn ({city}): feet and wheels stand on the ground one sees, not in it", url=f"#game={city}", ready="!!window.__app",
         init=f"localStorage.setItem('vnciv-game', JSON.stringify({{v: 1, char: {{name: 'Lan', home: 'HN', look: '021050'}}, stamps: {{}}, city: '{city}', pos: {{city: '{city}', x: {x}, y: {y}, yaw: 0}}}})); " + RUN_CLOCK,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("save", "there", _RUN), ("save", "r", DEPTH), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.painted > 0 && S.r.n > 1500 && Math.abs(S.r.middle) < 0.01 && S.r.off < 0.1")
    for city, x, y in (("hcm", 490, 19), ("son-la", 0, 0), ("hue", 0, 0))  # (a level city, a town on slopes, a plain with relief)
]
