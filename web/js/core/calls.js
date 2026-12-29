// A service's vehicle called to a place (the 115 ambulance): one of the traffic's own vehicles that has somewhere to go. No DOM; used by core/traffic.js.
// - It drives by the rules of the traffic like any other: its lanes, curves, junctions, gaps. On its urgent task it has the leave of art. 27(4), and the others make way (priority.js).
//   Calls give it nothing but the way on at each junction, and the place at the kerb where it stops.
// - The way: one search backwards from the place over every lawful turn its body can make → the metres still to go from every street. It holds wherever the vehicle gets to, so when it has to take
//   another way (the wrong lane, a street that is full) it needs no new one.
// - Where it comes from: a free one of its service near enough on the road; else out of the hospital's yard; else out of a yard nobody sees.
// - One that has no way there any more, or comes no nearer for STALL s (a turn missed and a long way round, a jam), goes off the call when another is nearer by GAIN m; that one is sent (again).
// - Where no lane leads to the place it stops as near as the streets it may drive in come; the crew walks the rest.
// ponytail: while it stands at the kerb of a street with one lane, those behind it wait (about 30 s); let them go round it (pass.js) if that shows.
export const NEAR = 900, YARD = 1500, HIDDEN = 220, SHORT = 7; // m: a free one no farther by road; from the hospital; from the player to where one comes out; its middle before the place, so that nobody lying there is touched
const FAR_SIDE = 40, TURN = 8, OPEN = 60, WALK = 100, STALL = 40, NOWAY = 5, GAIN = 100, PAST = 25; // (STALL, NOWAY: s) (PAST: as far past the place it stops to be at the kerb) m that the far side of the street, and each junction, count for; the least distance from the player one may come out at when all is in sight; how much farther the crew may walk so that the vehicle comes from the town and not from a cut-off stub

/** T: the traffic's own {agents, fits(a, len) → has it room to be so long?, room(e, dir) → [from, to]: where one may stand on it, outs(kind) → Map way → the ways on from it (its back: way → those that lead into it), free(kind, e, dir, s) → may one be put there?, kerb(a) → does it stand at the kerb?, put(kind, e, dir, s) → it, at(e, dir, s) → [x, y], view()}. A way is 2 × edge + (dir > 0). */
export function createCalls(g, T) {
  const list = [], keyOf = (e, dir) => e.id * 2 + +(dir > 0);
  /** The street nearest to (x, y) that the town's streets lead to: a yard or a stub that only a handful of ways reach has nobody to come from (2 of 17 places in Hà Nội's old town), so another is taken, no more than `far` m farther to walk. */
  function aim(kind, x, y, far = Infinity) {
    const not = new Set(); let best = null, n = 0, d0 = 0;
    for (let k = 0; k < 60; k++) { const G = aimAt(kind, x, y, not); if (!G || (best && G.d > d0 + far)) break; if (!best) d0 = G.d; let m = 0; for (const v of G.to) if (v < Infinity) m++; if (m > n) { best = G; n = m; } if (m > T.outs(kind).size / 4) break; G.to.forEach((v, q) => { if (v < Infinity) not.add(q); }); } // (what leads into a stub is reached from no more ways than the stub is)
    return best;
  }
  /** Where one stops for (x, y): {ways: [{e, dir, s}], to: Float64Array (m still to go from the start of each way)}, or null. */
  function aimAt(kind, x, y, not) {
    const O = T.outs(kind), half = SHORT + 1;
    const ok = (e, dir) => O.has(keyOf(e, dir)) && !not.has(keyOf(e, dir)) && T.room(e, dir), N = [30, 120, 500].reduce((q, r) => q || g.near(x, y, r, (e) => !e.expressway && (ok(e, 1) || ok(e, -1))), /** @type {any} */ (null)); if (!N) return null;
    const to = new Float64Array(g.edges.length * 2).fill(Infinity), ways = [], heap = [];
    const push = (m, k) => { let i = heap.push([m, k]) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= m) break; heap[i] = heap[p]; i = p; } heap[i] = [m, k]; };
    const pop = () => { const top = heap[0], q = heap.pop(), n = heap.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= q[0]) break; heap[i] = heap[c]; i = c; } heap[i] = q; } return top; };
    for (const dir of [1, -1]) if (ok(N.e, dir)) {
      const [lo, hi] = T.room(N.e, dir), s = Math.max(lo, Math.min(hi, (dir > 0 ? N.s : N.e.len - N.s) - half)), k = keyOf(N.e, dir); // (its right side is the kerb it stops at)
      ways.push({ e: N.e, dir, s }); to[k] = s + (N.side === dir ? 0 : FAR_SIDE); push(to[k], k);
    }
    const back = O.back;
    while (heap.length) { const [m, k] = pop(); if (m > to[k]) continue; for (const p of back.get(k) || []) { const w = m + g.edges[p >> 1].len + TURN; if (w < to[p]) { to[p] = w; push(w, p); } } }
    return { ways, to, d: N.d };
  }
  const stopOf = (a) => { const G = a.call?.goal; return G ? G.ways.find((w) => w.e === a.e && w.dir === a.dir && a.s < w.s + 1) || null : null; };
  /** The next way toward its place from the end of (e, dir): {e, dir}, or null (it has none, or none leads there). */
  function on(a, e, dir) {
    const G = a.call?.goal; if (!G) return null; let best = null, m = Infinity;
    for (const k of T.outs(a.kind).get(keyOf(e, dir)) || []) if (G.to[k] < m) { m = G.to[k]; best = k; }
    return best === null ? null : { e: g.edges[best >> 1], dir: best & 1 ? 1 : -1 };
  }
  const left = (a, G) => { const w = G.ways.find((q) => q.e === a.e && q.dir === a.dir && a.s < q.s + 1); if (w) return w.s - a.s; let m = Infinity; for (const k of T.outs(a.kind).get(keyOf(a.e, a.dir)) || []) m = Math.min(m, G.to[k]); return m + a.e.len - a.s; };
  function send(a, c) { a.call = c; c.best = Infinity; c.still = 0; if (c.len) a.len = c.len; c.a = a; a.svc = c.svc; a.urgent = c.rank; a.ends = undefined; a.bad = null; if (!a.rs.length) a.next = a.plan = null; c.at = "way"; }
  /** less: only one with fewer m to go than that. */
  function place(c, less = Infinity) {
    const V = T.view() || { x: 1e9, y: 1e9 }, seen = (x, y) => Math.hypot(x - V.x, y - V.y); let best = null, m = Math.min(NEAR, less);
    for (const a of T.agents) if (a.svc === c.svc && a.id !== c.not && !a.urgent && !a.call && !a.lead && !a.led && a.state === "live" && T.fits(a, c.len || a.len)) { const q = left(a, c.goal); if (q < m) { m = q; best = a; } }
    if (best) return send(best, c);
    const H = c.from && g.near(c.from.x, c.from.y, 80, (e) => [1, -1].some((d) => T.room(e, d) && c.goal.to[keyOf(e, d)] < Math.min(YARD, less)));
    if (H) for (const d of H.side > 0 ? [1, -1] : [-1, 1]) { const r = T.room(H.e, d); if (!r || !(c.goal.to[keyOf(H.e, d)] < Math.min(YARD, less))) continue; const s = Math.max(r[0], Math.min(r[1], d > 0 ? H.s : H.e.len - H.s)); if (seen(H.x, H.y) > OPEN && T.free(c.kind, H.e, d, s)) return send(T.put(c.kind, H.e, d, s), c); }
    const all = []; for (const e of g.edges) for (const d of [1, -1]) { const k = keyOf(e, d), r = c.goal.to[k] < Infinity && T.room(e, d); if (!r) continue; const s = (r[0] + r[1]) / 2, [x, y] = T.at(e, d, s), m = left({ kind: c.kind, e, dir: d, s }, c.goal); if (m < less) all.push([m, seen(x, y), e, d, s]); } // (not just past the place on a way that never leads round to it)
    all.sort((p, q) => p[0] - q[0]);
    for (const far of [HIDDEN, 120, OPEN]) for (const [, d, e, dir, s] of all) if (d > far && T.free(c.kind, e, dir, s)) return send(T.put(c.kind, e, dir, s), c);
  }
  /** Another one instead of c's, if it has none of the way left or that one is nearer (one that waits out a red light 100 m off is there before any other). */
  function again(c) {
    const a = c.a, m = left(a, c.goal), off = a.state === "out" || m === Infinity; c.not = a.id; c.still = 0;
    if (off) { c.a = null; c.tries = 0; c.goal = aim(c.kind, c.x, c.y, WALK); c.at = c.goal ? "wait" : "none"; if (c.goal) list.push(c); } else if (m > GAIN) place(c, m - GAIN);
    if (c.a !== a) { a.call = undefined; a.ends = true; if (!a.rs.length) a.next = a.plan = null; }
  }
  /** Does it come nearer? (dt: s since asked last) */
  function nears(a, c, dt) { const m = left(a, c.goal); if (m < c.best - 5) { c.best = m; c.still = 0; } else c.still += dt; return a.state !== "out" && c.still < (m < Infinity ? STALL : NOWAY); }
  return {
    on, stopOf, /** m still to go from the start of the way q {e, dir}. */ from: (a, q) => a.call?.goal?.to[keyOf(q.e, q.dir)] ?? Infinity, left: (a) => (a.call?.goal ? left(a, a.call.goal) : Infinity),
    /** c {svc, rank, kind, x, y, from {x, y} | null}: → c.at: "wait" (nobody free yet) | "way" | "there" | "home" | "none" (no street leads there) | "lost"; c.a: the vehicle. */
    start(c) { c.goal = aim(c.kind, c.x, c.y, WALK); c.tries = 0; c.at = c.goal ? "wait" : "none"; if (c.goal) list.push(c); },
    /** Whom it was called for has gone on to (x, y). */
    move(c, x, y) { const G = aim(c.kind, x, y); if (!G) return; c.x = x; c.y = y; c.goal = G; c.best = Infinity; c.still = 0; const a = c.a; if (a?.call !== c || c.at === "home" || c.at === "lost") return; c.at = "way"; a.urgent = c.rank; a.ends = undefined; if (!a.rs.length) a.next = a.plan = null; },
    /** Its work there is done: no longer urgent, it drives to (x, y) if one is given, and then where it likes. */
    home(c, to = null) { const a = c.a; c.x = to?.x; c.y = to?.y; if (a?.call === c) { a.ends = true; if (!a.rs.length) a.next = a.plan = null; } c.goal = to && a ? aim(a.kind, to.x, to.y) : null; c.at = "home"; if (!c.goal && a) a.call = undefined; },
    /** It came over from the traffic next door. */
    take(a, c, x, y) { a.call = c; c.a = a; c.x = x; c.y = y; c.goal = aim(a.kind, x, y); if (!c.goal) { a.call = undefined; if (c.at !== "home") c.at = "lost"; a.ends = true; } },
    step(dt) {
      for (let i = list.length; i--;) {
        const c = list[i]; if (c.at === "wait") { place(c); if (c.at === "wait") { if (++c.tries === 10) c.goal = aim(c.kind, c.x, c.y); else if (c.tries > 60) c.at = "none"; } } if (c.at !== "wait") list.splice(i, 1);
      }
      for (const a of T.agents) if (a.call) {
        const c = a.call, w = stopOf(a); if (c.at === "way" && c.goal && !(a.v < 0.1 && w && w.s - a.s < 2.5) && !nears(a, c, dt)) { again(c); if (c.a !== a) continue; } if (!w && !(c.at === "way" && a.idle > 12)) continue;
        const kerb = T.kerb(a); if (w && c.at === "way" && !kerb && w.s - a.s < 12) { w.s0 ??= w.s; w.s = Math.max(w.s, Math.min(a.s + 12, w.s0 + PAST, T.room(a.e, a.dir)[1])); } // (not at the kerb yet: a little farther on, rather than stopping in the middle of the carriageway)
        if (c.at === "home") { if (w && w.s - a.s < 15) a.call = undefined; } // (back: from here it goes where it likes)
        else if (a.v < 0.1 && (w ? (kerb && w.s - a.s < 2.5) || a.idle > 6 : !a.rs.length && Math.hypot(a.x - c.x, a.y - c.y) < 60)) { c.at = "there"; a.urgent = undefined; } // (or held up close by: they walk from there. Standing, it asks nobody to make way; its lamps stay on: ext/game/live.js)
      }
    },
  };
}
