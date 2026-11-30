// "Theo dịp / Occasions" chapters (Tết). The same rules as chapters.js and more.js: every number is read from web/data
// at runtime (living.json Tết dates and rice calendar, geo.json festivals, lenses.json). A fact whose data is missing is
// left out; a chapter with fewer than four steps is dropped. Pure (no DOM).
//
// An occasion chapter carries `next` (the ISO date of its next occurrence, Vietnam's calendar day) and `soon` (today is
// inside its window: Tết from 30 days before to 7 days after mùng 1), so the picker can put the current occasion first.
import { tetTable } from "../../core/clock.js";
import { t, lang } from "../../i18n.js";
import { fixed } from "../../format.js";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 864e5;
const cite = (label, url) => ({ label, url });
const facts = (...a) => a.filter(Boolean);
const num1 = (x) => fixed(x, 1);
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

/** H = helpers from chapters.js (at, city, fmtDate, provMean, srcCite). */
export function occasionChapters(D, H) {
  const { at, city, fmtDate } = H;
  const today = vnDay(D.now ?? Date.now());
  const home = { x: null, y: null, z: 0 };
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
    const mig = H.provMean("net_migration_rate");
    const fmtMig = (v) => (v > 0 ? "+" : "") + num1(v);
    const CAL = [H.srcCite("hnd_amlich")], FEST = H.srcCite("wikipedia_vi_festivals");
    out.push({ id: "tet", theme: "occasion", title: t("Tết Nguyên Đán"), blurb: t("The lunar new year: its date, the fields, spring festivals and the way home"),
      next: occ.next, soon: occ.soon,
      steps: !occ.next ? [] : [
        { title: t("Tết {y}", { y }), lens: null, layers: ["tet"], cam: home,
          facts: [t("Mùng 1 Tết {y} falls on {date}.", { y, date: fmtDate(occ.next) }),
            t("On Tết eve, from 21:00 to 1:00 Vietnam time, the Tết fireworks layer lights up Hà Nội, TP. Hồ Chí Minh, Hải Phòng, Đà Nẵng, Cần Thơ and Huế.")],
          cite: CAL },
        { title: t("A date that moves"), lens: null, layers: ["tet"], cam: home,
          facts: facts(t("From {y0} to {y1}, mùng 1 Tết falls between {a} and {b} in the solar calendar.", { y0: dates[0].slice(0, 4), y1: dates.at(-1).slice(0, 4), a: dm(md[0]), b: dm(md.at(-1)) }),
            diff.length && t("Vietnam's calendar is reckoned for UTC+7: in {list} its Tết falls a day before China's.", { list: diff.length === 2 ? t("{a} and {b}", { a: diff[0], b: diff[1] }) : diff.join(", ") })),
          cite: [...CAL, H.srcCite("hko_calendar")] },
        C && { title: t("The fields at Tết"), lens: null, layers: ["seasons"], month: +occ.next.slice(5, 7), cam: home,
          facts: facts(sow("north"), sow("south")), cite: [H.srcCite("usda_ipad_cropcal")] },
        F1.length && { title: t("Spring festivals"), lens: null, layers: ["festivals"], cam: at(city.get("HN"), 1.4),
          pts: F1.filter((f) => f.x != null).map((f) => ({ x: f.x, y: f.y, name: f.n })),
          facts: [t("{n} of the {m} festivals on this map begin in the first lunar month (tháng Giêng).", { n: F1.length, m: F.length }),
            t("The earliest, from day {d}: {list}.", { d: F1[0].day, list: F1.filter((f) => f.day === F1[0].day).map((f) => f.n).join(", ") })],
          cite: [FEST] },
        mig && { title: t("Far from home"), lens: "net_migration_rate", fit: [mig.hi.a], hl: [mig.hi.a, mig.lo.a],
          facts: [t("Net migration in {y}: highest in {a}, {v} per 1,000 people; lowest in {b}, {w}.", { y: mig.l.year, a: mig.hi.name, v: fmtMig(mig.hi.v), b: mig.lo.name, w: fmtMig(mig.lo.v) }),
            t("Negative: more people left than arrived; moves within a former province are not counted.")],
          cite: [H.srcCite(mig.l.source)] },
      ].filter(Boolean) });
  }

  return out;
}
