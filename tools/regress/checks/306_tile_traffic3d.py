"""tools/regress check: the street squares outside the towns have their traffic. A name used twice in detail/draw.js agents() threw in every picture (28 Dec 2026) and no vehicle was drawn there for a day:
the frame goes on and only warns, and no check stood on such a road. The warning itself turns any check red (runner.py); this one stands there and counts."""
from regress.common import *  # noqa: F401,F403

# National road 1 south of Lăng Cô, 60 km from the town whose square the game starts in: a street square, no town's.
_RUN = ("(async () => { const G = __game, W = G.world, wait = (ms) => new Promise((r) => setTimeout(r, ms)), f = G.stream.frame, X = ((%d + .5) * 4 - f.x) * 200, Y = (f.y - (%d + .5) * 4) * 200; dispatchEvent(new Event('blur'));"
        " let ts = performance.now() / 1000; const [x, y] = G.stream.F.toL(X + %s, Y + %s), run = async (s, ok) => { for (let i = 0; i < s * 30 && !ok?.(); i++) { G.px = x; G.py = y; G.update(1 / 30, (ts += 1 / 30)); if (i %% 3 === 2) await wait(10); } return !ok || ok(); };"
        " G.px = x; G.py = y; G.fresh = true; const D = () => G.stream.detail, there = await run(120, () => D()?.stats.drawn >= 4 && W.surface(x, y) != null); let most = 0, sims = 0, moved = 0, was = new Map();"
        " for (let k = 0; k < 20; k++) { await run(1); const a = []; D().agents(x, y, Date.now() / 1000, 4, [], a, 400, 12); sims = Math.max(sims, D().stats.sims); most = Math.max(most, a.length); for (const v of a) { const o = was.get(v.id); if (o && Math.hypot(v.x - o[0], v.y - o[1]) > 1) moved++; was.set(v.id, [v.x, v.y]); } }"
        " return { there, away: Math.round(Math.hypot(x, y)), sims, most, moved }; })()")
CHECKS = [
    dict(name="traffic outside the towns: on national road 1 at Lăng Cô vehicles are there and drive",
         url="#game=hue", ready="!!window.__app", init=RUN_CLOCK + "; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hue', pos: {city: 'hue', x: 0, y: 0, yaw: 0}}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 2000, "the first view"),
                ("save", "m", _RUN % (1330, 1062, 42.0, -300.5)), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="(console.log(JSON.stringify(S.m)), S.m.there && S.m.away > 5000 && S.m.most >= 3 && S.m.moved >= 3)"),
    # railway works and level crossings come in after their tile, or while it is still being built: their arrays went with the tile's and every
    # frame threw (seen only where something is drawn: update() alone never did). A console error fails the check by itself.
    # (gpu: 92 s on a graphics chip; drawn in software every picture takes 4 to 7 s and the 240 of them 1,790 s, over a step's 1,200: green there too, only not in time, 2026-12-30)
    dict(name="a railway town's crossings and works: every frame is drawn, near and from afar", gpu=True,
         url="#game=hue", ready="!!window.__app", init=RUN_CLOCK + "; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hue', pos: {city: 'hue', x: 0, y: 0, yaw: 0}}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 2000, "the first view"),
                ("save", "m", """(async () => { const G = __game, W = G.world, wait = (ms) => new Promise((r) => setTimeout(r, ms)), f = G.stream.frame; dispatchEvent(new Event('blur')); let ts = performance.now() / 1000, n = 0, built = 0;
  for (const [tx, ty, a, c] of [[1342, 1091, 322, 335], [1066, 345, 5.1, 151], [1342, 1094, 243, 200]]) { const go = (d) => { [G.px, G.py] = G.stream.F.toL(((tx + .5) * 4 - f.x) * 200 + a + d, (f.y - (ty + .5) * 4) * 200 + c); };
    go(0); G.fresh = true; for (let i = 0; i < 4000 && !(G.stream.detail?.stats.drawn >= 4 && W.surface(G.px, G.py) != null && i > 300); i++) { go(0); G.update(1 / 30, (ts += 1 / 30)); if (i % 6 === 0) { G.render(); await wait(15); } }
    W.scene.traverse((o) => { if (o.name === 'level crossings' || /^rw_/.test(o.name)) built++; }); for (const d of [0, 60, 250, 0]) for (let i = 0; i < 20; i++) { /* (draws every step: a work that came in late ended each drawn frame in an error, and that is what is looked for) */ go(d); G.update(1 / 30, (ts += 1 / 30)); G.render(); n++; await wait(5); } }
  return { n, built }; })()"""), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="(console.log(JSON.stringify(S.m)), S.m.n === 240 && S.m.built >= 2)"),
]
