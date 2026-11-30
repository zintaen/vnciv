// "Theo dịp / Occasions" chapters (Tết, 2/9, 30/4) and the 2025 storm-season review. The same rules as chapters.js and
// more.js: every number is read from web/data at runtime (living.json Tết dates and rice calendar, geo.json festivals,
// history.json, nation.json, lenses.json, borders_history.json, timeline.json / disasters.json storms) or quoted from a
// page in sources.js (ARTICLES, checked by tests/test_story2.py). A fact whose data is missing is left out; a chapter
// with fewer than four steps is dropped. Pure (no DOM).
//
// An occasion chapter carries `next` (the ISO date of its next occurrence, Vietnam's calendar day) and `soon` (today is
// inside its window: Tết from 30 days before to 7 days after mùng 1, a fixed holiday from 14 days before to 3 days
// after), so the picker can put the current occasion first. `events`: extra history.json ids for "Related events".
import { tetTable } from "../../core/clock.js";
import { t, lang } from "../../i18n.js";
import { int, fixed, pct, yieldValue } from "../../format.js";
import { ARTICLES as A } from "./sources.js";
import { evTitle, evCite, evPoint } from "./more.js";

const IBTRACS = "https://www.ncei.noaa.gov/products/international-best-track-archive";
const NSO = "https://www.nso.gov.vn/";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 864e5;
const cite = (label, url) => ({ label, url });
const facts = (...a) => a.filter(Boolean);
const num1 = (x) => fixed(x, 1);
const art = (k) => cite(`Wikipedia: ${decodeURIComponent(A[k].url.split("/wiki/")[1]).replace(/_/g, " ")}`, A[k].url);
/** "6/2" (vi) / "6 Feb" (en) for a MM-DD. */
const dm = (mmdd) => { const [m, d] = mmdd.split("-").map(Number); return lang === "vi" ? `${d}/${m}` : `${d} ${MON[m - 1]}`; };
const mName = (m) => { const s = new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", { month: "long", timeZone: "UTC" }).format(Date.UTC(2001, m - 1, 15)); return lang === "vi" ? s.toLowerCase() : s; };
/** Today in Vietnam (UTC+7, no daylight saving) as YYYY-MM-DD. */
export const vnDay = (ms) => new Date(ms + 7 * 36e5).toISOString().slice(0, 10);
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
/** The occurrence whose window holds today (soon), else the next one. dates: ISO dates, ascending. */
export function occasion(dates, today, before, after) {
  const cur = dates.find((d) => days(today, d) <= before && days(d, today) <= after);
  return cur ? { next: cur, soon: true } : { next: dates.find((d) => d >= today) || null, soon: false };
}
const fixedDates = (md, today) => { const y = +today.slice(0, 4); return [y - 1, y, y + 1].map((k) => `${k}-${md}`); };

/** H = helpers from chapters.js (at, stAt, byAbbr, city, nat, dated, fmtDate, T, raw, provMean, fmtLens, srcCite). */
export function occasionChapters(D, H) {
  const { at, byAbbr, city, nat, dated, fmtDate, T, raw } = H;
  const today = vnDay(D.now ?? Date.now());
  const events = D.history?.events || [];
  const ev = (id) => events.find((e) => e.id === id) || null;
  const home = { x: null, y: null, z: 0 };
  const evStep = (e, o = {}) => e && { title: evTitle(e), lens: null, year: null, cam: e.x != null ? { x: e.x, y: e.y, z: 2.4 } : home,
    facts: [dated(e)], cite: [evCite(e)], ev: evPoint(e), ...o };
  const st = (a) => byAbbr.get(a);
  const C_NSO = cite(t("NSO, Statistical Yearbooks"), NSO);
  const out = [];

  // --- Tết Nguyên Đán ----------------------------------------------------------------------------------------------
  {
    const L = D.living, TD = tetTable(1990, 2040); // (computed, core/clock.js: the same dates as living.json's table)
    const dates = Object.values(TD).sort();
    const occ = occasion(dates, today, 30, 7);
    const y = occ.next?.slice(0, 4);
    const md = dates.map((d) => d.slice(5)).sort();
    const diff = Object.keys(L?.tet?.differs_from_chinese || {});
    const C = L?.crop_calendar?.regions;
    const span = (ms) => (ms.length > 1 ? `${mName(ms[0])}–${mName(ms.at(-1))}` : mName(ms[0]));
    const sow = (r) => { const s = C?.[r]?.seasons?.[0]; return s && t("{region}, {season}: planted {plant}, harvested {harvest}.", { region: t(C[r].name), season: t(s.name), plant: span(s.plant), harvest: span(s.harvest) }); };
    // geo.json festivals (lunar start day): those of the first lunar month, by day
    const F = (D.geo?.festivals || []).filter((f) => f.cal === "lunar");
    const F1 = F.filter((f) => f.month === 1).sort((a, b) => a.day - b.day);
    const dongda = F1.find((f) => /Đống Đa/.test(f.n));
    const mig = H.provMean("net_migration_rate");
    const fmtMig = (v) => (v > 0 ? "+" : "") + num1(v);
    const sgc = city.get("SG"), dd89 = ev("dong_da_1789"), exp = ev("ct_hcm_tl_2010");
    const CAL = [H.srcCite("hnd_amlich")], FEST = H.srcCite("wikipedia_vi_festivals");
    out.push({ id: "tet", theme: "occasion", title: t("Tết Nguyên Đán"), blurb: t("The lunar new year: its date, the fields, spring festivals and the way home"),
      next: occ.next, soon: occ.soon, events: ["dong_da_1789", "ct_hcm_tl_2010"],
      steps: !occ.next ? [] : [
        { title: t("Tết {y}", { y }), lens: null, year: null, layers: ["tet"], cam: home,
          facts: [t("Mùng 1 Tết {y} falls on {date}.", { y, date: fmtDate(occ.next) }),
            t("On Tết eve, from 21:00 to 1:00 Vietnam time, the Tết fireworks layer lights up Hà Nội, TP. Hồ Chí Minh, Hải Phòng, Đà Nẵng, Cần Thơ and Huế.")],
          cite: CAL },
        { title: t("A date that moves"), lens: null, year: null, layers: ["tet"], cam: home,
          facts: facts(t("From {y0} to {y1}, mùng 1 Tết falls between {a} and {b} in the solar calendar.", { y0: dates[0].slice(0, 4), y1: dates.at(-1).slice(0, 4), a: dm(md[0]), b: dm(md.at(-1)) }),
            diff.length && t("Vietnam's calendar is reckoned for UTC+7: in {list} its Tết falls a day before China's.", { list: diff.length === 2 ? t("{a} and {b}", { a: diff[0], b: diff[1] }) : diff.join(", ") })),
          cite: [...CAL, H.srcCite("hko_calendar")] },
        C && { title: t("The fields at Tết"), lens: null, year: null, layers: ["seasons"], month: +occ.next.slice(5, 7), cam: home,
          facts: facts(sow("north"), sow("south")), cite: [H.srcCite("usda_ipad_cropcal")] },
        F1.length && { title: t("Spring festivals"), lens: null, year: null, layers: ["festivals"], cam: at(city.get("HN"), 1.4),
          pts: F1.filter((f) => f.x != null).map((f) => ({ x: f.x, y: f.y, name: f.n })),
          facts: [t("{n} of the {m} festivals on this map begin in the first lunar month (tháng Giêng).", { n: F1.length, m: F.length }),
            t("The earliest, from day {d}: {list}.", { d: F1[0].day, list: F1.filter((f) => f.day === F1[0].day).map((f) => f.n).join(", ") })],
          cite: [FEST] },
        dd89 && evStep(dd89, { layers: ["festivals", "battles"], cam: { x: dd89.x, y: dd89.y, z: 3 },
          facts: facts(dated(dd89), dongda && t("{name} is held from day {d} of the first lunar month in {place}.", { name: dongda.n, d: dongda.day, place: dongda.place })),
          cite: [evCite(dd89), FEST] }),
        mig && { title: t("Far from home"), lens: "net_migration_rate", year: null, fit: [mig.hi.a], hl: [mig.hi.a, mig.lo.a],
          facts: [t("Net migration in {y}: highest in {a}, {v} per 1,000 people; lowest in {b}, {w}.", { y: mig.l.year, a: mig.hi.name, v: fmtMig(mig.hi.v), b: mig.lo.name, w: fmtMig(mig.lo.v) }),
            t("Negative: more people left than arrived; moves within a former province are not counted.")],
          cite: [H.srcCite(mig.l.source)] },
        exp && evStep(exp, { layers: ["roads"], cam: at(sgc, 1.8) || home,
          facts: [dated(exp), t("Top speeds are set by law for each kind of road and vehicle (Circular 38/2024/TT-BGTVT).")],
          cite: [evCite(exp), H.srcCite("tt38_2024")] }),
      ].filter(Boolean) });
  }

  // --- Quốc khánh 2/9 ----------------------------------------------------------------------------------------------
  {
    const occ = occasion(fixedDates("09-02", today), today, 14, 3);
    const lm = (D.wonders?.wonders || []).find((w) => w.id === "lm-Q874234"); // Lăng Chủ tịch Hồ Chí Minh
    const M = A.mausoleum;
    const p0 = nat("population", 2010), p1 = nat("population", 2025);
    const urb = (y) => (nat("urban_population", y) && nat("population", y) ? nat("urban_population", y) / nat("population", y) : null);
    const prel = D.N?.series?.population?.status?.["2025"] === "prel" ? ` ${t("(prel.)")}` : "";
    const ind = ev("independence");
    out.push({ id: "quockhanh", theme: "occasion", title: t("National Day, 2 September"), blurb: t("From the August Revolution to Ba Đình, and the country since 2010"),
      next: occ.next, soon: occ.soon, events: ["august_revolution", "nguyen_ends", "independence", "ho_chi_minh_dies"],
      steps: [
        evStep(ev("august_revolution"), { cam: at(city.get("HN"), 2.4) }),
        evStep(ev("nguyen_ends")),
        evStep(ind, { layers: ["wonders"], cam: ind?.x != null ? { x: ind.x, y: ind.y, z: 3.2 } : at(city.get("HN"), 3) }),
        evStep(ev("ho_chi_minh_dies"), { cam: at(city.get("HN"), 2.6) }),
        lm && { title: (lang !== "vi" && lm.name_en) || lm.short || lm.name, lens: null, year: null, layers: ["wonders"], cam: { x: lm.x, y: lm.y, z: 3.4 },
          facts: [t("The mausoleum stands in the centre of Ba Đình Square, where the Declaration of Independence was read on {date}.", { date: fmtDate(`${M.declared}-09-02`) }),
            t("Building began on {a}; it was inaugurated on {b}.", { a: fmtDate(M.start_date), b: fmtDate(M.date) })],
          cite: [art("mausoleum")] },
        p0 && p1 && { title: t("The country since 2010"), lens: "urban", year: null, cam: home,
          facts: facts(t("Population (NSO average): {a} million in {y0}, {b} million in {y1}; this map's series start in {y0}.", { a: num1(p0 / 1000), y0: 2010, b: num1(p1 / 1000), y1: `2025${prel}` }),
            urb(2010) && urb(2025) && t("Urban residents: {a} of the population in {y0}, {b} in {y1} (NSO average population).", { a: pct(urb(2010)), y0: 2010, b: pct(urb(2025)), y1: 2025 })),
          cite: [C_NSO] },
      ].filter(Boolean) });
  }

  // --- 30/4 and reunification, 1975–1976 ----------------------------------------------------------------------------
  {
    const occ = occasion(fixedDates("04-30", today), today, 14, 3);
    const f76 = (D.borders?.frames || []).find((f) => f.id === "1976");
    const k = f76?.kinds || {};
    const sg = city.get("SG");
    const leg = f76?.legal?.find((l) => /^https:/.test(l.url));
    out.push({ id: "thongnhat", theme: "occasion", title: t("30 April and reunification, 1975–1976"), blurb: t("From April 1975 to one country and 38 provinces"),
      next: occ.next, soon: occ.soon, events: ["fall_saigon", "ha_son_binh", "srv_1976", "hcmc_named", "rail_reunification_1976", "provinces_38"],
      steps: [
        evStep(ev("fall_saigon"), { cam: at(sg, 2.6) }),
        evStep(ev("ha_son_binh")),
        evStep(ev("srv_1976"), { cam: home }),
        evStep(ev("hcmc_named"), { cam: at(sg, 2.4) }),
        evStep(ev("rail_reunification_1976"), { layers: ["rail"], cam: home }),
        f76 && { title: t("38 provinces"), lens: null, year: null, cam: home,
          facts: facts(t("From {date} the country had {n} province-level units: {p} provinces and {c} centrally governed cities.", { date: fmtDate(f76.date), n: f76.count, p: k.province, c: k.city }),
            t("The Historical boundaries view draws this map.")),
          cite: [leg ? cite(lang === "vi" ? leg.text_vi : t(leg.text), leg.url) : evCite(ev("provinces_38"))] },
      ].filter(Boolean) });
  }

  // --- The 2025 storm season (IBTrACS, provisional) -----------------------------------------------------------------
  {
    const dis = D.disasters?.typhoons, minKt = dis?.min_kt ?? 34, strongKt = dis?.strong_kt ?? 64;
    const remote = new Set(raw.remote || []), owner = raw.owner || [];
    const land = (s) => s.cells.filter((c) => owner[c] >= 0 && !remote.has(c));
    // the disasters lens's rule: at least tropical-storm strength near the mainland (not only Hoàng Sa / Trường Sa)
    const near = (T.storms || []).map((s, i) => ({ ...s, i })).filter((s) => (s.max_kt || 0) >= minKt && land(s).length);
    const S = near.filter((s) => s.season === 2025);
    const base = near.filter((s) => s.season >= 1980 && s.season <= 2024);
    const nYears = 2024 - 1980 + 1;
    const mon = (s) => +s.date.slice(5, 7);
    const perMonth = (L) => L.reduce((a, s) => (a[mon(s)]++, a), Array(13).fill(0));
    const m25 = perMonth(S), mAvg = perMonth(base).map((v) => v / nYears);
    const provs = (s) => [...new Set(land(s).map((c) => raw.states?.[owner[c]]?.abbr))].filter((a) => byAbbr.has(a));
    const strong = S.filter((s) => s.max_kt >= strongKt);
    const rest = S.filter((s) => s.max_kt < strongKt).sort((a, b) => land(b).length - land(a).length);
    const shown = [...strong, ...rest.slice(0, 1)].sort((a, b) => a.date.localeCompare(b.date));
    const evOf = (s) => events.find((e) => e.storm?.name === s.name && e.storm?.season === s.season);
    const hits = new Map();
    for (const s of S) for (const a of provs(s)) hits.set(a, (hits.get(a) || 0) + 1);
    const top = [...hits].sort((a, b) => b[1] - a[1] || st(a[0]).name.localeCompare(st(b[0]).name, "vi"));
    const topN = top.filter(([, n]) => n >= (top[2]?.[1] ?? 0)).slice(0, 5);
    const busy = mAvg.indexOf(Math.max(...mAvg.slice(1)));
    const C_IB = cite("IBTrACS", IBTRACS);
    out.push({ id: "bao2025", theme: "nature", title: t("The 2025 storm season"), blurb: t("Every storm near Vietnam in 2025 against the 1980–2024 average"),
      events: ["typhoon_bualoi_2025", "central_floods_2025", "typhoon_kalmaegi_2025"],
      steps: !S.length ? [] : [
        { title: t("{n} storms in 2025", { n: S.length }), lens: "disasters", year: 2025, cam: home,
          facts: [t("{n} storms came within 100 km of Vietnam in 2025, {k} of them at typhoon strength (64 kt or more); from 1980 to 2024 the average was {avg} a year.", { n: S.length, k: strong.length, avg: num1(base.length / nYears) }),
            t("IBTrACS marks the 2025 tracks provisional: their positions and winds may still change.")],
          cite: [C_IB] },
        { title: t("Month by month"), lens: "disasters", year: 2025, cam: home,
          facts: [t("2025, by the month each storm first came within 100 km: {list}.", { list: m25.map((n, m) => (n ? t("{m}: {n} (average {a})", { m: mName(m), n, a: num1(mAvg[m]) }) : "")).filter(Boolean).join("; ") }),
            t("The 1980–2024 average peaks in {m}: {v} storms a year.", { m: mName(busy), v: num1(mAvg[busy]) })],
          cite: [C_IB] },
        ...shown.map((s) => {
          const e = evOf(s), p = provs(s);
          return { title: t("{name}, {date}", { name: s.name, date: fmtDate(s.date) }), lens: "disasters", year: 2025, replay: "storm", storm: s.i, fit: p.length ? p : null, cam: home,
            facts: facts(t("{name} first came within 100 km of Vietnam on {date}; its highest wind there: {kt} kt.", { name: s.name, date: fmtDate(s.date), kt: int(s.max_kt) }),
              e ? dated(e) : t("Its 100 km reach covered {hexes} hexes in {n} provinces.", { hexes: int(land(s).length), n: p.length })),
            cite: [C_IB, ...(e ? [evCite(e)] : [])] };
        }),
        topN.length && { title: t("The provinces hit most"), lens: "disasters", year: 2025, fit: topN.map(([a]) => a), hl: topN.map(([a]) => a),
          facts: [t("Most storm passages in 2025: {list}.", { list: topN.map(([a, n]) => `${st(a).name} ${n}`).join(", ") }),
            t("The lens counts storm passages, not damage.")],
          cite: [C_IB] },
      ].filter(Boolean).slice(0, 8) });
  }
  return out;
}
