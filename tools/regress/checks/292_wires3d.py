"""tools/regress checks: overhead wires seen from above (coordinator 2026-12-26: from 100-300 m up a street's cables were a thick black band, like a
railway). A wire takes from a pixel the share it truly fills (world/materials.js wireMat). The number: how much darker the wires' own pixels are than
the same pixels without wires, looked at 45° down from 20, 60, 150 and 300 m. Before: 0.6 to 0.7 from everywhere."""
from regress.common import *  # noqa: F401,F403

_RUN = ("(async () => { const G = __game, W = G.world, C = W.camera, U = [], L = []; W.scene.traverse((o) => { if (o.isLineSegments && o.material.userData.wire) { L.push(o); U.push(o.material.userData.wire); } });"
        " dispatchEvent(new Event('blur')); document.querySelectorAll('.gm > :not(canvas)').forEach((e) => e.style.visibility = 'hidden');"
        " const w = W.wires()[0], i = Math.floor(w.length / 12) * 6, P = [w[i], w[i + 1], w[i + 2]], luma = () => { G.render(); const c = document.createElement('canvas'); c.width = G.canvas.width; c.height = G.canvas.height; const g = c.getContext('2d'); g.drawImage(G.canvas, 0, 0);"
        "  const d = g.getImageData(0, 0, c.width, c.height).data, o = new Float32Array(d.length / 4); for (let k = 0; k < o.length; k++) o[k] = 0.2126 * d[4 * k] + 0.7152 * d[4 * k + 1] + 0.0722 * d[4 * k + 2]; return [o, window.__shots ? c.toDataURL('image/jpeg', 0.9) : 0]; };"
        " const out = {}, on = (v) => L.forEach((o) => { o.visible = v; }), full = (v) => U.forEach((u) => { u.uWireOn.value = v; });"
        " for (const h of [20, 60, 150, 300]) { C.position.set(P[0] + h * 0.35, P[1] + h, P[2] + h * 0.94); C.lookAt(P[0], P[1], P[2]); C.updateMatrixWorld(); C.updateProjectionMatrix();"
        "  on(true); full(0); luma(); const [a, pa] = luma(); full(1); const [b, pb] = luma(); full(0); on(false); const [c] = luma(); on(true); let n = 0, s = 0, t = 0;"
        "  for (let k = 0; k < a.length; k++) if (c[k] - b[k] > 12) { n++; s += 1 - a[k] / c[k]; t += 1 - b[k] / c[k]; }"
        "  out[h] = { n, now: +(s / n).toFixed(3), full: +(t / n).toFixed(3) }; if (window.__shots) __shots.push([h, pa, pb]); }"
        " return out; })()")
CHECKS = [
    dict(name="wires3d: a street's overhead wires are a hair from high up, not a black band, and still seen from near",
         url="#game=hn", ready="!!window.__app", init=RUN_CLOCK + "; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world?.wires && document.querySelector('.gm-loading').hidden", 180000), ("wait", 2000, "the first view"),
                ("save", "m", _RUN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="[20, 60, 150, 300].every((h) => S.m[h].n > 100) && S.m[20].now > 0.08 && S.m[60].now < 0.35 && S.m[150].now < 0.18 && S.m[300].now < 0.1 || (console.log(JSON.stringify(S.m)), false)"),
]
