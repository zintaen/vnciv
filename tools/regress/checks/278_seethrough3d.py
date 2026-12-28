"""tools/regress checks: a tall prop between the camera and the player fades whole, its base included (world/materials.js
seeThrough, seePatch: owner's review 2026-12-24, a sign, a lamp post and the foot of a tree stood before the ambulance), and a street lamp's light cone does not veil the picture when the camera stands in it (systems/lamps.js)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: RUN_CLOCK, TEARDOWN, …)

# The loop held (blurred), the camera placed by hand 3 m before a lamp / a street tree: how many pixels its mesh
# draws with the player behind it (it stands 1 m off the sightline), and with him off to the side (the same camera). At night the cone's
# light over the picture (mean luma it adds) from inside it and from 14 m off.
_RUN = ("(async () => { const G = __game, W = G.world, C = W.camera, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), cv = document.createElement('canvas'), out = {}, Group0 = W.scene.children.find((o) => o.type === 'Group').constructor;"
        " dispatchEvent(new Event('blur')); await T(300); cv.width = 480; cv.height = 300; const g = cv.getContext('2d', { willReadFrequently: true });"
        " const R = W.renderer, grab = () => { R.setRenderTarget(null); R.clear(); R.render(W.scene, C); /* (the scene as it stands: W.draw's systems would show what `by` hid) */ g.drawImage(G.canvas, 0, 0, 480, 300); return g.getImageData(0, 0, 480, 300).data; };"
        " const by = (m) => { const kids = W.scene.children.filter((o) => o.visible && !o.isLight && !o.getObjectById(m.id)); for (const o of kids) o.visible = false; /* (the mesh alone: no shadows on others, nothing that moves) */"
        "   const v = m.visible; m.visible = true; const a = grab(); m.visible = false; const b = grab(); m.visible = v; for (const o of kids) o.visible = true; let n = 0, s = 0;"
        "   for (let i = 0; i < a.length; i += 4) { const d = 0.2126 * (a[i] - b[i]) + 0.7152 * (a[i + 1] - b[i + 1]) + 0.0722 * (a[i + 2] - b[i + 2]); s += d; if (Math.abs(d) > 4) n++; } return { n, add: Math.round(s / (480 * 300) * 100) / 100 }; };"
        " const at = (m) => { const e = m.instanceMatrix.array; let b = null, bd = 1e9; for (let i = 0; i < m.count; i++) { const x = e[i * 16 + 12], y = -e[i * 16 + 14], d = Math.hypot(x - G.px, y - G.py); if (d < bd && !W.block.hit(x, y - 3, 1) && !W.block.hit(x, y + 2.4, 0.5)) { bd = d; b = [x, y, i]; } }"
        "   if (b) { e.copyWithin(0, b[2] * 16, b[2] * 16 + 16); m.count = 1; m.instanceMatrix.needsUpdate = true; } return b; }; /* (that one alone) */"
        " const look = (x, y, h, tx, ty, th) => { const z = W.surface(x, y); C.position.set(x, z + h, -y); C.lookAt(tx, z + th, -ty); C.updateMatrixWorld(); };"
        " const found = () => { const lamps = [], trees = []; W.scene.traverse((o) => { if (!o.isInstancedMesh || !o.count || o.matrixWorld.elements[12] || o.matrixWorld.elements[14]) return; /* (a street tile numbers its own trees from the tile's middle: read as the square's, one stood 4 km out on a lake) */ if (/^street_lamp(@\\d)?$/.test(o.geometry.name) && o.visible) lamps.push(o); if (/^tree_[a-z_]+(_s\\d)?$/.test(o.geometry.name) && o.visible && !Object.hasOwn(o, 'intersectsFrustum') /* (flora.js: a pool of trees out of the view is drawn in the shadow pictures alone; and the lighter shape, @1, holds the near ones too, unseen, for their shade) */) trees.push(o); }); return { lamp: lamps, tree: trees }; };"
        " for (const k of ['lamp', 'tree']) { let m, p; for (let a = 0; a < 6 && !p; a++) { if (a) { look(G.px, G.py, 2.2, G.px + Math.sin(a) * 9, G.py + Math.cos(a) * 9, 2); W.draw(8); } for (m of found()[k]) if ((p = at(m))) break; } /* (each distance has its own mesh, only what is in view has one: look round till one stands free) */ const [x, y] = p, z = W.surface(x, y); look(x, y - 3, 2.2, x, y + 2.4, 0.9);"
        "   W.follow(x + 2, y + 2.4, z); const between = by(m).n; W.follow(x + 8, y - 6, z); out[k] = { between, aside: by(m).n }; }"
        " const set = (x, y, on, keep = []) => { for (const m of W.scene.children) if (m.isBatchedMesh) { const e = m._matricesTexture.image.data; for (let i = 0; i < m.instanceCount; i++) { if (on) { const k = keep.shift(); m.setVisibleAt(i, k); } else { keep.push(m.getVisibleAt(i)); if (Math.hypot(e[i * 16 + 12] - x, -e[i * 16 + 14] - y) > 0.2) m.setVisibleAt(i, false); } } } return keep; };"
        " W.view(G.px, G.py, W.surface(G.px, G.py)); W.draw(8); /* (the plates are laid round the last place asked for: back from the lamp and the tree, which may have stood over 40 m off) */"
        " { let q; W.scene.traverse((o) => { if (o.userData.spotKey && (!q || Math.hypot(o.position.x - G.px, -o.position.z - G.py) < Math.hypot(q.position.x - G.px, -q.position.z - G.py))) q = o; });"
        "   const x = q.position.x, y = -q.position.z, z = W.surface(x, y), a = q.rotation.y, fx = Math.sin(a), fy = -Math.cos(a), bm = W.scene.children.filter((o) => o.isBatchedMesh), keep = set(x, y, false), all = new Group0(); W.scene.add(all); all.add(q, ...bm);"
        "   look(x + fx * 3, y + fy * 3, 2.2, x, y, 1.8); const see = (s) => { W.follow(x - fx * 3 + fy * s, y - fy * 3 - fx * s, z); return by(all).n; };"
        "   out.sign = { between: see(0), beside: see(2.6), aside: see(12) }; W.scene.add(q, ...bm); all.removeFromParent(); set(x, y, true, keep); }"
        " G.setHour(21); W.follow(G.px, G.py, W.surface(G.px, G.py)); G.render(); await T(100); const cones = W.scene.getObjectByName('vfxLampCones'), [x, y] = at(cones);"
        " look(x - 1, y, 2.2, x - 1, y + 10, 1.5); out.coneIn = by(cones).add; look(x, y - 14, 2.2, x, y, 2.5); out.coneOut = by(cones).add; return out; })()")

CHECKS = [
    dict(name="seethrough3d: a lamp post and a tree's trunk between the camera and the player fade whole and stand when he steps aside; a road sign fades whole too, but stands whole 1.3 m beside the sightline; a lamp's light cone adds nothing to the picture from inside it, and shows from 14 m",
         url="#game=hn", ready="!!window.__app",
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); " + RUN_CLOCK,
         steps=[("until", "window.__game && __game.world && __game.world.scene.getObjectByName('tree_id_plaques')?.count > 0 && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                ("until", "(() => { let n = 0; __game.world.scene.traverse((o) => { if (o.userData.spotKey && Math.hypot(o.position.x - __game.px, -o.position.z - __game.py) < 5) n++; }); return n; })()", 180000),  # (the plates come one by one: the nearest one, not whichever was there first; drawn in software 12 to 45 s after the rest, on a slower machine over 60)
                ("save", "r", _RUN), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.lamp.aside > 300 && S.r.lamp.between < 0.02 * S.r.lamp.aside && S.r.tree.aside > 100 && S.r.tree.between < 0.02 * S.r.tree.aside && S.r.sign.aside > 300 && S.r.sign.between < 0.02 * S.r.sign.aside && S.r.sign.beside > 0.97 * S.r.sign.aside && Math.abs(S.r.coneIn) < 0.15 && S.r.coneOut > 0.15"
                " || (console.log(JSON.stringify(S.r)), false)"),
]
