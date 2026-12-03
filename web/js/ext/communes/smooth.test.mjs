// node web/js/ext/communes/smooth.test.mjs — the interior commune borders as drawn (arcLine: 2 Chaikin passes over the
// 120 m arcs between two communes of one province; owner: they zig-zagged at close zoom):
//   junctions  every smoothed arc starts and ends exactly where the decoded arc does (the arcs meeting there still meet)
//   shared     every drawn segment of an interior arc sits in exactly two communes' rings (both sides draw one line)
//   bends      the share of vertices turning more than 30° stays under BEND_SHARE (2 passes: 8.1%; raw: 84.6%), and so
//              do the zig-zags (two opposite turns of over 30° in a row: 0.63%; raw 56%)
// Exits 1 on a violation.
import { readFileSync } from "node:fs";
import { arcLine, decode, rings } from "./index.js";

const BEND_SHARE = 0.085, ZIGZAG_SHARE = 0.008;
const m = decode(JSON.parse(readFileSync(new URL("../../../data/communes.json", import.meta.url))));
let bad = 0;
const fail = (msg) => { bad++; if (bad <= 5) console.log("FAIL", msg); };

let arcs = 0, turns = 0, over = 0, zz = 0;
for (const [k, a] of m.arcs.entries()) {
  if (!a.inner) continue;
  arcs++;
  const p = a.pts, s = arcLine(a), n = p.length, e = s.length;
  if (s[0] !== p[0] || s[1] !== p[1] || s[e - 2] !== p[n - 2] || s[e - 1] !== p[n - 1]) fail(`arc ${k}: a junction moved`);
  let prev = 0;
  for (let i = 2; i + 3 < e; i += 2) {
    const ax = s[i] - s[i - 2], ay = s[i + 1] - s[i - 1], bx = s[i + 2] - s[i], by = s[i + 3] - s[i + 1];
    if (!(ax || ay) || !(bx || by)) continue;
    const t = (Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI;
    turns++;
    if (Math.abs(t) > 30) { over++; if (Math.abs(prev) > 30 && prev * t < 0) zz++; }
    prev = t;
  }
}
// every interior segment in two rings: count each ring segment by its unordered end points
const key = (x0, y0, x1, y1) => (x0 < x1 || (x0 === x1 && y0 < y1) ? `${x0},${y0},${x1},${y1}` : `${x1},${y1},${x0},${y0}`);
const seen = new Map();
for (const c of m.communes) for (const r of rings(m, c)) for (let i = 0; i + 3 < r.length; i += 2) {
  if (r[i] === r[i + 2] && r[i + 1] === r[i + 3]) continue; // (a junction joins two arcs: its point twice)
  const q = key(r[i], r[i + 1], r[i + 2], r[i + 3]);
  seen.set(q, (seen.get(q) || 0) + 1);
}
let segs = 0;
for (const [k, a] of m.arcs.entries()) {
  if (!a.inner) continue;
  const s = arcLine(a);
  for (let i = 0; i + 3 < s.length; i += 2) {
    if (s[i] === s[i + 2] && s[i + 1] === s[i + 3]) continue;
    segs++;
    const c = seen.get(key(s[i], s[i + 1], s[i + 2], s[i + 3])) || 0;
    if (c < 2) fail(`arc ${k}: segment ${i / 2} in ${c} ring(s), not both communes'`);
  }
}
const share = over / turns, zshare = zz / turns;
console.log(`interior arcs ${arcs}, segments ${segs}; turns > 30°: ${over} of ${turns} (${(100 * share).toFixed(2)}%), zig-zags ${zz} (${(100 * zshare).toFixed(2)}%)`);
if (share > BEND_SHARE) fail(`turns over 30°: ${(100 * share).toFixed(2)}% > ${100 * BEND_SHARE}%`);
if (zshare > ZIGZAG_SHARE) fail(`zig-zags: ${(100 * zshare).toFixed(2)}% > ${100 * ZIGZAG_SHARE}%`);
console.log(bad ? `${bad} failure(s)` : "ok");
process.exit(bad ? 1 : 0);
