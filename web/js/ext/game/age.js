// The age class of the game and the health warning (Decree 147/2024/NĐ-CP, articles 38 and 48: the class is on the
// screen all the time, the warning every 30 minutes of play; the class is our own proposal, docs/DECISIONS.md
// 2026-12-26). Shown in the clock's pill (hud.js), in the settings and in About this map; the warning is a toast.
import { t } from "../../i18n.js";

export const AGE_CLASS = "18+";
export const WARN_EVERY_MS = 30 * 60e3;
export const ageText = () => t("For ages {n} and over", { n: parseInt(AGE_CLASS, 10) });
export const healthText = () => t("Playing more than 180 minutes a day will harm your health"); // (the Vietnamese wording is the decree's own)

let played = 0; // ms since the last warning; kept when the player leaves for the map and comes back
/** A frame `ms` after the one before: true when the warning is due. A gap over 5 s is a page that stood hidden. */
export function warnDue(ms) {
  if (ms > 0 && ms < 5000) played += ms;
  if (played < WARN_EVERY_MS) return false;
  played = 0;
  return true;
}
