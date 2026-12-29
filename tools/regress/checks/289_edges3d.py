"""tools/regress checks: over the edges of the ground (kerbs, lawns, terraces, quays) on foot (owner's rule: what is seen decides; 28 Dec: the
physics set a runner back at the edge of Hoàn Kiếm's lawn, 0.62 m down, for up to 10 s). Physics loaded or not, as far, and never held."""
import os
from regress.common import *  # noqa: F401,F403 (the shared helpers: RUN_CLOCK, TEARDOWN, …)

# The edge look3d's run met first, then N more round the player: a rise of 0.12 m and more within 0.25 m, 4 m free on both sides. Each is
# walked, run and sprinted over, down and up, with the physics (its ground there laid first) and without. [height, pace, way, m/s it kept, steps stood still].
_EDGES = ("(async (N) => { const G = __game, W = G.world, P = G.phys, D = Math.PI / 180, q = (v) => Math.round(v * 100) / 100, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), key = (t, k) => dispatchEvent(new KeyboardEvent(t, { key: k, bubbles: true }));"
          " dispatchEvent(new Event('blur')); const x0 = G.px, y0 = G.py, E = [], h = (x, y) => W.surface(x, y), free = (x, y, a) => { for (let d = -4.5; d <= 5; d += 0.25) { const X = x + Math.sin(a) * d, Y = y + Math.cos(a) * d; if (W.solid(X, Y, 0.45) || W.things(X, Y, 1).length || W.water?.(X, Y) != null || G.live.parked.some((p) => Math.hypot(p.x - X, p.y - Y) < 2.5)) return false; } return true; };"
          # (one edge between two levels: flat for 4 m on either side)
          " const one = (x, y, a) => { const at = (d) => h(x + Math.sin(a) * d, y + Math.cos(a) * d), up = at(-0.6), low = at(0.6); return up - low > 0.12 && [-4, -3, -2, -1].every((d) => Math.abs(at(d) - up) < 0.12) && [1, 2, 3, 4].every((d) => Math.abs(at(d) - low) < 0.12) ? up - low : 0; };"
          " if (G.cityId === 'hn') E.push([134.2, 10.74, 225 * D, h(134.6, 11.14) - h(133.8, 10.34)]);"
          " const per = {}; for (let r = 3; r < 330 && E.length < N; r += 1.7) for (let k = 0; k < r * 3 && E.length < N; k++) { const b = (k / (r * 3)) * 6.2832, x = x0 + Math.cos(b) * r, y = y0 + Math.sin(b) * r, z = h(x, y); for (const a of [0, 45, 90, 135, 180, 225, 270, 315]) { if (Math.abs(h(x + Math.sin(a * D) * 0.3, y + Math.cos(a * D) * 0.3) - z) < 0.12) continue;"
          "   const H = one(x, y, a * D), c = H < 0.2 ? 'a' : H < 0.45 ? 'b' : H < 0.9 ? 'c' : 'd'; if (!H || (per[c] || 0) >= Math.ceil(N / 3) || E.some((e) => Math.hypot(e[0] - x, e[1] - y) < 8) || !free(x, y, a * D)) continue; per[c] = (per[c] || 0) + 1; E.push([x, y, a * D, H]); break; } }"
          " const out = [], odd = [], again = []; /* (somebody who walks by may stand in the way once: each is tried up to three times, an edge that holds does so every time) */ let ts = performance.now() / 1000; const step = () => G.update(1 / 30, (ts += 1 / 30));"
          " const go = (e, back, pace, phys) => { const a = back ? e[2] + Math.PI : e[2], v = [1.4, 5, 7][pace]; G.phys = phys; [G.px, G.py] = [e[0] - Math.sin(a) * 4, e[1] - Math.cos(a) * 4]; G.yaw = G.ph = G.face = a; G.vel = [0, 0]; G.foot = { v: 0, t: 0 }; G.made = 0; for (let i = 0; i < 12; i++) step();"
          "   if (phys) for (let i = 0; i < 900 && !phys.ready; i++) step(); [G.px, G.py] = [e[0] - Math.sin(a) * 4, e[1] - Math.cos(a) * 4]; step(); key('keydown', 'w'); if (pace) key('keydown', 'Shift'); G.vel = [Math.sin(a) * v, Math.cos(a) * v]; G.foot = { v, t: pace === 2 ? 9 : 0 }; G.made = v;"
          "   let n = 0, still = 0, most = 0, back_ = 0, last = -4, by = null; const along = () => (G.px - e[0]) * Math.sin(a) + (G.py - e[1]) * Math.cos(a); for (; n < 210 && along() < 4; n++) { G.live.nearAgents.length = 0; step(); const d = along(); still = d - last < v / 100 ? still + 1 : 0; most = Math.max(most, still); if (still === 5 && !by) { const X = G.px + Math.sin(a) * 0.4, Y = G.py + Math.cos(a) * 0.4, near = (l, f = (p) => p) => q(Math.min(99, ...[...l].map((p) => Math.hypot(f(p).x - G.px, f(p).y - G.py)))); by = { at: q(d), wall: !!W.block.built(X, Y, 0.3), solid: !!W.solid(X, Y, 0.3), thing: String(W.occupant?.(X, Y, 0.4)?.kind ?? W.occupant?.(X, Y, 0.4)), person: near(W.npcs?.values?.() || []), parked: near(G.live.parked) }; } back_ = Math.min(back_, d - last); last = d; } key('keyup', 'w'); key('keyup', 'Shift'); for (let i = 0; i < 6; i++) step(); return { n, to: q(last), still: most, back: q(back_), by }; };"
          " for (const e of E) for (const back of [false, true]) for (const pace of [0, 1, 2]) { const one_ = (r) => r.still <= 9 && r.back > -0.05, name = [e.slice(0, 2).map(q).join(), q(e[3]), back ? 'up' : 'down', ['walk', 'run', 'sprint'][pace]]; let bad = null, k = 0; if (G.live.parked.some((p) => Math.hypot(p.x - e[0], p.y - e[1]) < 7) || !free(...e)) continue; /* (a vehicle, or a service place whose model has come, set down there since: it is no edge) */ for (; k < 3; k++) { const A = go(e, back, pace, P), B = go(e, back, pace, null); bad = one_(A) && one_(B) && Math.abs(A.to - B.to) <= 0.5 ? null : [...name, A, B]; if (!bad) break; again.push(bad); await T(0); } out.push(name); if (bad) odd.push(bad); await T(0); }"
          " G.phys = P; dispatchEvent(new Event('focus')); return { physics: !!P, edges: E.map((e) => q(e[3])), runs: out.length, odd: odd.slice(0, 12), odds: odd.length, again: again.slice(0, 12) }; })")


def edges(city, n):
    return dict(name=f"edges3d: over kerbs, a lawn's edge, terraces, down and up: walk, run and sprint, never held over 0.3 s nor set back, as far with the physics as without ({city})",
                url=f"#game={city}", ready="!!window.__app",
                init=f"localStorage.setItem('vnciv-game', JSON.stringify({{v: 1, char: {{name: 'Lan', home: 'HN', look: '021050'}}, stamps: {{}}, city: '{city}'" + (", pos: {city: 'hn', x: 151.2, y: 28.1, yaw: 3.927}" if city == "hn" else "") + "}));" + RUN_CLOCK,
                steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.phys?.ready", 180000), ("wait", 2000, "the street tiles round the player"),
                       ("save", "r", f"{_EDGES}({n})"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                expect="S.r.physics && S.r.runs >= 24 && S.r.odds === 0 || (console.log(JSON.stringify(S.r)), false)")


CHECKS = [edges("hn", 7)] + ([edges(c, 20) for c in ("hcm", "hue", "da-lat")] if os.environ.get("EDGES") == "all" else [])  # (EDGES=all: the class, by hand)
