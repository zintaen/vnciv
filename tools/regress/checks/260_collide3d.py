"""tools/regress checks: in the 3D game nothing that moves passes through another (owner 2026-12-08: "vehicles and people
pass through each other"): the shared traffic sim's vehicles, the sidewalk and zebra walkers, the life groups'
strollers, and the player on foot and on the bicycle."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: RUN_CLOCK, TEARDOWN, …)

# Game time only: the clock pinned (RUN_CLOCK while it loads, then Date.now set to 12:10 and stepped by hand: the traffic, the walkers and the lights all
# read it), the window blurred (no drawn frames) and the mode's update stepped at 30 Hz. The traffic sim runs in the page
# (the init refuses the sim's Web Worker: the same core/sim.js, stepped in time with the update).
# Bodies: a vehicle is its catalog box (len × w, each side shrunk by 0.15 m: the sim's own tolerance), a person a 0.25 m
# disc (the player too); two people overlap when their centres are under 0.3 m apart (deep, not a brush of shoulders).
_H = ("const G = __game, W = G.world, LV = G.live, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
      " const until = async (f, ms) => { for (const t0 = performance.now(); !f() && performance.now() - t0 < ms;) await T(50); /* (wall clock: waits on the live layer's sim, crowd and graph loading (a worker and downloads)) */ return f(); };"
      " if (!(await until(() => LV.sim && LV.crowd && LV.graph, 60000))) return ['no traffic'];"
      " let now = Date.parse('2027-01-15T05:10:00Z'); Date.now = () => now;"
      " for (let i = 0; i < 2000 && !LV.sim.advance(now / 1000, 40); i++) await T(0);"
      " dispatchEvent(new Event('blur')); let ts = performance.now() / 1000;"
      " let busy = 0, ticks = 0; const tick = () => { now += 1000 / 30; const c0 = performance.now(); G.update(1 / 30, (ts += 1 / 30)); busy += performance.now() - c0; ticks++; };"
      " const { TOL_MOVING: TOL } = await import('./js/core/rules/solid.js'), { hullOf } = await import('./js/ext/game/drive/crash.js'), PR = 0.25;"
      " const inBox = (a, x, y, r) => { const dx = x - a.x, dy = y - a.y, c = Math.cos(a.h), s = Math.sin(a.h), f = dx * c + dy * s, l = -dx * s + dy * c,"
      "  hl = a.len / 2 - TOL, hw = a.w / 2 - TOL, qf = Math.max(-hl, Math.min(hl, f)), ql = Math.max(-hw, Math.min(hw, l)); return Math.hypot(f - qf, l - ql) < r; };"
      " const corners = (a) => { const c = Math.cos(a.h), s = Math.sin(a.h), hl = a.len / 2 - TOL, hw = a.w / 2 - TOL; return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [a.x + c * hl * u - s * hw * v, a.y + s * hl * u + c * hw * v]); };"
      " const sep = (A, B) => { for (const P of [A, B]) for (let i = 0; i < 4; i++) { const p = P[i], q = P[(i + 1) % 4], nx = q[1] - p[1], ny = p[0] - q[0];"
      "  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity; for (const [x, y] of A) { const d = x * nx + y * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); } for (const [x, y] of B) { const d = x * nx + y * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); } if (a1 <= b0 || b1 <= a0) return true; } return false; };"
      " const boxes = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < (a.len + a.w + b.len + b.w) / 2 && !sep(corners(a), corners(b));"
      " const R = 120, nearP = (x, y) => Math.abs(x - G.px) < R && Math.abs(y - G.py) < R;"
      # (as drawn: one the player struck has left the traffic and lies or slides there as a body of its own, live.js knock(); the
      # sim's own copy of it, hidden, goes on in the sums and counted 52 frames of nothing)
      " const cars = () => { const hit = new Map(LV.parked.filter((p) => p.id.startsWith('ai_')).map((p) => [p.id.slice(3), p])); return LV.sim.agents.filter((a) => a.alpha > 0.99).map((a) => { const p = hit.get(String(a.id)); return p ? { ...a, x: p.x, y: p.y, h: p.h, struck: true, p } : a; }).filter((a) => nearP(a.x, a.y)); };"
      " const people = () => [...W.walkers((now / 1000) % 86400).filter((p) => p.x < 9e4 && nearP(p.x, p.y)).map((p) => [p.x, p.y, W.life().crowd[p.i].legs ? 'vpZ' : 'vpW']), ...(LV.life?.strollers() || []).filter((p) => nearP(p[0], p[1])).map((p) => [p[0], p[1], 'vpL'])];"
      # (on a bridge's deck and in the street under it they are not in one another: the height each is drawn at, not the game's own answer, W.stage.here.
      # The bicycle set down beside Chương Dương bridge's approach rode under four scooters waiting 4.2 m over it: 27 frames of nothing)
      " const same = (v) => (v.struck ? [undefined, 'low'] : [v.way]).some((way) => Math.abs(W.surfaceOn(v.x, v.y, way) - W.stage.me[2]) < 2);"
      # the player's body: on foot a disc; on the bicycle its box (the catalog's bicycle, 1.7 × 0.6 m)
      " const me = () => LV.car ? { x: LV.car.st.x, y: LV.car.st.y, h: LV.car.st.h, len: hullOf(LV.car.st)[0], w: hullOf(LV.car.st)[1] } : null;"
      # (a two-wheeler the physics holds lies on its side: its wheels are at its place, its body to one side of them. The upright box
      # round its wheels' line reaches 0.13 m into the empty road on the other side: the bicycle that had stopped at its tyres counted
      # as in it for 30 to 60 frames. So it is asked what is drawn: do the vehicle's own points reach
      # into the player's body by more than the table allows, core/rules/solid.js TOL_MOVING? All others keep the box.)
      " const ptsOf = (p, o) => p.__pts ||= (() => { const out = [], M = []; let n = 0; o.updateMatrixWorld(true); const inv = o.matrixWorld.clone().invert(), T = inv.clone(); o.traverseVisible((m) => { const q = m.isMesh && m.geometry?.attributes.position; if (q) { M.push(m); n += q.count; } });"
      "  const st = Math.max(1, Math.ceil(n / 4000)), v = o.position.clone(); for (const m of M) { const q = m.geometry.attributes.position; T.multiplyMatrices(inv, m.matrixWorld); for (let i = 0; i < q.count; i += st) out.push(v.fromBufferAttribute(q, i).applyMatrix4(T).clone()); } return out; })();"
      " let more = 0; const drawnIn = (p, B) => { const o = LV.drawn(p); if (!o || Math.hypot(o.position.x - (B ? B.x : G.px), o.position.z + (B ? B.y : G.py)) > 4) return false; o.updateMatrixWorld(true); const u = o.position.clone(), g = W.stage.me[2], c = B && Math.cos(B.h), s = B && Math.sin(B.h);"
      "  return ptsOf(p, o).some((q) => { u.copy(q).applyMatrix4(o.matrixWorld); if (u.y - g < 0.03 || u.y - g > 1) return false; const dx = u.x - (B ? B.x : G.px), dy = -u.z - (B ? B.y : G.py); return B ? Math.abs(dx * c + dy * s) < B.len / 2 - TOL - more && Math.abs(dy * c - dx * s) < B.w / 2 - TOL - more : Math.hypot(dx, dy) < PR - TOL; }); };"
      " const n = { vv: 0, vpZ: 0, vpW: 0, vpL: 0, pp: 0, meV: 0, meP: 0 };"
      " const seen = { cars: 0, people: 0, trials: 0 };"
      " const count = (who) => { const V = cars(), P = people(), B = me(); seen.cars = Math.max(seen.cars, V.length); seen.people = Math.max(seen.people, P.length);"
      "  if (who.npc) { for (let i = 0; i < V.length; i++) { for (let j = i + 1; j < V.length; j++) if (boxes(V[i], V[j])) n.vv++; for (const p of P) if (inBox(V[i], p[0], p[1], PR)) n[p[2]]++; }"
      "   for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) if (Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]) < 0.3) n.pp++; }"
      "  if (who.me) { for (const v of V) if ((v.p?.pose ? drawnIn(v.p, B) : B ? boxes(v, B) : inBox(v, G.px, G.py, PR)) && (same(v) || (seen.over = (seen.over || 0) + 1, false))) n.meV++; for (const p of P) if (B ? inBox(B, p[0], p[1], PR) : Math.hypot(p[0] - G.px, p[1] - G.py) < 2 * PR - 0.05) n.meP++; } };"
      " const run = (s, who) => { for (let i = 0; i < Math.round(s * 30); i++) { tick(); count(who); } };"
      " const put = (x, y, yaw) => { G.px = x; G.py = y; G.ph = G.yaw = yaw; G.orbitT = -1e9; G.vel = [0, 0]; };"
      " const yawTo = (dx, dy) => Math.atan2(dx, dy);"
      # a trial's spot already inside a vehicle (a bus queued at a red light in that lane): not a trial (the player is put
      # there by hand, no car drove into them; it counted 180 frames of a standing bus once the lights' phases moved)
      " const taken = () => { const B = me(), x = B ? B.x : G.px, y = B ? B.y : G.py; return LV.sim.agents.some((v) => v.alpha > 0.99 && Math.abs(v.x - x) < R && Math.abs(v.y - y) < R && (B ? boxes(v, B) : inBox(v, x, y, PR))); };"
      # moving vehicles near the player (any kind over 1 m/s), 15 m apart from one another (each a separate trial)
      " const movers = (m) => { const out = []; for (const a of LV.sim.agents.filter((a) => a.alpha > 0.99 && a.v > 1 && Math.hypot(a.x - G.px, a.y - G.py) < 300)) if (out.length < m && out.every((b) => Math.hypot(a.x - b.x, a.y - b.y) > 15)) out.push(a); return out; };")

# 1. The street on its own for 30 s round the player standing at the start: vehicles against vehicles and people, people
#    against people. 2. The player stands in a car's lane 25 m ahead of it (8 vehicles, 6 s each): no car drives into them.
#    3. The player walks into the side of a passing car (8 vehicles: from 3 m beside its path, 0.6 s before it passes, W held
#    2 s): never inside it. 4. On the bicycle, ridden at 6 m/s into the side of a passing car from 8 m off its path (8 vehicles, W held 3 s): never inside it, nor any
#    walker inside the bicycle.
_RUN = ("(async () => { " + _H +
        " const out = {}; run(30, { npc: 1 }); out.street = { ...n }; for (const k in n) n[k] = 0;"
        " const x0 = G.px, y0 = G.py;"
        " for (const a of movers(8)) { seen.trials++; const c = Math.cos(a.h), s = Math.sin(a.h); put(a.x + c * 25, a.y + s * 25, yawTo(-c, -s)); if (taken()) { seen.trials--; continue; } run(6, { me: 1 }); } out.stand = n.meV; n.meV = n.meP = 0;"
        " put(x0, y0, 0); run(1, {});"
        " for (const a of movers(8)) { seen.trials++; const c = Math.cos(a.h), s = Math.sin(a.h), d = a.v * 0.6; put(a.x + c * d - s * 3, a.y + s * d + c * 3, yawTo(s, -c)); if (taken()) { seen.trials--; continue; } k('keydown', 'w'); run(2, { me: 1 }); k('keyup', 'w'); run(0.3, {}); } out.walk = n.meV; n.meV = n.meP = 0;"
        # (a car that catches him in the side can throw him off: he is up again after some seconds, calls his bicycle and rides the next)
        " const remount = () => { run(8, {}); put(x0, y0, 0); run(1, {}); const b = LV.callBike(G.px, G.py, G.yaw); return !!b && LV.getOn(b, G.me) && !!LV.car; };"
        " put(x0, y0, 0); run(1, {}); const bike = LV.callBike(G.px, G.py, G.yaw); if (!bike || !LV.getOn(bike, G.me)) return { ...out, bike: 'no bike' };"
        " for (const a of movers(8)) { if (!LV.car && !remount()) { seen.off = (seen.off || 0) + 1; continue; } seen.trials++; const c = Math.cos(a.h), s = Math.sin(a.h), st = LV.car.st; const d = a.v * 1.2; st.x = a.x + c * d - s * 8; st.y = a.y + s * d + c * 8; st.h = st.mh = a.h - Math.PI / 2; st.v = 6; G.yaw = yawTo(s, -c); if (taken()) { seen.trials--; continue; } k('keydown', 'w'); run(3, { me: 1 }); k('keyup', 'w'); run(0.5, {}); }"
        # 5. Into one that lies there: a two-wheeler of the traffic is knocked over beside the bicycle and ridden at from its wheels' side and from the other (W held 2 s): whether one lay in
        #    the way in 4 was chance (with the physics' hold on the player's vehicle switched off 4 runs of 8 stayed green). more: a mirror and a rack are in no
        #    shape of the physics and reach up to 7 cm further into the bicycle's box than the tolerance, 0.1 m more is allowed here alone: mirrors and racks of what lies there are in no shape yet: back to 0.15 m with 2026.12.9 (HQ 326)
        " const no = (w) => { const N = seen.no ||= {}; N[w] = (N[w] || 0) + 1; }; /* (why a try was none) */ out.bike = [n.meV, n.meP]; n.meV = n.meP = 0; more = 0.1; for (let u = 0; u < 12 && !(seen.into >= 4); u++, run(4, {})) for (const a of movers(20).filter((a) => a.w < 1)) { if (seen.into >= 4) break; if (!LV.car && !remount()) { no('bike'); continue; } await T(60); /* (what is fetched meanwhile, a model for a body, comes in only while the page rests) */ const c = Math.cos(a.h), s = Math.sin(a.h), st = LV.car.st; Object.assign(st, { x: a.x + s * 6, y: a.y - c * 6, h: a.h, mh: a.h, v: 0, vx: 0, vy: 0 }); run(0.6, {});"
        "  const hit = LV.struckBy(a.x, a.y, 6).find((q) => q.id === 't_' + a.id); if (!hit || !LV.car) { no(hit ? 'thrown' : 'gone'); continue; } const ev = []; hit.hit(1500, [-s, c], [a.x, a.y], ev); G.hooks('blown', ev); run(2.5, {}); const p = LV.parked.find((q) => q.id === 'ai_' + a.id);"
        "  for (const e of [1, -1]) { if (!p?.pose || !LV.car) { no(p ? (p.pose ? 'thrown' : 'no body') : 'no row'); break; } const o = p.pose.position, d = LV.drawn(p), f = d.position.clone().set(0, 0, 1).applyQuaternion(p.pose.quaternion), h = Math.atan2(-f.z, f.x), x = o.x + Math.sin(h) * e * 4, y = -o.z - Math.cos(h) * e * 4, to = Math.atan2(-o.z - y, o.x - x);"
        "   Object.assign(LV.car.st, { x, y, h: to, mh: to, v: 3, vx: 3 * Math.cos(to), vy: 3 * Math.sin(to) }); G.yaw = yawTo(Math.cos(to), Math.sin(to)); if (taken()) continue; seen.into = (seen.into || 0) + 1; k('keydown', 'w'); run(2, { me: 1 }); k('keyup', 'w'); run(0.3, {}); } }"
        " out.set = [n.meV, n.meP];"
        " return { ...out, seen, ms: Math.round(busy / ticks * 100) / 100, all: LV.sim.agents.length, at: [Math.round(G.px), Math.round(G.py)] }; })()")

_INIT = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn', pos: {city: 'hn', x: 151.2, y: 28.1, yaw: 3.927}})); " + RUN_CLOCK +
         " { const Wk = window.Worker; window.Worker = function (u, o) { if (String(u).includes('simworker')) throw new Error('regress: the sim in the page'); return new Wk(u, o); }; }")

CHECKS = [
    dict(name="collide3d: nothing that moves passes through another (vehicles, walkers, strollers, the player on foot and on the bicycle), over a stepped minute",
         url="#game=hn", ready="!!window.__app", init=_INIT,
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "the player's first view after the load"),
                ("save", "r", _RUN), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="Object.values(S.r.street).every((v) => v === 0) && S.r.stand === 0 && S.r.walk === 0 && S.r.bike.join() === '0,0' && S.r.set.join() === '0,0' && S.r.seen.trials >= 9 && S.r.seen.into >= 2 && S.r.seen.cars >= 5 && S.r.seen.people >= 20"
                " || (console.log(JSON.stringify(S.r)), false)"),
]
