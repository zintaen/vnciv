"""tools/regress checks: what a crash leaves: dents, scratches, glass, lamps and lost parts on the vehicles, and the repair shop."""
from regress.common import *  # noqa: F401,F403

_INIT = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); " + RUN_CLOCK
_LOAD = [
    ("until", "window.__game && __game.world && __game.livingData && document.querySelector('.gm-loading').hidden && __game.live?.graph && __game.live.nearAgents.length > 3", 180000),
    ("wait", 1200, "living mode settled after load"),
]
_END = [("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)]

_LIB = r"""
  const G = __game, W = G.world, L = G.live, T = (ms) => new Promise((ok) => setTimeout(ok, ms)); let ts = performance.now() / 1000;
  dispatchEvent(new Event('blur')); const tick = () => G.update(1 / 60, (ts += 1 / 60)), run = async (n) => { for (let i = 0; i < n; i++) { tick(); if (i % 10 === 9) await T(5); } };
  const key = (t) => dispatchEvent(new KeyboardEvent(t, { key: 'w', bubbles: true }));
"""

_CRASH = "(async () => {" + _LIB + r"""
  const DM = await import('/js/ext/game/drive/damage.js'), D = await import('/js/ext/game/drive/dents.js'), EC = await import('/js/ext/game/economy.js'), out = {};
  // a clear run of 26 m
  let run0 = null;
  for (let r = 0; r < 300 && !run0; r += 3) for (let i = 0; i < 64 && !run0; i++) { const x = G.px + Math.cos(i / 10.19) * r, y = G.py + Math.sin(i / 10.19) * r; for (let j = 0; j < 16 && !run0; j++) { const a = j / 2.55; if (Array.from({ length: 54 }, (_, d) => d / 2).every((d) => !W.solid(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.2, null, null, x, y, false))) run0 = [x, y, a]; } }
  if (!run0) return { err: 'no clear run' };
  const [x, y, a] = run0, me = { id: 'own', kind: 'sedan', x, y, h: a, rideable: true }, it = { id: 'other', kind: 'scooter', x: x + Math.cos(a) * 16, y: y + Math.sin(a) * 16, h: a + 1.2, rideable: true };
  G.px = x; G.py = y; await run(30);
  for (let i = L.parked.length; i--;) if (Math.hypot(L.parked[i].x - x, L.parked[i].y - y) < 24) L.parked.splice(i, 1);
  L.parked.push(me, it); await run(20); if (!L.getOn(me, G.me, { living: true })) return { err: 'not on' };
  const car = L.car, body = () => { const o = []; car.v.object.traverse((n) => { if (n.isMesh && /_(body|pbr)_?/.test(n.name)) o.push(n); }); return o; }, geo = body().map((n) => [n, n.geometry]);
  Object.assign(car.st, { v: 14, vx: 14 * Math.cos(a), vy: 14 * Math.sin(a) }); key('keydown');
  for (let i = 0; i < 150 && !it.health?.dents; i++) { tick(); if (i % 10 === 9) await T(5); } await run(20); key('keyup');
  const H = car.st.health, own = (g) => !!g.attributes.dent || g !== geo.find((q) => q[1] === g)?.[1];
  out.other = { hits: it.health?.dents?.hits.length || 0, harder: (it.health?.dents?.hits[0]?.v || 0) > (H.dents?.hits[0]?.v || 0), fell: !!it.fallTo };
  out.mine = H.dents?.hits.map((h) => h.side).join('') || '';
  // a wall's blow on the nose, left of the middle: the model's own copy goes in there, not at the tail, and the shared one stays
  D.addHit(H, car.st, { px: car.st.x + Math.cos(car.st.h) * 2.25 - Math.sin(car.st.h) * 0.6, py: car.st.y + Math.sin(car.st.h) * 2.25 + Math.cos(car.st.h) * 0.6, nx: -Math.cos(car.st.h), ny: -Math.sin(car.st.h), v: 12 });
  const n0 = L.debris.list.length; car.st.v = car.st.vx = car.st.vy = 0; await run(4);
  // (through the drive step, as a real blow is)
  for (const p of car.v.setDamage(H)) p.object.geometry.dispose?.();
  const moved = (z0) => { let m = 0; for (const [n, g] of geo) { const p = n.geometry.attributes.position, q = g.attributes.position; if (p === q) continue; const V = G.me.position.constructor, A = new V(), B = new V(); n.updateWorldMatrix(true, false); const inv = car.v.object.matrixWorld.clone().invert().multiply(n.matrixWorld); for (let i = 0; i < p.count; i += 3) { A.fromBufferAttribute(q, i).applyMatrix4(inv); if (z0 > 0 ? A.z < 1.2 : A.z > -1.2) continue; B.fromBufferAttribute(p, i).applyMatrix4(inv); m = Math.max(m, A.distanceTo(B)); } } return m; };
  out.nose = moved(1); out.tail = moved(-1); out.shared = geo.every(([, g]) => !g.attributes.dent);
  let web = 0; car.v.object.traverse((n) => { if (n.name === '_crack') web++; }); out.glass = web > 0 || H.dents.glass.F === 2;
  out.lost = Object.keys(H.dents.lost); out.loose = L.debris.list.map((b) => b.kind);
  // the broken lamp is dark, the other one works
  const lens = () => car.v.object.getObjectByName('_veh_lights').children.slice(0, 2).map((n) => n.visible); car.v.setLights({ headlights: true }); out.lamps = [H.dents.lamps.fL, H.dents.lamps.fR]; out.lit = lens();
  // the repair shop: paid, and all of it back
  const vnd = { get: () => ({ vnd: 1e6 }), dispatch: () => true }; out.paid = EC.repairVehicle(vnd, car).ok; await run(2);
  out.back = geo.every(([n, g]) => n.geometry === g) && !car.v.damaged; car.v.setLights({ headlights: false }); car.v.setLights({ headlights: true }); out.litBack = lens();
  L.eject(G.me); await run(5);
  // bounded: twenty crashed vehicles beside the player, a dozen drawn so
  const VD = await import('/js/ext/game/world/veh_damage.js'), many = Array.from({ length: 20 }, (_, i) => { const p = { id: 'm' + i, kind: 'scooter', x: G.px + 3 + (i % 5), y: G.py + 3 + Math.floor(i / 5) * 2, h: 0, health: DM.createVehicleHealth('scooter') }; D.addHit(p.health, p, { px: p.x + 1, py: p.y, nx: -1, ny: 0, v: 8 }); return p; });
  L.parked.push(...many); await run(10); let dented = 0; W.scene.traverse((n) => { if (n.isMesh && n.geometry.attributes.dent && !/_loose_/.test(n.name)) dented++; }); out.dented = dented; out.max = VD.MAX_DAMAGED; out.pieces = L.debris.list.length;
  for (const p of many) L.parked.splice(L.parked.indexOf(p), 1);
  return out;
})()"""

CHECKS = [
    dict(
        name="crash3d: a crashed vehicle is dented, scratched, cracked and dark where it was hit, sheds parts, on its own geometry; the repair shop gives it all back",
        url="#game=hn",
        ready="!!window.__app",
        init=_INIT,
        steps=_LOAD + [("save", "r", _CRASH)] + _END,
        expect=(
            "S.r && !S.r.err && S.r.other.hits > 0 && S.r.other.harder && S.r.other.fell && S.r.mine.includes('F')"
            " && S.r.nose > 0.15 && S.r.tail < 0.02 && S.r.shared && S.r.glass && S.r.lost.includes('bumperF') && S.r.loose.length > 0"
            " && S.r.lamps[0] && S.r.lit[0] === !S.r.lamps[0] && S.r.lit[1] === !S.r.lamps[1] && S.r.paid && S.r.back && S.r.litBack.every(Boolean)"
            " && S.r.dented > 0 && S.r.dented <= S.r.max * 3 && S.r.pieces <= 40"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
]
