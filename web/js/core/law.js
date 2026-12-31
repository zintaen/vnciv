// core/law: what the signs standing on a road allow there, bound to the road graph: the shared traffic (core/traffic.js), the
// player's dashboard, the parked vehicles and the breach count all read a sign's own words here, so what is shown, what is
// obeyed and what stands at the kerb never differ. What a code means is the sign table's (data/signs/qcvn41.json: rule);
// the numbers and the articles are data/law/traffic.json's. Pure (no DOM); tested by law.test.mjs.
//   lawRows(list, table) → plain rows [{x, y, h (travel heading of whom it faces, rad), rules}] a worker can be sent
//   bindLaw(g, rows)     → e.law = [against a→b, along a→b] per edge: {speed, stand: [[from, to, …]], turn, enter, stop, yield, main}
import { forbidden } from "./roads.js";
const KMH = 1 / 3.6;
/** What a kind of vehicle (street/mix.js VEH id) is to the signs; tall (m) and heavy (t, laden) for P.117 and P.115. */
const CAR = ["motor", "car", "smallcar"], MOTO = ["motor", "moto"];
export const WHO = {
  scooter: MOTO, underbone: MOTO, sport: MOTO, escooter: MOTO, delivery: MOTO, cargo: MOTO, bicycle: ["nonmotor", "bike"], xichlo: ["nonmotor", "cyclo"],
  sedan: CAR, hatch: CAR, suv: CAR, mpv: CAR, pickup: CAR, taxi: [...CAR, "taxi"], bus: ["motor", "car", "bus", "citybus"], coach: ["motor", "car", "bus"],
  boxtruck: ["motor", "car", "truck"], container: ["motor", "car", "truck", "semi"],
};
const SIZE = { bus: [3.2, 16], coach: [3.6, 16], boxtruck: [3, 8], container: [4.1, 38] };
const GROUP = { bike: "scooter", car: "sedan", big: "bus" }; // (a group stands for its usual kind where the kind is not known)
const whoOf = (kind) => WHO[kind] || WHO[GROUP[kind]] || CAR;
/** The hour of the day in Việt Nam (0–24) at Unix time t (s). */
export const vnHour = (t) => (((t / 3600 + 7) % 24) + 24) % 24;
/** "6:00-22:00", "6h - 9h và 16h - 20h" → [[6, 22]] …, or null (always). */
export function hoursOf(text) {
  const out = [...String(text || "").matchAll(/(\d{1,2})(?:\s*[:h]\s*(\d{2})?)\s*(?:-|–|đến)\s*(\d{1,2})(?:\s*[:h]\s*(\d{2})?)/gi)].map((m) => [+m[1] + (+m[2] || 0) / 60, +m[3] + (+m[4] || 0) / 60]).filter(([a, b]) => a <= 24 && b <= 24);
  return out.length ? out : null;
}
const inHours = (H, h) => !H || h === null || h === undefined || H.some(([a, b]) => (a <= b ? h >= a && h < b : h >= a || h < b));
const applies = (r, kind, hour) => {
  if (!inHours(r.hours, hour)) return false;
  if (r.only) return !whoOf(kind).some((w) => r.only.includes(w));
  if (r.who && !whoOf(kind).some((w) => r.who.includes(w))) return false;
  if (r.tall) return (SIZE[kind]?.[0] ?? 1.7) > r.tall;
  if (r.heavy) return (SIZE[kind]?.[1] ?? 2) > r.heavy;
  return true;
};

const num = (v) => { const m = /(\d+)(?:[.,](\d+))?/.exec(String(v ?? "")); return m ? +`${m[1]}.${m[2] || 0}` : 0; };
/** The standing signs ({x, y, yaw: the plate looks along (sin yaw, −cos yaw), codes: [[code, value]]}) → rows with the rules the
 *  traffic keeps. A speed whose number the photo did not give is the one drawn (the table's own: signs.js). table: the sign table (core/signs.js signDoc()). */
export function lawRows(list, table) {
  const out = [];
  for (const s of list) {
    if (!s.codes || !Number.isFinite(s.yaw)) continue;
    const rules = [], H = hoursOf(s.codes.filter(([c]) => /^S\.508/.test(c)).map(([, v]) => v).join(" "));
    for (const [code, value] of s.codes) {
      const q = table.signs[code], R = (q?.of ? table.signs[q.of[0]] : q)?.rule || [];
      for (const r of R) {
        const o = { code, act: r.act, what: [].concat(r.what ?? []), who: r.who, dir: r.dir, hours: H }, v = num(value);
        if (r.act === "ban" && o.what[0] === "faster") { const V = v || num(q.fields?.speed); if (r.per || !V) continue; o.val = V; if (r.hours) o.hours = [[22, 5]]; }
        else if (r.over) { if (!v || !(r.over === "height" || r.over === "weight")) continue; if (r.over === "height") o.tall = v; else o.heavy = v * (r.of === "axle" ? 2.2 : r.of === "payload" ? 1.7 : 1); } // ponytail: the laden weight stands for axle load and payload; per-kind figures if a player's truck needs them
        else if (!["ban", "must", "end", "yield", "stop", "priority"].includes(r.act)) continue;
        rules.push(o);
      }
    }
    if (rules.length) out.push({ x: s.x, y: s.y, h: Math.atan2(Math.cos(s.yaw), -Math.sin(s.yaw)), rules, ...(s.mapillary && { photo: true }), ...(s.facing && { guess: true }) }); // (photo: seen in photos; guess: whom it faces is worked out)
  }
  return out;
}

const endOf = (e, dir) => (dir > 0 ? e.b : e.a);
const headAt = (e, dir) => { const p = e.pts, m = p.length; return dir > 0 ? Math.atan2(p[3] - p[1], p[2] - p[0]) : Math.atan2(p[m - 3] - p[m - 1], p[m - 4] - p[m - 2]); };
const outH = (e, dir) => headAt(e, -dir) + Math.PI; // (the heading a vehicle arrives with at the end of e)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** The edge that goes on from the end of (e, dir) where no road meets it → [edge, dir] or null. */
function onward(g, e, dir) {
  const n = endOf(e, dir), E = g.nodes[n].e;
  if (E.length !== 2) return null;
  const f = g.edges[E[0] === e.id ? E[1] : E[0]];
  return f === e ? null : [f, f.a === n ? 1 : -1];
}
const lawOf = (e, dir) => ((e.law ||= [null, null])[dir > 0 ? 1 : 0] ||= { speed: [], stand: [], turn: [], enter: [], stop: false, yield: false, main: false });

/** The other ways the sign of row q may face where only a photo shows it: along every road that meets near it, both ways → headings of
 *  the drivers it speaks to, the likeliest first: what the mapped one-way streets say, then a like sign near by. */
function senses(g, q, rows) {
  const out = [], codes = q.rules.map((r) => r.code);
  for (const e of g.edges) for (let i = 0, p = e.pts; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((q.x - p[i]) * dx + (q.y - p[i + 1]) * dy) / L2));
    if (Math.hypot(p[i] + dx * t - q.x, p[i + 1] + dy * t - q.y) > 16) continue; // (as far as bindLaw looks)
    for (const dir of [1, -1]) {
      const h = Math.atan2(dy * dir, dx * dir); if (Math.cos(h - q.h) > 0.8 || out.some((o) => Math.cos(o.h - h) > 0.8)) continue;
      const against = e.oneway === -dir, no = codes.includes("P.102"), one = codes.includes("I.407a");
      if (e.oneway && against !== no) continue; // (no driver comes that way, but the one a no-entry sign turns back)
      out.push({ h, w: (no && against ? 2 : 0) + (one && e.oneway === dir ? 2 : 0) + (rows.some((o) => o !== q && Math.hypot(o.x - q.x, o.y - q.y) < 40 && Math.cos(o.h - h) > 0.8 && o.rules.some((r) => codes.includes(r.code))) ? 1 : 0) });
    }
  }
  return out.sort((a, b) => b.w - a.w).map((o) => o.h);
}
const TRIES = 6;
/** The rows that can stand together. A photo shows that a sign hangs there; where its face was not measured (row.guess) and it would leave a
 *  road open to a kind of vehicle with no way out, it is turned to the next of its senses; what fits none, or was measured and fits not, goes
 *  → {rows, turned: [[row, heading]], doubt: [[row, code, why]], bound}. Leaves the kept rows bound to g. */
export function soundRows(g, rows) {
  const doubt = [], all = rows.map((q) => ({ ...q, from: q, rules: q.rules.map((r) => ({ ...r })) })); rows = all;
  const tag = (L) => { for (const q of L) for (const r of q.rules) r.row = q; }; tag(rows);
  let bound = bindLaw(g, rows).bound;
  for (let round = 0; round < 12; round++) {
    const bad = new Map(), why = (r) => (r.row.guess ? "no_sense" : "against_map");
    if (!round) for (const e of g.edges) if (e.cls <= 3) for (const L of e.law || []) for (const [, , v, r] of L?.speed || []) if (v < 20 && r.row.photo) bad.set(r, "beside"); // (5 or 10 km/h on a through road: a gate's or a car park's sign beside it)
    for (const e of g.edges) for (const dir of e.oneway ? [e.oneway] : [1, -1]) {
      const n = endOf(e, dir), h = outH(e, dir), O = g.nodes[n].e.filter((id) => id !== e.id).map((id) => [g.edges[id], g.edges[id].a === n ? 1 : -1]).filter(([o, d]) => !o.oneway || o.oneway === d);
      if (!O.length || (!e.law && !O.some(([o]) => o.law))) continue;
      for (const kind of ["scooter", "sedan"]) for (const hour of [8, 13]) {
        if (!mayEnter(e, dir, kind, hour)) continue;
        const X = O.filter(([o]) => !((o.expressway || o.flags & 512 || o.flags & 64) && kind === "scooter") && !(o.flags & 128 && kind === "sedan") && !forbidden(g.restr, e.id, n, o.id, kind === "scooter" ? "bike" : "car"));
        if (!X.length || X.some(([o, d]) => mayEnter(o, d, kind, hour) && mayTurn(e, dir, headAt(o, d) - h, kind, hour))) continue;
        const [o, d] = X.sort((u, v) => Math.cos(headAt(v[0], v[1]) - h) - Math.cos(headAt(u[0], u[1]) - h))[0], w = turnName(headAt(o, d) - h);
        for (const r of at(o, d)?.enter || []) if (r.row?.photo && applies(r, kind, hour)) bad.set(r, why(r));
        for (const r of at(e, dir)?.turn || []) if (r.row?.photo && applies(r, kind, hour) && (r.no ? r.no.includes(w) : !r.must.includes(w))) bad.set(r, why(r));
      }
    }
    if (!bad.size) break;
    const moved = new Set();
    for (const [r, y] of bad) {
      const q = r.row; if (moved.has(q)) continue;
      if (y === "no_sense") { q.h0 ??= q.h; q.ways ??= senses(g, q, rows).slice(0, TRIES); if (q.ways.length) { q.h = q.ways.shift(); moved.add(q); continue; } q.h = q.h0; }
      if (q.rules.some((x) => x.code === r.code)) { doubt.push([q.from, r.code, y]); q.rules = q.rules.filter((x) => x.code !== r.code); if (y === "no_sense") moved.add(q); }
    }
    const on = (r) => !r.row || (!moved.has(r.row) && r.row.rules.some((x) => x.code === r.code));
    for (const e of g.edges) for (const L of e.law || []) if (L) { L.enter = L.enter.filter(on); L.turn = L.turn.filter(on); L.speed = L.speed.filter((x) => on(x[3])); L.stand = L.stand.filter((x) => on(x[3])); }
    if (moved.size) bindLaw(g, [...moved], true);
  }
  rows = all.filter((q) => q.rules.length);
  const turned = rows.filter((q) => q.h0 != null && q.h !== q.h0).map((q) => [q.from, q.h]);
  for (const q of rows) { delete q.from; delete q.ways; delete q.h0; for (const r of q.rules) delete r.row; } // (plain again: a worker is sent them)
  if (turned.length || doubt.length) bound = bindLaw(g, rows).bound; // (stop and priority of a turned one, too)
  return { rows, turned, doubt, bound };
}

/** The standing signs L as soundRows read them: turned to face whom they speak to, and without the codes that fit nowhere. */
export function settleSigns(L, { turned, doubt }) {
  for (const [q, h] of turned) for (const s of L) if (s.mapillary && s.x === q.x && s.y === q.y) s.yaw = Math.atan2(-Math.cos(h), Math.sin(h));
  for (const [q, code] of doubt) { const i = L.findIndex((s) => s.mapillary && s.x === q.x && s.y === q.y && s.codes?.some(([c]) => c === code)); if (i < 0) continue; const s = L[i]; if ((s.codes = s.codes.filter(([c]) => c !== code)).length) s.code = s.codes[0][0]; else L.splice(i, 1); }
}

/** Binds the rows to the graph (what was bound before goes, but with more) → {bound, off: [rows by no road]}. */
export function bindLaw(g, rows, more = false) {
  if (!more) for (const e of g.edges) e.law = null;
  const off = []; let bound = 0; const ends = [];
  for (const s of rows) {
    const c = Math.cos(s.h), q = Math.sin(s.h), n = g.near(s.x, s.y, 16, (e, dx, dy) => Math.abs(dx * c + dy * q) > 0.8 * Math.hypot(dx, dy));
    if (!n) { off.push(s); continue; }
    const p = n.e.pts, i = n.i, dir = (p[i + 2] - p[i]) * c + (p[i + 3] - p[i + 1]) * q > 0 ? 1 : -1, at = dir > 0 ? n.s : n.e.len - n.s, e = n.e;
    bound++;
    for (const r of s.rules) {
      // a rule "to the next junction" runs on where no road meets this one; from: where on the edge it begins
      const run = (put) => { let f = e, d = dir, a = at; for (let k = 0; k < 30; k++) { put(lawOf(f, d), Math.max(0, a), f.len, a); const o = onward(g, f, d); if (!o) return [f, d]; a -= f.len; [f, d] = o; } return [f, d]; };
      if (r.act === "end") { ends.push([e, dir, at, r.what]); continue; }
      if (r.act === "ban" && r.what[0] === "faster") { run((L, a, b, from) => L.speed.push([a, b, r.val, r, from])); continue; } // (from: where it stands, < 0 on an edge before)
      if (r.act === "ban" && r.what.some((w) => w === "stop" || w === "park")) { run((L, a, b) => L.stand.push([a, b, r.what.includes("stop") ? "stop" : "park", r])); continue; }
      if ((r.act === "ban" && r.what[0] === "enter") || (r.act === "must" && r.what[0] === "only")) {
        // at the mouth of a street it is about this street; in the last metres before a junction, about the one straight on
        let f = e, d = dir;
        if (e.len > 30 && e.len - at < 12 && g.nodes[endOf(e, dir)].e.length > 2) {
          const nn = endOf(e, dir), h = outH(e, dir), O = g.nodes[nn].e.filter((id) => id !== e.id).map((id) => [g.edges[id], g.edges[id].a === nn ? 1 : -1]).map(([o, od]) => [Math.cos(headAt(o, od) - h), o, od]).sort((u, v) => v[0] - u[0])[0];
          if (!O || O[0] < 0.7) continue;
          f = O[1]; d = O[2];
        }
        const o = r.act === "must" ? { ...r, only: r.who, who: null } : r;
        for (let k = 0; k < 30; k++) { const b = onward(g, f, -d); if (!b) break; [f, d] = [b[0], -b[1]]; } // (between two junctions it holds from the first: nobody drives in to turn round before the plate)
        for (let k = 0; k < 30; k++) { lawOf(f, d).enter.push(o); const nx = onward(g, f, d); if (!nx) break; [f, d] = nx; }
        continue;
      }
      if (r.act === "must" && r.what[0] === "one_way") { if (r.dir?.[0] === "straight" && !e.oneway) lawOf(e, -dir).enter.push({ code: r.code, hours: r.hours }); continue; }
      const last = run(() => {}), L = lawOf(last[0], last[1]); // (what is said of the next junction)
      if (r.act === "stop") L.stop = L.yield = true;
      else if (r.act === "yield" && r.what[0] === "main_road") L.yield = true;
      else if (r.act === "priority") L.main = true;
      else if (r.act === "ban" && r.what.every((w) => ["left", "right", "straight", "uturn"].includes(w))) L.turn.push({ ...r, no: r.what });
      else if (r.act === "must" && r.what[0] === "go" && r.dir) L.turn.push({ ...r, must: r.dir });
    }
  }
  for (const [e, dir, at, what] of ends) { // (an end sign cuts what reaches it)
    let f = e, d = dir, a = at;
    for (let k = 0; k < 30; k++) {
      const L = f.law?.[d > 0 ? 1 : 0];
      if (L) for (const list of [L.speed, L.stand]) for (const r of list) if (r[0] <= a && r[1] > a && what.includes(r[3].code)) r[1] = a;
      const o = onward(g, f, d); if (!o) break; [f, d] = o; a = 0;
    }
  }
  return { bound, off };
}

const at = (e, dir) => e.law?.[dir > 0 ? 1 : 0] || null;
const SAME_PLACE = 20;
/** The speed a sign standing before s (m along the travel) allows there (m/s), or 0: no sign. A later sign takes the place of
 *  the one before; of those within SAME_PLACE m of each other (one a lane, on a gantry) the lowest holds. */
export function signSpeed(e, dir, s, kind, hour = null) {
  const L = at(e, dir)?.speed; if (!L?.length) return 0;
  let v = 0, last = -Infinity; const on = (r) => s >= r[0] && s <= r[1] && applies(r[3], kind, hour);
  for (const r of L) if (on(r) && r[4] > last) last = r[4];
  for (const r of L) if (on(r) && r[4] >= last - SAME_PLACE && (!v || r[2] < v)) v = r[2];
  return v * KMH;
}
/** May this kind go onto edge e in direction dir at this hour (one way, motorways, mapped and signed bans)? */
export function mayEnter(e, dir, kind, hour = null) {
  if (e.oneway && e.oneway !== dir) return false;
  const W = whoOf(kind), f = e.flags || 0;
  if ((e.expressway || f & 512) && !W.includes("car")) return false; // (a motorway: no motorbike, no bicycle. Law 36/2024 art. 25)
  if ((f & 64 && W.includes("moto")) || (f & 128 && W.includes("car"))) return false;
  return !at(e, dir)?.enter.some((r) => applies(r, kind, hour));
}
/** Which way is a change of heading: "left" | "right" | "straight" | "uturn". */
export const turnName = (d) => { const a = wrap(d); return Math.abs(a) > 2.7 ? "uturn" : a > 0.6 ? "left" : a < -0.6 ? "right" : "straight"; };
/** Do the signs before the end of (e, dir) allow leaving with this change of heading (rad, + left)? */
export function mayTurn(e, dir, d, kind, hour = null) {
  const L = at(e, dir); if (!L?.turn.length) return true;
  const w = turnName(d);
  return !L.turn.some((r) => applies(r, kind, hour) && (r.no ? r.no.includes(w) : !r.must.includes(w)));
}
/** May this kind stand ("park" | "stop") beside edge e, on the right of travel dir, at s (m along that travel)? */
export function mayStand(e, dir, s, what, kind, hour = null) {
  return !at(e, dir)?.stand.some((r) => s >= r[0] && s <= r[1] && (r[2] === "stop" || what === "park") && applies(r[3], kind, hour));
}
/** Why a vehicle may not be parked at (x, y) (Law 36/2024/QH15 art. 18(4)–(6), the signs), or null: allowed.
 *  bay: in a painted bay off the carriageway (only the junction, the bridge and the railway then speak). */
export function parkBan(g, x, y, kind, { hour = null, bay = false } = {}) {
  const n = g.near(x, y, 16); if (!n) return null;
  const { e, i } = n, p = e.pts, dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], dir = dx * (y - p[i + 1]) - dy * (x - p[i]) > 0 ? -1 : 1, s = dir > 0 ? n.s : e.len - n.s; // (the side it stands on: right of its travel)
  if ((e.flags || 0) & 24) return "bridge";
  for (const [m, d] of [[e.a, n.s], [e.b, e.len - n.s]]) if (g.nodes[m].e.length > 2) { // (5 m from the edge of the crossing road)
    const w = Math.max(...g.nodes[m].e.filter((id) => id !== e.id).map((id) => (g.edges[id].lanes * (g.edges[id].oneway ? 0.5 : 1)) * 3.2));
    if (d < w + 5) return "junction";
  }
  if (bay) return null;
  if (e.oneway && e.oneway !== dir) return "left";
  return mayStand(e, dir, s, "park", kind, hour) ? null : "sign";
}
/** What the end of (e, dir) asks: {stop, yield, main}. */
const NONE = { stop: false, yield: false, main: false };
export const endLaw = (e, dir) => at(e, dir) || NONE;
/** The least distance (m) to the one ahead at speed v (m/s): Circular 38/2024 art. 11 from 60 km/h on; slower, the driver's own care. [up to km/h, m]: the one table. */
const GAPS = [[60, 35], [80, 55], [100, 70], [Infinity, 100]];
export const safeGap = (v) => { const k = v * 3.6; return k < 59.5 ? 0 : GAPS.find(([to]) => k <= to + 0.5)[1]; };
/** The least distance (m) at speed v to one ahead at vl that lets it come down in time, at 1.2 m/s², to the speed each lesser distance asks: 70 km/h behind somebody at 50 eases off before the 55 m are gone, not after. */
export const easyGap = (v, vl = v) => { let need = safeGap(v); for (let i = 0; i < GAPS.length - 1; i++) { const c = GAPS[i][0] / 3.6; if (v > c) need = Math.max(need, GAPS[i + 1][1] + Math.max(0, (v + c) / 2 - vl) * (v - c) / 1.2); } return need; };
/** The speed (m/s) up to which a distance of gap m is enough. */
export const gapSpeed = (gap) => (gap >= 100 ? Infinity : gap >= 70 ? 100 : gap >= 55 ? 80 : gap >= 35 ? 60 : 59) / 3.6;
