// Time runs backwards: how everything that was disturbed gets back (the owner's one rule for all kinds). Each thing keeps
// the way it came; when its heap has lain still for a while the heap's clock runs back, so the last that fell rises first,
// nothing passes through its neighbour (it did not on the way out either), and each ends exactly where it stood.
// Plain arrays, no DOM, no engine. Values: data/game/physics.json `rewind`.
const W = 8; // numbers a sample: time, place, turn (quaternion)
const far = (S, i, p, q, k) => Math.hypot(S[i + 1] - p[0], S[i + 2] - p[1], S[i + 3] - p[2]) > 0.004 * k || 1 - Math.abs(S[i + 4] * q[0] + S[i + 5] * q[1] + S[i + 6] * q[2] + S[i + 7] * q[3]) > 2e-6 * k;

/** The way of one thing from (p, q), where it stood at time t. hz: samples a second; max: how many are kept (then every other one goes and half as many are taken: the start is never lost). */
export function track(t, p, q, hz, max) {
  let S = new Float32Array(16 * W), n = 0, gap = 1 / hz;
  const put = (t, p, q) => {
    if (n >= max) { for (let i = 1; i * 2 < n; i++) S.copyWithin(i * W, i * 2 * W, (i * 2 + 1) * W); n = Math.ceil(n / 2); gap *= 2; }
    if ((n + 1) * W > S.length) { const b = new Float32Array(S.length * 2); b.set(S); S = b; }
    S.set([t, ...p, ...q], n++ * W);
  };
  put(t, p, q);
  const w = {
    get n() { return n; }, get bytes() { return S.byteLength; }, get gap() { return gap; }, get from() { return S[0]; }, get to() { return S[(n - 1) * W]; },
    /** Where it is at time t; last: whatever the pace (it came to rest). Lying still, nothing is kept. */
    add(t, p, q, last = false) {
      const i = (n - 1) * W; if ((!last && t - S[i] < gap * 0.99) || t <= S[i] || !far(S, i, p, q, 1)) return;
      if (t - S[i] > gap * 2) { const k = S.slice(i + 1, i + W); put(t - gap, k.subarray(0, 3), k.subarray(3)); } // (it lay until now)
      put(t, p, q);
    },
    /** Its place and turn at time t into (p, q). */
    at(t, p, q) {
      let a = 0, b = n - 1; if (t >= S[b * W]) a = b; else if (t > S[0]) { while (b - a > 1) { const m = (a + b) >> 1; if (S[m * W] <= t) a = m; else b = m; } } else b = a;
      const i = a * W, j = b * W, k = i === j ? 0 : (t - S[i]) / (S[j] - S[i]), s = S[i + 4] * S[j + 4] + S[i + 5] * S[j + 5] + S[i + 6] * S[j + 6] + S[i + 7] * S[j + 7] < 0 ? -1 : 1;
      for (let c = 0; c < 3; c++) p[c] = S[i + 1 + c] + (S[j + 1 + c] - S[i + 1 + c]) * k;
      let L = 0; for (let c = 0; c < 4; c++) { q[c] = S[i + 4 + c] * (1 - k) + S[j + 4 + c] * s * k; L += q[c] * q[c]; } L = Math.sqrt(L) || 1; for (let c = 0; c < 4; c++) q[c] /= L;
    },
    /** What came after time t is forgotten (it was disturbed again on its way back). */
    cut(t) { while (n > 1 && S[(n - 1) * W] > t) n--; },
    /** The spans [from, to] in which it moved. */
    spans() { const out = []; for (let i = 0; i + 1 < n; i++) { const a = i * W, b = a + W; if (!far(S, a, S.subarray(b + 1, b + 4), S.subarray(b + 4, b + 8), 2)) continue; const o = out.at(-1); if (o && S[a] - o[1] < 1e-3) o[1] = S[b]; else out.push([S[a], S[b]]); } return out; },
  };
  return w;
}

/** A track of something that stands still at p, q while its heap's clock runs from a to b (a parked vehicle whose dents come out). */
export const playable = (a, b, p, q) => { p = [...p]; q = [...q]; return { n: 2, bytes: 0, work: 1, from: a, to: b, add() {}, cut() {}, spans: () => [[a, b]], at(t, P, Q) { for (let i = 0; i < 4; i++) { if (i < 3) P[i] = p[i]; Q[i] = q[i]; } } }; };

/** The clock of a heap: the spans in which any of its things moved, one after the other (what lay between is skipped), told
 *  out by how much moves: the last wobble of a pile passes quickly, the falls themselves take the time.
 *  → {length: s it moved, time(u): the time shown at u of that length}. */
export function clock(tracks) {
  const all = tracks.flatMap((t) => t.spans()).sort((a, b) => a[0] - b[0]), S = []; let L = 0, sum = 0;
  for (const [a, b] of all) { const o = S.at(-1); if (o && a <= o[1] + 1e-3) o[1] = Math.max(o[1], b); else S.push([a, b]); }
  for (const s of S) L += s[1] - s[0];
  const h = Math.max(1 / 15, L / 200), K = [], p = [0, 0, 0], q = [0, 0, 0, 1], P = [0, 0, 0], Q = [0, 0, 0, 1]; // K: [work done before, work in it, from, to]
  for (const [a, b] of S) for (let i = 0, n = Math.ceil((b - a) / h - 1e-6); i < n; i++) {
    const t0 = a + ((b - a) * i) / n, t1 = a + ((b - a) * (i + 1)) / n; let w = 0;
    for (const t of tracks) { if (t.from >= t1 || t.to <= t0) continue; if (t.work) { w = Math.max(w, t.work * (t1 - t0)); continue; } t.at(t0, p, q); t.at(t1, P, Q); w = Math.max(w, Math.hypot(P[0] - p[0], P[1] - p[1], P[2] - p[2]) + 1.2 * Math.acos(Math.min(1, Math.abs(p4(q, Q))))); } // (m of its place, 0.6 m for a radian of its turn)
    w = Math.max(0.05 * (t1 - t0), w * Math.min(1, w / (t1 - t0) / 0.5)); K.push([sum, w, t0, t1]); sum += w; // (slower than 0.5 m/s: less and less)
  }
  return { length: L, time(u) { if (!K.length) return 0; const w = Math.min(1, Math.max(0, u / L)) * sum; let a = 0, b = K.length; while (b - a > 1) { const m = (a + b) >> 1; if (K[m][0] < w) a = m; else b = m; } const k = K[a]; return k[2] + (k[3] - k[2]) * Math.min(1, (w - k[0]) / k[1]); } };
}
const p4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

/** How far back (s of the event) after t s of playing: a moment's stop, off at `first` times its speed, up to the middle's, and the
 *  last `tail` s at `last` times, so that the piece is seen to fit. L: s the event moved; speed, longest: of its size. One curve
 *  for all; when the event was too long for that, only the middle runs faster. → {T: s in all, D(t), top: the middle's speed}. */
export function rhythm(L, speed, longest, { freeze, first, last, tail, shortest }) {
  const T = Math.min(longest, Math.max(shortest, L / speed)), m = T - tail, a = 0.35 * m, h = m - 2 * a; let k = 1, top = (L - tail * last - (first * a + last * a) / 2) / (a + h);
  if (top < last) { k = L / ((first * a + last * a) / 2 + last * (a + h) + tail * last); top = last; } // (a small event: the same curve, slower)
  const v = [first * k, top * k, last * k], A = ((v[0] + v[1]) / 2) * a, B = A + v[1] * h, C = B + ((v[1] + v[2]) / 2) * a;
  return { T: T + freeze, top: v[1], D(t) {
    t -= freeze; if (t <= 0) return 0; if (t < a) return v[0] * t + ((v[1] - v[0]) * t * t) / (2 * a); t -= a; if (t < h) return A + v[1] * t; t -= h; if (t < a) return B + v[1] * t + ((v[2] - v[1]) * t * t) / (2 * a); return Math.min(L, C + v[2] * (t - a)); } };
}

/** The heap's clock running back to that rhythm. size: "small" | "vehicle" | "building", R: physics.json rewind.
 *  → step(dt, wait) → the time to show, or null when all is back; wait: something is in the way, the clock slows to a stop and goes on after. */
export function playback(tracks, R, size = "small") {
  const C = clock(tracks), L = C.length, F = rhythm(L, R.speed, R[`${size}_longest`], R); let t = 0, k = 1;
  return {
    get left() { return L - F.D(t); }, get rate() { return k * (F.D(t + 0.01) - F.D(t)) * 100; }, clock: C, length: F.T, top: F.top, get played() { return t; },
    /** The time shown `s` seconds of playing from now. */
    ahead: (s) => C.time(Math.max(0, L - F.D(t + s))),
    step(dt, wait = false) { k = Math.min(1, Math.max(0, k + (wait ? -dt / 0.15 : dt / 0.3))); t += dt * k; return t >= F.T || L <= 0 ? null : C.time(L - F.D(t)); },
  };
}
