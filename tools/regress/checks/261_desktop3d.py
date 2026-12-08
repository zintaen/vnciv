"""tools/regress checks: the 3D role-play is desktop-only (owner 2026-12-08; ext/game/desktop.js touchOnly)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))"
_MSG = "3D mode is for computers"
_SEEN = "(s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }"
CHECKS = [
    # a phone (touch only): no 🎮 in the top bar or the bottom row; a #game= link and a card's way in (app.game.open) say
    # the message and build no world (the mode's code is never fetched)
    dict(name="desktop3d: a phone has no 🎮; a #game=hn link and app.game.open say \"3D mode is for computers\" and build no world",
         url="?lang=en#game=hn", vp=(390, 844), phone=True, init=_SAVE,
         steps=[("until", f"!!__app.game && document.getElementById('toast').textContent.includes('{_MSG}')", 30000),
                ("js", "document.getElementById('toast').textContent = ''; __app.game.open({ city: 'hn' })"),
                ("until", f"document.getElementById('toast').textContent.includes('{_MSG}')", 10000), ("wait", 3000, "a world would have started building: a window"),
                ("save", "r", f"(() => {{ const seen = {_SEEN}; return {{ game: !!window.__game, gm: !!document.querySelector('.gm'), top: seen('#btn-game'), row: seen('#btn-game-b'),"
                              " opens: [...document.querySelectorAll('[data-opens=game]')].filter((e) => e.getClientRects().length).length,"
                              " mode: performance.getEntriesByType('resource').some((r) => /ext\\/game\\/mode\\.js/.test(r.name)) }; })()")],
         expect="!S.r.game && !S.r.gm && !S.r.top && !S.r.row && S.r.opens === 0 && !S.r.mode || (console.log(JSON.stringify(S.r)), false)"),
    # a computer: the 🎮 shows and the same link enters the 3D
    dict(name="desktop3d: a computer shows 🎮 and a #game=hn link enters the 3D",
         url="?lang=en#game=hn", init=_SAVE,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("save", "r", f"(() => {{ const seen = {_SEEN}; return {{ world: !!__game.world, msg: document.getElementById('toast').textContent.includes('{_MSG}') }}; }})()"),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN), ("save", "top", f"({_SEEN})('#btn-game')")],
         expect="S.r.world && !S.r.msg && S.top || (console.log(JSON.stringify(S)), false)"),
]
