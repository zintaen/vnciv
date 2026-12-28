"""tools/regress checks: the street tiles off a scene's square are as complete as the square (owner 2026-12-08: "a seamless
world"; signs, street-name plates and zebras stood only in the squares, and the tiles' streets met the square 0.35 m higher,
at their class width, untextured):
- the QCVN 41 signs and the street-name plates of the tiles' own core graph stand there (world/spots.js), drawn with the
  square's (world/signs.js), each plate naming a street that runs by it in the tile's OSM graph;
- zebras at the tiles' mapped crossings and inferred on signalled approaches (world/heads.js crossingSpots), each across a
  drawn carriageway;
- no seam: at every scene road end on the square's edge with a tile drawn beyond it, the tile's carriageway goes on at the
  square's drawn width and height, and the tiles wear the square's paving and asphalt."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: RUN_CLOCK, TEARDOWN, …)

# Game time only: the window blurred (no drawn frames: CI's software GL draws ~1 s a frame, the tiles never loaded) and the
# mode's update stepped at 30 Hz, the tiles' loads too (until: ms of game time, a yield every 3 steps): the kit relay that lays the signs runs from it (world.follow off the square).
_H = ("const G = __game, W = G.world, S = G.stream, T = (ms) => new Promise((ok) => setTimeout(ok, ms));"
      " const h = G.C.half_m, put = (x, y, yaw) => { G.px = x; G.py = y; G.ph = G.yaw = yaw; G.orbitT = -1e9; G.vel = [0, 0]; };"
      " let ts = performance.now() / 1000; dispatchEvent(new Event('blur'));"
      " const until = async (f, ms) => { for (let i = 0, n = Math.round(ms * 0.03); i < n && !f(); i++) { G.update(1 / 30, (ts += 1 / 30)); if (i % 3 === 2) await T(10); } return f(); };"
      " const step = (s) => { for (let i = 0; i < Math.round(s * 30); i++) G.update(1 / 30, (ts += 1 / 30)); };")

# Signs and plates on the tiles drawn east of the square (the player 400 m out), then the relay's own count of the tiles' ones drawn
# near the player standing by the nearest plate. A plate's name is real when a street of that name runs within 20 m of it
# (the tile's drive graph, detail nearRoad, sampled round it; a named service alley, ngõ / hẻm, is not in it: 70 % of them).
_SIGNS = ("(async () => { " + _H +
          " put(h + 400, 0, 0); const all = () => { const m = new Map(); if (S.detail) for (let x = h + 100; x < h + 1100; x += 200) for (let y = -h; y <= h; y += 200) for (const q of S.detail.signs(x, y, 200)) m.set(q, 1); return [...m.keys()]; };"
          " if (!(await until(() => all().filter((q) => q.kind === 'plate').length >= 6 && all().some((q) => q.kind === 'sign'), 150000))) return ['no tile signs', S.detail?.stats];"
          " const L = all(), plates = L.filter((q) => q.kind === 'plate'), signs = L.filter((q) => q.kind === 'sign');"
          " const named = (q) => { for (const r of [3, 8, 14, 20]) for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6, n = S.detail.nearRoad(q.x + r * Math.cos(a), q.y + r * Math.sin(a), 6); if (n?.e?.name === q.face) return true; } return false; };"
          " const real = plates.filter(named).length, p0 = plates[0];"
          " put(p0.x + 3, p0.y + 3, 0); step(2);"
          " return { plates: plates.length, real, signs: signs.length, codes: [...new Set(signs.map((q) => q.code))], diacritics: plates.filter((q) => /[à-ỹÀ-ỸđĐ]/.test(q.face)).length,"
          "  drawn: W.stats.signs?.tiles || 0, faces: W.stats.signs?.faces || 0, names: plates.slice(0, 6).map((q) => q.face) }; })()")

# Zebras on the tiles drawn east of the square (the player 400 m out): mapped and inferred ones, each on a
# drawn carriageway of a tile (detail piece: within its half width) and across it.
_ZEBRAS = ("(async () => { " + _H +
           " const out = { osm: 0, inferred: 0, off: 0, n: 0 };"
           " put(h + 400, 0, 0); const all = () => { const m = new Map(); if (S.detail) for (let x = h + 100; x < h + 1100; x += 200) for (let y = -h; y <= h; y += 200) for (const z of S.detail.zebras(x, y, 200)) m.set(z, 1); return [...m.keys()]; };"
           " await until(() => all().filter((z) => z.src === 'osm').length >= 3 && all().some((z) => z.src === 'inferred'), 150000);"
           " for (const z of all()) { out.n++; out[z.src]++; const p = S.detail.piece(z.x, z.y, 6); if (!p || p.d > p.hw + 0.5) out.off++; }"
           " return out; })()")

# The seam: up to 12 scene road ends (classes 0–4) on the square's edge, 4 m in and out along the road: the square's
# carriageway half width (its space) and the tile's (detail piece), and the step of the surface at the edge.
_SEAM = ("(async () => { " + _H +
         " const ends = []; for (const r of G.C.roads) for (const i of [1, r.length - 2]) if (r[0] <= 4 && Math.max(Math.abs(r[i]), Math.abs(r[i + 1])) >= h - 0.5) {"
         "  const j = i === 1 ? 3 : r.length - 4, dx = r[i] - r[j], dy = r[i + 1] - r[j + 1], L = Math.hypot(dx, dy); if (L > 1) ends.push({ x: r[i], y: r[i + 1], ux: dx / L, uy: dy / L }); }"
         " const out = { ends: 0, width: [], height: [], tiles: 0, tex: 0 };"
         " for (const e of ends.filter((_, k) => k % Math.max(1, Math.floor(ends.length / 12)) === 0).slice(0, 12)) {"
         "  put(e.x + 30 * e.ux, e.y + 30 * e.uy, 0);"
         "  if (!(await until(() => S.detail && S.detail.piece(e.x + 4 * e.ux, e.y + 4 * e.uy) && S.detail.surface(e.x + 1.5 * e.ux, e.y + 1.5 * e.uy) != null, 45000))) continue;"
         "  const a = W.space.road.nearest(e.x - 4 * e.ux, e.y - 4 * e.uy, 8), b = S.detail.piece(e.x + 4 * e.ux, e.y + 4 * e.uy); if (!a || a.d > a.hw) continue;"
         "  out.ends++; const dw = Math.abs(a.hw - b.hw), at = (t) => W.surface(e.x + t * e.ux, e.y + t * e.uy), g = (t) => (at(t * 6) - at(t)) / 1.25, dz = Math.max(Math.abs(at(0.25) - g(0.25) * 0.25 - at(-0.25) + g(-0.25) * 0.25), Math.abs(g(0.25)) > 0.21 ? Math.abs(at(1.5) - at(-1.5)) : 0); /* (the step at the edge: each side carried on to it at its own gradient, for a street that climbs 7 % is no step; steeper than the builder's 1 in 5 it is a wall) */"
         "  if (dw > 0.3) out.width.push([Math.round(e.x), Math.round(e.y), +a.hw.toFixed(2), +b.hw.toFixed(2)]); if (dz > 0.1) out.height.push([Math.round(e.x), Math.round(e.y), +dz.toFixed(2)]); }"
         " await until(() => S.detail.stats.drawn > 0 && S.detail.stats.tex === S.detail.stats.drawn, 20000); /* (drawn > 0: a tile born in a yield is counted at the next update) */ out.tiles = S.detail.stats.drawn; out.tex = S.detail.stats.tex; return out; })()")

_INIT = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); " + RUN_CLOCK
_LOAD = [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load")]
_END = [("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)]

CHECKS = [
    dict(name="seamless3d signs: the street tiles off the square carry their QCVN 41 signs and their street-name plates with the real OSM names, drawn",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_LOAD + [("save", "r", _SIGNS)] + _END,
         expect="S.r.plates >= 6 && S.r.real >= 0.7 * S.r.plates && S.r.diacritics > 0 && S.r.signs >= 1 && S.r.drawn >= 1 || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="seamless3d zebras: the street tiles have zebras at their mapped crossings and on their signalled approaches, each across a drawn carriageway",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_LOAD + [("save", "r", _ZEBRAS)] + _END,
         expect="S.r.osm >= 3 && S.r.inferred >= 1 && S.r.off === 0 || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="seamless3d seam: at the square's edge the tiles' streets go on at the square's width and height, in its paving and asphalt",
         url="#game=hn", ready="!!window.__app", init=_INIT, steps=_LOAD + [("save", "r", _SEAM)] + _END,
         expect="S.r.ends >= 8 && !S.r.width.length && !S.r.height.length && S.r.tiles > 0 && S.r.tex === S.r.tiles || (console.log(JSON.stringify(S.r)), false)"),
]
