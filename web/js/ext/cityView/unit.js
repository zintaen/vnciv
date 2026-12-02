// The City View's unit (owner, 2026-12-01): the 34-province frame, one boundary system. The view of any city shows
// the 2025 province (thành phố / tỉnh) that holds it: its NSO 2025 figures (states.json, published for the 34 and
// summed over the merged parts for the years before), and the per-city files (citizens.json, districts.json, kept
// for the 63 former provinces) added up over its former provinces. A figure older than the freshness rule allows
// (lenses.json "freshness": 5 years) is left out. Pure functions over app.data (no DOM).

const MAX_AGE = 5;
const yearVN = () => new Date(Date.now() + 7 * 3600e3).getUTCFullYear();
const yearNum = (y) => parseInt(String(y ?? "").slice(0, 4), 10);

/** The former provinces (cities.json) inside the 2025 province `abbr`. */
export const membersOf = (cities, abbr) => cities.filter((c) => (c.states || [])[0] === abbr);

/**
 * The province as a "city" record the dock and the banner read: states.json's fields, the seat city's place
 * (cell, x, y; its id stays, so #city= links keep working), its former provinces (counties) and its peers among
 * the 34. Figures whose year (years[key]) is more than MAX_AGE years old are dropped.
 */
export function unitCity(app, seat, stateIdx, maxAge = app.data.lenses?.freshness?.max_age_years ?? MAX_AGE) {
  const st = app.data.states?.[stateIdx];
  const abbr = app.w.raw.states[stateIdx]?.abbr;
  if (!st || !abbr) return seat;
  const u = { ...st };
  const cut = yearVN() - maxAge;
  for (const [k, y] of Object.entries(st.years || {})) if (yearNum(y) < cut) delete u[k];
  const members = membersOf(app.data.cities, abbr);
  const peers = app.data.states
    .map((s, i) => ({ s, i }))
    .filter(({ i, s }) => i !== stateIdx && Number.isFinite(s.population))
    .sort((a, b) => Math.abs(Math.log(a.s.population / st.population)) - Math.abs(Math.log(b.s.population / st.population)))
    .slice(0, 5)
    .map(({ i }) => seatOf(app, i)?.id)
    .filter(Boolean);
  return Object.assign(u, {
    id: seat.id, cell: seat.cell, x: seat.x, y: seat.y, name: st.name, full: st.name, unit: true,
    province_old: null, province_new: st.name, states: [abbr], metro: true, capital: members.some((c) => c.capital),
    counties: members.flatMap((c) => c.counties || [c.id]), members: members.map((c) => c.id), peers,
  });
}

/** The city a province's City View opens from: its capital, else its most populous former province. */
export function seatOf(app, stateIdx) {
  const abbr = app.w.raw.states[stateIdx]?.abbr;
  const ms = membersOf(app.data.cities, abbr);
  return ms.find((c) => c.capital) || ms.sort((a, b) => (b.population || 0) - (a.population || 0))[0] || null;
}

/** citizens.json with the unit's entry (id) summed over its former provinces: counts added, shares and figures from
 *  them; rates without counts (households, life expectancy, migration) weighted by population; the specialists by
 *  the file's own rule. Returns a copy; the loaded file is not changed. */
export function unitCitizens(data, unit, cities) {
  if (!data?.cities || !unit.members) return data;
  const rows = unit.members.map((id) => ({ r: data.cities[id], pop: cities.find((c) => c.id === id)?.population || 0 })).filter((x) => x.r);
  if (!rows.length) return data;
  const W = rows.reduce((a, x) => a + x.pop, 0) || 1;
  const wmean = (f) => {
    let s = 0, w = 0;
    for (const x of rows) { const v = f(x.r); if (Number.isFinite(v)) { s += v * x.pop; w += x.pop; } }
    return w ? s / w : null;
  };
  const out = { reliable: rows.every((x) => x.r.reliable !== false) };
  for (const row of Object.keys(data.figures || {})) {
    const keys = Object.keys(rows[0].r[row]?.shares || {});
    const counted = rows.every((x) => x.r[row]?.counts);
    const counts = counted ? Object.fromEntries(keys.map((k) => [k, rows.reduce((a, x) => a + (x.r[row].counts[k] || 0), 0)])) : null;
    const total = counted ? Object.values(counts).reduce((a, v) => a + v, 0) : null;
    const shares = Object.fromEntries(keys.map((k) => [k, counted ? (total ? counts[k] / total : 0) : wmean((r) => r[row]?.shares?.[k])]));
    const n = data.figures[row];
    const figures = Object.fromEntries(keys.map((k) => [k, Math.round((shares[k] || 0) * n)]));
    const diff = n - Object.values(figures).reduce((a, v) => a + v, 0);
    if (diff && keys.length) { const top = keys.reduce((a, k) => (shares[k] > shares[a] ? k : a)); figures[top] += diff; }
    out[row] = { total, counts, shares: Object.fromEntries(keys.map((k) => [k, +(shares[k] || 0).toFixed(3)])), figures };
  }
  out.life_expectancy = wmean((r) => r.life_expectancy);
  if (out.life_expectancy != null) out.life_expectancy = +out.life_expectancy.toFixed(1);
  const mig = (k) => { const v = wmean((r) => r.migration?.[k]); return v == null ? null : +v.toFixed(1); };
  out.migration = { in: mig("in"), out: mig("out"), net: mig("net"), unit: rows[0].r.migration?.unit };
  const R = data.rule || {}, spec = [];
  for (const row of Object.keys(data.figures || {})) {
    for (const [k, s] of Object.entries(out[row].shares)) {
      const nat = data.national?.[row]?.shares?.[k];
      if (!(nat >= 0) || (s < (R.min_share ?? 0.01) && nat < (R.min_share ?? 0.01))) continue;
      const ratio = nat > 0 ? s / nat : null;
      if (ratio != null && (ratio >= (R.specialist_high ?? 1.5) || ratio <= (R.specialist_low ?? 0.67))) spec.push({ row, key: k, share: s, national: nat, ratio: +ratio.toFixed(2) });
    }
  }
  const hi = spec.filter((x) => x.ratio >= 1).sort((a, b) => b.ratio - a.ratio).slice(0, R.max_high ?? 4);
  const lo = spec.filter((x) => x.ratio < 1).sort((a, b) => a.ratio - b.ratio).slice(0, R.max_low ?? 2);
  out.specialists = [...hi, ...lo];
  return { ...data, cities: { ...data.cities, [unit.id]: out } };
}

/** districts.json with the unit's entry (id): measured districts recomputed on the province's own figures (its
 *  value per resident against Vietnam's, the file's min_lq), site districts gathered from its former provinces,
 *  ranked as the file's rule says (the capital first, a site counting 2), the badge the strongest's. A copy. */
export function unitDistricts(data, unit) {
  if (!data?.cities || !unit.members) return data;
  const R = data.rule || {}, cat = new Map((data.catalog || []).map((c) => [c.id, c]));
  const members = unit.members.map((id) => data.cities[id]).filter(Boolean);
  const ds = [];
  for (const c of data.catalog || []) {
    const m = c.measure;
    if (!m || m.startsWith("site:") || !(m in (data.national || {}))) continue;
    const v = unit[m], pop = unit.population;
    if (!Number.isFinite(v) || !(pop > 0) || !(data.national[m] > 0)) continue;
    const lq = v / pop / data.national[m];
    if (lq < (R.min_lq ?? 1.25)) continue;
    const like = members.flatMap((r) => r.districts).find((d) => d.id === c.id)?.text;
    const desc = (c.description || "").replace(/\.$/, "");
    const text = like ? like.replace(/^[\d.]+×/, `${lq.toFixed(1)}×`)
      : `${lq.toFixed(1)}× Vietnam's ${/^[A-Z]{2}/.test(desc) ? desc : desc.charAt(0).toLowerCase() + desc.slice(1)}`;
    ds.push({ id: c.id, lq: +lq.toFixed(2), via: "measure", strength: lq, value: v, text });
  }
  const sites = new Map();
  for (const r of members) for (const d of r.districts) {
    if (d.via !== "site") continue;
    const s = sites.get(d.id);
    if (!s) { sites.set(d.id, { ...d }); continue; }
    const mw = (x) => +(/^([\d,]+) MW of mapped power plants$/.exec(x)?.[1] || "").replace(/,/g, "");
    if (mw(s.text) && mw(d.text)) s.text = `${(mw(s.text) + mw(d.text)).toLocaleString("en-US")} MW of mapped power plants`;
    else if (d.id !== "aerodrome" && !s.text.split(", ").includes(d.text)) s.text = `${s.text}, ${d.text}`;
    s.strength = Math.max(s.strength, d.strength);
  }
  const all = [...ds, ...sites.values()]
    .sort((a, b) => (b.id === "government_plaza") - (a.id === "government_plaza") || b.strength - a.strength)
    .slice(0, R.max_per_city ?? 5);
  const top = all[0];
  const badge = top ? { id: top.id, label: cat.get(top.id)?.badge?.label || top.id, district: top.id, text: top.text } : null;
  return { ...data, cities: { ...data.cities, [unit.id]: { districts: all, badge } } };
}
