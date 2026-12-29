// node web/js/core/police.test.mjs : the police at a jammed crossroads (core/police.js)
import assert from "node:assert";
import { buildGraph } from "./graph.js";
import { createPolice, told, LONG, MIN, ARM, CLEAR, ROOM } from "./police.js";

const g = buildGraph([[2, -200, 0, 0, 0, 200, 0], [2, 0, -200, 0, 0, 0, 200]]);
const n = g.nodes.findIndex((N) => N.e.length === 4); assert(n >= 0, "a crossroads");
const into = (x, y) => g.edges.find((e) => g.nodes[n].e.includes(e.id) && [e.a, e.b].some((m) => Math.hypot(g.nodes[m].x - x, g.nodes[m].y - y) < 30));
const W = into(-200, 0), S = into(0, -200), way = [-20, 2, 20, 2, -20, -2, 20, -2], cross = [2, -20, 2, 20, -2, -20, -2, 20];
const stand = (e, k, idle) => Array.from({ length: k }, (_, i) => ({ e, dir: e.b === n ? 1 : -1, s: e.len - 15 - i * 6, v: 0, idle, why: "conf" }));
const make = (agents, paths = () => [way, cross]) => createPolice(g, { agents, line: () => 10, paths });

{ // another junction 12 m on, nowhere to wait between: with lights of its own (or a man), nobody is posted here; without them he is
  const g2 = buildGraph([[2, -200, 0, 0, 0, 12, 0, 200, 0], [2, 0, -200, 0, 0, 0, 200], [2, 12, -200, 12, 0, 12, 200]]), [p, q] = [0, 12].map((x) => g2.nodes.findIndex((N) => N.e.length === 4 && Math.abs(N.x - x) < 1)); assert(p >= 0 && q >= 0);
  const from = (k) => g2.edges.find((e) => g2.nodes[p].e.includes(e.id) && [e.a, e.b].some((m) => (k ? g2.nodes[m].y : g2.nodes[m].x) < -100)), st = (e, k) => Array.from({ length: k }, (_, i) => ({ e, dir: e.b === p ? 1 : -1, s: e.len - 15 - i * 6, v: 0, idle: LONG + 5, why: "conf" }));
  const posted = () => { const P = createPolice(g2, { agents: [...st(from(0), 6), ...st(from(1), 3)], line: () => 10, paths: () => [way, cross] }); P.step(0, 17, null); return P.posts.size; };
  assert.equal(posted(), 1, "two without lights: one man"); g2.nodes[q].light = { group: 1, axis: new Map() }; assert.equal(posted(), 0, "the other has lights");
}
{ // comes only in the rush hours, only to a jam of both streets, and only unseen
  const jam = [...stand(W, 6, LONG + 5), ...stand(S, 3, 30)], P = make(jam);
  P.step(0, 12, null); assert.equal(P.posts.size, 0, "not at noon");
  P.step(2, 17, { x: 50, y: 0, r: 400 }); assert.equal(P.posts.size, 0, "not while somebody looks");
  P.step(4, 17, { x: 5000, y: 0, r: 400 }); assert.equal(P.posts.size, 1, "at the jam");
  const one = make(stand(W, 9, LONG + 5)); one.step(0, 17, null); assert.equal(one.posts.size, 0, "one street alone: its way out is full");
  const full = make(jam, () => [[-20, 0, 20, 0], ...Array.from({ length: 30 }, (_, i) => [-20, i * 1.5 - 22, 20, i * 1.5 - 22])]); full.step(0, 17, null); assert.equal(full.posts.size, 0, "no place to stand: nobody");
  // off every way across
  const p = [...P.posts.values()][0]; for (const v of [Math.abs(p.x) - 2, Math.abs(p.y) - 2]) assert(Math.abs(v) >= ROOM - 1e-9, "clear of the ways");
  // first all stand, then the longer queue goes; never both
  const at = (t) => { P.step(t, 17, null); return [P.phase(n, W.id), P.phase(n, S.id)]; };
  assert.deepEqual(at(5), ["red", "red"]); assert.deepEqual(at(5 + CLEAR), ["green", "red"]);
  jam.splice(0, 6); // (that street is empty now)
  assert.deepEqual(at(6 + CLEAR + MIN), ["yellow", "red"], "his arm goes up"); assert.deepEqual(at(7 + CLEAR + MIN + ARM), ["red", "red"]);
  assert.deepEqual(at(8 + 2 * CLEAR + MIN + ARM), ["red", "green"], "the other street's turn");
  assert.equal(told(P.list(), n, S.id), "green"); assert.equal(told(P.list(), n + 999, S.id), null);
  // goes after the rush hours, unseen
  P.step(300, 21, { x: 0, y: 0, r: 400 }); assert.equal(P.posts.size, 1, "not while somebody looks"); P.step(302, 21, null); assert.equal(P.posts.size, 0);
}
console.log("police: ok");
