"""tools/regress checks: what the GPU has not drawn yet is let in a little at a time (web/js/ext/game/admit.js: a first
visit froze 11 s after the loading screen), and nothing stays out. A software GPU does without it: __admit forces it."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: RUN_CLOCK, TEARDOWN, …)

# Two meshes of the check's own: a program that never reports itself linked, and one whose shader does not compile. Both
# are settled in the end: the first is drawn (onAfterRender) after admit.js LIMIT_MS (8 s); the second is reported and
# never drawn (each draw of it is a console warning, which fails the check).
_ODD = ("(async () => { const G = __game, W = G.world, T3 = await import('./js/vendor/three/three.module.js'), g = new T3.PlaneGeometry(1, 1);"
        " const mk = (body) => new T3.Mesh(g, new T3.ShaderMaterial({ fragmentShader: 'void main() { ' + body + ' }' })), never = mk('gl_FragColor = vec4(0.25, 0.5, 0.125, 1.0);'), broken = mk('no such line');"
        " W.renderer.debug.onShaderError = () => { window.__broke = true; }; window.__odd = { t: performance.now() };"
        " W.renderer.compile(never, W.camera, W.scene); W.renderer.properties.get(never.material).currentProgram.isReady = () => false;"
        " const rt = W.renderer.getRenderTarget(); W.renderer.setRenderTarget(W.chain()?.target ?? null); W.renderer.compile(never, W.camera, W.scene); W.renderer.properties.get(never.material).currentProgram.isReady = () => false; W.renderer.setRenderTarget(rt);"
        " for (const [k, m] of [['never', never], ['broken', broken]]) { m.frustumCulled = false; m.position.copy(W.camera.position); m.onAfterRender = () => { __odd[k] ??= Math.round(performance.now() - __odd.t); }; W.scene.add(m); } window.__rm = () => { W.scene.remove(never, broken); W.renderer.debug.onShaderError = null; }; })()")
_STATE = ("(() => { const W = __game.world, off = []; let n = 0; W.scene.traverseVisible((o) => { if (!o.material) return; n++; if (!o.layers.mask) off.push(o.name || o.type); }); __rm();"
          " return { admits: W.admits, waiting: W.waiting, n, off: off.slice(0, 5), me: __game.me.visible && !!__game.me.parent, odd: __odd, broke: !!window.__broke }; })()")

CHECKS = [
    dict(name="admit3d: entered a few new programs at a time, the scene ends complete: no mesh left out, one whose program never links is let in too, and one whose shader is broken is reported, not drawn",
         url="#game=hn", ready="!!window.__app",
         init="window.__admit = true; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); " + RUN_CLOCK,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("until", "__game.frames > 5 && __game.world.waiting === 0", 120000), ("js", _ODD),
                ("until", "__odd.never && window.__broke && __game.world.waiting === 0", 120000),
                ("save", "r", _STATE), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.admits && S.r.waiting === 0 && S.r.n > 100 && !S.r.off.length && S.r.me && S.r.broke && !S.r.odd.broken && S.r.odd.never >= 7900 || (console.log(JSON.stringify(S.r)), false)"),
]
