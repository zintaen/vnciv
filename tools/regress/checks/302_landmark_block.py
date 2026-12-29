"""tools/regress check: a landmark whose file is still on its way is no empty ground (owner: plain blocks before guesses): Bến Thành market's files are held back; a plain block of its
outline stands there, he runs against it for 4 s and stays outside; the files come: the model takes its place, nothing of the block is left, he is in no wall. Every other modelled
building of the square whose file is not in yet has its block too."""
from regress.common import *  # noqa: F401,F403

_INIT = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 60, y: 34, yaw: 0}})); delete Element.prototype.requestPointerLock; "
         "{ const f = window.fetch, held = new Promise((ok) => { window.__let = ok; }); window.fetch = (...a) => /lma-hcm-benthanh/.test(String(a[0]?.url || a[0])) ? held.then(() => f(...a)) : f(...a); } ") + RUN_CLOCK
_RUN = r"""(async () => { const G = __game, W = G.world, C = G.C, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), out = {}; let ts = performance.now() / 1000, wall = Date.now(), n = 0; Date.now = () => wall; dispatchEvent(new Event('blur'));
  const run = async (s) => { for (let i = 0; i < s * 30; i++) { wall += 1000 / 30; G.update(1 / 30, (ts += 1 / 30)); if (++n % 10 === 0) await T(0); } }, key = (k, d) => dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { key: k, bubbles: true }));
  const blocks = () => { const o = []; W.scene.traverse((m) => { if (m.isMesh && m.name === 'landmark block') { m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox; o.push([Math.round((b.min.x + b.max.x) / 2), Math.round(-(b.min.z + b.max.z) / 2), b.min.x, -b.max.z, b.max.x, -b.min.z]); } }); return o; };
  const R = C.lmRows.find((r) => r.asset === 'lma_benthanh').ring, inside = (x, y) => { let c = false; for (let i = 0, j = R.length - 2; i < R.length; j = i, i += 2) if ((R[i + 1] > y) !== (R[j + 1] > y) && x < ((R[j] - R[i]) * (y - R[i + 1])) / (R[j + 1] - R[i + 1]) + R[i]) c = !c; return c; };
  const hall = () => { const h = W.stage.shapes.at(30, 20); return h == null || h === -Infinity ? null : +(h - W.surface(30, 20)).toFixed(1); }, me = () => [+G.px.toFixed(2), +G.py.toFixed(2), inside(G.px, G.py), W.block.built(G.px, G.py, 0.15)];
  const market = () => blocks().filter((b) => b[2] < 30 && b[4] > 30 && b[3] < 20 && b[5] > 20).length;
  await run(1); G.render(); out.held = { hall: hall(), market: market(), all: blocks().length, from: me() };
  G.yaw = Math.atan2(4.4 - G.px, 3.2 - G.py); key('Shift', true); key('w', true); await run(4); key('w', false); key('Shift', false); await run(0.5); G.render(); out.ran = me(); window.__shot = G.canvas.toDataURL('image/jpeg', 0.85);
  __let(); W.late(); for (let i = 0; i < 900 && (market() || !(W.nearModels() < 9)); i++) { await run(0.1); G.render(); await T(50); }
  await run(1); G.render(); out.came = { hall: hall(), market: market(), me: me() }; console.log('LMBLOCK ' + JSON.stringify(out)); return JSON.stringify(out); })()"""
CHECKS = [dict(
    name="landmark block: with its file held back a plain block stands at Bến Thành market, solid; the model takes its place, nothing is doubled and he is in no wall",
    url="#game=hcm", ready="!!window.__app", init=_INIT,
    steps=[("save", "ready", PHYS_READY), ("save", "r", _RUN), ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
    expect="(() => { const r = JSON.parse(S.r), out = (m) => !m[2] && !m[3], far = Math.hypot(r.ran[0] - r.held.from[0], r.ran[1] - r.held.from[1]); return r.held.hall > 5 && r.held.market === 1 && out(r.held.from) && far > 0.5 && far < 20 && out(r.ran) && r.came.hall > 5 && r.came.market === 0 && out(r.came.me); })() || (console.log(S.r), false)")]
