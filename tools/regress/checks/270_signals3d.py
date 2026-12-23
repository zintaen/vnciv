"""tools/regress checks: the traffic lights on the street tiles off a scene's square (owner 2026-12-08: "a seamless world";
the tiles had static posts). Each signalled junction there has a head per approach (catalog prop.street.traffic_light,
systems/signals.js on the tile's own drive graph, world/heads.js), its phase changes, opposing approaches show the same
phase and crossing ones are never green together, and the tile's shared sim stops its vehicles at red."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: RUN_CLOCK, TEARDOWN, …)

# Game time only: the window blurred (no drawn frames: CI's software GL draws ~1 s a frame, the tiles never loaded) and
# the mode's update stepped at 30 Hz while the tiles load (until: ms of game time, a yield every 3 steps), then the clock is pinned (Date.now: the sims and the lights read it), the
# window blurred (no drawn frames) and the mode's update stepped at 30 Hz for 75 s (more than one 60 s cycle). The tile
# sims run in the page (the init refuses the sim's Web Worker: the same core/sim.js, stepped in time).
# A vehicle runs a red when it crosses a head's stop line (within 4 m of the lane's middle, heading along the approach)
# more than 2 s into the red (one that could not stop at the yellow may still clear the line: core/traffic.js `go`).
# Not a run: a second line within 6 s of a line crossed on green, two nodes of one junction (core/traffic.js reserves the
# cluster whole and clears it). Crossings are followed at any speed (the last side of the line seen, not the last sample).
_RUN = ("(async () => { const G = __game, W = G.world, S = G.stream, T = (ms) => new Promise((ok) => setTimeout(ok, ms));"
        " let ts = performance.now() / 1000; dispatchEvent(new Event('blur'));"
        " const until = async (f, ms) => { for (let i = 0, n = Math.round(ms * 0.03); i < n && !f(); i++) { G.update(1 / 30, (ts += 1 / 30)); if (i % 3 === 2) await T(10); } return f(); };"
        " const { headState } = await import(new URL('js/ext/game/world/heads.js', document.baseURI).href);"
        " const h = G.C.half_m, put = (x, y, yaw) => { G.px = x; G.py = y; G.ph = G.yaw = yaw; G.orbitT = -1e9; G.vel = [0, 0]; };"
        " put(h + 300, 0, 0);"
        " const find = () => { let b = null; if (S.detail) for (let x = h + 100; x < h + 1100; x += 150) for (let y = -h; y <= h; y += 150) { const l = S.detail.heads(x, y, 150); if (l.length > (b?.length || 0)) b = l; } return b && b.length >= 4 ? b : null; };"
        " if (!(await until(find, 150000))) return ['no lights on the street tiles', S.detail?.stats];"
        " const hd0 = find()[0]; put(hd0.sx - Math.cos(hd0.h) * 30, hd0.sy - Math.sin(hd0.h) * 30, Math.atan2(Math.cos(hd0.h), Math.sin(hd0.h)));"
        " await until(() => S.detail.heads(G.px, G.py, 120).length && W.lights().length, 30000);"
        " let now = Date.parse('2027-01-15T05:10:00Z'); Date.now = () => now; "
        " const H = S.detail.heads(G.px, G.py, 120), A = [], seen = H.map(() => new Set()), redAt = H.map(() => null);"
        " for (let i = 0; i < 400 && !S.detail.agents(G.px, G.py, now / 1000, 50, [], A.splice(0), 200) ; i++) await T(0);"
        " const res = { heads: H.length, drawn: 0, pairs: 0, opposed: 0, crossGreen: 0, runs: 0, stops: 0, cars: 0, ms: 0 }, prev = new Map(), inside = new Map();"
        " const t0 = performance.now();"
        " for (let k = 0; k < 75 * 30; k++) { now += 1000 / 30; G.update(1 / 30, (ts += 1 / 30));"
        "  const t = now / 1000, st = H.map((hd) => headState(hd, t));"
        "  st.forEach((s, i) => { seen[i].add(s); if (s !== 'red') redAt[i] = null; else if (redAt[i] == null) redAt[i] = t; });"
        "  if (k % 15 === 0) { res.drawn = Math.max(res.drawn, W.lights().filter((q) => H.some((p) => Math.abs(p.x - q.x) < 0.01 && Math.abs(p.y - q.y) < 0.01)).length);"
        "   for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) { if (H[i].off !== H[j].off || Math.hypot(H[i].x - H[j].x, H[i].y - H[j].y) > 80) continue;"
        "    const c = Math.cos(H[i].h - H[j].h); if (c < -0.9) { res.pairs++; if (st[i] !== st[j]) res.opposed++; } else if (Math.abs(c) < 0.4 && st[i] === 'green' && st[j] === 'green') res.crossGreen++; } }"
        "  if (k % 3) continue;"
        "  A.length = 0; S.detail.agents(G.px, G.py, t, Infinity, [], A, 200); res.cars = Math.max(res.cars, A.length);"
        "  for (const a of A) H.forEach((hd, i) => { const ux = Math.cos(hd.h), uy = Math.sin(hd.h), dx = a.x - hd.sx, dy = a.y - hd.sy, al = dx * ux + dy * uy, lat = Math.abs(-dx * uy + dy * ux);"
        "   if (lat > 4 || Math.cos(a.h - hd.h) < 0.8) return; const key = a.id + ':' + i, p = prev.get(key), over = p != null && p < -0.5 && al > 0.5; if (Math.abs(al) > 0.5) prev.set(key, al);"
        "   if (st[i] === 'red' && al < -1 && al > -30 && a.v < 0.5) res.stops++;"
        "   if (over && st[i] !== 'red') inside.set(a.id, t); // (its own light let it in)\n"
        "   if (over && st[i] === 'red' && t - redAt[i] > 2 && !(t - inside.get(a.id) < 6)) res.runs++; }); }"
        " res.ms = Math.round((performance.now() - t0) / (75 * 30) * 100) / 100; res.phases = Math.min(...seen.map((s) => s.size)); return res; })()")

_INIT = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); " + RUN_CLOCK +
         " { const Wk = window.Worker; window.Worker = function (u, o) { if (String(u).includes('simworker')) throw new Error('regress: the sim in the page'); return new Wk(u, o); }; }")

CHECKS = [
    dict(name="signals3d: on the street tiles the lights stand per approach, change phase together (opposing green together, crossing never), and the tile's vehicles stop at red, over 75 stepped seconds",
         url="#game=hn", ready="!!window.__app", init=_INIT,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                ("save", "r", _RUN), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.heads >= 4 && S.r.drawn >= 4 && S.r.phases === 3 && S.r.pairs > 0 && S.r.opposed === 0 && S.r.crossGreen === 0 && S.r.runs === 0 && S.r.stops > 0 && S.r.cars > 0"
                " || (console.log(JSON.stringify(S.r)), false)"),
]
