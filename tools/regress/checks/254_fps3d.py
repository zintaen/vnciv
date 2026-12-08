"""tools/regress checks: the role-play's Show FPS meter outlives the minute's sky update.

mode.js setDay (run every minute, and by setHour) cleared the FPS meter's interval: the meter froze on its first reading
after a minute. The check runs setDay as the minute's tick does, then asks the meter to write again (its text is blanked
first). (The welcome card it also checked is gone since the cut to the reference, owner 2026-12-08.)
"""
from regress.common import *  # noqa: F401,F403

_SAVE = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
         " localStorage.setItem('vnciv-game-showfps', '1')")
CHECKS = [
    dict(name="fps3d: Show FPS keeps counting after the minute's sky update (setDay)",
         url="#game=hn", ready="!!window.__app", init=_SAVE,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("until", "/\\d+ fps/.test(document.querySelector('.gm-fps')?.textContent || '')", 15000),
                ("js", "__game.setDay(); __game.setDay(); document.querySelector('.gm-fps').textContent = ''"),  # (the minute's tick, twice)
                ("until", "/\\d+ fps/.test(document.querySelector('.gm-fps').textContent)", 15000),
                ("save", "fps", "document.querySelector('.gm-fps').textContent"),
                ("js", "localStorage.removeItem('vnciv-game-showfps'); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="/\\d+ fps/.test(S.fps) || (console.log(JSON.stringify(S)), false)"),
]
