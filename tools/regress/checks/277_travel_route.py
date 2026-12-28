"""tools/regress checks: separate standalone 3D `/travel` URL (zero 2D map canvas stacked underneath)."""
from regress.common import *  # noqa: F401,F403

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm'}))"
_TRAVEL_READY = "Boolean(window.__game && __game.world && document.querySelector('.gm-loading')?.hidden)"

CHECKS = [
    dict(
        name="travel route: /travel#game=hcm loads 3D role-play without #map and exit() navigates back to /#at=...",
        url="travel#game=hcm",
        ready=_TRAVEL_READY,
        init=_SAVE,
        steps=[
            ("save", "on_travel", "[location.pathname === '/travel', !document.getElementById('map'), !!document.querySelector('.gm canvas.gm-c'), __game.cityId === 'hcm']"),
            ("js", "__game.exit()"),
            ("until", "location.pathname === '/' && /#at=/.test(location.hash) && !!document.getElementById('map') && " + READY, 60000),
            ("save", "on_atlas", "[location.pathname === '/', /#at=/.test(location.hash), !!document.getElementById('map'), !window.__game]"),
        ],
        expect="S.on_travel.join() === 'true,true,true,true' && S.on_atlas.join() === 'true,true,true,true' || (console.log(JSON.stringify(S), location.href), false)",
    ),
    dict(
        name="travel route: clicking #btn-game on / navigates cleanly to /travel without stacking 2D + 3D",
        url="",
        init=_SAVE,
        steps=[
            ("until", "Boolean(window.__app && document.getElementById('btn-game'))", 60000),
            ("click", "#btn-game"),
            ("until", "location.pathname === '/travel' && " + _TRAVEL_READY, 180000),
            ("save", "dest", "[location.pathname === '/travel', !document.getElementById('map'), __game.cityId === 'hcm']"),
            ("key", "Escape"), # (first out of the city view, where there is one: down to the street)
            ("until", "!__game.flight", 60000),
            ("js", "__game.panel(false)"), ("key", "Escape"), # (nothing took it: there is no atlas under /travel. It opens the menu and never leaves by itself)
            ("save", "menu", "[location.pathname === '/travel', __game.panelOpen()]"),
            ("js", "document.querySelector('.gm-set [data-act=exit]').click()"),
            ("until", READY, 60000),
        ],
        expect="S.dest.join() === 'true,true,true' && S.menu.join() === 'true,true' || (console.log(JSON.stringify(S), location.href), false)",
    ),
]
