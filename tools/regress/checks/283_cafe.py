"""tools/regress checks: sitting down at the pavement café of the sample street: ordering, being served, standing up again
a hundred times, by the same key and by a step, never stuck and never held."""
from regress.common import *  # noqa: F401,F403

_INIT = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 446.4, y: 90.9, yaw: 1.2}})); " + RUN_CLOCK

_RUN = r"""(async () => {
  const G = __game, W = G.world, P = G.phys, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), out = {}; let ts = performance.now() / 1000, n = 0;
  dispatchEvent(new Event('blur')); const tick = async () => { G.update(1 / 30, (ts += 1 / 30)); if (++n % 20 === 0) await T(0); }, run = async (s) => { for (let i = 0; i < s * 30; i++) await tick(); };
  const key = (k, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k, bubbles: true })), tap = async (k) => { key(k, true); await tick(); key(k, false); await tick(); };
  const C = (await (await fetch('data/game/cafe.json')).json()).places[0], st = W.measured.loose.rows().find((q) => q.kind === 'stool' && q.owner?.f)?.owner; if (!st) return { err: 'no stools' };
  const stools = () => W.measured.loose.rows().filter((q) => { if (q.kind !== 'stool' || q.sat) return false; const [x0, y0] = st.f.at(C.a[0], C.o), [x1, y1] = st.f.at(C.a[1], C.o), L = Math.hypot(x1 - x0, y1 - y0), u = ((q.x - x0) * (x1 - x0) + (q.y - y0) * (y1 - y0)) / L, v = ((q.y - y0) * (x1 - x0) - (q.x - x0) * (y1 - y0)) / L; return u > -1 && u < L + 1 && Math.abs(v) < 2; });
  const beside = (q) => { for (let k = 0; k < 24; k++) for (const d of [0.7, 0.9, 1.1]) { const x = q.x + Math.cos(k * 0.2618) * d, y = q.y + Math.sin(k * 0.2618) * d; if (!W.solid(x, y, 0.3) && !W.measured.loose.rows().some((e) => e !== q && /stool|table/.test(e.kind) && Math.hypot(e.x - x, e.y - y) < 0.55)) return [x, y]; } };
  const go = (p) => { G.px = p[0]; G.py = p[1]; G.vel[0] = G.vel[1] = 0; G.near = null; };
  go(st.f.at((C.a[0] + C.a[1]) / 2, C.o + 3)); await run(4); const Q = stools().map((q) => [q, beside(q)]).filter((e) => e[1]); out.stools = Q.length; if (!Q.length) return out;
  // one sitting, whole: the menu, the order, somebody brings it, it is drunk, up again by the same key
  { const [q, p] = Q[0]; go(p); await run(0.6); G.checkNear(0); out.prompt = G.near?.prompt; await tap('e'); out.sits = !!G.cafe && q.sat && Math.hypot(G.px - G.cafe.q.x, G.py - G.cafe.q.y) < 0.01; const d = document.querySelector('.gm-dialog'); out.items = d.querySelectorAll('[data-order]').length; out.price = /\d[.,]?\d{3}|₫|VN/.test(d.textContent);
    d.querySelector('[data-order="tra_da"]').click(); out.ordered = G.cafe?.phase; let s = 0; for (; s < 25 && G.cafe?.phase === 'bring'; s += 0.5) await run(0.5); out.brought = s; out.way = !!G.cafe?.way; out.sip = 9; for (let i = 0; i < 150; i++) { await tick(); const g = G.cafe?.mesh, h = G.me.getObjectByName('head').matrixWorld.elements; if (g) out.sip = Math.min(out.sip, Math.hypot(g.position.x - h[12], g.position.y - h[13], g.position.z - h[14])); } /* (the glass comes to the mouth) */ await run(23); out.done = G.cafe?.phase; out.held = Math.hypot(G.px - q.x, G.py - q.y) < 0.01; G.checkNear(0); await tap('e'); out.up = !G.cafe && !q.sat; }
  // a hundred times
  out.n = out.stuck = out.kept = out.missed = 0; for (let i = 0; i < 100; i++) { const [q, p] = Q[(i * 7) % Q.length]; if (P?.bikes.get(q)?.moved) { await run(8); } go(p); await run(0.4); G.checkNear(0); if (G.near?.kind !== 'cafe') { out.missed++; continue; } await tap('e'); if (!G.cafe) { out.missed++; continue; } out.reach = Math.max(out.reach || 0, Math.hypot(G.px - p[0], G.py - p[1])); G.closeDialog(); await run(0.3); out.n++;
    if (i % 3 === 0) await tap('e'); else if (i % 3 === 1) { key('w', true); await run(0.3); key('w', false); } else await tap(' '); await run(0.2); if (G.cafe) { out.kept++; continue; }
    const x = G.px, y = G.py; let far = 0; for (let k = 0; k < 8 && far < 0.5; k++) { G.yaw = G.ph = (k * Math.PI) / 4; key('w', true); await run(0.7); key('w', false); far = Math.max(far, Math.hypot(G.px - x, G.py - y)); } if (far < 0.5) out.stuck++; }
  go(st.f.at((C.a[0] + C.a[1]) / 2, C.o + 4)); await run(30); out.sat = Q.filter(([q]) => q.sat).length; out.left = P ? [...P.bikes.values()].filter((b) => b.moved).length : 0; return out;
})()"""

_EXPECT = "S.r.stools >= 3 && S.r.prompt && S.r.sits && S.r.items >= 4 && !S.r.price && S.r.ordered === 'bring' && S.r.brought >= 4 && S.r.brought <= 16 && S.r.sip < 0.35 && S.r.done === 'done' && S.r.held && S.r.up && S.r.n >= 80 && S.r.reach < 2 && S.r.stuck === 0 && S.r.kept === 0 && S.r.sat === 0 && S.r.left === 0 || (console.log(JSON.stringify(S.r)), false)"
CHECKS = [
    dict(name=f"cafe{tag}: one sits down on a free stool, orders, is served, drinks and stands up; a hundred times without being stuck",
         url=f"{q and "?" + q}#game=hcm", ready="!!window.__app", init=_INIT,
         steps=[*([("save", "ready", PHYS_READY)] if q != "phys=0" else []), ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.livingData", 180000), ("wait", 1500, "the player's first view after the load"),
                ("save", "r", _RUN), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect=_EXPECT)
    for tag, q in [("", ""), (" (without physics)", "phys=0")]
]
