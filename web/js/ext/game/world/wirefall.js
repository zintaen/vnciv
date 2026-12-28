// Wires whose pole has fallen: they come loose from it. A wire that still hangs on its other end falls down along that pole
// or house and lies on the ground towards the fallen one; without either it lies along its own line. No longer than it was.
/** Where the point at share u (from A) of a span is, its ends A, B ([x, up, z]) held or not, the ground ga, gb under them, `long` m of wire. Pure. */
export function lies(u, { A, B, ga, gb, long }, heldA, heldB) {
  const D = Math.hypot(B[0] - A[0], B[2] - A[2]) || 1, on = (m) => { const k = Math.min(1, Math.max(0, m / D)); return [A[0] + (B[0] - A[0]) * k, ga + (gb - ga) * k + 0.03, A[2] + (B[2] - A[2]) * k]; };
  if (!heldA && !heldB) return on(u * D);
  const s = (heldA ? u : 1 - u) * long, E = heldA ? A : B, foot = (heldA ? ga : gb) + 0.03, drop = E[1] - foot; if (s < drop) return [E[0], E[1] - s, E[2]];
  return on(heldA ? s - drop : D - (s - drop));
}
/** @param wires the numbers of the line pieces as they hang, spans [{at, a, b, A, B, ga, gb}] of n pieces each, pos the drawn attribute. → {set(pole, down), step(now ms)}. */
export function fallingWires(wires, spans, pos, n = 4) {
  const of = new Map(), down = new Set(), going = new Map(), was = Float32Array.from(wires);
  for (const s of spans) for (const p of [s.a, s.b]) if (p >= 0) (of.get(p) || of.set(p, []).get(p)).push(s);
  const long = (s) => { let L = 0; for (let i = s.at; i < s.at + n * 6; i += 6) L += Math.hypot(was[i + 3] - was[i], was[i + 4] - was[i + 1], was[i + 5] - was[i + 2]); return L; };
  return {
    set(pole, on) {
      if (pole < 0 || down.has(pole) === on) return; down[on ? "add" : "delete"](pole);
      for (const s of of.get(pole) || []) {
        const a = !down.has(s.a), b = s.b < 0 || !down.has(s.b), up = a && b, to = new Float32Array(n * 6); s.long ??= long(s);
        if (up) to.set(was.subarray(s.at, s.at + n * 6)); else for (let k = 0; k < n; k++) { to.set(lies(k / n, s, a, b), k * 6); to.set(lies((k + 1) / n, s, a, b), k * 6 + 3); }
        going.set(s, { from: pos.array.slice(s.at, s.at + n * 6), to, t: null, up });
      }
    },
    step(now = performance.now()) {
      for (const [s, g] of going) {
        g.t ??= now; const u = Math.min(1, (now - g.t) / 1100), k = g.up ? u * u * (3 - 2 * u) : u * u;
        for (let i = 0; i < n * 6; i++) pos.array[s.at + i] = g.from[i] + (g.to[i] - g.from[i]) * k;
        pos.addUpdateRange?.(s.at, n * 6); pos.needsUpdate = true; if (u === 1) going.delete(s);
      }
    },
  };
}
