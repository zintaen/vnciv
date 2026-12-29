"""tools/regress checks: bridges in the role-play (2026-12-28). A car that drove out of a town over a bridge fell 4.7 m where the square ends, one that came in fell to the street under it; who walked
under a street tile's bridge was lifted 5 m onto its deck; and parapets were only drawn. The game is stepped by hand, so a slow machine measures the same."""
from regress.common import *  # noqa: F401,F403

_RUN = r"""(async () => { const G = __game, W = G.world, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), H = G.C.half_m, out = {}; dispatchEvent(new Event('blur')); let ts = performance.now() / 1000;
  const until = async (f, s) => { for (let i = 0; i < s * 30; i++) { G.update(1 / 30, (ts += 1 / 30)); if (i % 5 === 4) await wait(0); if (f()) return true; } return false; };
  const put = (x, y, z = 1e4) => { W.stand(x, y, z); W.stand(x, y, W.surface(x, y) + 0.01); G.px = x; G.py = y; G.vel = [0, 0]; G.swim = false; G.sink = 0; G.fall = null; G.air = false; G.feetZ = 0; };
  // the bridge that leaves the square at (-821, -1500): its end and its way out
  const E = [-821, -1500]; let u = null; for (const r of G.C.roads) for (const [i, j] of [[1, 3], [r.length - 2, r.length - 4]]) if (Math.hypot(r[i] - E[0], r[i + 1] - E[1]) < 3) { const L = Math.hypot(r[i] - r[j], r[i + 1] - r[j + 1]) || 1; u = [(r[i] - r[j]) / L, (r[i + 1] - r[j + 1]) / L]; }
  if (!u) return { err: 'the bridge is gone' }; const at = (s, o = 0) => [E[0] + s * u[0] - o * u[1], E[1] + s * u[1] + o * u[0]], D = () => G.stream.detail;
  put(...at(-20)); for (let i = 0; i < 600 && D()?.surface(...at(8)) == null; i++) { await until(() => false, 0.1); await wait(100); } if (D()?.surface(...at(8)) == null) return { err: 'no street tile' }; /* (an empty road: whoever came the other way stood in front of the car) */ try { Object.defineProperty(G.live.sim, 'agents', { get: () => [], set() {} }); } catch { /* own */ } G.stream.detail.agents = () => {}; await until(() => false, 3);
  const clear = () => { for (let i = G.live.parked.length; i--;) if (Math.hypot(G.live.parked[i].x - E[0], G.live.parked[i].y - E[1]) < 120) G.live.parked.splice(i, 1); }, head = Math.atan2(u[1], u[0]);
  const car = async (a, b) => { put(...at(a)); await until(() => false, 0.5); clear(); const h = head + (b > a ? 0 : Math.PI), p = { id: 'b' + a, kind: 'sedan', x: at(a)[0], y: at(a)[1], h, rideable: true }; G.live.parked.push(p); if (!G.live.getOn(p, G.me)) return { err: 'not in' };
    let z = null, step = 0, far = 0; const x0 = p.x, y0 = p.y; G.keys.add('f'); await until(() => { const q = G.live.car?.st; if (!q) return true; const g = W.surface(q.x, q.y); if (z !== null) step = Math.max(step, Math.abs(g - z)); z = g; far = Math.hypot(q.x - x0, q.y - y0); return far > Math.abs(b - a); }, 15); G.keys.clear(); const q = G.live.car?.st; if (q) { q.v = q.vx = q.vy = 0; q._syncV = 0; } G.live.getOff?.(); G.near = null; await until(() => false, 0.5); clear(); return { step: +step.toFixed(2), far: +far.toFixed(1) }; };
  out.edge = +(put(...at(0)), W.surface(...at(0)) - W.stage.baseGround(...at(0))).toFixed(1); out.out = await car(-14, 14); out.in = await car(14, -14);
  // at a run against the parapet; and from beside the bridge under it to the other side
  const [x, y] = at(30), Z = (put(x, y), W.surface(x, y)), go = async (h, s, stop) => { G.yaw = G.ph = Math.PI / 2 - h; G.orbitT = -1e9; G.keys.add('f'); await until(stop, s); G.keys.clear(); }, off = () => Math.abs((G.px - x) * u[1] - (G.py - y) * u[0]);
  await until(() => false, 0.5); await go(head + Math.PI / 2, 9, () => G.me.position.y < Z - 1.3); out.parapet = { went: +off().toFixed(1), fell: G.me.position.y < Z - 1.3, high: +(Z - W.land(x, y)).toFixed(1) };
  const [a, b] = at(30, -14); put(a, b, W.land(a, b)); await until(() => false, 0.5); const z0 = G.me.position.y; let rose = 0, side = 0; await go(head + Math.PI / 2, 20, () => { rose = Math.max(rose, G.me.position.y - z0); side = (G.py - y) * u[0] - (G.px - x) * u[1]; return side > 10; }); out.under = { low: +(Z - z0).toFixed(1), rose: +rose.toFixed(2), side: +side.toFixed(1) };
  dispatchEvent(new Event('focus')); return out; })()"""
CHECKS = [
    dict(name="bridges: a car stays on the deck across the town's edge both ways, the parapet stops who runs at it, who goes under it stays under it",
         url="#game=can-tho", ready="!!window.__app", init=RUN_CLOCK + "; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'can-tho'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 2000, "the first view"),
                ("save", "b", _RUN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         # (edge: the deck goes on over it at its height; it came down to the ground there; 0.35: at the car's 0.4 m a step the ramp's own slope)
         expect="(console.log(JSON.stringify(S.b)), !S.b.err && S.b.edge > 3 && S.b.out.far > 25 && S.b.out.step < 0.35 && S.b.in.far > 25 && S.b.in.step < 0.35 && !S.b.parapet.fell && S.b.parapet.high > 2 && S.b.under.low > 2 && S.b.under.rose < 1.5 && S.b.under.side > 8)"),
]
