// What changes on a measured street: which vehicles stand in its parking zones and which shops are open, by the day, the
// hour and the rain (core/life.js dayOf, trap). Pure and seeded: the same place at the same time is the same scene. Where
// the street's file says nothing (doc.life n, states) the hours and densities below are INVENTED, a typical city street.
import { trap } from "../../../core/life.js";
import { rng } from "../logic.js";
import { lin, sgn } from "./frame.js";

const PITCH = { bikes: 0.65, cars: 5.4 }, DWELL = { bikes: 2.6, cars: 3.4 }; // m from one to the next; hours one stays
const CLEAR = 1; // m from a car's middle to the kerb
const KIND = { motorbikes: "bikes", motorbike: "bikes", cars: "cars", car: "cars" };
const late = (h) => (h < 5 ? h + 24 : h), num = (s) => { let v = 2166136261; for (const c of String(s)) v = Math.imul(v ^ c.charCodeAt(0), 16777619); return v >>> 0; };
const within = (h, [a, b]) => (h >= a && h < b) || (h + 24 >= a && h + 24 < b), today = (r, off) => !r.d || r.d === "all" || (r.d === "we") === off;

/** The parking zones of a street: [{id, kind: bikes | cars, line: [[a, o], …], cap, n, ways}] (doc.life, or its rows of vehicles). */
export function zones(doc) {
  const out = (doc.life || []).filter((z) => z.kind === "parked").map((z) => ({ ...z, kind: KIND[[...(z.mix || [])].sort((p, q) => q.share - p.share)[0]?.t] || "bikes", line: z.line || [[z.a0, (z.o0 + z.o1) / 2], [z.a1, (z.o0 + z.o1) / 2]] }));
  if (out.length) return out;
  for (const t of doc.furniture || []) if (KIND[t.t]) out.push({ id: `${t.t}${t.a}`, kind: KIND[t.t], line: [[t.a, t.o], [t.a1 ?? t.a, t.o1 ?? t.o]] });
  for (const y of doc.yards || []) for (const v of y.vehicles || []) out.push({ id: `${y.id}${v.line[0]}`, kind: KIND[v.t], line: v.line, cap: v.n });
  return out;
}
/** Must (a, o) stay free: a crossing, a ramp, the mouth of a side street, the ground before a door? */
export function kept(st, a, o, m = 0.35) {
  const { doc } = st, side = o > st.mid(a) ? "left" : "right", on = (r) => a > r.a0 - m && a < r.a1 + m, foot = (o - lin(st.kerb[side], a)) * sgn(side) > -0.2;
  if ((doc.zebra || []).some((z) => on(z) && o > Math.min(z.o0, z.o1) - 1 && o < Math.max(z.o0, z.o1) + 1)) return true;
  if ((doc.ramps || []).some((r) => r.side === side && on(r) && Math.abs(o - lin(st.kerb[side], a)) < 1.6)) return true;
  if (!foot) return st.mouth[side].some(on);
  return Math.abs(o - lin(st.edge[side], a)) < 2 && (doc.fronts || []).some((q) => q.side === side && (q.shops || []).some((p) => (p.t === "door" || p.t === "gate" || p.t === "passage") && p.a0 != null && on(p)));
}
/** How full a zone is at hour h (0–1). */
export function fullness(z, h, { off = false, rain = 0 } = {}) {
  const seen = (z.n || []).filter((r) => !r.weak && today(r, off) && within(h, r.h)), row = seen.find((r) => !!r.rain === rain > 0.2) || seen[0]; // (weak: too few photos to go by)
  if (row && z.cap) return Math.min(1, z.kind === "bikes" ? Math.sqrt(row.mean / z.cap) : row.mean / z.cap); // (bikes hide one another: a picture down a row that stands full counts a quarter to a half of them; the root brings both ends right)
  const t = late(h);
  return z.kind === "cars" ? Math.min(1, (z.peak ?? z.cap ?? 1) / (z.cap || 1)) * Math.max(0.15, 0.85 * trap(t, 6.5, 8.5, 17, 19) * (off ? 0.7 : 1), 0.65 * trap(t, 17, 19, 22, 24.5)) : Math.max(0.1, 0.85 * trap(t, 6.5, 8.5, 17, 19) * (off ? 0.65 : 1), 0.95 * trap(t, 16.5, 19, 23, 26)) * (1 - 0.3 * rain);
}
/** The vehicles at hour h of a day (days since 1970): [{kind, a, o, turn (radians), pick, paint (0–1: which model, which colour)}].
 *  Every place in a row is taken for some hours, then by another one, or by none. */
export function parkedAt(st, day, h, ctx = {}) {
  const out = [];
  for (const z of zones(st.doc)) {
    const id = num(z.id), full = fullness(z, h, ctx), P = z.line, len = [0]; for (let i = 1; i < P.length; i++) len.push(len[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const L = len[len.length - 1], n = Math.max(1, Math.min(z.cap || 1e9, Math.floor(L / PITCH[z.kind])));
    for (let k = 0; k < n; k++) {
      const shift = rng(id + k * 7919)(), stay = Math.floor((day * 24 + h) / DWELL[z.kind] + shift), r = rng(id + k * 7919 + stay * 104729 + 1); if (r() > full) continue;
      const t = Math.max(0, Math.min(L, ((k + 0.5) * L) / n + (r() - 0.5) * (z.kind === "cars" ? 0.6 : 0.05))); let i = 1; while (i + 1 < P.length && len[i] < t) i++;
      const q = (t - len[i - 1]) / (len[i] - len[i - 1] || 1), way = Math.atan((P[i][1] - P[i - 1][1]) / (P[i][0] - P[i - 1][0] || 1e-9)), off = (r() - 0.5) * (z.kind === "cars" ? 0.16 : 0.24), a = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * q - Math.sin(way) * off; let o = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * q + Math.cos(way) * off; // (way: the row's own direction: they turn with it)
      const side = o > st.mid(a) ? "left" : "right", s = sgn(side), kb = lin(st.kerb[side], a), in_ = (kb - o) * s; if (z.kind === "cars" && in_ > 0 && in_ < 2 * CLEAR) o = kb - s * CLEAR; // (on the road: its tyres beside the kerb, not on it)
      if ((z.ways || []).some(([b, c]) => a > b && a < c) || kept(st, a, o, z.kind === "cars" ? 2.2 : 0.35)) continue;
      out.push({ zone: z.id, kind: z.kind, a, o, turn: (r() - 0.5) * (z.kind === "cars" ? 0.07 : 0.06) + way + (z.deg ? (z.deg * Math.PI) / 180 : 0) + (z.kind === "bikes" && r() < 0.07 ? Math.PI : 0), pick: r(), paint: r() });
    }
  }
  return out.filter((v) => lawful(st, v));
}
/** May this one stand here (Law 36/2024/QH15 art. 18, data/law/traffic.json park_*)? Where a photo shows an offence the law wins.
 *  Off the road: behind the painted footpath line, in a painted bay, or on private ground. On the road: 5 m clear of the crossings,
 *  not where P.130 or P.131 speaks (from the sign to the next junction, on its side; one drives on the right, the left side's way runs back). */
export function lawful(st, { a, o, kind }) {
  const { doc } = st, side = o > st.mid(a) ? "left" : "right", s = sgn(side), kb = lin(st.kerb[side], a);
  if ((o - kb) * s > -0.2) {
    if ((o - lin(st.edge[side], a)) * s > 0 || (doc.bays || []).some((b) => a > b.a0 - 0.3 && a < b.a1 + 0.3 && o > Math.min(b.o0, b.o1) - 0.5 && o < Math.max(b.o0, b.o1) + 0.5)) return true;
    const L = doc.footpath_line?.[side]; return !!L?.length && a > L[0][0] - 25 && a < L[L.length - 1][0] + 25 && kind === "bikes";
  }
  const K = doc.kerbs, X = doc.side_streets || [];
  if (a < K[0].a0 + 5 || a > K[K.length - 1].a1 - 5 || X.some((q) => a > q.a0 - 5 && a < q.a1 + 5)) return false;
  return !(doc.signs || []).some((q) => /^P\.13[01]/.test(q.code) && q.a > K[0].a0 && (q.o > st.mid(q.a) ? "left" : "right") === side && (side === "left" ? a < q.a && !X.some((x) => x.a1 < q.a && x.a1 > a) : a > q.a && !X.some((x) => x.a0 > q.a && x.a0 < a)));
}

const HOURS = [[/bar|pub/, [16, 26]], [/bank/, [7.5, 17], true], [/pharmacy|convenience/, [7, 23]], [/clinic|dentist/, [8, 20]], [/law|school/, [7.5, 18]], [/massage|salon|nail/, [9.5, 23]], [/cafe/, [6.5, 22.5]], [/noodle|banh/, [6, 21]], [/restaurant/, [10, 22.5]], [/to let|empty/, [0, 0]], [/entrance|passage/, [0, 24]]];
/** Is a shop open at hour h? By its row's states, else by its trade; a shop that stood open at the photos' hour (10) opens before. */
export function openAt(p, h, off = false) {
  if (p.gone) return false; // (closed for good)
  if (p.states) { const R = p.states.filter((v) => today(v, off)), s = R.find((v) => within(h, v.h)); if (R.length) return s?.s === "open" || s?.s === "out"; } // (its rows say when it is open or out; else it is not)
  const [, H, week] = HOURS.find(([k]) => k.test(String(p.trade))) || [0, [8.5, 21.5]];
  return !(week && off) && within(h, [p.t === "open" && H[1] ? Math.min(H[0], 9) : H[0], H[1]]);
}
