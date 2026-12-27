"""tools/regress checks: the ground round a hill town (2026-12-27). Past Cao Bằng's square it went on level for 580 m and ended before a wall of 165 m; further out the street
tiles (feet, streets, water) lay up to 33 m off the country's ground, which had got finer heights than they asked for; and the camera hung inside the hill behind the player."""
from regress.common import *  # noqa: F401,F403

_RUN = ("(async () => { const G = __game, W = G.world, wait = (s) => new Promise((r) => setTimeout(r, s * 1000)); dispatchEvent(new Event('blur'));"
        " let ts = performance.now() / 1000; const until = async (f, s) => { for (let i = 0; i < s * 30 && !f(); i++) { G.update(1 / 30, (ts += 1 / 30)); if (i % 3 === 2) await wait(0.01); } return f(); };"
        # (the window is blurred, so the game stands still unless it is stepped: tiles still being built stayed so, there the feet were on a street not drawn yet, 12 of 15 were; and the camera never turned)
        " const all = await until(() => G.stream.heightAt(1722, 2132) > 100 && G.stream.detail?.stats.drawn >= G.stream.detail?.count, 180), tiles = [G.stream.detail?.stats.drawn, G.stream.detail?.count]; await until(() => false, 3);"
        # what is drawn under a place (m), as the graphics card draws it: streets on a hill are filled up to their high side (core/space.js levelRoads), so there the
        # feet are over the ground and must be on the street drawn
        " const T = await import('/js/vendor/three/three.module.js'), R = W.renderer, sc = W.scene, rt = new T.WebGLRenderTarget(3, 3, { type: T.FloatType }), cam3 = new T.OrthographicCamera(-0.15, 0.15, 0.15, -0.15, 0.01, 120), px = new Float32Array(4);"
        " const M = new T.ShaderMaterial({ side: 2, vertexShader: 'varying float vY; void main() { vec4 q = vec4(position, 1.0);\\n#ifdef USE_INSTANCING\\n q = instanceMatrix * q;\\n#endif\\n q = modelMatrix * q; vY = q.y; gl_Position = projectionMatrix * viewMatrix * q; }', fragmentShader: 'varying float vY; void main() { gl_FragColor = vec4(vY, 1.0, 0.0, 1.0); }' });"
        # (detail/draw.js writesDepth turns depthWrite off after its meshes, on this material too: from the second place on the last mesh drawn won, not the highest)
        " M.onBeforeRender = () => { M.depthWrite = true; };"
        " cam3.layers.mask = W.camera.layers.mask; cam3.up.set(0, 0, -1); const drawn = (X, Y, s) => { cam3.position.set(X, s + 0.6, -Y); cam3.lookAt(X, s - 10, -Y); cam3.updateMatrixWorld(); const o = [sc.overrideMaterial, sc.background, R.toneMapping, R.getClearColor(new T.Color()), R.getClearAlpha()];"
        "  sc.overrideMaterial = M; sc.background = null; R.toneMapping = 0; R.setClearColor(0, 0); R.setRenderTarget(rt); R.clear(); R.render(sc, cam3); R.readRenderTargetPixels(rt, 1, 1, 1, 1, px); R.setRenderTarget(null); [sc.overrideMaterial, sc.background, R.toneMapping] = o; R.setClearColor(o[3], o[4]); return px[1] > 0.5 ? px[0] : -Infinity; };"
        " let filled = 0; const d = [], end = []; for (let x = -480; x <= 480; x += 16) for (let y = -480; y <= 480; y += 16) { const X = G.px + x, Y = G.py + y, out = Math.max(Math.abs(X), Math.abs(Y)) > 2090, s = W.surface(X, Y), h = out ? G.stream.heightAt(X, Y) : W.ground(X, Y); if (s == null || h == null) continue; let off = Math.abs(s - h); if (off > 0.6) { off = Math.min(off, Math.abs(s - drawn(X, Y, s))); filled += off <= 0.6; } d.push(off); }"
        " for (let x = 1000; x < 2000; x += 20) { const a = W.ground(x, 2079), b = G.stream.heightAt(x, 2082); if (b != null) end.push(Math.abs(a - b)); }"
        " d.sort((a, b) => a - b); end.sort((a, b) => a - b); const cam = []; for (let a = 0; a < 8; a++) { G.yaw = a * Math.PI / 4; await until(() => false, 2); const c = W.camera.position; cam.push(+(c.y - W.ground(c.x, -c.z)).toFixed(2)); }"
        " return { all, tiles, n: d.length, filled, feet: +d[Math.floor(d.length * 0.97)].toFixed(2), ends: end.length, step: +(end.at(-1) ?? 99).toFixed(2), cam }; })()")
CHECKS = [
    dict(name="hills round a town: no wall where the square's ground ends, feet and streets on the ground drawn there, the camera never in the hill",
         url="#game=cao-bang", ready="!!window.__app", init=RUN_CLOCK + "; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'cao-bang', pos: {city: 'cao-bang', x: 1722, y: 2072, yaw: 0.79}}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 2000, "the first view"),
                ("save", "m", _RUN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         # (3 % of the places: decks of the river's bridges; the outer end: the two are drawn on triangles of 31 and 25 m)
         expect="(console.log(JSON.stringify(S.m)), S.m.all && S.m.n > 1500 && S.m.feet < 0.6 && S.m.ends > 20 && S.m.step < 3 && Math.min(...S.m.cam) > 0.3)"),
]
