"""tools/regress checks: the 3D role-play is desktop-only (owner 2026-12-08; ext/game/desktop.js touchOnly)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))"
_MSG = "3D mode is for computers"
# the game's own time, stepped (the window blurred: no frames of its own; G.update and G.render at 30 Hz, a yield every 3
# steps for the loads), each step's error kept: run(until, n) steps until until() or n steps; every 10th step is drawn (a freed buffer's needsUpdate waits for the next draw, so it still throws; drawing every step ran CI's software GL past the shard limit)
_STEP = ("(async () => { const G = __game, errs = [], T = (ms) => new Promise((ok) => setTimeout(ok, ms)); dispatchEvent(new Event('blur')); let ts = performance.now();"
         " const run = async (until, n) => { for (let i = 0; i < n && !until(); i++) { ts += 1000 / 30; try { G.update(1 / 30, ts / 1000); if (i % 10 === 9) G.render(); } catch (e) { if (errs.length < 3) errs.push(String(e.message || e).slice(0, 160)); } if (i % 3 === 2) await T(10); } };")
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
    # a computer: the 🎮 shows and the same link enters the 3D; then the direct entry's journey (tools/perf_heap.py
    # --desktop: the street tiles, back, a scene switch) on the stepped clock with no error from three. The parks' grass
    # (cover.js) moves from scene to scene with the country stream: left in the released scene, that scene's dispose
    # freed its instance buffers and the next scene's first draw threw "THREE.WebGLAttributes: The size of the buffer
    # attribute's array buffer does not match the original size" (stream.js attach; PR #175's memory gate).
    dict(name="desktop3d: a computer shows 🎮, a #game=hn link enters the 3D, and its street tiles, the way back and a scene switch draw with no error",
         url="?lang=en#game=hn", init=_SAVE,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("save", "r", f"(() => {{ const seen = {_SEEN}; return {{ world: !!__game.world, msg: document.getElementById('toast').textContent.includes('{_MSG}') }}; }})()"),
                ("save", "a", _STEP + " await run(() => G.stream?.cover, 600); const cover = !!G.stream?.cover;"
                              " G.px = 1800; G.py = 0; await run(() => (G.stream?.detail?.stats.tiles || 0) >= 2, 3000); const tiles = G.stream?.detail?.stats.tiles || 0;"
                              " G.px = 0; G.py = 0; await run(() => false, 90); dispatchEvent(new Event('focus')); return { cover, tiles, errs }; })()"),
                ("js", "__game.enter('hai-phong')"),
                ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && !__game.riding && __game.cityId === 'hai-phong'", 180000),
                ("save", "b", _STEP + " await run(() => G.stream?.cover, 600); await run(() => false, 90); dispatchEvent(new Event('focus')); return { cover: !!G.stream?.cover, errs }; })()"),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN), ("save", "top", f"({_SEEN})('#btn-game')")],
         expect="S.r.world && !S.r.msg && S.top && S.a.cover && S.a.tiles >= 2 && S.b.cover && !S.a.errs.length && !S.b.errs.length || (console.log(JSON.stringify(S)), false)"),
]
