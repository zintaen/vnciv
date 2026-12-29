// What goes back (rewind.js says how). An event: everything one blow set moving, and all that it or its things touched or
// came near since, of any kind. It has one clock: when it has been quiet for a while, time runs back for all of it at once,
// each thing along the way it came, the last movement first. Those ways were free of one another on the way out, so they
// are on the way back, and nothing waits for a neighbour. Who has come into the way since holds the whole clock.
// A thing: {way: its track (rewind.js), size?, after: s of quiet it asks for, still(): it does not move now, at() → its [p, q],
// discs(p, q) → [[x, y, r], …] the ground it holds in that pose, carry(p, q, dt, left): shows it there (left: 1 → 0 to its
// own start), back(): it is home, free(): it has its weight again, ready?(): it may go now, aside?(): the event does not wait for it (someone
// rides with it), up?(m): it is shown so far over its way, of?: what it came off, flew?: with what of its kind, if that has no name, settle?(): it can stay where it is, if nobody lets it by}. returns.js adds: ev, heap.
// The hero's events (hero(): a blow of his) have one clock, from his last blow on: R.hero s later all of them go back as one, whatever
// still burns, rolls or lies near him, and nobody holds them: over(): what comes to somebody passes over their head, and what
// belongs where somebody stands floats there and sinks as they step aside.
import { depth } from "../../../core/rules/solid.js";
import { playback } from "./rewind.js";

const SIZES = ["small", "vehicle", "building"], big = (b) => Math.max(0, SIZES.indexOf(b.size)); // (a heap goes at the pace of its biggest)
const NEAR = 2, ASK = 0.5; // m: so close to where one of an event's things lies or belongs, a thing that moves is part of it; s between two askings of who stands in the way
/** Would a disc that goes from (fx, fy) to (x, y) come nearer to a vehicle {x, y, h} of L × W m than 0.3 m, or deeper into it? v m/s: as far before and behind it as it gets in the time looked ahead. (Its box,
 *  not its middle: a motorbike knocked from behind its tail to beside its door is nearer to the middle there than at home, and went home through the corner, 0.64 m deep.) */
export function meetsCar(st, [L, W], v, x, y, r, fx, fy) {
  const at = (X, Y) => depth({ x: st.x, y: st.y, h: st.h, L: L + v * 0.7, W }, { x: X, y: Y, r: r + 0.3 }), d = at(x, y); return d > 0 && d > at(fx, fy) + 1e-3;
}
/** @param R data/game/physics.json rewind. someone(x, y, r, fx, fy, list): "person" | "vehicle" (it will not stop) | null: whom a disc
 *  that goes from (fx, fy) to (x, y) would come closer to than r, those of list apart. unseen(p): nobody looks there. over(discs, y, from?): m
 *  a thing on this ground (its height y in the scene, null: it stands on the road) must be raised to pass over whoever is there; it grows with nearness alone, so that things apart stay apart. */
export function createReturns(R, someone, unseen = () => false, over = () => 0) {
  const heaps = new Set(), events = new Set(), p = [0, 0, 0], q = [0, 0, 0, 1]; let now = 0, seek = 0, blow = -Infinity; const his = () => now - blow < R.hero;
  const ground = (b, P) => (b.v ? [P[0], P[2]] : [P[0], -P[2]]), home = (b) => { b.way.at(b.way.from, p, q); return ground(b, p); }, lies = (b) => ground(b, b.at()[0]);
  /** Who is where the heap's things will be within the next moments. */
  function inWay(H) {
    const T = [0.07, 0.15, 0.23, 0.32].map(H.play.ahead); let r = null; // (near enough together that nobody stands between two of them, at five times the speed too; it stops within 0.15 s)
    for (const b of H.list) {
      b.way.at(H.at, p, q); const at = b.discs(p, q);
      for (const t of T) { b.way.at(t, p, q); for (const [i, [x, y, d]] of b.discs(p, q).entries()) { const [fx, fy] = at[i] || at[0]; if (Math.hypot(x - fx, y - fy) < 0.004) continue; const w = someone(x, y, d, fx, fy, H.list); if (w === "vehicle") return w; if (w && !r) { r = w; api.asked.set(b, { x, y, r: d, fx, fy, till: now + 1.5 }); } } }
    }
    return r;
  }
  /** Does somebody stand where one of these belongs? (They are asked to step aside: asked.) */
  function taken(list) {
    let r = false; for (const b of list) { b.way.at(b.way.from, p, q); const [fx, fy] = lies(b); for (const [x, y, d] of b.discs(p, q)) if (someone(x, y, d, 1e9, 1e9, list)) { r = true; api.asked.set(b, { x, y, r: d, fx, fy, till: now + 1.5 }); } } return r;
  }
  /** Is there an event whose things lie in the way these go back? It came later: both are one. */
  function crossed(ev, H) {
    const F = []; for (const e of events) if (e !== ev) for (const b of e.list) if (!b.aside?.()) for (const d of b.discs(...b.at())) F.push([e, ...d]); if (!F.length) return null;
    const n = Math.ceil(H.play.length / 0.1); for (const b of H.list) for (let i = 0, wx = NaN, wy = NaN; i <= n; i++) { b.way.at(H.play.ahead(i * 0.1), p, q); if (Math.hypot(p[0] - wx, p[2] - wy) < 0.02) continue; wx = p[0]; wy = p[2]; for (const [x, y, r] of b.discs(p, q)) for (const [e, X, Y, d] of F) if (Math.hypot(X - x, Y - y) < r + d) return e; }
    return null;
  }
  const leave = (b) => { const ev = b.ev; b.ev = null; if (ev) { ev.list.delete(b); if (!ev.list.size) events.delete(ev); } if (b.heap) { b.heap.list = b.heap.list.filter((c) => c !== b); b.heap = null; } api.asked.delete(b); };
  const merge = (a, b) => { if (a === b) return a; for (const e of [a, b]) if (e.heap) api.stop(e.heap); for (const c of b.list) { c.ev = a; a.list.add(c); } events.delete(b); a.quiet = Math.min(a.quiet, b.quiet); a.late = Math.min(a.late, b.late); a.hero ||= b.hero; return a; };
  /** What moves near an event's things is part of it; what came off one thing is with it wherever it lies, what came off nothing that has a name with what flew off at the same moment. */
  function gather() {
    const L = [...events].flatMap((e) => [...e.list]).map((b) => ({ b, on: b.fresh || !b.still(), aside: !!b.aside?.(), at: lies(b), home: home(b), r: big(b) ? 1.5 : 0 })), near = (u, v, d) => Math.abs(u[0] - v[0]) < d && Math.abs(u[1] - v[1]) < d && Math.hypot(u[0] - v[0], u[1] - v[1]) < d;
    for (const u of L) { if (!u.on) continue; u.b.fresh = false; if (u.aside && u.b.ev.list.size > 1) { const ev = u.b.ev; ev.list.delete(u.b); api.join(u.b); u.b.fresh = false; }
      for (const v of L) { if (v === u || v.b.ev === u.b.ev || v.aside !== u.aside) continue; const d = NEAR + u.r + v.r;
        if (u.b.of != null && u.b.of === v.b.of || u.b.flew && u.b.flew === v.b.flew && Math.abs(u.b.way.from - v.b.way.from) < 0.5 || !u.aside && (near(u.at, v.at, d) || near(u.home, v.at, d) || near(u.at, v.home, d))) merge(v.b.ev, u.b.ev); } }
  }
  function begin(ev) {
    if (ev.hero) for (const b of [...ev.list]) if (b.aside?.()) { ev.list.delete(b); api.join(b).hero = false; b.fresh = false; } // (what fell off the vehicle somebody rides waits for it, alone)
    const list = [...ev.list]; if (!ev.hero && !list.every((b) => !b.ready || b.ready())) return 0; // (somebody still has to do with it)
    api.prepare?.(list, now); const L = list.filter((b) => b.ev === ev); if (!L.length) return true;
    for (const b of L) if (!b.still()) b.way.add(now, ...b.at(), true);
    if (L.every((b) => [lies(b), home(b)].every(([x, y]) => unseen([x, 0.5, -y]))) && !(ev.hero && taken(L))) { if (taken(L)) return false; for (const b of L) { leave(b); b.back(); } return true; }
    const H = { list: L, size: SIZES[Math.max(...L.map(big))], play: playback(L.map((b) => b.way), R, SIZES[Math.max(...L.map(big))]), at: now, from: now }; if (!(H.play.clock.length > 0)) { for (const b of L) { leave(b); b.back(); } return true; }
    const e = crossed(ev, H); if (e) { merge(ev, e); return null; } if (!ev.hero && (taken(L) || inWay(H))) return false; H.hero = !!ev.hero;
    ev.heap = H; H.ev = ev; for (const b of L) b.heap = H; heaps.add(H); return true;
  }
  /** Shows b at time s of its way, over whoever is there. → m it is raised (0: it may be home). */
  function show(H, b, s, dt) {
    const [fx, fy] = home(b), to = Math.min(b.way.to, H.from); b.way.at(s, p, q); const D = b.discs(p, q), y = b.v ? null : p[1]; let u = H.hero && !b.o?.mine ? over(D, y) : 0;
    if (u && s <= b.way.from) { const k = over(D, y, 0.1) ? u : 0, d = 4 * dt; u = Math.max((b.up || 0) - d, Math.min((b.up || 0) + d, k)); } // (over its own place it stays up only while somebody is under it, or who waits for it and it would wait for each other)
    if (u) { const [x, y, r] = D[0]; api.asked.set(b, { x, y, r, fx: fx === x && fy === y ? x + 1 : fx, fy, till: now + 1.5 }); } b.up = u; if (!b.v) p[1] += u; else b.o.up = u;
    b.carry(p, q, dt, Math.min(1, (s - b.way.from) / Math.max(1e-3, to - b.way.from))); return u;
  }
  const settle = (b) => { if (!b.settle) return false; leave(b); b.settle(); return true; };
  const api = {
    heaps, events, back: 0, prepare: null, someone, /** thing → {x, y, r, fx, fy, till}: where somebody stands in its way; who can is to step aside. */ asked: new Map(),
    /** The hero strikes, now. */
    hero() { blow = now; for (const e of events) if (!e.heap) for (const b of e.list) if (b.fresh) e.hero = true; }, his,
    /** What lies about and what it waits for: {back: things gone home since the start, going: on their way, over: of these, those that float over somebody, waiting: [[thing, "fire" | "ridden" | "lies" | "moves"], …]}. */
    count() { const W = [], o = { back: api.back, going: 0, over: 0, waiting: W }; for (const e of events) for (const b of e.list) if (e.heap) { o.going++; if (b.up) o.over++; } else W.push([b, b.aside?.() ? "ridden" : b.ready && !b.ready() ? "fire" : b.still() ? "lies" : "moves"]); return o; },
    /** This has been set moving: an event of its own, until it is seen what it belongs to. */
    join(b) { const ev = { list: new Set([b]), quiet: 0, late: 0, held: 0, heap: null, hero: his() }; b.ev = ev; b.fresh = true; b.heap = null; events.add(ev); return ev; },
    /** Moved or struck anew. */
    touch(b) { if (b.heap) api.stop(b.heap); if (b.ev) { b.ev.quiet = b.ev.late = 0; b.ev.hero ||= his(); } b.fresh = true; }, leave,
    /** Disturbed on its way back: what its things did after the moment shown is forgotten, they have their weight again. */
    stop(H) { if (heaps.delete(H)) { H.ev.heap = null; H.ev.quiet = H.ev.late = 0; for (const b of H.list) { b.heap = null; if (b.up) { b.up = 0; if (b.v) b.o.up = 0; } b.way.cut(H.at); b.free(); } } },
    step(dt, t = now + dt) {
      now = t; if ((seek -= dt) < 0) { seek = 0.2; gather(); for (const [b, a] of api.asked) if (a.till < now) api.asked.delete(b); }
      let all = null; if (!his()) for (const ev of [...events]) if (ev.hero && !ev.heap && events.has(ev)) all = all ? merge(all, ev) : ev; if (all) begin(all);
      for (const ev of [...events]) {
        if (ev.heap || ev.hero || !events.has(ev)) continue; let after = 0, on = false; for (const b of ev.list) { after = Math.max(after, b.after ?? R.after); on ||= !b.still(); }
        ev.quiet = on ? 0 : ev.quiet + dt; ev.late += dt; if (ev.quiet <= after && ev.late <= R.latest) continue; // (one piece that never quite comes to rest keeps nobody waiting for ever)
        const went = begin(ev); if (went !== false && went !== 0) continue; ev.quiet = after - ASK; ev.late = Math.min(ev.late, R.latest - ASK); if (went === false && (ev.held += ASK) > R.wait) for (const b of [...ev.list]) if (settle(b)) ev.held = 0;
      }
      for (const H of [...heaps]) {
        const w = H.hero ? null : inWay(H); if (w === "vehicle") { api.stop(H); continue; }
        H.wait = w ? (H.wait || 0) + dt : 0; if (H.wait > R.wait) for (const b of [...H.list]) settle(b); // (who stands there waits for it in turn: it stays where it has got to)
        const s = H.play.step(dt, !!w); if (s != null) H.at = s;
        for (const b of [...H.list]) { if (s == null || s <= b.way.from) { if (H.hero && show(H, b, b.way.from, dt) > 0.01) continue; if (b.v) b.o.up = 0; b.up = 0; leave(b); b.back(); api.back++; } else show(H, b, s, dt); }
        if (s == null && !H.hero || !H.list.length) { heaps.delete(H); H.done = true; H.ev.heap = null; }
      }
    },
  };
  return api;
}
