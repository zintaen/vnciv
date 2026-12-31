"""tools/regress check: what is in view keeps its kind and colour (owner: a parked white scooter turned into a turquoise one between two frames). Each vehicle is one model of the
catalogue from the first moment to the last (street/fleet.js), far (the kit's pack "fleet") and near. The near models are held back for the first 12 s, so the far copies stand in; then they
come. He looks at the street, walks, turns round. No vehicle, parked or driving, changes its model or its colour, in the picture or out of it; and the street has many kinds of them."""
from regress.common import *  # noqa: F401,F403

# (the full look by choice: without a graphics chip the game takes its simple one, which has no catalogue models)
_INIT = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: %d, y: %d, yaw: %s}})); localStorage.setItem('vnciv-game-gfx', 'real'); delete Element.prototype.requestPointerLock; "
         "{ const f = window.fetch, held = new Promise((ok) => { window.__let = ok; }); window.fetch = (...a) => /vehicles\\/(veh-|st\\/|tex\\/)/.test(String(a[0]?.url || a[0])) ? held.then(() => f(...a)) : f(...a); } ") + RUN_CLOCK
_RUN = r"""(async () => { const G = __game, W = G.world, L = G.live, T = (ms) => new Promise((ok) => setTimeout(ok, ms)); let ts = performance.now() / 1000, wall = Date.now(), n = 0; Date.now = () => wall; dispatchEvent(new Event('blur'));
  const was = new Map(), bad = [], kinds = new Set(), out = { seen: 0, changed: 0, nearer: [] }, V = W.camera.position.clone(), all = new Set();
  const look = () => { W.camera.updateMatrixWorld(); const now = new Map(); for (const b of L.bodies()) { V.set(b.x, W.surface(b.x, b.y) + 0.6, -b.y); const d = V.distanceTo(W.camera.position); V.project(W.camera); const inn = d < 100 && V.z < 1 && Math.abs(V.x) < 1 && Math.abs(V.y) < 1, p = was.get(b.id); kinds.add(b.vid); if (inn) { all.add(b.id); out.seen++; }
      if (p && (p.vid !== b.vid || p.hex !== b.hex)) { if (inn && p.inn) bad.push([b.id, p.vid, b.vid, p.hex, b.hex, Math.round(d), n]); else out.changed++; }
      if (p && inn && p.inn && !p.near && b.near) out.nearer.push(Math.round(d)); now.set(b.id, { ...b, inn }); } was.clear(); for (const [k, v] of now) was.set(k, v); };
  const run = async (s) => { for (let i = 0; i < s * 30; i++) { wall += 1000 / 30; G.update(1 / 30, (ts += 1 / 30)); look(); if (++n % 10 === 0) await T(0); } }, key = (k, d) => dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { key: k, bubbles: true }));
  await run(12); __let(); for (let i = 0; i < 240 && !L.catalogStats().size; i++) { await run(0.2); await T(250); } for (let i = 0; i < 20; i++) { await run(0.5); await T(300); }
  key('w', true); await run(8); key('w', false); for (let i = 0; i < 16; i++) { G.yaw += Math.PI / 8; await run(0.7); await T(100); } await run(4);
  out.ids = all.size; out.sec = Math.round(performance.now() / 1000); out.tier = W.lodTier; out.ready = L.catalogStats().size; out.kinds = kinds.size; out.near = L.bodies().filter((b) => b.near).length; out.nearer.sort((a, b) => a - b); out.bad = bad.slice(0, 12); out.nbad = bad.length; console.log('SAMEVEH ' + JSON.stringify(out)); return JSON.stringify(out); })()"""
CHECKS = [dict(
    name=f"what is in view keeps its kind and colour while the finer models come ({what}): vehicles parked and driving",
    url="#game=hcm", ready="!!window.__app", init=_INIT % at,
    steps=[("save", "ready", PHYS_READY), ("save", "r", _RUN), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
    expect="(() => { const r = JSON.parse(S.r); return r.nbad === 0 && r.changed === 0 && r.ids >= 3 && r.ready > 0 && r.near > 0 && r.kinds >= 15; })()",
) for what, at in {"Bến Thành": (60, 34, "0"), "Tôn Thất Thiệp": (490, 19, "1.5")}.items()]
