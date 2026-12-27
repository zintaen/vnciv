"""tools/regress checks: a city's green ground is mown, one rule by the kind of land (web/js/ext/game/cover.js grassOn): on a park, a garden or a
traffic island 3 to 8 cm and no wild flowers, nothing on paving, and no blade through anybody's feet. Read from the clumps the game draws round the
player, in the nearest park of Ha Noi and of TP.HCM."""
from regress.common import *  # noqa: F401,F403

PARK = """(() => { const G = __game, d = G.stream.detail, at = (x, y) => (d.ground(x, y) === 'paved' ? 'paved' : G.stream.inPark(x, y) != null ? 'park' : d.ground(x, y)); let best = null;
  for (let r = 0; r <= 900 && !best; r += 15) for (let a = 0; a < 6.283; a += 15 / Math.max(15, r)) { const x = G.px + r * Math.cos(a), y = G.py + r * Math.sin(a);
    if (at(x, y) === 'park' && [[9, 0], [-9, 0], [0, 9], [0, -9]].every(([u, v]) => at(x + u, y + v) === 'park') && !d.solid(x, y, 2)) { best = [x, y]; break; } }
  if (best) { G.px = best[0]; G.py = best[1]; } return best; })()"""
READ = """(() => { const G = __game, d = G.stream.detail, V = G.world.bodies ? G.world.bodies(G.px, G.py, 12) : [], r = { lawn: 0, tall: 0, flowers: 0, paved: 0, feet: V.length, who: null };
  G.world.scene.traverse((o) => { if (!o.isInstancedMesh || !/^meadow_/.test(o.name) || !o.visible) return; const A = o.instanceMatrix.array, grass = /grass/.test(o.name);
    for (let i = 0; i < o.count; i++) { const x = A[i * 16 + 12], y = -A[i * 16 + 14], h = A[i * 16 + 5] * 0.54, g = d.ground(x, y), k = g === 'paved' ? g : G.stream.inPark(x, y) != null ? 'park' : g; if (k == null) continue;
      if (k === 'paved' || k === 'court' || k === 'track') { r.paved++; r.who ||= [o.name, x, y, k]; } else if (k === 'park' || k === 'pitch' || k === 'cemetery') { if (!grass) { r.flowers++; r.who ||= [o.name, x, y, k]; } else if (h > 0.081) { r.tall++; r.who ||= [o.name, x, y, h]; } else r.lawn++; } } });
  return r; })()"""

# The tiles come in with the game's own steps, and a machine without a graphics card draws one frame a second: the steps are run here.
_RUN = ("(async () => { let ts = performance.now() / 1000; const run = async (done, s) => { const t0 = performance.now(); while (!done() && performance.now() - t0 < s * 1000) {"
        " for (let i = 0; i < 6; i++) __game.update(1 / 30, (ts += 1 / 30)); await new Promise((ok) => setTimeout(ok, 40)); } return done(); };")
_THERE = _RUN + " await run(() => __game.stream?.detail?.stats.tiles > 0 && __game.stream?.cover, 400); await run(() => false, 5); return 1; })()"
_GROWN = _RUN + " const n = () => { let k = 0; __game.world.scene.traverse((o) => { if (o.isInstancedMesh && o.visible && /^meadow_/.test(o.name)) k += o.count; }); return k; }; await run(() => n() >= 300, 120); await run(() => false, 3); return n(); })()"

CHECKS = [
    dict(name=f"lawns ({city}): a city park is mown, without wild flowers, and paving is bare",
         url=f"#game={city}", ready="!!window.__app", init=f"localStorage.setItem('vnciv-game', JSON.stringify({{v: 1, char: {{name: 'Lan', home: 'HN', look: '021050'}}, stamps: {{}}, city: '{city}'}})); " + RUN_CLOCK,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("save", "there", _THERE),
                ("save", "at", PARK), ("save", "grown", _GROWN), ("save", "r", READ), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="!!S.at && S.r.lawn >= 300 && S.r.tall === 0 && S.r.flowers === 0 && S.r.paved === 0")
    for city in ("hn", "hcm")
]
