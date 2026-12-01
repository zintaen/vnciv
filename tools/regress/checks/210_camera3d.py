"""tools/regress checks: the role-play's first view (loop3d)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# The start (systems/start.js) is a real sidewalk spot, never the (0, 0) fallback (Đà Nẵng's centre is the Dragon
# Bridge: hundreds of wet candidates came first), and the default camera stands clear of every tree crown (9 m: the kit
# bàng's crown is ~10.7 m wide), so no crown fills a third of the first frame (hn, live 914a319).
_CROWN = ("(() => { const G = __game, c = G.world.camera.position; let m = 1e9; G.world.scene.traverse((o) => {"
          " if (!o.isInstancedMesh || !o.visible || !/leafy/.test(o.material.customProgramCacheKey?.() || '')) return;"
          " const X = o.instanceMatrix.array; for (let i = 0; i < o.count; i++) m = Math.min(m, Math.hypot(X[i * 16 + 12] - c.x, X[i * 16 + 14] - c.z)); });"
          " return [G.world.start.sc, Math.round(m * 10) / 10]; })()")
CHECKS = [
    dict(name=f"camera3d: first entry in {city} starts on a sidewalk spot with the camera clear of tree crowns",
         url=f"#game={city}", init=f"localStorage.setItem('vnciv-game', JSON.stringify({{v: 1, char: {{name: 'Lan', home: 'HN', look: '021050'}}, stamps: {{}}, city: '{city}'}}))",
         ready="!!window.__app", steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500),  # (a scene build on a loaded machine)
                ("save", "r", _CROWN), ("js", "__game.exit()"), ("wait", 800)],
         expect="S.r[0] > 0 && S.r[1] >= 9 || (console.log(JSON.stringify(S.r)), false)")
    for city in ("hn", "dn")
]
