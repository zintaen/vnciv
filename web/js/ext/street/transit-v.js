// Schedules from data/transit.json (pipeline/build/ext_transit.py), pure (no DOM): where the North–South trains are at
// a given time, and the metro headway in force. For phase S (2D) and G5d (3D); NOT wired into any layer yet
// (docs/DATA_CONTRACTS.md "Vehicles v2"). transit.test.mjs checks it against the built file.

/** Distance from Hà Nội (km) of train tr (a transit.json rail.trains row) m minutes after 00:00 of its departure day;
 *  null before it leaves or after it arrives. Linear between the listed stations, still while it dwells. */
export function trainKm(rail, tr, m) {
  const st = tr.stops, km = (s) => rail.stations[s].km;
  if (m < st[0][2] || m > st[st.length - 1][1]) return null;
  for (let i = 0; i < st.length; i++) {
    const [s, arr, dep] = st[i];
    if (arr != null && dep != null && m >= arr && m <= dep) return km(s); // dwelling
    const nx = st[i + 1];
    if (nx && dep != null && m >= dep && m <= nx[1]) return km(s) + ((km(nx[0]) - km(s)) * (m - dep)) / (nx[1] - dep);
  }
  return km(st[st.length - 1][0]);
}

/** Whether a schedule row (rail, a metro line, a cable car or ferry) holds on day (YYYY-MM-DD, Vietnam time): inside its
 *  valid {from, to} / valid_from, and not marked expired by the builder. Free-text validity (a year, a season) holds. */
export function validOn(row, day) {
  if (row?.expired) return false;
  const v = row?.valid && typeof row.valid === "object" ? row.valid : {}, from = v.from ?? row?.valid_from, to = v.to;
  return !(day && from && day < from) && !(day && to && day > to);
}
/** The rows of a list (transit.json cable, ferry, metro) that hold on day. */
export const current = (rows, day) => rows.filter((r) => validOn(r, day));

/** Trains on the line at minute m (0–1439) of a day: [{id, dir, km}] (runs that left today or up to 3 days before);
 *  none on a day (YYYY-MM-DD) outside the timetable's validity. */
export function trainsNow(rail, m, day) {
  const out = [];
  if (!validOn(rail, day)) return out;
  for (const tr of rail.trains) for (let d = 0; d <= 3; d++) {
    const k = trainKm(rail, tr, m + 1440 * d);
    if (k != null) { out.push({ id: tr.id, dir: tr.dir, km: k }); break; }
  }
  return out;
}

/** Map position (atlas units) at km along the line: straight between the listed stations (a stand-in until the sim
 *  follows the OSM track of travel.json's rail legs). */
export function kmToXY(rail, km) {
  const s = rail.stations.filter((x) => x.x != null);
  if (km <= s[0].km) return [s[0].x, s[0].y];
  for (let i = 1; i < s.length; i++) if (km <= s[i].km) {
    const f = (km - s[i - 1].km) / (s[i].km - s[i - 1].km);
    return [s[i - 1].x + (s[i].x - s[i - 1].x) * f, s[i - 1].y + (s[i].y - s[i - 1].y) * f];
  }
  const l = s[s.length - 1];
  return [l.x, l.y];
}

const DAY = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const hm = (s) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
/** Whether a "days" spec ("mon-fri", "sat-sun,holidays", "fri", "daily") covers weekday wd (0 = Sunday). */
export function daysCover(spec, wd) {
  if (spec === "daily") return true;
  return spec.split(",").some((p) => {
    const [a, b] = p.split("-");
    const i = DAY.indexOf(a), j = DAY.indexOf(b ?? a);
    if (i < 0) return false;
    for (let k = i; ; k = (k + 1) % 7) { if (k === wd) return true; if (k === j) return false; }
  });
}

/** The service row of a metro line (transit.json metro[i]) for weekday wd, or null. */
export const serviceFor = (line, wd) => line.service.find((s) => daysCover(s.days, wd)) || null;

/** Headway (minutes) at minute m of weekday wd (on day, YYYY-MM-DD, when given: null outside the line's validity): a stated window's, else the row's base headway, else the middle of its
 *  peak range during the usual peaks (illustrative 6:30–9:00, 16:30–19:30); null when closed or not stated. */
export function headwayAt(line, wd, m, day) {
  const s = validOn(line, day) ? serviceFor(line, wd) : null;
  if (!s || m < hm(s.open) || m >= hm(s.close)) return null;
  if (s.windows) {
    const w = s.windows.find(([a, b]) => m >= hm(a) && m < hm(b));
    return w ? w[2] : null;
  }
  const peak = (m >= 390 && m < 540) || (m >= 990 && m < 1170);
  if (peak && s.peak_min) return (s.peak_min[0] + s.peak_min[1]) / 2;
  return s.base_min ?? null;
}
