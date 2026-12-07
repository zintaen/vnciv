"""tools/regress checks: the role-play's fog follows the hour (systems/sky.js haze) and stays there.

The country stream (stream.js air) eased the fog back every frame to the one the scene was entered with: a game loaded
at night kept the night's 1.3 km haze at noon. The check sets noon, then night, lets the stream ease for 4 s each, and
reads the fog's far edge: noon's at least 2 km and beyond night's, both within 5 % of the hour's own haze.
"""
from regress.common import *  # noqa: F401,F403

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))"
_FOG = "(() => { const s = __game.world.scene; return [Math.round(s.fog.far), Math.round(s.userData.haze[1])]; })()"
CHECKS = [
    dict(name="fog3d: the fog's far edge follows the hour (noon beyond 2 km, night nearer) and the country stream keeps it there",
         url="#game=hn", ready="!!window.__app", init=RUN_CLOCK + ";" + _SAVE,  # (the hour of entry pinned: common.py RUN_CLOCK)
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("js", "__game.setHour(21.5)"), ("wait", 4000, "the stream's fog eases over seconds (stream.js air, dt × 0.8)"),
                ("save", "night", _FOG),
                ("js", "__game.setHour(12)"), ("wait", 4000, "the stream's fog eases over seconds (stream.js air, dt × 0.8)"),
                ("save", "noon", _FOG),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.noon[0] > 2000 && S.noon[0] > S.night[0] + 300 && [S.noon, S.night].every(([f, h]) => Math.abs(f - h) < h * 0.05) || (console.log(JSON.stringify(S)), false)"),
]
