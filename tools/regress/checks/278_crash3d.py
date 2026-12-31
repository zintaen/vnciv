"""tools/regress checks: what a crash leaves: dents, scratches, glass, lamps and lost parts on the vehicles, and the repair shop."""
from regress.common import *  # noqa: F401,F403

_INIT = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn', pos: {city: 'hn', x: 151.2, y: 28.1, yaw: 3.927}})); " + RUN_CLOCK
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
  let run0 = null; const X0 = G.px, Y0 = G.py, clear = (x, y, a) => Array.from({ length: 56 }, (_, d) => d / 2 - 1).every((d) => !W.solid(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.2, null, null, x, y, false));
  for (let r = 0; r < 300 && !run0; r += 3) for (let i = 0; i < 64 && !run0; i++) { const x = X0 + Math.cos(i / 10.19) * r, y = Y0 + Math.sin(i / 10.19) * r; for (let j = 0; j < 16 && !run0; j++) { const a = j / 2.55; if (clear(x, y, a)) { G.px = x; G.py = y; await run(30); if (clear(x, y, a)) run0 = [x, y, a]; } } } // (looked at again from there: a hub's things stand only once somebody is near)
  if (!run0) return { err: 'no clear run' };
  const [x, y, a] = run0, me = { id: 'own', kind: 'sedan', x, y, h: a, rideable: true }, it = { id: 'other', kind: 'scooter', x: x + Math.cos(a) * 16, y: y + Math.sin(a) * 16, h: a + 1.2, rideable: true };
  G.px = x; G.py = y; await run(30);
  for (let i = L.parked.length; i--;) if (Math.hypot(L.parked[i].x - x, L.parked[i].y - y) < 24) L.parked.splice(i, 1);
  L.parked.push(me, it); await run(20); if (!L.getOn(me, G.me, { living: true })) return { err: 'not on' };
  const car = L.car, body = () => { const o = []; car.v.object.traverse((n) => { if (n.isMesh && /_(body|pbr)_?/.test(n.name)) o.push(n); }); return o; }, geo = body().map((n) => [n, n.geometry]);
  Object.assign(car.st, { v: 14, vx: 14 * Math.cos(a), vy: 14 * Math.sin(a) }); key('keydown');
  for (let i = 0; i < 150 && !it.health?.dents; i++) { tick(); if (i % 10 === 9) await T(5); } await run(20); key('keyup');
  const H = car.st.health, own = (g) => !!g.attributes.dent || g !== geo.find((q) => q[1] === g)?.[1];
  out.other = { hits: it.health?.dents?.hits.length || 0, harder: (it.health?.dents?.hits[0]?.v || 0) > (H.dents?.hits[0]?.v || 0), fell: !!(it.fallTo || it.felled) };
  out.other = { hits: it.health?.dents?.hits.length || 0, harder: (it.health?.dents?.hits[0]?.v || 0) > (H.dents?.hits[0]?.v || 0), up: null, fell: !!it.fallTo }; if (it.pose) { for (let i = 0; i < 6 && !(out.other.up < 0.5); i++) { await run(10); const q = it.pose?.quaternion; if (!q) break; out.other.up = +(1 - 2 * (q.x * q.x + q.z * q.z)).toFixed(2); } out.other.fell = out.other.up < 0.5; } // (the physics has it: how far it stands upright, 1 to 0, within the next seconds)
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
  const lens = () => car.v.object.getObjectByName('_veh_lights').children.slice(0, 2).map((n) => n.visible); car.v.setLights({ headlights: true }); out.lamps = [H.dents.lamps.lamp_fl, H.dents.lamps.lamp_fr]; out.lit = lens();
  // the repair shop: paid, and all of it back
  const vnd = { get: () => ({ vnd: 1e6 }), dispatch: () => true }; out.paid = EC.repairVehicle(vnd, car).ok; await run(2);
  out.back = geo.every(([n, g]) => n.geometry === g) && !car.v.damaged; car.v.setLights({ headlights: false }); car.v.setLights({ headlights: true }); out.litBack = lens();
  L.eject(G.me); await run(5);
  // bounded: twenty crashed vehicles beside the player, a dozen drawn so
  const VD = await import('/js/ext/game/world/veh_damage.js'), many = Array.from({ length: 20 }, (_, i) => { const p = { id: 'm' + i, kind: 'scooter', x: G.px + 3 + (i % 5), y: G.py + 3 + Math.floor(i / 5) * 2, h: 0, health: DM.createVehicleHealth('scooter') }; D.addHit(p.health, p, { px: p.x + 1, py: p.y, nx: -1, ny: 0, v: 8 }); return p; });
  L.parked.push(...many); for (let i = 0; i < 60 && !(i && VD.damagedCount()); i++) await run(10); await run(100); out.dented = VD.damagedCount(); /* (drawn so one after another, the first of them 20 to 130 pictures later) */ out.max = VD.MAX_DAMAGED; out.pieces = L.debris.list.length;
  for (const p of many) L.parked.splice(L.parked.indexOf(p), 1);
  return out;
})()"""

_PROPS = "(async () => {" + _LIB + r"""
  const out = {}, KN = await import('/js/ext/game/world/knock.js'), all = (R = 300) => W.loosen({ x: G.px, y: G.py, h: 0, L: R, W: R }, 99, true);
  // (the posts are a pack of their own, asked for once the player stands near one: a slow machine has it after the settle)
  await run(20); for (let i = 0; i < 240 && !all().some((q) => /^sign\|/.test(q.name)); i++) { await run(2); await T(250); }
  const at = (t) => all(20).some((q) => q.name === t.name && Math.hypot(q.x - t.x, q.y - t.y) < 0.05);
  const from = (t, d) => { for (let j = 0; j < 24; j++) { const a = j / 3.82; let ok = true; for (let q = 0; q <= d - 1.5 && ok; q += 0.5) ok = !W.solidStill(t.x - Math.cos(a) * (d - q), t.y - Math.sin(a) * (d - q), 1.0); if (ok) return [t.x - Math.cos(a) * d, t.y - Math.sin(a) * d, a]; } return null; };
  // (nine metres of clear run at it, or less where a shop stands near: the car starts at 9 m/s)
  const kinds = {}; for (const q of all()) { const k = /^sign\|/.test(q.name) ? 'post' : /^moto_park/.test(q.name) ? 'bikes' : /^stool|^sign_frame|^pot_/.test(q.name) ? 'light' : 'other'; kinds[k] = (kinds[k] || 0) + 1; } out.kinds = kinds;
  const list = all().sort((a, b) => Math.hypot(a.x - G.px, a.y - G.py) - Math.hypot(b.x - G.px, b.y - G.py)); out.n = list.length;
  for (const [tag, re] of [['light', /^stool|^sign_frame|^pot_/], ['post', /^sign\|/], ['bikes', /^moto_park/]]) for (const t of list.filter((q) => re.test(q.name)).slice(0, 14)) {
    const f = from(t, 9) || from(t, 7) || from(t, 5); if (!f) continue; const [x, y, a] = f; if (L.car) L.eject(G.me);
    G.px = x; G.py = y; await run(6); for (let i = L.parked.length; i--;) if (Math.hypot(L.parked[i].x - x, L.parked[i].y - y) < 12 && !/^row_/.test(L.parked[i].id)) L.parked.splice(i, 1);
    const p = { id: `own${tag}`, kind: 'sedan', x, y, h: a, rideable: true }; L.parked.push(p); await run(6); if (!at(t) || !L.getOn(p, G.me, { living: true })) continue;
    const n0 = L.debris.list.length, r0 = L.parked.filter((q) => /^row_/.test(q.id)).length; Object.assign(L.car.st, { v: 9, vx: 9 * Math.cos(a), vy: 9 * Math.sin(a) }); key('keydown'); for (let i = 0; i < 80 && at(t); i++) { tick(); if (i % 10 === 9) await T(5); } const v1 = L.car?.st.v, H = L.car?.st.health; key('keyup'); if (at(t)) continue;
    const wear = 1 - H.hp / H.maxHp, mark = !!H.dents?.hits.length; await run(150); const mine = L.debris.list.filter((b) => b.kind === t.name);
    out[tag] = { name: t.name, v: v1, wear, mark, pieces: L.debris.list.length - n0, moved: mine.some((b) => Math.hypot(b.p.x - t.x, -b.p.z - t.y) > 0.3), down: mine.every((b) => b.p.y - W.surface(b.p.x, -b.p.z) < 0.9), bikes: L.parked.filter((q) => /^row_/.test(q.id) && q.fallTo).length - r0, free: !W.space.occ.hit(t.x, t.y, 0.05, (k) => k.startsWith('front:')), t: [t.x, t.y] }; break;
  }
  // old and out of sight: gone, and the prop stands where it stood
  const t = (out.light || out.post)?.t, inUse = L.debris.list.length; for (let i = 0; i < 40; i++) L.debris.update(4, 1e4, 1e4, () => false); await run(4); if (L.car) L.eject(G.me); if (t) { G.px = t[0] + 3; G.py = t[1]; } await run(20);
  out.left = L.debris.list.length; out.was = inUse; out.back = !!t && all(20).some((q) => Math.hypot(q.x - t[0], q.y - t[1]) < 0.05);
  return out;
})()"""

_CLOTH = "(async () => {" + _LIB + r"""
  const CL = await import('/js/ext/game/world/cloth.js'), A = await import('/js/ext/game/assets.js'), out = {};
  await G.applyClock(Date.now()); G.applyClock = async () => {}; // (the live weather that comes in while this runs, or with the next minute, would turn the wind being measured)
  if (L.car) L.eject(G.me); await run(4); const me = L.me || G.me?.char, wind = (ws, wd) => { CL.setWind({ ws, wd }); CL.blow(0); }; // (blow: once a frame when drawn; the steps here do not draw)
  const c = [...(await import('/js/ext/game/chars.js')).liveChars()].filter((q) => q.flow && q.mesh.geometry.attributes.sway && q.object.parent).sort((a, b) => { const d = (q) => Math.hypot(q.object.matrixWorld.elements[12] - G.px, q.object.matrixWorld.elements[14] + G.py); return d(a) - d(b); })[0];
  if (!c) return { none: true };
  const local = () => c.flow.f.map((v) => +v.toFixed(2)), sk = c.mesh.skeleton, last = () => [...sk.boneMatrices.slice(-4, -1)].map((v) => +v.toFixed(2));
  // standing in a wind from the north: the flow is the street's wind, turned into the figure's frame
  wind(36, 0); await run(90); out.stand = local(); out.want = A.WIND.street; G.render(); out.dir = [A.WIND.uWindDir.value.x, A.WIND.uWindDir.value.y]; out.same = Math.hypot(...last().map((v, i) => v - local()[i])) < 0.02;
  // running in a calm: the flow comes from ahead
  wind(0, 0); await run(60); out.calm = Math.hypot(...local()); { // (a way with 8 m free ahead: a street lamp stood half a metre off, and he ran on the spot)
    const free = (a) => { let m = 0.6; while (m < 8 && !W.solidStill(G.px + Math.sin(a) * m, G.py + Math.cos(a) * m, 0.35)) m += 0.2; return m; }, ways = [...Array(16)].map((_, k) => (k / 8) * Math.PI);
    G.yaw = ways.find((a) => free(a) >= 8) ?? ways.sort((a, b) => free(b) - free(a))[0]; }
  const p0 = [G.px, G.py]; key('keydown'); for (let i = 0; i < 90; i++) { tick(); if (i % 10 === 9) await T(5); } out.run = local(); out.ran = +Math.hypot(G.px - p0[0], G.py - p0[1]).toFixed(1); key('keyup');
  // the flags, the trees and the clothes share one wind
  const V = await import('/js/ext/game/systems/vfx.js'), f = V.flagCloth([{ x: G.px, y: G.py, kind: 0, h: 4, yaw: 0 }], W.surface);
  out.one = f.im.material.uniforms.uWindDir === A.WIND.uWindDir && f.im.material.uniforms.uWindStrength === A.WIND.uWindStrength; f.geos.forEach((g) => g.dispose()); f.mats.forEach((m) => m.dispose());
  let hang = 0; W.scene.traverse((o) => { if (o.geometry?.attributes.hang) hang++; }); out.hang = hang; CL.setWind(null); delete G.applyClock;
  return out;
})()"""

_ANIMALS = "(async () => {" + _LIB + r"""
  if (L.car) L.eject(G.me); G.setHour(10); const A = () => W.life().animals; for (let i = 0; i < 150 && !A().some((o) => o.pose); i++) { G.render(); await run(2); await T(200); }
  let t = (Date.now() / 1000) % 86400; const adv = () => W.tick((t += 1 / 30)), out = {};
  // somebody walks up to a bird (a vehicle drives at a dog or a hen): [how far it went, how high, the nearest it came, back at its stroll]
  const meet = async (slot, car) => {
    // (one with 7 m of free way to come from, round the start or, where none lives there, two streets on)
    const free = ([x, y]) => { for (let j = 0; j < 16; j++) { const a = j / 2.55; let ok = true; for (let r = 0.5; r < 7 && ok; r += 0.5) ok = !W.solidStill(x + Math.cos(a) * r, y + Math.sin(a) * r, 0.4); if (ok) return a; } return null; };
    let o = null, a = 0; for (const [u, v] of [[G.px, G.py], [106, -187], [300, 200], [-300, 200]]) { W.view(u, v, 0, true); let at = [u, v]; for (let i = 0; i < 60; i++) { adv(); if (i % 10 === 9) await T(100); }
      for (const q of A().filter((q) => q.slot === slot && q.pose && !q.st && !q.p && !/^cat/.test(q.kind) && free(q.pose) != null).sort((a, b) => Math.hypot(a.x - u, a.y - v) - Math.hypot(b.x - u, b.y - v))) { a = free(q.pose); W.setRide(null); const to = [q.pose[0] + Math.cos(a) * 40, q.pose[1] + Math.sin(a) * 40], n = Math.ceil(Math.hypot(to[0] - at[0], to[1] - at[1]) / 25) || 1; for (let k = 1; k <= n; k++) W.view(at[0] + ((to[0] - at[0]) * k) / n, at[1] + ((to[1] - at[1]) * k) / n, 0, k === n); at = to; /* (as one who comes there: over 50 m at once is a set-down, and all are planned anew) */ adv(); if (A().includes(q)) { o = q; break; } } if (o) break; } // (the animals are planned anew where one looks from: one that is still among them)
    if (!o) return null; const [x, y] = o.pose;
    const c = Math.cos(a), s = Math.sin(a); let far = 0, up = 0, near = 99, went = false; const N = car ? 150 : 210;
    for (let i = 0; i < N; i++) {
      const d = car ? 24 - i * 0.3 : Math.max(1.2, 12 - i * 0.05), px = x + c * d, py = y + s * d; if (car) W.setRide({ x: px, y: py, h: a + Math.PI, len: 4.4, w: 1.8 }); else W.view(px, py, 0); adv();
      const X = o.pose[0], Y = o.pose[1]; far = Math.max(far, Math.hypot(X - x, Y - y)); up = Math.max(up, o.st?.z || 0); went ||= o.st?.mode === "go";
      if (car) near = Math.min(near, Math.hypot(Math.max(0, Math.abs((X - px) * c + (Y - py) * s) - 2.2), Math.max(0, Math.abs(-(X - px) * s + (Y - py) * c) - 0.9))); if (i % 30 === 29) await T(5);
    }
    W.setRide(null); W.view(x + c * 40, y + s * 40, 0); /* (no farther than it was looked at from: 250 m from where the animals were planned they are planned anew, and one that is no longer among them never comes back) */ for (let i = 0; i < 2400 && o.st; i++) { adv(); if (i % 200 === 199) await T(5); }
    return { kind: o.kind, far, up, near, went, back: !o.st, there: A().includes(o), calm: A().filter((q) => q.st).length };
  };
  out.bird = await meet('egret', false); out.dog = await meet('dog', true); out.hen = await meet('chicken', true); W.view(G.px, G.py, 0, true);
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
            " && S.r.dented > 0 && S.r.dented <= S.r.max && S.r.pieces <= 40"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
    # (an unmeasured house is a plain block without a shop, owner 2026-12-25: at Hà Nội's square a stool, board or shop
    # motorbike is either not there or gives way; what stands before the measured fronts of Tôn Thất Thiệp must be there and
    # must. Its rows of motorbikes are bodies of the physics: 282 drives a car into them)
    *[dict(
        name=f"crash3d: what stands on the sidewalk gives way to a car, {what}; back once old and unseen",
        url=f"#game={city}",
        ready="!!window.__app",
        init=_INIT if city == "hn" else _INIT.replace("city: 'hn'", "city: 'hcm'").replace("x: 151.2, y: 28.1", "x: 446.4, y: 90.9"),
        steps=_LOAD + [("save", "r", _PROPS)] + _END,
        expect=(
            "S.r && [['light', S.r.light?.moved && S.r.light.free && S.r.light.v > 6], ['post', S.r.post?.moved && S.r.post.down], ['bikes', S.r.bikes?.bikes > 0 && S.r.bikes.mark && S.r.bikes.wear > 0.005 && S.r.bikes.wear < 0.1]].every(([k, ok]) => ok || !S.r.kinds[k])"
            f" && S.r.kinds.{must} > 0 && S.r.{must} && S.r.was > 0 && S.r.left === 0 && S.r.back"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ) for city, what, must in [("hn", "Hà Nội's square: a sign post goes down, a stool, board or shop's motorbike where there is one", "post"),
                               ("hcm", "Tôn Thất Thiệp: a pot or board flies", "light")]],
    dict(
        name="crash3d: clothes follow the wearer and the weather's one wind: a figure standing feels the street's wind, one running the air from ahead; flags, trees and awnings share it",
        url="#game=hn",
        ready="!!window.__app",
        init=_INIT,
        steps=_LOAD + [("save", "r", _CLOTH)] + _END,
        expect=(
            "S.r && S.r.same && Math.abs(Math.hypot(...S.r.stand) - S.r.want) < 1 && S.r.want > 3 && S.r.dir[1] > 0.99 && S.r.calm < 0.6 && S.r.run[2] < -1 && Math.abs(S.r.run[0]) < 0.8 && S.r.one && S.r.hang > 0"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
    dict(
        name="crash3d: animals mind what comes: a bird takes off when somebody walks up and lands again, a dog and a hen get out of a car's way and go back",
        url="#game=hue",
        ready="!!window.__app",
        init=_INIT.replace("city: 'hn'", "city: 'hue'"),
        steps=_LOAD + [("save", "r", _ANIMALS)] + _END,
        expect=(
            "S.r?.bird?.went && S.r.bird.up > 5 && S.r.bird.back && [S.r.dog, S.r.hen].every((q) => q && q.went && q.near > 0.05 && q.far > 1 && q.back)"
            " || (console.log(JSON.stringify(S.r)), false)"
        ),
    ),
]
