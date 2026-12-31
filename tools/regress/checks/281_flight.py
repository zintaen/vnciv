"""tools/regress checks: the city view of /travel (web/js/ext/game/flight.js): looking about never moves the saved spot, a
search leads down to the street asked for, Esc skips. A software GPU has no city view (features/flight.js): there the
game opens at the saved spot: a check of its own."""
from regress.common import *  # noqa: F401,F403

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 200, y: 60, yaw: 1.2}}))"
_POS = "[__game.save.pos.x, __game.save.pos.y].map(Math.round).join()"
_IN = "document.querySelector('.gm-flybox input')"

CHECKS = [
    dict(
        name="city view: /travel opens over the city, looking about keeps the saved spot, a search without accents goes down to the street (Esc skips) and the player stands on it",
        url="travel", ready="Boolean(window.__game && __game.world && document.querySelector('.gm-loading')?.hidden)", init=_SAVE,
        steps=[
            ("save", "above", "!!__game.flight"),
            ("js", "__game.flight && (__game.flight.goal.x += 900, __game.kick())"), ("until", "!__game.flight || Math.abs(__game.flight.p.x - __game.flight.goal.x) < 90", 30000),
            ("save", "looked", "[" + _POS + ", !!document.querySelector('[data-fly=home]')]"),
            ("js", "__game.flight && (" + _IN + ".focus(), " + _IN + ".value = 'ton that thiep', " + _IN + ".dispatchEvent(new Event('input', {bubbles: true})))"),
            ("until", "!__game.flight || document.querySelectorAll('.gm-flylist [role=option]').length > 0", 60000),
            ("save", "first", "document.querySelector('.gm-flylist [role=option]')?.innerText || ''"),
            ("key", "Enter"), ("until", "!__game.flight || !!__game.flight.go", 30000), ("js", "__game.flight && window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"),
            ("until", "!__game.flight", 60000),
            ("save", "end", "[Math.hypot(__game.px - 482, __game.py - 104) < 150, " + _POS + ", document.querySelectorAll('.gm-fly').length]"),
        ],
        expect="(S.looked[0] === '200,60' && S.end[2] === 0 && S.above && S.looked[1] && /Tôn Thất Thiệp/.test(S.first) && S.end[0] && S.end[1] !== '200,60') || (console.log(JSON.stringify(S)), false)",
    ),
    dict(name="game: a first visit downloads at most 80 MB until the first view is ready and 125 MB in all, 60 s after landing (tools/perf_entry.py)",
         cmd=["tools/perf_entry.py", "--ready", "80", "--total", "125"], ci=True),
]
CHECKS[0]["gpu"] = True
CHECKS.append(dict(CHECKS[0], name="city view: without a graphics chip /travel opens at the saved spot", gpu=False, ready_s=UP_S,
                   expect="!S.above && S.end[1] === '200,60' && S.end[2] === 0 || (console.log(JSON.stringify(S)), false)"))
