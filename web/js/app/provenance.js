// Data provenance, one convention each (docs/DATA_CONTRACTS.md "Provenance"):
//   nature    every map layer (app.ui.addMapToggle {nature, natureNote}) and lens (lenses_index.json nature,
//             nature_note) says what it shows: "measured" (observed or official counts), "modelled" (an estimate from
//             a model) or "illustrative" (drawn to suggest life, not data). natureBadge() is the one badge for it.
//   conflict  any data item may carry conflict: [{value, source, quote?}] when its sources disagree; conflictHtml()
//             shows "Sources disagree" with every value and its source link.
//   freshness lenses.json `freshness` {max_age_years} and each lens's / indicator's `data_year` (pipeline/freshness.json):
//             stale() hides a theme whose data is older than that, by the Vietnam calendar year of the clock; a
//             `timeless` one (terrain, climate normals) never ages.
//   licence   web/data/data-licences.json (pipeline/licences.py): a file's licence classes; licenceOf() combines the
//             classes of any set of sources with the same rule, licenceHtml() is the one line shown beside a download.
import { esc } from "../format.js";
import { t } from "../i18n.js";
import { vnParts } from "../core/clock.js";

export const NATURES = { measured: "measured", modelled: "modelled", illustrative: "illustrative" };
const TIP = {
  measured: "Measured: observed or official figures from the source",
  modelled: "Modelled: an estimate computed by a model from other data, not a direct measurement",
  illustrative: "Illustrative: drawn to suggest everyday life; not data about any real place or moment",
};

/** The small badge ("đo đạc" / "mô hình" / "minh hoạ"), or "" for an unknown nature. */
export function natureBadge(nature, note) {
  if (!NATURES[nature]) return "";
  const tip = note ? `${t(TIP[nature])}. ${t(note)}` : t(TIP[nature]);
  return `<span class="nat nat-${nature}" title="${esc(tip)}">${esc(t(NATURES[nature]))}</span>`;
}

/** Is a theme (a lens, or an indicators.json entry) stale: its data year more than fresh.max_age_years before the
 *  Vietnam year at ms? Unknown years and timeless themes are not. */
export function stale(x, fresh, ms) {
  if (!fresh || !x || x.timeless || !Number.isFinite(x.data_year) || !Number.isFinite(fresh.max_age_years)) return false;
  return vnParts(ms).y - x.data_year > fresh.max_age_years;
}

/** A conflict list is valid when it has at least two entries, each with a value and a source. */
export const isConflict = (c) => Array.isArray(c) && c.length >= 2 && c.every((x) => x && x.value != null && x.source);

/** "Sources disagree" with each value and its source (a registry id from sources.json → its title and link, else as is). */
export function conflictHtml(conflict, sources = []) {
  if (!isConflict(conflict)) return "";
  const val = (v) => (Array.isArray(v) ? v.join(", ") : String(v));
  const src = (id) => {
    const s = sources.find((x) => x.id === id);
    return s ? `<a href="${esc(s.homepage)}" target="_blank" rel="noopener noreferrer">${esc(t(s.title))}</a>` : esc(t(String(id)));
  };
  return `<div class="conflict" role="note"><strong>⚠ ${esc(t("Sources disagree"))}</strong><ul>${conflict.map((c) =>
    `<li><b>${esc(val(c.value))}</b> · ${src(c.source)}${c.quote ? ` <q>${esc(c.quote)}</q>` : ""}</li>`).join("")}</ul></div>`;
}

/** The licence classes a set of sources carries (pipeline/licences.py combine): every share-alike / non-commercial
 *  one, else the single strongest. classes: iterable of class ids; L: data-licences.json. */
export function licenceOf(classes, L) {
  const rank = { pd: 0, own: 0.5, by: 1, "per-item": 1, odbl: 2, "by-sa": 2, nc: 3, "nc-sa": 3 };
  const cs = [...new Set(classes)].filter((c) => c in rank);
  const strong = cs.filter((c) => rank[c] >= 2).sort((a, b) => rank[b] - rank[a] || (a < b ? -1 : 1));
  return strong.length ? strong : cs.length ? [cs.reduce((a, b) => (rank[b] > rank[a] ? b : a))] : [];
}
export const classesOf = (ids, L) => ids.map((id) => L?.sources?.[id]).filter(Boolean);

const CONFLICT_TEXT = {
  "odbl+by-sa": "ODbL and CC BY-SA do not mix: the OpenStreetMap-derived parts stay under ODbL, the Wikipedia-derived text under CC BY-SA.",
  "nc+share-alike": "Contains non-commercial data: the file as a whole may be reused only non-commercially.",
};
export function conflictsOf(lic) {
  const s = new Set(lic), out = [];
  if (s.has("odbl") && s.has("by-sa")) out.push("odbl+by-sa");
  if ((s.has("nc") || s.has("nc-sa")) && (s.has("odbl") || s.has("by-sa"))) out.push("nc+share-alike");
  return out;
}

/** One line: licence links (share-alike / NC flagged), attribution, and any conflict note. */
export function licenceHtml({ licence = [], attribution = "", conflicts = conflictsOf(licence) } = {}, L) {
  if (!licence.length || !L) return "";
  const names = licence.map((c) => {
    const x = L.licences?.[c] || {};
    const flag = x.non_commercial ? "nc" : x.share_alike ? "sa" : "";
    return `<a class="lic${flag ? ` lic-${flag}` : ""}" href="${esc(x.url || "#")}" target="_blank" rel="noopener noreferrer">${esc(t(x.name || c))}</a>`;
  }).join(" + ");
  return `<span class="an-lic">${esc(t("Licence"))}: ${names}${attribution ? ` · ${esc(t("Attribution"))}: ${esc(attribution.split(" · ").map((x) => t(x)).join(" · "))}` : ""}${
    conflicts.map((c) => ` <span class="lic-note">${esc(t(CONFLICT_TEXT[c] || c))}</span>`).join("")}</span>`;
}
