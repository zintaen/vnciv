"""tools/regress checks: covered by the role-play, the 2D map lets go of its close-zoom memory (app.motion releasable)
and has it back, before it draws again, once the role-play closes."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

LIFE = "(__app.people?.state.life?.places || 0)"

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
]
