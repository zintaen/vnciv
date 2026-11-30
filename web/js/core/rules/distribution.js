// core/rules/distribution.js: a drawn mix against its expected shares.
// core/rules.js collects every family's per-entity RULES (by their order) into its one RULES list.
/**
 * A drawn mix against its expected shares: counts {id: n}, shares {id: w} (any scale; ids missing from shares count as
 * unexpected). → {n, kl (bits, drawn ‖ expected, add-½ smoothed), chi2, df, unexpected [ids drawn with no share]}.
 */
export function mixFit(counts, shares) {
  const ids = [...new Set([...Object.keys(shares), ...Object.keys(counts)])];
  const W = ids.reduce((s, k) => s + (shares[k] || 0), 0), n = ids.reduce((s, k) => s + (counts[k] || 0), 0);
  let kl = 0, chi2 = 0;
  const unexpected = ids.filter((k) => counts[k] > 0 && !(shares[k] > 0));
  if (!n || !W) return { n, kl: 0, chi2: 0, df: 0, unexpected };
  const N = n + ids.length / 2;
  for (const k of ids) {
    const p = ((counts[k] || 0) + 0.5) / N, q = Math.max(1e-9, (shares[k] || 0) / W);
    kl += p * Math.log2(p / q);
    const e = q * n;
    chi2 += ((counts[k] || 0) - e) ** 2 / e;
  }
  return { n, kl, chi2, df: ids.length - 1, unexpected };
}
