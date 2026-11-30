// The newer "Kể chuyện" chapters (after the Mekong in chapters.js): the sea and the islands, the Central Highlands and a
// year of rice. The same rules: every number is read from web/data at runtime or quoted from a page in sources.js
// (ARTICLES: verbatim quotes). A fact whose data is missing is left out; a chapter with fewer than four steps is
// dropped. Pure (no DOM).
import { t, lang } from "../../i18n.js";
import { int, pct, yieldValue } from "../../format.js";
import { ARTICLES as A } from "./sources.js";

const NSO = "https://www.nso.gov.vn/";
const CENSUS = "https://www.nso.gov.vn/du-lieu-va-so-lieu-thong-ke/2020/11/ket-qua-toan-bo-tong-dieu-tra-dan-so-va-nha-o-nam-2019/";
// The five Central Highlands provinces before the 2025 merger (former-province ids in ethnic.json / cities.json):
// Kon Tum, Gia Lai, Đắk Lắk, Đắk Nông, Lâm Đồng.
const HIGHLAND_FORMER = ["28", "30", "33", "72", "35"];

const cite = (label, url) => ({ label, url });
const facts = (...a) => a.filter(Boolean);

/** H = helpers from chapters.js: {at, byAbbr, city, nat, provMean, srcCite}. */
export function moreChapters(D, H) {
  const { at, byAbbr, city, nat } = H;
  const st = (a) => byAbbr.get(a);
  const C_NSO = cite(t("NSO, Statistical Yearbooks"), NSO);
  const art = (k) => cite(`Wikipedia: ${decodeURIComponent(A[k].url.split("/wiki/")[1]).replace(/_/g, " ")}`, A[k].url);
  const out = [];

  // --- Biển đảo: the sea and the islands (places.json) --------------------------------------------------------------------
  {
    const P = D.places?.archipelagos || [];
    const hs = P.find((a) => a.id === "hoang_sa"), ts = P.find((a) => a.id === "truong_sa");
    const fish = nat("fishery_production", 2025);
    const ftop = H.provMean("fishery_production")?.hi; // (a province-level lens: each hex holds its province's figure)
    const arch = (a) => a && { title: a.name, lens: null, layers: ["places"], cam: { x: a.x, y: a.y, z: 2.4 },
      facts: [t("{name} belongs to {owner}; {n} of its islands and reefs are named on this map.", { name: a.name, owner: a.owner, n: a.islands })],
      cite: [cite("Wikidata", "https://www.wikidata.org/")] };
    out.push({ id: "sea", theme: "nature", title: t("The sea and the islands"), blurb: t("Hoàng Sa, Trường Sa and the fishing grounds"),
      steps: [
        { title: t("Vietnam's sea"), lens: null, layers: ["places"], cam: { x: null, y: null, z: 0 },
          facts: facts(hs && ts && t("Hoàng Sa belongs to {a} and Trường Sa to {b}.", { a: hs.owner, b: ts.owner })), cite: [cite("Wikidata", "https://www.wikidata.org/")] },
        arch(hs),
        arch(ts),
        fish && { title: t("Fishing grounds"), lens: "fishery_production", cam: { x: null, y: null, z: 0 },
          facts: facts(t("Fishery production (catch and aquaculture): {v} in {y}.", { v: yieldValue({ unit: "tonnes" }, fish), y: 2025 }),
            ftop && t("Most: {name}, {v}.", { name: ftop.name || st(ftop.a)?.name || ftop.a, v: yieldValue({ unit: "tonnes" }, ftop.v) })),
          cite: [C_NSO] },
      ].filter(Boolean) });
  }

  // --- The Central Highlands --------------------------------------------------------------------------------------------
  {
    const HL = A.highlands_provinces.abbr.filter((a) => byAbbr.has(a));
    const fm = D.ethnic?.former || {};
    const fr = HIGHLAND_FORMER.map((id) => fm[id]).filter(Boolean);
    const tot = fr.reduce((a, p) => a + p.total, 0), min = fr.reduce((a, p) => a + p.total * p.minority_share, 0);
    const top = [...fr].sort((a, b) => b.minority_share - a.minority_share)[0];
    const G = A.highlands;
    out.push({ id: "highlands", theme: "people", title: t("The Central Highlands"), blurb: t("Basalt plateaus, coffee and many peoples"),
      steps: [
        { title: t("The plateaus"), lens: "elevation", fit: HL, hl: HL,
          facts: [t("Today the region spans {list}.", { list: HL.map((a) => st(a).name).join(", ") })], cite: [art("highlands_provinces")] },
        { title: t("Red basalt soil"), lens: "farmland", fit: HL,
          facts: [t("Nearly {a} million ha of basalt soil, {p}% of the country's, suited to coffee, cocoa, pepper, mulberry and tea.", { a: G.basalt_mha, p: G.basalt_share })],
          cite: [art("highlands")] },
        { title: t("Coffee"), lens: null, fit: HL,
          facts: [t("Over {a} thousand ha of coffee: {p}% of Vietnam's coffee area.", { a: G.coffee_kha, p: G.coffee_share }),
            t("Vietnam is the world's second-largest coffee producer; Robusta is {p}% of its output.", { p: A.coffee.robusta })],
          cite: [art("highlands"), art("coffee")] },
        tot > 0 && { title: t("Many peoples"), lens: "ethnic_minority", fit: HL, hl: HL,
          facts: [t("In 2019, {p} of the {n} people of the five highland provinces of the time belonged to ethnic minorities.", { p: pct(min / tot, 0), n: int(tot) }),
            top && t("Highest share: {name}, {p}.", { name: top.name, p: pct(top.minority_share, 0) })].filter(Boolean),
          cite: [cite(t("NSO, 2019 census"), CENSUS)] },
      ].filter(Boolean) });
  }

  // --- A year of rice: the crop calendar month by month (living.json, the Rice seasons layer) -------------------------------
  {
    const L = D.living, C = L?.crop_calendar?.regions, R = L?.rice, FL = L?.flood;
    const mName = (m) => { const s = new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", { month: "long", timeZone: "UTC" }).format(Date.UTC(2001, m - 1, 15)); return lang === "vi" ? s.toLowerCase() : s; };
    const span = (ms) => (ms.length > 1 ? `${mName(ms[0])}–${mName(ms.at(-1))}` : mName(ms[0]));
    const reg = (r) => t(C?.[r]?.name || r);
    const sea = (r, k) => C?.[r]?.seasons?.[k];
    const sow = (r, k) => sea(r, k) && t("{region}, {season}: planted {plant}, harvested {harvest}.", { region: reg(r), season: t(sea(r, k).name), plant: span(sea(r, k).plant), harvest: span(sea(r, k).harvest) });
    const paddy = nat("paddy_production", 2025);
    const USDA = H.srcCite("usda_ipad_cropcal"), FLOOD = [H.srcCite("hcmue_flood_2016"), H.srcCite("fao_mrc_flood")];
    const DELTA = ["AGI", "DTH", "CTH", "VLO", "CMA"];
    const peak = FL?.months ? Object.entries(FL.months).filter(([, v]) => v === Math.max(...Object.values(FL.months))).map(([m]) => +m) : [];
    const mon = (m, o) => ({ lens: null, layers: ["seasons"], month: m, ...o });
    out.push({ id: "rice", theme: "nature", title: t("A year of rice"), blurb: t("Planting, harvest and the flood season, month by month"),
      steps: !C || !R ? [] : [
        mon(null, { title: t("Paddy country"), cam: { x: null, y: null, z: 0 },
          facts: facts(t("{n} lowland hexes on this map are mostly paddy: flat land under 50 m with at least 30% cropland.", { n: int(R.cells.length) }),
            paddy && t("Vietnam harvested {v} of paddy in {y}.", { v: yieldValue({ unit: "tonnes" }, paddy * 1000), y: 2025 })),
          cite: [USDA, C_NSO] }),
        mon(1, { title: t("January: winter–spring in the fields"), cam: { x: null, y: null, z: 0 }, facts: facts(sow("north", 0), sow("south", 0)), cite: [USDA] }),
        mon(5, { title: t("May: harvest in the south"), fit: DELTA, facts: facts(sow("south", 0), sow("south", 1)), cite: [USDA] }),
        mon(6, { title: t("June: harvest in the north"), cam: at(city.get("HN"), 1.6), facts: facts(sow("north", 0), sow("north", 1)), cite: [USDA] }),
        mon(9, { title: t("September: the summer–autumn crop"), cam: { x: null, y: null, z: 0 }, facts: facts(sow("south", 1), sow("south", 2)), cite: [USDA] }),
        FL?.cells && mon(peak[0] || 10, { title: t("The flood season"), fit: DELTA, area: FL.cells,
          facts: facts(t("Water spreads over {n} hexes of the upper Mekong Delta on this map from July and peaks in {m}.", { n: int(FL.cells.length), m: peak.map(mName).join(", ") }),
            t("Illustrative of the season (mùa nước nổi), not a forecast or a flood map.")),
          cite: FLOOD }),
      ].filter(Boolean) });
  }

  return out;
}
