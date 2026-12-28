// The "Kể chuyện" chapters: present-day journeys over the map (the atlas shows the present, owner 2026-11-30). Every
// number on a card is read from web/data at runtime (nation.json, states.json, world.json, lenses.json, sealevel.json,
// living.json, geo.json, places.json, ethnic.json) or quoted from a page listed in sources.js; only the choice of steps
// and the sentence around each number are written here. A fact whose data is missing is left out. Pure (no DOM):
// story.test.mjs builds every chapter in node against web/data.
//
// A step: {title, facts: [text], lens (id | null = terrain), layers: [map toggle ids on],
//   cam: {x, y, z} (z = log2 of the zoom over the home view) | null, fit: [province abbr] (frame them) | null,
//   hl: [province abbr] (outline) | null, month (the Season calendar's month) | null, cite: [{label, url}]}.
import { t, lang } from "../../i18n.js";
import { int, fixed, pct, yieldValue } from "../../format.js";
import { moreChapters } from "./more.js";
import { occasionChapters } from "./occasions.js";

const NSO = "https://www.nso.gov.vn/";
const ETOPO = "https://www.ncei.noaa.gov/products/etopo-global-relief-model";
const MEKONG_DEM = "https://doi.org/10.1038/s41467-019-11602-1"; // Nature Communications 10:3847; DEM: doi:10.1594/PANGAEA.902136 (CC BY 4.0)
const DELTA = ["AGI", "DTH", "CTH", "VLO", "CMA"]; // the 2025 provinces of the Mekong Delta's lower course (the story's choice)
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "30/4/2026" (vi) / "30 Apr 2026" (en) for an ISO date. */
export function fmtDate(s) {
  const str = String(s || "");
  const y = /^(-?)(\d{4})$/.exec(str); // a year; astronomical numbering before the common era ("-0256" = 257 BCE)
  if (y) return y[1] ? (lang === "vi" ? `${1 + +y[2]} TCN` : `${1 + +y[2]} BCE`) : String(+y[2]);
  const ym = /^(\d{4})-(\d{2})$/.exec(str);
  if (ym) return lang === "vi" ? `tháng ${+ym[2]}/${+ym[1]}` : `${MON[+ym[2] - 1]} ${+ym[1]}`;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!m) return str;
  return lang === "vi" ? `${+m[3]}/${+m[2]}/${+m[1]}` : `${+m[3]} ${MON[+m[2] - 1]} ${+m[1]}`;
}
const num1 = (x) => fixed(x, 1);
const cite = (label, url) => ({ label, url });
const C_NSO = () => cite(t("NSO, Statistical Yearbooks"), NSO);

/** D = {N nation, states, raw (world.json), grid, lenses (lenses.json), cities, sealevel, sources,
 *  and for more.js / occasions.js: geo, places, ethnic, living} */
export function buildChapters(D, { keepShort = false } = {}) {
  const N = D.N || {}, raw = D.raw || {}, grid = D.grid;
  const states = D.states || [];
  const byAbbr = new Map(states.map((s, i) => [s.abbr, { ...s, index: i }]));
  const city = new Map((D.cities || []).map((c) => [c.id, c]));
  const lens = new Map((D.lenses?.lenses || []).map((l) => [l.id, l]));
  const nat = (k, y) => N.series?.[k]?.values?.[String(y)];
  const at = (o, z) => (o && Number.isFinite(o.x) && Number.isFinite(o.y) ? { x: o.x, y: o.y, z } : null);
  // a province's centre: the mean of its land hexes (Hoàng Sa / Trường Sa left out)
  const centres = new Map();
  if (grid && raw.owner) {
    const rem = new Set(raw.remote || []), acc = new Map();
    raw.owner.forEach((o, i) => { if (o < 0 || rem.has(i)) return; const a = acc.get(o) || [0, 0, 0]; a[0] += grid.cx(i); a[1] += grid.cy(i); a[2]++; acc.set(o, a); });
    for (const [o, [x, y, n]] of acc) centres.set(raw.states[o]?.abbr, { x: x / n, y: y / n });
  }
  const stAt = (abbr, z) => at(centres.get(abbr), z);
  const facts = (...a) => a.filter(Boolean);

  // --- 2. The Mekong ----------------------------------------------------------------------------------------------
  // The Mekong's channels on the map (world.json rivers named Mê Kông / Hậu): where they enter Vietnam (the
  // northernmost point inside the country) and how long they run inside it.
  const MEKONG = /^(Sông )?(Mê Kông|Hậu)$/;
  const owner = raw.owner || [];
  const inVN = (x, y) => { const c = grid?.cellAt(x, y) ?? -1; return c >= 0 && owner[c] >= 0 ? c : -1; };
  let entry = null, lenUnits = 0;
  for (const r of raw.rivers || []) {
    if (!MEKONG.test(r.name || "")) continue;
    const p = r.pts || [];
    for (let i = 0; i + 1 < p.length; i += 2) {
      const c = inVN(p[i], p[i + 1]);
      if (c < 0) continue;
      if (!entry || p[i + 1] < entry.y) entry = { x: p[i], y: p[i + 1], cell: c };
      if (i + 3 < p.length && inVN(p[i + 2], p[i + 3]) >= 0) lenUnits += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    }
  }
  const entryProv = entry ? raw.states?.[owner[entry.cell]]?.name : null;
  const km = lenUnits * (raw.km_per_unit || 0.2);
  const paddyTop = states.filter((s) => s.paddy > 0).sort((a, b) => b.paddy - a.paddy)[0];
  const deltaStates = DELTA.map((a) => byAbbr.get(a)).filter(Boolean);
  const deltaPaddy = deltaStates.reduce((a, s) => a + (s.paddy || 0), 0), natPaddy = N.nation?.paddy;
  // Low-lying lens: mean value over each province's hexes that have one
  const low = lens.get("low_lying");
  let lowTop = null;
  if (low?.values) {
    const sum = new Map();
    low.values.forEach((v, i) => { if (v == null || owner[i] < 0) return; const k = owner[i], o = sum.get(k) || [0, 0]; o[0] += v; o[1]++; sum.set(k, o); });
    for (const [k, [s, n]] of sum) if (n >= 5 && (!lowTop || s / n > lowTop.v)) lowTop = { name: raw.states?.[k]?.name, v: s / n };
  }
  // sealevel.json: land at or below 1 m, in km² (share × hex area), nationwide and in the delta provinces
  const SL = D.sealevel, k1 = SL?.levels?.indexOf(1) ?? -1;
  let sl1 = null;
  if (SL && k1 >= 0) {
    const delta = new Set(deltaStates.map((s) => s.index));
    sl1 = { all: 0, delta: 0 };
    SL.cells.forEach((c, j) => { const a = (SL.share[k1][j] || 0) / 100 * SL.hex_area_km2; sl1.all += a; if (delta.has(owner[c])) sl1.delta += a; });
  }
  const mekong = {
    id: "mekong", theme: "nature", title: t("Down the Mekong"), blurb: t("From the border to the delta: rice and low land"),
    steps: [
      { title: t("The Mekong enters Vietnam"), lens: null, cam: entry ? { x: entry.x, y: entry.y, z: 2.4 } : stAt("AGI", 2),
        facts: facts(entryProv && t("The Mekong crosses into Vietnam in {name}.", { name: entryProv }),
          km > 0 && t("On this map its channels named Mê Kông and Hậu run {km} km inside Vietnam.", { km: int(km) })),
        cite: [cite("OpenStreetMap / Natural Earth", "https://www.naturalearthdata.com/")] },
      { title: t("A rice bowl"), lens: "crop_rice", cam: at(city.get("CT"), 1.4),
        facts: facts(paddyTop && t("{name} harvested {v} of paddy in {y}, the most of the 34 provinces.", { name: paddyTop.name, v: yieldValue({ unit: "tonnes" }, paddyTop.paddy), y: String(paddyTop.years?.paddy || "") }),
          natPaddy > 0 && deltaPaddy > 0 && t("{list} together: {p} of Vietnam's paddy.", { list: deltaStates.map((s) => s.name).join(", "), p: pct(deltaPaddy / natPaddy, 0) })),
        cite: [C_NSO()] },
      { title: t("Low land"), lens: "low_lying", fit: DELTA, hl: DELTA,
        facts: facts(lowTop && t("{name}: on average {p} of each land hex lies at or below 2 m.", { name: lowTop.name, p: pct(lowTop.v, 0) }),
          t("ETOPO1 elevation (~1.8 km), and in the Mekong delta the delta elevation model (500 m); no dykes, tides or storm surge: an exposure indicator, not a forecast.")),
        cite: [cite("ETOPO1", ETOPO), cite("Minderhoud et al. 2019", MEKONG_DEM)] },
      { title: t("If the sea rose 1 m"), lens: null, layers: ["sealevel"], fit: DELTA, hl: DELTA,
        facts: facts(sl1 && t("{a} km² of Vietnam's land lies at or below 1 m above the sea; {b} km² of it in these five provinces.", { a: int(sl1.all), b: int(sl1.delta) }),
          t("In the Mekong delta the map uses an elevation model built from national topographic-map points (Minderhoud et al. 2019): it puts the delta's mean elevation at about 0.8 m above sea level, against the about 2.6 m assumed earlier.")),
        cite: [cite("ETOPO1", ETOPO), cite("Minderhoud et al. 2019", MEKONG_DEM)] },
    ],
  };

  // a hex lens's value for each province (Hoàng Sa / Trường Sa left out): the highest and lowest. A lens drawn by the 63
  // former provinces (its value varies inside a 2025 province) is ranked by former province, never averaged across
  // one: a mean of several former provinces' figures is not a figure any source gives.
  function provMean(id) {
    const l = lens.get(id);
    if (!l?.values || !raw.owner) return null;
    const rem = new Set(raw.remote || []), seen = new Map(), parts = new Map(), acc = new Map();
    raw.owner.forEach((o, i) => { if (o >= 0 && raw.county?.[i] >= 0) (parts.get(o) || parts.set(o, new Set()).get(o)).add(raw.county[i]); });
    const use = (v, i) => v != null && raw.owner[i] >= 0 && !rem.has(i);
    const former = !!raw.county && l.values.some((v, i) => use(v, i) && (seen.has(raw.owner[i]) ? seen.get(raw.owner[i]) !== v : (seen.set(raw.owner[i], v), false)));
    l.values.forEach((v, i) => { const o = raw.owner[i], k = former ? raw.county[i] : o; if (!use(v, i) || k < 0) return; const a = acc.get(k) || { o, v: 0, n: 0 }; a.v += v; a.n++; acc.set(k, a); });
    const m = [...acc].filter(([, a]) => former || a.n >= 5)
      .map(([k, a]) => ({ a: raw.states[a.o]?.abbr, v: a.v / a.n,
        name: former && raw.counties?.[k] ? raw.counties[k].name + (parts.get(a.o)?.size > 1 ? ` ${t("(former province)")}` : "") : raw.states[a.o]?.name }))
      .filter((o) => byAbbr.has(o.a)).sort((x, y) => y.v - x.v);
    return m.length ? { l, hi: m[0], lo: m.at(-1), all: m } : null;
  }
  const srcCite = (id) => { const s = (D.sources || []).find((x) => x.id === id); return s ? cite(t(s.title), s.homepage) : C_NSO(); };
  const more = moreChapters(D, { at, byAbbr, city, nat, provMean, srcCite });
  const occ = occasionChapters(D, { at, city, fmtDate, provMean, srcCite });
  return [mekong, ...more, ...occ].filter((ch) => keepShort || ch.steps.length >= 4).map((ch) => ({ ...ch, steps: ch.steps.map((s) => ({ layers: [], cam: null, fit: null, hl: null, ...s })) }));
}
