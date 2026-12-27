"""tools/regress checks: the sea at a coast square's edge (coordinator 2026-12-26: near sea and far sea had different shades, with a border). Off Hạ Long, from
450 m up: along rows over open water no step between two neighbouring places. Before: 19 of 255 (now 1) at the edge of a street tile whose pale ground showed through."""
from regress.common import *  # noqa: F401,F403

_RUN = ("(async () => { const G = __game, W = G.world, C = W.camera; G.rainFix = 0; G.setHour(9.5); dispatchEvent(new Event('blur')); document.querySelectorAll('.gm > :not(canvas)').forEach((e) => e.style.visibility = 'hidden');"
        " const draw = W.draw.bind(W); W.draw = (q) => { C.position.set(243, 450, 558); C.lookAt(0, 0, 2700); return draw(q); }; await new Promise((r) => setTimeout(r, 12000)); G.render();" # (the street tiles come)
        " const c = document.createElement('canvas'); c.width = 720; c.height = 450; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(G.canvas, 0, 0, 720, 450); if (window.__shots) __shots.push(c.toDataURL('image/jpeg'));"
        # the waves go, a border stays: the mean of 40 looks at as many times of the sea's clock (one look at the waves alone: 15.9)
        " const { skClock } = await import('/js/ext/game/look/sky.js'); let at = 0; Object.defineProperty(skClock, 'value', { get: () => at, set() {}, configurable: true });"
        " const look = () => { const mean = new Float64Array(400 * 101 * 4); for (let n = 0; n < 40; n++) { at = 37.3 * n; G.render(); g.drawImage(G.canvas, 0, 0, 720, 450); const q = g.getImageData(300, 347, 400, 101).data; for (let k = 0; k < q.length; k++) mean[k] += q[k] / 40; }"
        " let worst = [0]; for (let y = 350; y < 445; y += 8) { const d = mean.subarray((y - 350) * 1600, (y - 343) * 1600), L = []; for (let x = 0; x < 400; x += 8) { const m = [0, 0, 0]; for (let j = 0; j < 7; j++) for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) m[k] += d[4 * (j * 400 + x + i) + k] / 56; L.push(m); }"
        "  for (let i = 2; i < L.length; i++) { const s = Math.max(...[0, 1, 2].map((k) => Math.abs(L[i][k] - L[i - 2][k]))); if (s > worst[0]) worst = [+s.toFixed(1), 300 + i * 8, y]; } } return worst; }; const worst = look();"
        # the same look with a border put in: a faint dark pane on the sea from the middle of the rows to the right, about the step of the old fault (19); it must be seen
        " const T = await import('/js/vendor/three/three.module.js'), at0 = new T.Vector3(500 / 360 - 1, 1 - 400 / 225, 0.5).unproject(C).sub(C.position); at0.multiplyScalar((W.surface(243, -900) - C.position.y) / at0.y).add(C.position);"
        " const side = new T.Vector3(1, 0, 0).applyQuaternion(C.quaternion).setY(0).normalize(), pane = new T.Mesh(new T.PlaneGeometry(4000, 4000), new T.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.1, depthTest: false, depthWrite: false, fog: false, side: 2 }));"
        " pane.rotation.set(-Math.PI / 2, 0, Math.atan2(-side.z, side.x)); pane.position.copy(at0).addScaledVector(side, 2000); pane.renderOrder = 9999; pane.frustumCulled = false; W.scene.add(pane); const border = look(); W.scene.remove(pane); pane.geometry.dispose(); pane.material.dispose();"
        " Object.defineProperty(skClock, 'value', { value: at, writable: true, configurable: true });"
        # the sky's own share of the picture under the horizon, from 100 m up: the ball painted red, then blue; what changes is sky (0.067 before: it lay over sea and tiles past 900 m)
        " const sc = W.scene, dome = sc.getObjectByName('sky'), z = W.surface(244, -570), M0 = dome.material, M1 = M0.clone(); M1.fragmentShader = 'uniform vec3 K; void main(){ gl_FragColor = vec4(K, 1.0); }'; sc.userData.fogTarget = [400, 10000];"
        " W.draw = (q) => { C.position.set(244, z + 100, 570); C.lookAt(244, z - 80, 1570); C.updateMatrixWorld(); dome.position.copy(C.position); return draw(q); }; await new Promise((r) => setTimeout(r, 8000));"
        " const shot = (r, b) => { M1.uniforms.K = { value: M0.uniforms.skHor.value.clone().setRGB(r, 0, b) }; dome.material = M1; G.render(); g.drawImage(G.canvas, 0, 0, 720, 450); dome.material = M0; return g.getImageData(0, 0, 720, 450).data; }, A = shot(1, 0), B = shot(0, 1);"
        " const far = C.position.clone(); far.z += sc.fog.far * 0.97; far.y = z; far.project(C); let n = 0, all = 0; for (let k = 720 * (Math.ceil((1 - far.y) / 2 * 450) + 2); k < 720 * 450; k++) { all++; n += Math.abs(A[4 * k] - B[4 * k]) > 40; } delete sc.userData.fogTarget;"
        " return { worst, border, sky: +(n / all).toFixed(4) }; })()")
CHECKS = [
    dict(name="sea edge: open water off a coast square has one colour, no line where a street tile or the square ends, and reaches the horizon",
         url="#game=ha-long", ready="!!window.__app", init=RUN_CLOCK + "; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'ha-long', pos: {city: 'ha-long', x: 243, y: -558, yaw: 0}}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 2000, "the first view"),
                ("save", "m", _RUN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.m.worst[0] < 8 && S.m.border[0] > 8 && S.m.sky < 0.001 || (console.log(JSON.stringify(S.m)), false)"),
]
