// communes_land.json (pipeline/build/ext_communes_land.py): the map's hex statistics carried onto each real unit by
// area-weighted overlap: land use (ESA WorldCover 2021), the WorldPop 2025 estimate, the share over drawn water and
// the pole of inaccessibility. Shared by the commune card (ext/communes) and the City View.
import { t } from "../../i18n.js";

/** Land-use groups (communes_land.json "groups"): label and the land cover id that gives the map colour. */
export const LAND_GROUPS = {
  built: { label: "Built-up", icon: "l-developed", cover: 9 },
  farm: { label: "Farmland", icon: "l-farmland", cover: 7 },
  forest: { label: "Forest", icon: "l-forest", cover: 3 },
  open: { label: "Open land", icon: null, cover: 4 },
};

// The freshness rule (lenses.json "freshness", pipeline/freshness.json): a figure more than max_age_years older than
// this year (Vietnam time) is not shown.
const yearVN = () => new Date(Date.now() + 7 * 3600e3).getUTCFullYear();
export const fresh = (doc, key) => !!doc && doc.years?.[key] >= yearVN() - (doc.freshness?.max_age_years ?? 5);

/** {doc, rows: Map id → row} from the file; null without one. */
export function indexLand(doc) {
  if (!doc?.ids) return null;
  const rows = new Map();
  doc.ids.forEach((id, k) => rows.set(id, doc.units[k]));
  return { doc, rows };
}

/** One unit's figures: {px, py, wp, land: [{key, share}] (largest first) | null, wet}. */
export function unitLand(L, id) {
  const r = L?.rows.get(id);
  if (!r) return null;
  const [px, py, wp, land, wet] = r;
  return {
    px, py, wet: wet ?? 0,
    wp: fresh(L.doc, "wp") ? wp : null,
    land: fresh(L.doc, "land") && land ? splitOf(L.doc, land) : null,
  };
}

/** A province's figures (communes_land.json provinces[abbr]): {units, pop, pop_units, land, wet}. */
export function provinceLand(L, abbr) {
  const p = L?.doc.provinces?.[abbr];
  if (!p) return null;
  return { ...p, land: fresh(L.doc, "land") && p.land ? splitOf(L.doc, p.land) : null };
}

const splitOf = (doc, shares) => doc.groups.map((key, k) => ({ key, share: shares[k] / 100 })).sort((a, b) => b.share - a.share);

/** "Land use (ESA WorldCover 2021): Built-up 78% · Forest 16% …" and the water note, as HTML lines (esc'd by caller's esc). */
export function landLines(u, esc, { wetNote = 0.02 } = {}) {
  if (!u) return "";
  const parts = (u.land || []).filter((x) => x.share >= 0.01).map((x) => `${t(LAND_GROUPS[x.key].label)} ${Math.round(x.share * 100)}%`);
  return (parts.length ? `${esc(t("Land use (ESA WorldCover 2021)"))}: ${esc(parts.join(" · "))}<br>` : "")
    + (u.wet >= wetNote ? `<span class="muted">${esc(t("About {p}% of its official outline lies over water as the map draws it (sea, bays, lagoons); only the land is painted.", { p: Math.max(1, Math.round(u.wet * 100)) }))}</span><br>` : "");
}
