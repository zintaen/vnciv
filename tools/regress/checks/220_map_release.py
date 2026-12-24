"""tools/regress checks: covered by the role-play, the 2D map lets go of its close-zoom memory (app.motion releasable)
and has it back, before it draws again, once the role-play closes."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

LIFE = "(__app.people?.state.life?.places || 0)"

_MAP = "[__app.advisors, __app.analysis, __app.journeys, __app.twofive, __app.data.places, __app.data.trade].map((x) => !!x)"

CHECKS = [
    dict(name="map release: the people's life at places goes while the role-play covers the map and is back when it closes",
         url="#at=4588,7227,6", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", LIFE + " > 0", 120000), ("save", "before", LIFE), ("js", "window.__lb = " + LIFE),
                ("until", "__app.game"),  # (the game extension installs on its own time: the life at places can come first)
                ("js", "__app.game.open()"),
                ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("save", "covered", "[__app.motion.paused(), " + LIFE + "]"),
                ("js", "__game.exit()"),
                ("until", "!__app.motion.paused()", 10000), ("until", LIFE + " >= window.__lb", 20000),
                ("save", "after", LIFE)],
         expect="S.before > 0 && S.covered[0] === true && S.covered[1] === 0 && S.after === S.before || (console.log(JSON.stringify(S)), false)"),
    # (the fade is forced every 30 ms until the cover pauses the map, so the cover always lands mid-fade: the fade's spare
    # canvas, as big as the map's cache, and the progressive render's back buffer must go with it, not wait for a frame
    # loop the cover has stopped)
    dict(name="map release: the role-play opened mid-fade frees the fade's spare canvas and the back buffer",
         url="#at=4588,7227,6", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", READY, 120000), ("until", "__app.game"),
                ("js", "(() => { __app.fadeNow(); window.__mf = __app.mapBuffers(); window.__fi = setInterval(() => { if (!__app.motion.paused()) __app.fadeNow(); else clearInterval(__fi); }, 30); __app.game.open(); })()"),
                ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("save", "mid", "window.__mf"), ("save", "covered", "__app.mapBuffers()"),
                ("js", "__game.exit()"), ("until", "!__app.motion.paused()", 10000)],
         expect="S.mid.fading && S.mid.spare > 0 && !S.covered.fading && S.covered.spare === 0 && S.covered.soon === 0 || (console.log(JSON.stringify(S)), false)"),
    # a player who opens a link into the role-play sees no map: its data and extensions (tens of MB) come when they leave
    dict(name="map release: a #game= link loads none of the map's extensions and data behind the role-play; leaving it loads them all",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 3000, "the map's data used to start 0.4 s after its first drawing, its late extensions 1.5 s after the rest"),
                ("save", "in", _MAP), ("js", "__game.exit()"), ("until", READY, 180000), ("until", _MAP + ".every(Boolean)", 60000),
                ("save", "out", _MAP + ".concat(!__app.motion.paused(), !!document.querySelector('#btn-game'))")],
         expect="S.in.every((x) => !x) && S.out.every(Boolean) || (console.log(JSON.stringify(S)), false)"),
]
