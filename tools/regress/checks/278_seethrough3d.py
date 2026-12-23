"""tools/regress checks: a tall prop between the camera and the player fades whole, its base included (world/materials.js
seeThrough, seePatch: owner's review 2026-12-24, a sign, a lamp post and a tree's whitewashed flare stood before the
ambulance), and a street lamp's light cone does not veil the picture when the camera stands in it (systems/lamps.js)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: RUN_CLOCK, TEARDOWN, …)

# The loop held (blurred), the camera placed by hand 3 m before a lamp / a whitewashed tree: how many pixels its mesh
# draws with the player behind it (it stands 1 m off the sightline), and with him off to the side (the same camera). At night the cone's
# light over the picture (mean luma it adds) from inside it and from 14 m off.
_RUN = ("(async () => { const G = __game, W = G.world, C = W.camera, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), cv = document.createElement('canvas'), out = {};"
        " dispatchEvent(new Event('blur')); await T(300); cv.width = 480; cv.height = 300; const g = cv.getContext('2d', { willReadFrequently: true });"
        " const R = W.renderer, grab = () => { R.setRenderTarget(null); R.clear(); R.render(W.scene, C); /* (the scene as it stands: W.draw's systems would show what `by` hid) */ g.drawImage(G.canvas, 0, 0, 480, 300); return g.getImageData(0, 0, 480, 300).data; };"
        " const by = (m) => { const kids = W.scene.children.filter((o) => o.visible && !o.isLight && o !== m); for (const o of kids) o.visible = false; /* (the mesh alone: no shadows on others, nothing that moves) */"
        "   const v = m.visible; m.visible = true; const a = grab(); m.visible = false; const b = grab(); m.visible = v; for (const o of kids) o.visible = true; let n = 0, s = 0;"
        "   for (let i = 0; i < a.length; i += 4) { const d = 0.2126 * (a[i] - b[i]) + 0.7152 * (a[i + 1] - b[i + 1]) + 0.0722 * (a[i + 2] - b[i + 2]); s += d; if (Math.abs(d) > 4) n++; } return { n, add: Math.round(s / (480 * 300) * 100) / 100 }; };"
        " const at = (m) => { const e = m.instanceMatrix.array; let b = null, bd = 1e9; for (let i = 0; i < m.count; i++) { const x = e[i * 16 + 12], y = -e[i * 16 + 14], d = Math.hypot(x - G.px, y - G.py); if (d < bd && !W.block.hit(x, y - 3, 1) && !W.block.hit(x, y + 2.4, 0.5)) { bd = d; b = [x, y, i]; } }"
        "   if (b) { e.copyWithin(0, b[2] * 16, b[2] * 16 + 16); m.count = 1; m.instanceMatrix.needsUpdate = true; } return b; }; /* (that one alone) */"
        " const look = (x, y, h, tx, ty, th) => { const z = W.surface(x, y); C.position.set(x, z + h, -y); C.lookAt(tx, z + th, -ty); C.updateMatrixWorld(); };"
        " const collar = W.scene.getObjectByName('tree_lime_collars'); let lamp; W.scene.traverse((o) => { if (o.isInstancedMesh && o.geometry.name === 'street_lamp') lamp ||= o; });"
        " for (const [k, m] of [['lamp', lamp], ['collar', collar]]) { const [x, y] = at(m), z = W.surface(x, y); look(x, y - 3, 2.2, x, y + 2.4, 0.9);"
        "   W.follow(x + 2, y + 2.4, z); const between = by(m).n; W.follow(x + 8, y - 6, z); out[k] = { between, aside: by(m).n }; }"
        " G.setHour(21); W.follow(G.px, G.py, W.surface(G.px, G.py)); G.render(); await T(100); const cones = W.scene.getObjectByName('vfxLampCones'), [x, y] = at(cones);"
        " look(x - 1, y, 2.2, x - 1, y + 10, 1.5); out.coneIn = by(cones).add; look(x, y - 14, 2.2, x, y, 2.5); out.coneOut = by(cones).add; return out; })()")

CHECKS = [
    dict(name="seethrough3d: a lamp post and a tree's whitewashed base between the camera and the player fade whole and stand when he steps aside; a lamp's light cone adds nothing to the picture from inside it, and shows from 14 m",
         url="#game=hn", ready="!!window.__app",
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); " + RUN_CLOCK,
         steps=[("until", "window.__game && __game.world && __game.world.scene.getObjectByName('tree_lime_collars')?.count > 0 && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                ("save", "r", _RUN), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.lamp.aside > 300 && S.r.lamp.between < 0.02 * S.r.lamp.aside && S.r.collar.aside > 100 && S.r.collar.between < 0.02 * S.r.collar.aside && Math.abs(S.r.coneIn) < 0.15 && S.r.coneOut > 0.15"
                " || (console.log(JSON.stringify(S.r)), false)"),
]
