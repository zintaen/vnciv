// Daily schedules of the fictional locals (phase G5b), pure. A day is a list of slots [from, to) in Vietnam clock hours
// covering 0–24 with no gap. Hours with a source: school 6:45–16:30 (HCMC 2025–2026: gates open 6:30, start 7:00–8:00,
// end 16:00–17:00; source hcmc_school_hours), the morning market about 5:00–10:00 and field work 6:00–11:00 and
// 14:00–17:30 (the tiny people's windows, people/plan.js), boats out from dusk (flows.json: they leave at sunset).
// Every other hour is ILLUSTRATIVE (a typical day, not a survey); the dialogue says so.
// place: where G5d puts the person (home | work | market | school | leisure); act: what they are doing.

export const PLACES = ["home", "work", "market", "school", "leisure"];
/** Where a job's "work" is (the world picks a spot of that kind near the person). */
export const WORK_KIND = { factory: "factory", office: "office", trader: "shop", teacher: "school", doctor: "clinic", fisher: "harbour",
  farmer: "field", worker: "street", student: "campus" };

// [start hour, place, act] … ; a slot runs to the next start (the last to 24)
const OFFICE = [[0, "home", "sleep"], [6, "home", "breakfast"], [6.5, "leisure", "coffee"], [7.5, "work", "work"], [11.5, "leisure", "lunch"],
  [13.5, "work", "work"], [17, "leisure", "stroll"], [18.5, "home", "dinner"], [22.5, "home", "sleep"]];
const WEEKDAY = {
  pupil: [[0, "home", "sleep"], [6, "home", "breakfast"], [6.75, "school", "class"], [16.5, "leisure", "play"], [18, "home", "dinner"], [21.5, "home", "sleep"]],
  student: [[0, "home", "sleep"], [6.5, "home", "breakfast"], [7, "school", "lecture"], [11.5, "leisure", "lunch"], [13, "school", "lecture"],
    [17, "leisure", "sport"], [19, "home", "study"], [23, "home", "sleep"]],
  farmer: [[0, "home", "sleep"], [5, "home", "breakfast"], [6, "work", "field"], [11, "home", "rest"], [14, "work", "field"], [17.5, "home", "dinner"], [21, "home", "sleep"]],
  fisher: [[0, "work", "at_sea"], [4.5, "market", "sell_catch"], [7, "home", "sleep"], [15, "home", "mend_nets"], [17.5, "work", "boat_out"]],
  trader: [[0, "home", "sleep"], [4.5, "market", "set_up"], [5, "market", "sell"], [10, "home", "rest"], [13, "work", "mind_shop"], [19, "home", "dinner"], [22, "home", "sleep"]],
  factory: [[0, "home", "sleep"], [5.5, "home", "breakfast"], [6.75, "work", "shift"], [17, "leisure", "stroll"], [19, "home", "dinner"], [22.5, "home", "sleep"]],
  office: OFFICE, teacher: OFFICE, doctor: OFFICE,
  worker: [[0, "home", "sleep"], [5.5, "home", "breakfast"], [6.5, "work", "work"], [11, "leisure", "lunch"], [13, "work", "work"], [17.5, "home", "dinner"], [22, "home", "sleep"]],
  homemaker: [[0, "home", "sleep"], [5.5, "home", "breakfast"], [6, "market", "shop"], [8, "home", "chores"], [16, "market", "shop"], [17, "home", "dinner"], [21.5, "home", "sleep"]],
  retired: [[0, "home", "sleep"], [5, "leisure", "exercise"], [6.5, "market", "shop"], [8, "home", "rest"], [15.5, "leisure", "stroll"], [18, "home", "dinner"], [21, "home", "sleep"]],
};
const REST_DAY = [[0, "home", "sleep"], [6.5, "home", "breakfast"], [7.5, "leisure", "coffee"], [9.5, "market", "shop"], [11, "home", "lunch"],
  [15, "leisure", "stroll"], [18, "home", "dinner"], [22, "home", "sleep"]];
// days off (0 = Sunday): school and offices keep Saturday and Sunday, factories Sunday; markets, fields, boats and
// odd jobs run every day (illustrative)
const OFF = { pupil: [0, 6], student: [0, 6], office: [0, 6], teacher: [0, 6], doctor: [0], factory: [0] };

/** The slots of persona p on weekday dow (0 = Sunday): [{from, to, place, act}]. A per-person shift of −30…+30 min
 *  (from the look seed) moves every boundary except midnight, so a street does not empty at one stroke. */
export function daySchedule(p, dow) {
  const tpl = (OFF[p.job] || []).includes(dow) ? REST_DAY : WEEKDAY[p.job];
  const shift = ((p.look % 5) - 2) * 0.25;
  const starts = tpl.map(([h], i) => (i === 0 ? 0 : Math.min(23.75, Math.max(0.25, h + shift))));
  return tpl.map(([, place, act], i) => ({ from: starts[i], to: i + 1 < tpl.length ? starts[i + 1] : 24, place, act }));
}

const VN = 7 * 36e5;
/** Where persona p is at ms: {from, to, place, act} (Vietnam time). */
export function whereAt(p, ms) {
  const d = new Date(ms + VN), h = d.getUTCHours() + d.getUTCMinutes() / 60;
  return daySchedule(p, d.getUTCDay()).find((s) => h >= s.from && h < s.to);
}
