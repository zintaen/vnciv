// core/rules/conservation.js: what is drawn stays drawn through a gesture.
// core/rules.js collects every family's per-entity RULES (by their order) into its one RULES list.
/** Figures stay drawn through a gesture: during [{s, n}] the figures drawn each frame of it at scale s, still [{s, n}]
 *  the figures drawn at rest at some of those scales (a zoom changes how many show by its LOD: the reference is the
 *  same view at rest). → the gesture frames outside their two neighbouring rest counts by more than tol (relative)
 *  and slack (figures: a kind of few figures may flicker by one or two):
 *  [{i, s, n, ref}]. */
export function countKept(during, still, tol = 0.1, slack = 2) {
  const st = [...still].sort((a, b) => a.s - b.s), out = [];
  during.forEach((f, i) => {
    let k = st.findIndex((r) => r.s >= f.s);
    if (k < 0) k = st.length - 1;
    const a = st[Math.max(0, k - 1)], b = st[k];
    if (!a || f.s < st[0].s * 0.97 || f.s > st.at(-1).s * 1.03) return; // (outside the scales sampled at rest)
    const lo = Math.min(a.n, b.n) * (1 - tol) - slack, hi = Math.max(a.n, b.n) * (1 + tol) + slack; // (between its two neighbours at rest)
    if (f.n < lo || f.n > hi) out.push({ i, s: f.s, n: f.n, ref: [a.n, b.n] });
  });
  return out;
}
