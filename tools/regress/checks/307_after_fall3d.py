"""tools/regress checks: what follows when riders of the street fall (owner's clip 64, 28 Dec 2026): they walk back to their two-wheelers, pull them clear, lift them and ride on,
and meanwhile nobody on foot is in a vehicle's body, nobody rides into what lies or stands there, and no two-wheeler that lies moves without a hand on it (web/dev/fallwatch.js)."""
from regress.common import *  # noqa: F401,F403

_INIT = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 446.4, y: 90.9, yaw: 1.2}})); " + RUN_CLOCK

_FALL = r"""(async () => {
  const G = __game, W = G.world, L = G.live, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), out = { crashes: 0, fell: 0, left: [] }; let ts = performance.now() / 1000, wall = Date.now(), n = 0; Date.now = () => wall; dispatchEvent(new Event('blur')); G.setHour(10);
  const watch = (await import('/dev/fallwatch.js')).fallWatch(G), step = async () => { wall += 1000 / 30; G.update(1 / 30, (ts += 1 / 30)); if (++n % 3 === 0) watch.step(); if (n % 10 === 0) await T(5); };
  for (let i = 0; i < 300; i++) await step();
  for (let c = 0; c < 3; c++) { // (the two of the street's riders that are nearest to each other, pushed off towards each other; where no two come by for 100 s, one alone, from the side)
    let pair = null; for (let i = 0; i < 6000 && !pair; i++) { await step(); if (i % 5) continue; const R = L.nearAgents.filter((a) => a.v > 2 && L.heroes.get(a.id)?.rider && Math.hypot(a.x - G.px, a.y - G.py) < (i < 3000 ? 24 : 45)); for (const a of R) for (const b of R) if (a.id < b.id && Math.hypot(a.x - b.x, a.y - b.y) < (i < 3000 ? 8 : 20)) pair = [a, b]; if (!pair && i > 3000 && R[0]) pair = [R[0]]; }
    if (!pair) { out.none = [L.nearAgents.length, [G.px, G.py].map(Math.round), ...[...L.nearAgents].sort((a, b) => Math.hypot(a.x - G.px, a.y - G.py) - Math.hypot(b.x - G.px, b.y - G.py)).slice(0, 12)].map((a) => a.id == null ? a : [a.id, a.kind, +a.x.toFixed(1), +a.y.toFixed(1), +a.h.toFixed(2), +a.v.toFixed(1), !!L.heroes.get(a.id)?.rider, L.enters?.has(a.id)]); break; } out.crashes++; const [a, b = { id: null, x: a.x - Math.sin(a.h), y: a.y + Math.cos(a.h) }] = pair, d = Math.hypot(b.x - a.x, b.y - a.y), u = [(b.x - a.x) / d, (b.y - a.y) / d], ev = [], near = L.struckBy((a.x + b.x) / 2, (a.y + b.y) / 2, 9);
    near.find((q) => q.id === 't_' + a.id)?.hit(1800, u, [a.x, a.y], ev); near.find((q) => q.id === 't_' + b.id)?.hit(1000, u.map((x) => -x), [b.x, b.y], ev); G.hooks('blown', ev); const ids = ev.filter((e) => e.type === 'knocked').map((e) => e.id); out.fell += new Set(ids).size;
    for (let i = 0; i < 30 * 45; i++) { await step(); if (i > 300 && !L.parked.some((p) => ids.includes(p.id))) break; }
    for (let i = 0; i < 150; i++) await step(); out.left.push(L.parked.filter((p) => ids.includes(p.id)).map((p) => (p.hand ? 'in hand' : p.pose ? 'hooked' : p.fall ? 'lies' : 'stands')));
  }
  return Object.assign(out, { worst: watch.worst, seen: watch.seen, rode: watch.rode, kerb: watch.kerb, turns: watch.turns, stuck: watch.stuck, swaps: watch.swaps, stood: watch.stood, near: watch.near });
})()"""

CHECKS = [
    dict(name="after a fall: who fell walks back round the vehicles, takes hold of the bike before it moves, and rides on round what lies and stands there",
         url="?busy=1#game=hcm", ready="!!window.__app", init=_INIT,
         steps=[("save", "ready", PHYS_READY), ("wait", 1500, "the player's first view after the load"),
                ("save", "f", _FALL), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.f.fell >= 3 && S.f.rode >= 1 && S.f.seen.walk > 100 && S.f.seen.ride > 10 && S.f.worst.walk[0] < 0.12 && S.f.worst.ride[0] < 0.1 && S.f.worst.slide[0] < 0.05 && !S.f.kerb && S.f.turns < 6 && !S.f.swaps.length || (console.log(JSON.stringify(S.f)), false)"),
]
