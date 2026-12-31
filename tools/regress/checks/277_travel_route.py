"""tools/regress checks: separate standalone 3D `/travel` URL (zero 2D map canvas stacked underneath)."""
from regress.common import *  # noqa: F401,F403

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm'}))"
_TRAVEL_READY = "Boolean(window.__game && __game.world && document.querySelector('.gm-loading')?.hidden)"

CHECKS = [
    dict(
        name="travel route: /travel#game=hcm loads 3D role-play without #map and exit() navigates back to /#at=...",
        url="travel#game=hcm",
        ready=_TRAVEL_READY, ready_s=UP_S,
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
        name="travel route: Esc on /travel opens the menu and never leaves by itself; Main menu leads to the atlas",
        url="travel#game=hcm",
        ready=_TRAVEL_READY, ready_s=UP_S,
        init=_SAVE,
        steps=[
            ("key", "Escape"), # (first out of the city view, where there is one: down to the street)
            ("until", "!__game.flight", 60000),
            ("js", "__game.panel(false)"), ("key", "Escape"), # (nothing took it: there is no atlas under /travel. It opens the menu)
            ("save", "menu", "[location.pathname === '/travel', __game.panelOpen()]"),
            ("js", "document.querySelector('.gm-set [data-act=exit]').click()"),
            ("until", READY, 60000),
        ],
        expect="S.menu.join() === 'true,true' && location.pathname === '/' && !!document.getElementById('map') && !window.__game || (console.log(JSON.stringify(S), location.href), false)",
    ),
    # no button in the top bar (owner): a phone, which never enters the 3D, is told so in words wherever it asks: + at the closest zoom, a game link, /travel, Help
    dict(
        name="travel route: a phone is told in words that the 3D is for computers: at + on the closest zoom, by a game link, on /travel and in Help",
        url="?lang=en#at=4590.25,7226.15,40",
        ready="location.pathname.endsWith('/travel') || Boolean(window.__app?.cam && __app.game && __app.zoombar)", # (/travel has no map to wait for)
        init="Object.defineProperty(navigator, 'maxTouchPoints', {get: () => 5}); { const m = window.matchMedia.bind(window); window.matchMedia = (q) => (/any-pointer: *fine/.test(q) ? {matches: false, addEventListener() {}, removeEventListener() {}} : m(q)); }",
        steps=[
            ("js", "window.__n = setInterval(() => { const b = document.querySelector('.zb-in'); if (/for computers/.test(document.body.innerText)) return clearInterval(__n); if (!b.disabled) b.click(); }, 700)"),
            ("until", "/3D mode is for computers/.test(document.body.innerText)", 60000), ("save", "plus", "[!window.__game, !document.getElementById('btn-game')]"),
            ("js", "document.getElementById('btn-help').click()"), ("until", "/3D mode is for computers/.test(document.getElementById('help').textContent)", 10000),
            ("goto", "?lang=en#game=hn"), ("until", "/3D mode is for computers/.test(document.body.innerText)", 60000), ("save", "link", "!window.__game"),
            ("goto", "travel?lang=en"), ("until", "/3D mode is for computers/.test(document.body.innerText)", 60000), ("save", "travel", "!window.__game"),
        ],
        expect="S.plus.join() === 'true,true' && S.link && S.travel || (console.log(JSON.stringify(S), location.href), false)",
    ),
    # a computer the zoom does not take down (too slow, no graphics chip, the 3D view turned off) keeps a way in: the sentence that says why carries a link
    dict(
        name="travel route: where the zoom goes no closer the spoken sentence carries a link to the 3D page; Enter on it opens it",
        url="?twofive=0&lang=en#at=4590.25,7226.15,40",
        ready="Boolean(window.__app?.cam && __app.zoombar)",
        init=_SAVE,
        steps=[
            ("js", "window.__n = setInterval(() => { if (document.querySelector('.seam-line a')) return clearInterval(__n); document.querySelector('.zb-in').click(); }, 700)"),
            ("until", "!!document.querySelector('.seam-line:not([hidden]) a')", 60000),
            ("save", "line", "(() => { const l = document.querySelector('.seam-line'), a = l.querySelector('a'); a.focus(); return [l.getAttribute('role'), /goes no closer/.test(l.textContent), a.textContent, a.tabIndex, document.activeElement === a]; })()"),
            ("wait", 22000, "the sentence goes after 20 s, but not while somebody stands on its link"), ("save", "held", "document.activeElement === document.querySelector('.seam-line:not([hidden]) a')"),
            ("key", "Enter"), ("until", "location.pathname.endsWith('/travel') && " + _TRAVEL_READY, 180000),
        ],
        expect="S.line.join('|') === 'status|true|Open the 3D page all the same|0|true' && S.held || (console.log(JSON.stringify(S), location.href), false)",
    ),
]
