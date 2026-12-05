"""tools/regress checks: the role-play's GameState (core/gamestate.js): an old three-key save is migrated in the page; the
end-to-end encrypted cloud save against the Worker on this machine (tools/regress/cloudsave.py, worker/local.mjs)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

V1 = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050', gen: 2}, stamps: {'city:hn': 1}, city: 'hn'}));"
      "localStorage.setItem('vnciv-game-play', JSON.stringify({v: 1, done: {q: 2}, trips: []}));"
      "localStorage.setItem('vnciv-game-npc', JSON.stringify({v: 1, npcs: {a: {met: 1, days: 1, day: '2026-11-30', last: 3, topics: []}}}))")
CHECKS = [
    dict(name="gamestate: a v1 save (three keys) opens the game where it was and becomes one v2 key; the v1 keys and the generation go",
         url="?lang=en#game=hn", init=V1,
         steps=[("until", "window.__game && __game.world && __game.cityId", 60000),
                ("save", "s", "(() => { const v = JSON.parse(localStorage.getItem('vnciv-save')); return [__game.cityId, v.v, v.char.name, 'gen' in v.char, v.done.q, !!v.npcs.a, v.stamps['city:hn'] > 0,"
                              " ['vnciv-game', 'vnciv-game-play', 'vnciv-game-npc'].map((k) => localStorage.getItem(k)).join()]; })()"),
                ("js", "__game.exit()"), ("wait", 600, TEARDOWN)],
         expect="S.s.join() === 'hn,2,Lan,false,2,true,true,,,' || (console.log(JSON.stringify(S)), false)"),
    dict(name="cloud save: opt-in off by default; ciphertext only, never the raw PIN; save, reload, restore on a second device (desktop + phone)",
         cmd=["tools/regress/cloudsave.py"], ci=True),
]
