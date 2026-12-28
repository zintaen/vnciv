"""tools/regress checks: no two neighbouring street trees look alike in the game's own scene, whatever the species. Every tree drawn (all its
levels) is read as the picture shows it: its shape, and height, girth, crown, bend and leaves as world/treeform.js gives them for its place. None for a street species
(it has several shapes); of a species with one shape (a plantation's ten thousand gums) two in a thousand at most."""
from regress.common import *  # noqa: F401,F403

NEIGHBOURS = r"""(async () => {
  const K = await import('/js/ext/game/assets.js'), F = await import('/js/ext/game/world/treeform.js'), M = (await import('/js/vendor/three/three.module.js')).Matrix4, by = {}, out = {}, m = new M(), w = new M(), seen = new Set();
  __game.world.scene.updateMatrixWorld();
  __game.world.scene.traverse((o) => {
    const shape = o.isInstancedMesh && (o.visible || o.userData.band === 'near') && o.userData.band !== 'far' && (o.geometry.name || '').split('@')[0]; if (!/^(tree|palm)_/.test(shape || '') || o.parent?.userData.base) return; // (assets.js spread: the levels a mesh draws are its children, its trees are in base)
    const A = o.userData.base || o.instanceMatrix.array; if (!A) return; /* (a far tile's matrices live on the GPU alone) */
    for (let i = 0; i < A.length / 16 && (o.userData.base || i < o.count); i++) {
      m.fromArray(A, i * 16); const a = m.elements, sx = Math.hypot(a[0], a[1], a[2]), sy = Math.hypot(a[4], a[5], a[6]); if (sx < 0.1) continue;
      const p = w.multiplyMatrices(o.matrixWorld, m).elements, kind = shape.replace(/_s\d$/, ''), id = `${kind}|${p[12].toFixed(1)}|${p[14].toFixed(1)}`; if (seen.has(id)) continue; seen.add(id); // (two levels cross-fade)
      const f = F.treeForm(a[12], a[14]); (by[kind] ||= []).push({ x: p[12], z: p[14], shape, tall: (K.kitInfo(shape)?.size?.[1] || 1) * sy * f.tall, girth: sx * f.girth, spread: sx * f.spread, turn: Math.atan2(a[8], a[0]), light: f.light, bend: [f.bendX + 10 * f.leanX, f.bendZ + 10 * f.leanZ] });
    }
  });
  for (const k in by) {
    const r = (out[k] = { trees: by[k].length, pairs: 0, alike: 0, tall: [Math.min(...by[k].map((t) => t.tall)), Math.max(...by[k].map((t) => t.tall))].map((v) => +v.toFixed(1)), shapes: {} });
    for (const t of by[k]) {
      r.shapes[t.shape] = (r.shapes[t.shape] || 0) + 1; let b = null, d = 20;
      for (const q of by[k]) { const e = q === t ? 99 : Math.hypot(q.x - t.x, q.z - t.z); if (e < d) { d = e; b = q; } }
      if (!b) continue; r.pairs++;
      // alike: one shape, and nothing a passer-by would tell them by (3 % of the height, 5 % of the girth and of the crown, 15 cm of the bend 10 m up, 5 % of the leaves' light, a turn of 15 degrees)
      if (t.shape === b.shape && Math.abs(t.tall / b.tall - 1) < 0.03 && Math.abs(t.girth / b.girth - 1) < 0.05 && Math.abs(t.spread / b.spread - 1) < 0.05 && Math.hypot(t.bend[0] - b.bend[0], t.bend[1] - b.bend[1]) < 0.15 && Math.abs(t.light - b.light) < 0.05 && Math.cos(t.turn - b.turn) > 0.966) { r.alike++; r.who = [t, b, d]; }
    }
  }
  return out;
})()"""

# The tiles come in with the game's own steps, and a machine without a graphics card draws one frame a second: the steps are run here.
_RUN = ("(async () => { let ts = performance.now() / 1000; const run = async (done, s) => { const t0 = performance.now(); while (!done() && performance.now() - t0 < s * 1000) {"
        " for (let i = 0; i < 6; i++) __game.update(1 / 30, (ts += 1 / 30)); await new Promise((ok) => setTimeout(ok, 40)); } return done(); };")
_TREES = "(() => { let n = 0; __game.world.scene.traverse((o) => { if (o.isInstancedMesh && /^(tree|palm)_/.test(o.geometry.name || '')) n += o.userData.base ? 0 : o.count; }); return n; })"
# more than a hundred of the kit's trees stand (of the avenue's: within 400 m of the player; a machine under load draws the squares far off first), and no more came in for three seconds
_NEAR = ("(() => { let n = 0; __game.world.scene.traverse((o) => { const A = o.isInstancedMesh && /^(tree|palm)_/.test(o.geometry.name || '') && o.userData.base, e = o.matrixWorld.elements; if (A)"
         " for (let i = 0; i < A.length; i += 16) n += Math.hypot(A[i + 12] + e[12] - __game.px, A[i + 14] + e[14] + __game.py) < 400; }); return n; })")
_STOOD = _RUN + f" const n = {_TREES}, near = {_NEAR}, far = __game.cityId === 'hcm'; if (far) {{ __game.px = -2400; __game.py = -600; }} /* (an avenue of sao) */ await run(() => (far ? near() : n()) > 100, 400); let was = -1; for (let i = 0; i < 20 && was !== n(); i++) {{ was = n(); await run(() => false, 3); }} return n(); }})()"

CHECKS = [
    dict(name=f"tree neighbours ({city}): no street tree looks like the one beside it, species by species",
         url=f"#game={city}", ready="!!window.__app", init=f"localStorage.setItem('vnciv-game', JSON.stringify({{v: 1, char: {{name: 'Lan', home: 'HN', look: '021050'}}, stamps: {{}}, city: '{city}'}})); " + RUN_CLOCK,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("save", "stood", _STOOD),
                ("save", "r", NEIGHBOURS), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="Object.values(S.r).reduce((n, r) => n + r.pairs, 0) >= 50 && Object.values(S.r).every((r) => r.alike <= (Object.keys(r.shapes).length > 1 ? 0 : r.pairs * 0.002))")
    for city in ("hn", "hcm")
]
