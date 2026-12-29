// Traffic police who direct a jammed junction in the rush hours, in place of its lights and signs (Law 36/2024/QH15 art. 11(2):
// the signals of the one who directs the traffic come first; the arms: QCVN 41:2024 art. 7). No DOM; used by core/traffic.js.
// - He comes to a junction where QUEUE vehicles have each stood longer than a light's whole cycle (LONG s), in the rush hours only, and goes when they are over; never
//   while somebody can see him come or go. At most POSTS in a square. All these numbers are ours: no count of posts was found.
// - He lets the street with the longer queue go (only those who have room behind the junction count), MIN to MAX s at a time; then
//   his arm goes up (yellow: who can stop does), then nobody goes for CLEAR s, then the other street.
// - He stands where no path across the junction comes within ROOM m of him; where there is no such place, nobody is posted.
export const POSTS = 6, QUEUE = 5, LONG = 75, MIN = 15, MAX = 45, ARM = 3, CLEAR = 3, ROOM = 1.7, REACH = 60;
/** The rush hours (Vietnam's clock, h): the hours TP.HCM and Ha Noi keep big lorries off the inner streets. */
export const rush = (h) => (h >= 6 && h < 9) || (h >= 16 && h < 20);

/** What those posts say to the road eid into n, or null. */
export const told = (posts, n, eid) => { for (const p of posts || []) for (const s of p.say) if (s[0] === n && s[1] === eid) return s[2]; return null; };

/** g: core/graph.js; o: {agents, line(n) (m of n's stop line before it), paths(ns) → [[x0, y0, x1, y1, …]] (every way across the junction of the nodes ns)}. */
export function createPolice(g, { agents, line, paths }) {
  const posts = new Map(), junctions = new Map(), spots = new Map(); let next = 0;
  // the junctions: a controller's nodes, or one node where three roads meet; axis: of the first road there, and across it
  for (let n = 0; n < g.nodes.length; n++) {
    const N = g.nodes[n]; if (!N.light && N.e.length < 3) continue;
    const id = N.light ? N.light.group : N.zone >= 0 ? N.zone : `n${n}`; let J = junctions.get(id); if (!J) junctions.set(id, (J = { id, ns: [], h: null, ax: new Map() }));
    J.ns.push(n);
  }
  const own = new Map(); for (const J of junctions.values()) for (const n of J.ns) own.set(n, J);
  /** Is another junction so near J that no car can wait between, with lights or a man of its own? Two who say when do not direct one crossing (in Huế, 10 m past a light just passed on green, an officer's arm said red). */
  const shared = (J) => (J.near ??= [...new Set(J.ns.flatMap((n) => g.nodes[n].e.map((id) => [g.edges[id], g.edges[id].a === n ? g.edges[id].b : g.edges[id].a, n]).filter(([e, m, n]) => own.has(m) && own.get(m) !== J && e.len < line(n) + line(m) + 5).map(([, m]) => own.get(m))))]).some((K) => posts.has(K.id) || K.ns.some((n) => g.nodes[n].light));
  const heading = (e, n) => { const p = e.pts, k = p.length, [x0, y0, x1, y1] = e.b === n ? [p[k - 4], p[k - 3], p[k - 2], p[k - 1]] : [p[2], p[3], p[0], p[1]]; return Math.atan2(y1 - y0, x1 - x0); };
  /** Which of the two streets of J the road e into n belongs to (0 | 1): the lights' own, else by its direction. */
  function axis(J, n, eid) {
    const L = g.nodes[n].light, a = L?.axis.get(eid); if (a !== undefined) return a;
    let v = J.ax.get(eid); if (v === undefined) { const h = heading(g.edges[eid], n); J.h ??= heading(g.edges[g.nodes[J.ns[0]].e[0]], J.ns[0]); J.ax.set(eid, (v = Math.abs(Math.cos(h - J.h)) > 0.7 ? 0 : 1)); } return v;
  }
  /** Where he can stand: the place nearest to the junction's middle that every way across leaves free. → [x, y] | null */
  function spot(J) {
    let s = spots.get(J.id); if (s !== undefined) return s;
    let cx = 0, cy = 0; for (const n of J.ns) { cx += g.nodes[n].x / J.ns.length; cy += g.nodes[n].y / J.ns.length; }
    const P = paths(J.ns), seg = (x, y, a, b, c, d) => { const l = (c - a) ** 2 + (d - b) ** 2, t = l ? Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / l)) : 0; return Math.hypot(x - a - (c - a) * t, y - b - (d - b) * t); };
    s = null; let best = 12;
    for (let x = -12; x <= 12; x += 0.5) for (let y = -12; y <= 12; y += 0.5) {
      const r = Math.hypot(x, y); if (r >= best) continue;
      let ok = true; for (const p of P) { for (let i = 0; i + 3 < p.length && ok; i += 2) if (seg(cx + x, cy + y, p[i], p[i + 1], p[i + 2], p[i + 3]) < ROOM) ok = false; if (!ok) break; }
      if (ok) { best = r; s = [cx + x, cy + y]; }
    }
    spots.set(J.id, s); return s;
  }
  const hidden = (x, y, view) => !view || (view.r < Infinity && Math.hypot(x - view.x, y - view.y) > view.r);
  /** Once a second: who is needed where, and whom he lets go. view {x, y, r}: who looks, how far. */
  function step(t, hour, view) {
    if (t < next) return; next = t + 1;
    const on = rush(hour); if (!on && !posts.size) return;
    const Q = new Map();
    for (const a of agents) {
      if (a.v > 0.5 || a.idle < 3) continue;
      const n = a.dir > 0 ? a.e.b : a.e.a, J = own.get(n); if (!J) continue;
      const rem = a.e.len - a.s; if (rem > REACH || rem < line(n)) continue;
      const q = Q.get(J.id) || (Q.set(J.id, { n: [0, 0], free: [0, 0], long: 0 }), Q.get(J.id)), k = axis(J, n, a.e.id); q.n[k]++; if (a.idle > LONG) q.long++; if (a.why !== "exit") q.free[k]++;
    }
    for (const [id, J] of junctions) {
      const q = Q.get(id), p = posts.get(id);
      if (p) {
        if (!on && hidden(p.x, p.y, view)) { posts.delete(id); continue; }
        const age = t - p.from, F = q?.free || [0, 0], k = p.ax, o = 1 - k;
        if (p.sig === "go") { if (F[o] && age >= MIN && (age >= MAX || !F[k] || F[o] > F[k] * 1.5)) { p.sig = "arm"; p.from = t; } }
        else if (p.sig === "arm") { if (age >= ARM) { p.sig = "clear"; p.from = t; } }
        else if (age >= CLEAR) { p.sig = "go"; p.ax = o; p.from = t; p.h = J.h0?.[o] ?? p.h; }
        continue;
      }
      if (!on || !(q?.long >= QUEUE) || posts.size >= POSTS || !(q.n[0] && q.n[1])) continue; // (one street alone jammed: the way out is full, nobody to direct)
      if (shared(J)) continue; const s = spot(J); if (!s || !hidden(s[0], s[1], view)) continue;
      const hs = [0, 0]; for (const n of J.ns) for (const eid of g.nodes[n].e) { const e = g.edges[eid]; if (e.b === n || !e.oneway) hs[axis(J, n, eid)] = heading(e, n); } J.h0 = hs;
      const ax = q.n[1] > q.n[0] ? 1 : 0; posts.set(id, { id, x: s[0], y: s[1], h: hs[ax], ax, sig: "clear", from: t, since: t });
      posts.get(id).ax = 1 - ax; // (first everybody stands, then the longer queue goes)
    }
  }
  /** What the road eid into n is told by the one who directs there → "green" | "yellow" | "red", or null: nobody does. */
  function phase(n, eid) {
    if (!posts.size) return null; const J = own.get(n), p = J && posts.get(J.id); if (!p) return null;
    return p.sig === "clear" || axis(J, n, eid) !== p.ax ? "red" : p.sig === "arm" ? "yellow" : "green";
  }
  /** The posts for a view elsewhere (the worker's snapshot): each with say [[node, road, "green" | "yellow" | "red"], …] of the roads into his junction. */
  const list = () => Array.from(posts.values(), (p) => ({ id: p.id, x: p.x, y: p.y, h: p.h, sig: p.sig, say: junctions.get(p.id).ns.flatMap((n) => g.nodes[n].e.map((e) => [n, e, phase(n, e)])) }));
  return { step, phase, list, at: (n) => posts.size > 0 && !!own.get(n) && posts.has(own.get(n).id), posts, junctions, spot };
}
