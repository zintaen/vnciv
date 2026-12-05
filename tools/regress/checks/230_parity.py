"""tools/regress checks: seed parity, same place + same time ⇒ same entities in 2D and 3D (web/dev/parity.js).

Core's shared traffic sim, rebuilt in the page from the scene's roads alone, is the reference. The atlas (sprites and
models mode) and the role-play each hold the same agents (same ids, kinds and places) and draw only a subset by their
own rule (the map: showAt by zoom, in view, edge fade; the role-play: within DRAW_R of the player). The pure half is
web/js/core/parity.test.mjs. A change in 3D that moves the 2D traffic (or the reverse) fails here.
"""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

SCENES = ["hn", "hcm", "can-tho"]
# 2026-06-15 07:30:20 and 17:45:50 Vietnam time (Unix s): mid-window (core/sim.js WINDOW 120 s, FADE 3 s)
TIMES = [1781483420, 1781520350]
RUNS = ", ".join(f"['{s}', {t}]" for s in SCENES for t in TIMES)
MAP2D = ("import('./dev/parity.js').then(async (m) => { const R = []; for (const [scene, t] of [" + RUNS + "]) "
         "R.push({ scene, t, ...(await m.map2d({ scene, t })) }); window.__PA = R; })")
# every agent of the map's sim is core's, in place; then by who draws them: sprites mode, ext/world's flat vehicles,
# exactly the agents the zoom rule shows; models mode, the 2.5D layer, only shown agents of each kind, each model on one,
# and every shown agent drawn or given up to a label or icon (run.js stats.declined: the shared declutter; can-tho at s 420
# gives up 3 in 4, so a fixed share drawn was no rule)
SIM_OK = "r.sim && r.sim.n > 50 && r.sim.miss + r.sim.extra + r.sim.kind + r.sim.far === 0"
EXPECT_SPRITES = ("__PA.length === 6 && __PA.every((r) => " + SIM_OK + " && !r.owns && r.shown > 20 && r.flat === r.shown)"
                  " || (console.log(JSON.stringify(__PA)), false)")
EXPECT_MODELS = ("__PA.length === 6 && __PA.every((r) => " + SIM_OK + " && r.owns && r.drawn > 20 && r.overKind.length === 0"
                 " && r.drawn + r.declined >= 0.95 * r.shown && r.models > 0 && r.modelsOff === 0) || (console.log(JSON.stringify(__PA)), false)")
GAME = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: '%s'}))"


def game(scene):
    runs = ", ".join(str(t) for t in TIMES)
    return dict(name=f"parity 3D: the role-play's traffic in {scene} is core's (same ids, kinds, places; away from the player)",
                url=f"#game={scene}", ready="!!window.__app", init=GAME % scene,
                steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.live?.sim", 180000),
                       ("js", "import('./dev/parity.js').then(async (m) => { const R = []; for (const t of [" + runs + "]) R.push({ t, ...(await m.game3d({ t })) }); window.__PG = R; })"),
                       ("until", "!!window.__PG", 240000), ("save", "r", "__PG"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                expect="S.r.every((r) => r.all && r.all.n > 50 && r.all.miss + r.all.extra + r.all.kind + r.all.far === 0 && r.drawn.n > 0)"
                       " || (console.log(JSON.stringify(S.r)), false)")


CHECKS = [
    dict(name="parity 2D: the atlas's traffic (sprites) is core's, exactly the agents its zoom rule shows",
         steps=[("js", MAP2D), ("until", "!!window.__PA", 300000)], expect=EXPECT_SPRITES),
    dict(name="parity 2D: the atlas's traffic (models, ?twofive=1) is core's, each model on a shown agent of its kind",
         url="?twofive=1", steps=[("js", MAP2D), ("until", "!!window.__PA", 300000)], expect=EXPECT_MODELS),
    *[game(s) for s in SCENES],
]
