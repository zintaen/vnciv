"""tools/regress checks: the role-play's Show FPS meter outlives the minute's sky update.

mode.js setDay (run every minute, and by setHour) cleared the FPS meter's interval: the meter froze on its first reading
after a minute. The check runs setDay as the minute's tick does, then steps the meter's own timer (its text blanked
first): the page's setInterval is wrapped so the check can run a live interval's callback, and a cleared one is gone.
Never a wait on the 1 s timer: on CI's software GL the page was busy for over 15 s after the load (shard 12 of #175).
(The welcome card it also checked is gone since the cut to the reference, owner 2026-12-08.)
"""
from regress.common import *  # noqa: F401,F403

_SAVE = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
         " localStorage.setItem('vnciv-game-showfps', '1')")
# the live intervals by id (a cleared one leaves the map): __tick(id) runs its callback once, as its timer would
_TIMERS = ("; (() => { const si = setInterval, ci = clearInterval, live = new Map(); window.setInterval = (f, ...a) => { const id = si(f, ...a); live.set(id, f); return id; };"
           " window.clearInterval = (id) => { live.delete(id); ci(id); }; window.__tick = (id) => (live.has(id) ? (live.get(id)(), true) : false); })()")
_METER = "(() => { const el = document.querySelector('.gm-fps'); if (!el) return null; el.textContent = ''; return [__tick(__game.fpsT), el.textContent]; })()"
CHECKS = [
    dict(name="fps3d: Show FPS keeps counting after the minute's sky update (setDay)",
         url="#game=hn", ready="!!window.__app", init=_SAVE + _TIMERS,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("save", "before", _METER),
                ("js", "__game.setDay(); __game.setDay()"),  # (the minute's tick, twice)
                ("save", "after", _METER),
                ("js", "localStorage.removeItem('vnciv-game-showfps'); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.before?.[0] && /^\\d+ fps$/.test(S.before[1]) && S.after?.[0] && /^\\d+ fps$/.test(S.after[1]) || (console.log(JSON.stringify(S)), false)"),
]
