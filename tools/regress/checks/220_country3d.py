"""tools/regress checks: the role-play's country layer (loop3d)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# Out on the country layer the regional life's kit models change level cell by cell as the player moves (assets.js
# relevel) and tiles retire behind: no draw may lose a buffer another tile still uses (a retired tile's swapped geometry
# freed the shared level's arrays: GL_INVALID_OPERATION "Insufficient buffer size", every console error fails the check).
CHECKS = [
    dict(name="country3d: walking out over the country layer, the kit levels swap with no WebGL error",
         url="#game=hn", ready="!!window.__app",
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 4000),
                *[s for xy in ((2500, 0), (4000, 300), (0, -3200)) for s in (("js", f"__game.px = {xy[0]}; __game.py = {xy[1]}"), ("wait", 12000, "the walk's window: tiles stream and retire in it, and any WebGL error fails the check"))],
                ("until", "(() => { let n = 0; __game.world.scene.traverse((o) => { if (o.isInstancedMesh && /@[1-3]$/.test(o.geometry.name || '')) n++; }); return n; })() > 0", 600000),  # (was 60 s: without a graphics chip a frame takes 2 to 3 s and, with street trees and lamps standing denser, the levels came up to 147 s after the walk began, and in 2026.12.8 115 to 168 s in a sandbox and later than 216 s on GitHub, 2026.12.7 89 to 113 s: late, not missing. The walk's speed is measured on a chip, not here)
                ("save", "n", "(() => { let n = 0; __game.world.scene.traverse((o) => { if (o.isInstancedMesh && /@[1-3]$/.test(o.geometry.name || '')) n++; }); return n; })()"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.n > 0 || (console.log(JSON.stringify(S)), false)"),
]
