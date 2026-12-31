"""tools/regress checks: what the GPU has not drawn yet is let in a little at a time (web/js/ext/game/admit.js: a first
visit froze 11 s after the loading screen), and nothing stays out. A software GPU does without it: __admit forces it."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: RUN_CLOCK, TEARDOWN, …)

# Two meshes of the check's own: a program that never reports itself linked, and one whose shader does not compile. Both
# are settled in the end: the first is drawn (onAfterRender) after admit.js LIMIT_MS (8 s); the second is reported and
# never drawn (each draw of it is a console warning, which fails the check).
# (soon: asked for in the very next picture. Drawn in software, three pictures are 9 s, and what waits 8 s is let in without a look at its program: that case is in admit.test.mjs.)
_ODD = ("(async () => { const G = __game, W = G.world, T3 = await import('./js/vendor/three/three.module.js'), g = new T3.PlaneGeometry(1, 1);"
        " const mk = (body) => new T3.Mesh(g, new T3.ShaderMaterial({ fragmentShader: 'void main() { ' + body + ' }' })), never = mk('gl_FragColor = vec4(0.25, 0.5, 0.125, 1.0);'), broken = mk('no such line');"
        " W.renderer.debug.onShaderError = () => { window.__broke = true; }; window.__odd = { t: performance.now() };"
        " W.renderer.compile(never, W.camera, W.scene); W.renderer.properties.get(never.material).currentProgram.isReady = () => false;"
        " const rt = W.renderer.getRenderTarget(); W.renderer.setRenderTarget(W.chain()?.target ?? null); W.renderer.compile(never, W.camera, W.scene); W.renderer.properties.get(never.material).currentProgram.isReady = () => false; W.renderer.setRenderTarget(rt);"
        " for (const [k, m] of [['never', never], ['broken', broken]]) { m.userData.odd = true; m.userData.soon = 1; m.frustumCulled = false; m.position.copy(W.camera.position); m.onAfterRender = () => { __odd[k] ??= Math.round(performance.now() - __odd.t); }; W.scene.add(m); } window.__rm = () => { W.scene.remove(never, broken); W.renderer.debug.onShaderError = null; }; })()")
# Who is left out of a picture (admit.js: the layers off for that draw), and since when. (A group of no copies has nothing to leave out: assets.js spread.) The street streams in while one looks, so the number that waits may well
# never be 0 on a slow machine; what counts is that nobody waits for ever: 8 s (LIMIT_MS), and then the next pictures. held: mesh → [since, the first picture after the limit].
# (One new pipeline a picture: web/js/ext/game/admit.test.mjs, without a clock.)
_WATCH = ("(() => { const W = __game.world, R = W.renderer, draw = R.render, held = new Map(), out = window.__watch = { t0: performance.now(), pictures: 0, most: 0, longest: 0, stuck: [] }; let at = -1, now = new Set();"
          " const name = (o) => `${o.name || o.geometry?.name || o.type} (${[o.material].flat().map((m) => m.name || m.type).join('+')})`;"
          " const close = () => { const t = performance.now(); out.pictures++; out.most = Math.max(out.most, now.size); for (const o of held.keys()) if (!now.has(o)) held.delete(o);"
          "   for (const o of now) { const h = held.get(o) || [t, null]; held.set(o, h); if (t - h[0] > 8000) h[1] ??= out.pictures; out.longest = Math.max(out.longest, Math.round(t - h[0])); if (h[1] != null && out.pictures - h[1] > 3 && out.stuck.length < 9 && !out.stuck.includes(name(o))) out.stuck.push(name(o)); } now = new Set(); };"
          " R.render = function (scene, cam) { if (scene === W.scene) { if (__game.frames !== at) { if (at >= 0) close(); at = __game.frames; } scene.traverseVisible((o) => { if (o.material && !o.layers.mask && !o.userData.odd && o.count !== 0) now.add(o); }); } return draw.apply(this, arguments); };"
          " window.__unwatch = () => { R.render = draw; }; })()")
_STATE = ("(() => { const W = __game.world, off = []; let n = 0; W.scene.traverseVisible((o) => { if (!o.material) return; n++; if (!o.layers.mask && o.count !== 0) off.push(o.name || o.type); }); __rm(); __unwatch();"
          " return { admits: W.admits, watch: __watch, n, off: off.slice(0, 5), me: __game.me.visible && !!__game.me.parent, odd: window.__odd || {}, broke: !!window.__broke }; })()")

CHECKS = [
    dict(name="admit3d: entered a few new programs at a time, the scene ends complete: no mesh left out, one whose program never links is let in too, and one whose shader is broken is reported, not drawn",
         url="#game=hn", ready="!!window.__app",
         init="window.__admit = true; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); " + RUN_CLOCK,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("until", "__game.frames > 5", 120000), ("js", _WATCH), ("js", _ODD),
                ("until", "window.__odd?.never && window.__broke && __watch.pictures >= 25 || performance.now() - __watch.t0 > 280000", 300000),  # (drawn in software a picture takes 3 s and more)
                ("save", "r", _STATE), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.admits && S.r.watch.pictures >= 25 && S.r.watch.most > 0 && !S.r.watch.stuck.length && S.r.n > 100 && !S.r.off.length && S.r.me && S.r.broke && !S.r.odd.broken && S.r.odd.never >= 7900 || (console.log(JSON.stringify(S.r)), false)"),
]
