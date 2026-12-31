"""tools/regress check: two vehicles of the traffic run into each other near the player (core/rules/driver.js, live.js ranInto): both leave the traffic as real bodies, whoever rode them is thrown and gets
up unhurt, has it out with the other or not, and rides on; the player is blamed for nothing; nobody strikes anybody."""
from regress.common import *  # noqa: F401,F403

_INIT = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn', pos: {city: 'hn', x: 151.2, y: 28.1, yaw: 3.927}})); " + RUN_CLOCK
_RUN = r"""(async () => {
  const G = __game, L = G.live, D = G.livingData, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), V = (await import('/js/ext/street/mix.js')).VEH, out = { tries: 0 }; let ts = performance.now() / 1000; dispatchEvent(new Event('blur'));
  const run = async (n, ok) => { for (let i = 0; i < n && !ok?.(); i++) { G.update(1 / 30, (ts += 1 / 30)); if (i % 3 === 2) await T(5); } return ok?.(); }, rep = () => JSON.stringify(D.world.reputation), r0 = rep();
  // a motorbike of the traffic with room behind it: another one, that is far off, runs into its back
  let pair = null; await run(3000, () => { const B = L.nearAgents.filter((a) => /scooter|underbone/.test(V[a.kind].id) && (a.alpha ?? 1) > 0.95), a = B.find((a) => Math.hypot(a.x - G.px, a.y - G.py) < 45 && Math.hypot(a.x - G.px, a.y - G.py) > 8), b = a && B.find((q) => q !== a && Math.hypot(q.x - a.x, q.y - a.y) > 60); if (a && b) pair = [{ ...b }, { ...a }]; return pair; });
  if (!pair) return { err: 'no two motorbikes' }; const [b, a] = pair, d = (a.len + b.len) / 2 + 0.02, of = (q, x, y, v) => ({ id: q.id, kind: q.kind, x, y, h: a.h, v, len: q.len, w: q.w, way: 0 });
  L.ranInto({ t: 0, cause: 'away', fault: b.id, a: of(b, a.x - Math.cos(a.h) * d, a.y - Math.sin(a.h) * d, 9), b: of(a, a.x, a.y, 3) });
  await run(3); const ids = [a.id, b.id], mine = () => L.parked.filter((p) => ids.includes(p.agent?.id)), who = () => [...D.world.npcs.values()].filter((n) => mine().some((p) => p.id === n.rides) || n.met);
  out.bodies = mine().length; out.people = who().length; out.thrown = who().filter((n) => n.vitals.state !== 'ok').length; out.gone = !L.nearAgents.some((q) => ids.includes(q.id)); let fights = 0, talked = false, ko = 0;
  await run(30 * 150, () => { for (const n of D.world.npcs.values()) { if (n.intent?.action === 'fight_back') fights++; if (n.met?.till) talked = true; if (n.vitals.state === 'ko') ko++; } return !mine().length; });
  Object.assign(out, { left: mine().length, fights, talked, ko, blamed: rep() !== r0, met: out.met, crashes: G.stats?.crashes ?? L.stats?.crashes }); return out;
})()"""
CHECKS = [
    dict(name="two of the traffic collide: thrown, up again, on their way; nobody blames the player, nobody fights",
         url="#game=hn", ready="!!window.__app", init=_INIT,
         steps=[("until", "window.__game && __game.world && __game.livingData && document.querySelector('.gm-loading').hidden && __game.live?.graph && __game.live.nearAgents.length > 3", 180000), ("wait", 1200, "settled"),
                ("save", "m", _RUN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="(console.log(JSON.stringify(S.m)), S.m.bodies === 2 && S.m.people >= 2 && S.m.thrown >= 2 && S.m.gone && !S.m.fights && !S.m.ko && !S.m.blamed && S.m.left === 0)"),
]
