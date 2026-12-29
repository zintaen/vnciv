// One hat a person: it is on the head, or it lies in the street and the head is bare until its owner has picked it up.
// What is strapped on (a helmet) stays on through the fall and the way up. o: whoever wears one (a person of the living
// world, or the player's livingData): o.bare: it is off; o.hatPiece: where it lies (world/debris.js); o.fetch: on the way to it.
import { Quaternion } from "../../../vendor/three/three.module.js";

export const PICK_S = 2.8, REACH = 0.5, SEE = 1.4, GRAB = 0.42, ON = 0.8; // s to stoop, take it and put it on; s to look both ways at a kerb; m from the feet to the hat; the parts of that time at which the hand has it and it sits on the head
const FAR = 8, LONG = 14, STUCK = 1.5, WAIT = 45, LEVEL = new Quaternion(), ss = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
export const strapped = (id) => /helmet|hat_hard|hat_fire/.test(id || ""); // (a hard hat and a fireman's have a chin strap too)
/** Whoever goes for their hat or for what they carried (load.js), or takes it up. */
export const fetching = (n) => n.fetch || n.load?.fetch || null;
/** They dropped something, hat or load, and still mean to take it up again. */
export const missing = (n) => !!fetching(n) || [n, n.load].some((o) => o?.bare && o.hatPiece && !o.hatLeft);

/** The hat comes off: drop() throws it → its piece (none: there is no such hat to throw, the head is bare all the same). */
export function loseHat(o, id, drop) {
  if (o.bare || !id || strapped(id)) return false;
  Object.assign(o, { bare: true, fetch: null, hatLeft: false, hatPiece: drop() || null }); return true;
}
/** Where they stand to take up what one hand takes: an arm's length from it, on the side they come from, or the next one with room for them and for the head bent over it; never in it nor over it. room(x, y, r): nothing stands there. → {x, y, dir} */
export function hatSpot(o, x, y, room = () => true) {
  const b = o.hatPiece, f = o.fetch; if (!b || !f) return null; const X = b.p.x, Y = -b.p.z; if (f.k != null || f.spot && Math.hypot(f.spot.X - X, f.spot.Y - Y) < 0.05) return f.spot;
  const from = Math.atan2(y - Y, x - X), d0 = Math.hypot(x - X, y - Y); let best = 1e9; f.spot = null;
  for (let i = 0; i < 12; i++) { const a = from + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 6), c = Math.cos(a), s = Math.sin(a), at = { x: X + c * REACH, y: Y + s * REACH, dir: [-c, -s], X, Y }, w = Math.hypot(at.x - x, at.y - y), t = w > 1e-3 ? Math.max(0, Math.min(1, ((X - x) * (at.x - x) + (Y - y) * (at.y - y)) / (w * w))) : 0, by = Math.hypot(x + (at.x - x) * t - X, y + (at.y - y) * t - Y), q = w + (by < Math.min(0.4, d0) - 0.02 ? 1 : 0); if (q < best && room(at.x, at.y, 0.28) && room(X + c * 0.1, Y + s * 0.1, 0.16)) { best = q; f.spot = at; } }
  return (f.spot ||= { x: X + Math.cos(from) * REACH, y: Y + Math.sin(from) * REACH, dir: [-Math.cos(from), -Math.sin(from)], X, Y });
}
/** One frame of o at (x, y) and its hat. free: up, unhurt, nothing more urgent; reach: how far they go for it (m); hand, head: () → [x, y, z] of those now (scene), or null; list: what lies in the street; done(b): this piece is gone from it; look(x, y): may they step there now (null: it is no road; false: something comes); spot: {x, y, dir, via} where to stand for it (load.js); turned(dir): do they face that way; lift(k): moves it from the ground to its place on them.
 *  → null: nothing to do; {x, y}: go there ({wait}: stand there; see: and look that way, [x, y]); {k, dir}: stand and do it, k 0–1 of the way, towards dir. */
export function stepHat(o, x, y, dt, { free, list, done, hand, head, reach = FAR, look = null, spot = null, lift = null, turned = null }) {
  const b = o.hatPiece, f = o.fetch;
  if (b && !list.includes(b)) o.hatPiece = o.fetch = null; // (left far behind and gone: bareheaded from here on)
  if (!free || !b && !(f?.k >= ON)) { if (b && f?.from) { b.still = false; b.v.set(0, 0, 0); b.w.set(0, 0, 0); } o.fetch = null; return null; } // (struck, or off elsewhere: it falls out of the hand)
  if (b && !list.includes(b)) return null;
  const to = f?.k == null && spot?.via || (spot && [spot.x, spot.y]), at = to ? 0 : REACH, dx = to ? to[0] - x : b ? b.p.x - x : 0, dy = to ? to[1] - y : b ? -b.p.z - y : 0, d = Math.hypot(dx, dy);
  if (!f) { if (b.still && d <= reach && !o.hatLeft) o.fetch = { t: 0, for: 0 }; return null; }
  if (f.k == null && (d > at + 0.06 || spot?.via)) {
    if (look && !f.go) { let ok = null; for (let s = Math.min(d, 0.5); s <= d && ok !== false; s += 1) { const q = look(x + (dx * s) / d, y + (dy * s) / d); if (q == null && s <= 0.5) break; ok = q ?? ok; } if (ok === false) { if ((f.wait = (f.wait || 0) + dt) > WAIT) { o.hatLeft = true; o.fetch = null; return null; } return { x, y, wait: true }; } if (ok && (f.saw = (f.saw || 0) + dt) < SEE) { const s = f.saw < SEE / 2 ? 1 : -1; return { x, y, wait: true, see: [(-dy * s) / d, (dx * s) / d] }; } f.go = !!ok; } // (at the kerb: they look left and right, all the way to where it lies, and wait until the road is clear; once on it they go on)
    if (f.via !== !!spot?.via) { f.via = !!spot?.via; f.near = undefined; }
    if (d < (f.near ?? 99) - 0.05) { f.near = d; f.stuck = 0; } if ((f.for += dt) > LONG || (f.stuck = (f.stuck || 0) + dt) > STUCK) { o.hatLeft = true; o.fetch = null; return null; } return { x: x + (dx * (d - at)) / d, y: y + (dy * (d - at)) / d }; } // (no way to it: left there, and not walked at on the spot)
  if (spot && f.k == null) f.spot = spot; f.dir ||= spot?.dir || (d > 1e-3 ? [dx / d, dy / d] : [0, 1]); if (turned && f.t === 0 && !turned(f.dir) && (f.turns = (f.turns || 0) + dt) < 1.2) { f.k = 0; return { k: 0, dir: f.dir }; } f.k = (f.t += dt) / PICK_S; // (first they turn to it, then they stoop)
  if (b && f.k >= GRAB && lift) { f.from = true; lift(f.k); if (f.k >= ON) { o.bare = false; o.hatPiece = null; done(b); } }
  else if (b && f.k >= GRAB) {
    f.from ||= b.p.toArray(); b.still = true; b.age = 0; b.q.slerp(LEVEL, 1 - Math.exp(-dt * 6)); const p = f.from.slice(), to = (q, k) => { if (q) for (let i = 0; i < 3; i++) p[i] += (q[i] - p[i]) * k; };
    const h = hand?.(), R = Math.max(0, Math.max(b.h?.[0] || 0, b.h?.[2] || 0) - 0.02), up = (f.k - ON + 0.24) / 0.24, H = up > 0 && head?.();
    to(h && [h[0] + f.dir[0] * R, h[1], h[2] - f.dir[1] * R], ss((f.k - GRAB) / 0.12)); if (H) { const x = ss((up - 0.3) / 0.5); p[1] += (H[1] + 0.16 - p[1]) * ss(up / 0.5) - 0.16 * ss((up - 0.78) / 0.22); p[0] += (H[0] - p[0]) * x; p[2] += (H[2] - p[2]) * x; } b.p.fromArray(p); // (held by its rim, out in front of them; then up over the head and down on to it, never through it)
    if (f.k >= ON) { o.bare = false; o.hatPiece = null; done(b); }
  }
  if (f.k >= 1) { o.fetch = null; return null; }
  return { k: f.k, dir: f.dir };
}
