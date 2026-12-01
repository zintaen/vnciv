"""tools/regress checks: the role-play's first view (loop3d)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# The start (systems/start.js) is a real sidewalk spot, never the (0, 0) fallback (Đà Nẵng's centre is the Dragon
# Bridge: hundreds of wet candidates came first), the default camera stands clear of every tree crown (9 m: the kit
# bàng's crown is ~10.7 m wide), and the crowns near the camera (within 15 m) cover at most 10 % of the first view (hn:
# one hung over the top right third; a tree-lined street's farther canopy is the street, not a fault): rays through a
# 48 × 30 grid of the screen against each such crown's sphere (the geometry's bounds, scaled by the instance).
_CROWN = ("(async () => { const T = await import('./js/vendor/three/three.module.js'); const G = __game, w = G.world, c = w.camera.position; let m = 1e9;"
          " const S = [], M = new T.Matrix4(), P = new T.Vector3(), Q = new T.Quaternion(), Z = new T.Vector3();"
          " w.scene.traverse((o) => { if (!o.isInstancedMesh || !o.visible || !/leafy/.test(o.material.customProgramCacheKey?.() || '')) return;"
          "  const bs = o.geometry.boundingSphere; for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, M); M.decompose(P, Q, Z);"
          "   m = Math.min(m, Math.hypot(P.x - c.x, P.z - c.z)); const k = Math.max(Z.x, Z.z);"
          "   S.push(new T.Sphere(bs ? bs.center.clone().multiply(Z).add(P) : P.clone().add(new T.Vector3(0, 5 * Z.y, 0)), (bs ? bs.radius : 5) * k)); } });"
          " const rc = new T.Raycaster(); let hit = 0, n = 0; const near = S.filter((s) => s.center.distanceTo(c) < 15 + s.radius);"
          " for (let i = 0; i < 48; i++) for (let j = 0; j < 30; j++) { n++; rc.setFromCamera(new T.Vector2((i + 0.5) / 24 - 1, 1 - (j + 0.5) / 15), w.camera);"
          "  if (near.some((s) => rc.ray.intersectsSphere(s))) hit++; }"
          " return [G.world.start.sc, Math.round(m * 10) / 10, Math.round(hit / n * 1000) / 10]; })()")
CHECKS = [
    dict(name=f"camera3d: first entry in {city} starts on a sidewalk spot, the camera clear of tree crowns, near crowns ≤ 10 % of the view",
         url=f"#game={city}", init=f"localStorage.setItem('vnciv-game', JSON.stringify({{v: 1, char: {{name: 'Lan', home: 'HN', look: '021050'}}, stamps: {{}}, city: '{city}'}}))",
         ready="!!window.__app", steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500),  # (a scene build on a loaded machine)
                ("save", "r", _CROWN), ("js", "__game.exit()"), ("wait", 800)],
         expect="S.r[0] > 0 && S.r[1] >= 9 && S.r[2] <= 10 || (console.log(JSON.stringify(S.r)), false)")
    for city in ("hn", "dn", "hcm", "hue")
]
