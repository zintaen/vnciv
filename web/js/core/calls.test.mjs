// A service's vehicle that is called (calls.js) comes by the streets, stops at the kerb near the place and goes on when it is done: on real streets, in full traffic, through nobody.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { graphFor } from "./simworker.js";
import { createWorldSim } from "./sim.js";
import { boxesOverlap } from "./traffic.js";
import { laneW, lanesOf, laneOff, pointAt } from "./graph.js";

const N = +process.env.CALLS || 6, only = process.env.TOWNS?.split(",") || ["hcm", "hn", "hue"], out = {};
for (const id of only) {
  const doc = JSON.parse(readFileSync(new URL(`../../data/core/roads/${id}.json`, import.meta.url))), g = graphFor({ doc }), W = createWorldSim(g, { scene: id, seed: +process.env.SEED || 0 });
  const T0 = 1.8e9, E = g.edges.filter((e) => e.len > 20 && !e.expressway), time = [], gone = [], folk = [], lost = [], from = {}, fresh = [], bad = [], kerb = []; let hits = 0, run = 0, met = 0, off = 0, jumps = 0, t = T0, foot = 0;
  const view = { x: 0, y: 0, r: 675, hour: 10 }; W.advance(t, Infinity, [], view); const n0 = W.agents.length;
  for (let k = 0; k < N; k++) {
    const e = E[Math.floor(((k * 0.618034) % 1) * E.length)], p = pointAt(e, e.len * 0.5, 1, 0, [0, 0, 0]), side = k % 2 ? 1 : -1, d = laneW(e) * lanesOf(e, 1) + 2 + (k % 3) * 6;
    const x = p[0] + Math.sin(p[2]) * d * side, y = p[1] - Math.cos(p[2]) * d * side; Object.assign(view, { x: x + 15, y: y + 10 });
    const known = new Set(W.sim.agents.map((a) => a.id)), c = W.sim.call({ svc: "ambulance", x, y, from: null }), t0 = t; let last = null, was = 0, now = null;
    let walk = null; folk.length = 0;
    /** Somebody steps off the kerb 30 m before it and crosses. */
    const step = () => {
      let a = c.a; if (a && !walk && a.v > 4) { const c = Math.cos(a.h), s = Math.sin(a.h); walk = { x: a.x + c * 30 + s * 3, y: a.y + s * 30 - c * 3, ux: -s, uy: c, n: 12, v0: +a.v.toFixed(1) }; met++; }
      folk.length = 0; if (walk && walk.n-- > 0) { walk.x += walk.ux * 0.6; walk.y += walk.uy * 0.6; folk.push({ x: walk.x, y: walk.y, v: 0, r: 0.5 }); }
      t += 0.5; W.advance(t, Infinity, folk, view); look(); if (!(a = c.a)) return;
      for (const p of folk) { const dx = p.x - a.x, dy = p.y - a.y, u = Math.abs(dx * Math.cos(a.h) + dy * Math.sin(a.h)), v = Math.abs(dy * Math.cos(a.h) - dx * Math.sin(a.h)); if (a.v > 0.3 && u < a.len / 2 + 0.2 && v < (a.w || 1.9) / 2 + 0.2) { run++; bad.push(["run", k, c.at, +(t - t0).toFixed(1), a.e.id, "v", +a.v.toFixed(1), "ahead", +(dx * Math.cos(a.h) + dy * Math.sin(a.h)).toFixed(1), "side", +v.toFixed(2), "left of walk", walk?.n, "at first", walk?.v0]); } }
    };
    const look = () => {
      const a = c.a; if (!a || a.state === "out") return; /* (gone from the map) */ if (now !== a) last = null; now = a; /* (another was sent) */ if (!last) { was = Math.hypot(a.x - view.x, a.y - view.y); from[a.id] = 1; }
      for (const q of W.sim.agents) if (q !== a && q.state !== "out" && Math.hypot(q.x - a.x, q.y - a.y) < 12 && (q.e.layer || 0) === (a.e.layer || 0) && boxesOverlap(a, q, 0.05)) { hits++; bad.push(["hit", k, c.at, Math.round(t - t0), a.e.id, a.e.name, +a.v.toFixed(1), +a.off.toFixed(1), a.rs.length, "by", q.kind, q.e.id, +q.v.toFixed(1), +q.off.toFixed(1), q.rs.length, !!q.over, q.svc]); }
      if (last && Math.hypot(a.x - last[0], a.y - last[1]) > 0.5 * 30) jumps++;
      const half = lanesOf(a.e, a.dir) * laneW(a.e) * (a.e.oneway ? 0.5 : 1); if (a.off > half || a.off < (a.e.oneway ? -half : -half - 0.3)) { off++; bad.push(["off", k, c.at, a.e.id, a.e.name, +a.off.toFixed(1), half]); } // (its middle on the carriageway it drives on)
      last = [a.x, a.y];
    };
    while (c.at !== "there" && c.at !== "none" && c.at !== "lost" && t - t0 < 240) step();
    if (c.at !== "there") { lost.push([k, e.id, e.name, c.at, c.a && [Math.round(c.a.x - x), Math.round(c.a.y - y), +c.a.v.toFixed(1), c.a.why, Math.round(c.a.idle), "to go", Math.round(c.goal.to[c.a.e.id * 2 + +(c.a.dir > 0)])]]); W.sim.home(c); continue; }
    kerb.push(c.a.lane === lanesOf(c.a.e, c.a.dir) - 1 && laneOff(c.a.e, c.a.dir, c.a.lane) + laneW(c.a.e) / 2 - c.a.off - c.a.w / 2 < 0.45 ? 1 : 0); time.push(t - t0); gone.push(Math.hypot(c.a.x - x, c.a.y - y)); assert.ok(was > 60 || known.has(c.a.id), "none appears beside the player"); if (!known.has(c.a.id)) fresh.push(Math.round(was));
    for (let i = 0; i < 60; i++) { t += 0.5; W.advance(t, Infinity, [], view); assert.ok(c.a.v < 0.01, "it stands while they work"); look(); }
    const a = c.a, at = [a.x, a.y]; W.sim.home(c); for (let i = 0; i < 80; i++) { t += 0.5; W.advance(t, Infinity, [], view); look(); }
    if (W.sim.agents.includes(a) && Math.hypot(a.x - at[0], a.y - at[1]) < 5) foot++;
    assert.ok(!a.urgent, "no longer urgent");
  }
  time.sort((a, b) => a - b); gone.sort((a, b) => a - b);
  out[id] = { n0, calls: N, there: time.length, median_s: time[time.length >> 1], longest_s: time.at(-1), walk_median: +gone[gone.length >> 1]?.toFixed(1), walk_longest: +gone.at(-1)?.toFixed(1), vehicles: Object.keys(from).length, new_from_m: fresh, stuck_after: foot, hits, crossed: met, run, off, jumps, lost };
  for (const b of bad) console.log(" ", JSON.stringify(b)); console.log(id, JSON.stringify(out[id]));
  { // the police motorbike after somebody who moves on: it goes to where they are now
    const e = E[7 % E.length], P = (e) => pointAt(e, e.len / 2, 1, 0, [0, 0, 0]), a = P(e), far = E.map(P).filter((q) => { const d = Math.hypot(q[0] - a[0], q[1] - a[1]); return d > 150 && d < 250; })[0] || a;
    Object.assign(view, { x: a[0], y: a[1] }); const c = W.sim.call({ svc: "police_moto", x: a[0], y: a[1], from: null }); for (let i = 0; i < 20; i++) { t += 0.5; W.advance(t, Infinity, [], view); }
    if (c.a) { W.sim.move(c, far[0], far[1]); for (let i = 0; i < 480 && c.at !== "there"; i++) { t += 0.5; W.advance(t, Infinity, [], view); } const d = Math.hypot(c.a.x - far[0], c.a.y - far[1]); console.log(id, "police motorbike sent on:", c.at, Math.round(d), "m"); assert.ok(c.at === "there" && d < 60, `${c.at} ${d}`); } else console.log(id, "police motorbike:", c.at);
  }
  { // somebody stands 1.2 m beside its way and stays there: it goes past them (it stood 38 s, braked for one ahead)
    let stood = 0, met = 0; for (let k = 0; k < 4; k++) {
      const p = pointAt(E[Math.floor(((k * 0.618034) % 1) * E.length)], 10, 1, 0, [0, 0, 0]), c = W.sim.call({ svc: "ambulance", x: p[0], y: p[1], from: null }); Object.assign(view, { x: p[0], y: p[1] }); let man = null, still = 0;
      for (let i = 0; i < 240 && c.at !== "there"; i++) {
        t += 0.5; const a = c.a; if (a && !man && a.v > 6 && !a.rs.length) { const u = Math.cos(a.h), n = Math.sin(a.h), d = a.w / 2 + 1.6; man = { x: a.x + u * 14 + n * d, y: a.y + n * 14 - u * d, v: 0, r: 0.5 }; met++; }
        W.advance(t, Infinity, man ? [man] : [], view); if (man && c.a && Math.hypot(c.a.x - man.x, c.a.y - man.y) < 6) { still = c.a.v < 0.2 ? still + 0.5 : 0; stood = Math.max(stood, still); }
      }
      W.sim.home(c);
    }
    console.log(id, "past somebody beside its way:", met, "met, stood", stood, "s at most"); assert.ok(met > 0 && stood < 25, `${met} met, stood ${stood} s`);
  }
  { const at = kerb.reduce((x, y) => x + y, 0); console.log(id, "at the kerb:", at, "of", kerb.length); assert.ok(at >= kerb.length * 0.7, "it stands at the kerb, not in the middle of the carriageway"); } // (the rest: held up close by, or no room to pull in)
  assert.equal(hits, 0, "through no vehicle"); assert.equal(run, 0, "over nobody"); assert.equal(off, 0, "never off the road"); assert.equal(jumps, 0); assert.ok(lost.length <= Math.ceil(N * 0.05), JSON.stringify(lost));
}
console.log("core/calls ok");
