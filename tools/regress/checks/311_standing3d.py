"""tools/regress checks: ten minutes in one place on the sample street at noon: the vehicles round the player do not become more
and more (30 December 2026: 38 ms of script a picture grew to 99 in six minutes, for each one is asked about by all the others)."""
from regress.common import *  # noqa: F401,F403

# The clock is the check's own from the first minute on: the traffic drives by Date.now(), a tenth of a second a step.
_INIT = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 446.4, y: 90.9, yaw: 1.2}})); "
         "{ const p0 = performance.now(), t0 = Date.parse('2027-01-15T05:00:00Z'); Date.now = () => window.__own ?? t0 + (performance.now() - p0); }")
_RUN = r"""(async () => {
  const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), n = [], ms = []; dispatchEvent(new Event('blur')); cancelAnimationFrame(G.raf); window.__own = Date.now(); let ts = performance.now() / 1000;
  for (let m = 0; m < 10; m++) { let t = 0; for (let i = 0; i < 600; i++) { window.__own += 100; const a = performance.now(); G.update(0.1, (ts += 0.1)); t += performance.now() - a; if (i % 10 === 0) await T(0); } n.push(G.live.nearAgents.length); ms.push(+(t / 600).toFixed(1)); }
  return { n, ms };
})()"""
CHECKS = [
    dict(name="standing ten minutes on the sample street: the vehicles round the player do not become more and more",
         url="#game=hcm", ready="!!window.__app", init=_INIT,
         steps=[("save", "ready", PHYS_READY), ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.livingData", 180000), ("wait", 1500, "the player's first view after the load"),
                ("save", "r", _RUN), ("js", "delete window.__own; dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="(console.log(JSON.stringify(S.r)), S.r.n[0] > 0 && Math.max(...S.r.n.slice(5)) <= Math.max(S.r.n[0], S.r.n[1]) * 1.3 + 20)"),
]
