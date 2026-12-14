// Player social reputation state and tier derivation across friendly and mischievous interactions.
// Pure JS (no DOM / three.js).

export const REP_DELTAS = Object.freeze({
  eat_stall: 6,
  friendly_ride: 5,
  clinic_heal: 4,
  station_apology: 8,
  greet: 3,
  assault: -12,
  carjack: -18,
  explosion: -25,
  hit_officer: -25,
});

/** Create a fresh neutral street reputation state. */
export function createReputationState() {
  return { score: 0, goodActions: 0, badActions: 0, lastTier: "normal", updatedAt: 0 };
}

/** Map a numeric reputation score (-100..100) to a social tier string. */
export function reputationTier(score) {
  if (score >= 20) return "friendly";
  if (score <= -25) return "troublemaker";
  return "normal";
}

/** Record a named social action into reputation state and return delta & tier transition info. */
export function recordSocialAction(rep, kind, now = 0) {
  if (!rep) return { score: 0, tier: "normal", delta: 0, changed: false };
  const delta = REP_DELTAS[kind] ?? 0;
  rep.score = Math.max(-100, Math.min(100, (rep.score || 0) + delta));
  if (delta > 0) rep.goodActions = (rep.goodActions || 0) + 1;
  else if (delta < 0) rep.badActions = (rep.badActions || 0) + 1;
  const tier = reputationTier(rep.score);
  const changed = tier !== rep.lastTier;
  rep.lastTier = tier;
  rep.updatedAt = now;
  return { score: rep.score, tier, delta, changed };
}
