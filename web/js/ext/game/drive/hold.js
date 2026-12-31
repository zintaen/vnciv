// A vehicle of the traffic that runs into who is on foot is held at the skin until the traffic, which hears of the blow up to
// half a second later, has stopped it: f, l where he is from its middle, along it and to its side (m), half and wide the
// reach of its body with his (m). → how far it is set back along its way (m, + back); q: what is kept of it between two pictures.
const GAP = 0.2, BACK = 3; // (m left before its nose; m/s at which it comes on again when he is out of its way: no leap)
export function holdBack(q, f, l, half, wide, v, dt) {
  const in_ = Math.abs(l) < wide && Math.abs(f) < half;
  if (!q.s && in_ && Math.abs(f) > half - 0.35 - Math.abs(v) * dt) q.s = Math.sign(f); // (it came upon him with its nose or its tail; who walks into its side moves no car along)
  const need = q.s && Math.abs(l) < wide ? Math.max(0, half + GAP - 0.25 - f * q.s) : 0;
  q.k = Math.max(need, (q.k || 0) - BACK * dt); if (!q.k) q.s = 0;
  return q.k * (q.s || 0);
}
