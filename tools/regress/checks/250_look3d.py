"""tools/regress checks: the role-play's look and feel (feature stream "3D look & feel", owner 2026-12-06)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))"
_LOADED = ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000)
# The camera rides close behind the player (logic.js CAM: 5 m back, 2.3 m up, FOV 55) at rest; holding W the player
# reaches the walk pace (4.7 m/s; the velocity read, not time: CI draws a few frames a second), with Shift the run
# (9.3 m/s) and a wider view (FOV > 55); let go, they stop within 1 m; a desktop's 60 fps choice sets the frame cap.
_REST = ("(() => { const G = __game, c = G.world.camera, g = G.world.surface(G.px, G.py);"
         " return [Math.round(Math.hypot(c.position.x - G.px, -c.position.z - G.py) * 100) / 100, Math.round((c.position.y - g) * 100) / 100, Math.round(c.fov * 10) / 10]; })()")
_K = "window.__k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
CHECKS = [
    dict(name="look3d: the camera rides 5 m behind and 2.3 m up; walk 4.7 m/s, run 9.3 m/s with a wider view; a stop within 1 m; the 60 fps choice",
         url="#game=hn", ready="!!window.__app", init=_SAVE,
         steps=[_LOADED, ("wait", 2500, "the player's first view after the load"),
                ("save", "rest", _REST),
                ("js", _K + " __game.yaw = __game.ph; __k('keydown', 'w')"), ("until", "Math.hypot(...__game.vel) > 4.6", 20000),
                ("save", "walk", "Math.round(Math.hypot(...__game.vel) * 100) / 100"),
                ("js", "__k('keydown', 'Shift')"), ("until", "Math.hypot(...__game.vel) > 9.2 && __game.world.camera.fov > 56.5", 20000),
                ("save", "run", "[Math.round(Math.hypot(...__game.vel) * 100) / 100, Math.round(__game.world.camera.fov * 10) / 10]"),
                ("js", "__k('keyup', 'w'); __k('keyup', 'Shift'); window.__p0 = [__game.px, __game.py]"), ("until", "Math.hypot(...__game.vel) === 0", 20000),
                ("save", "stop", "Math.round(Math.hypot(__game.px - __p0[0], __game.py - __p0[1]) * 100) / 100"),
                ("js", "__game.settingsDialog(); const b = document.querySelector('.gm-dialog input[name=fps60]'); b.checked = true; b.dispatchEvent(new Event('change'))"),
                ("save", "fps", "[Math.round(__game.frameMs * 10) / 10, localStorage.getItem('vnciv-game-fps')]"),
                ("js", "localStorage.removeItem('vnciv-game-fps'); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="Math.abs(S.rest[0] - 5) < 0.6 && Math.abs(S.rest[1] - 2.3) < 0.4 && Math.abs(S.rest[2] - 55) < 0.5 && S.walk <= 4.71 && S.run[0] <= 9.31 && S.run[1] > 56.5"
                " && S.stop < 1 && S.fps[0] < 17 && S.fps[1] === '60' || (console.log(JSON.stringify(S)), false)"),
]
