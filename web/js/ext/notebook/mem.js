// P2 memory map, pure logic: find a commune by its old (before 1 July 2025) or new name, say which 2025 unit an old
// one is in now (former.json: certain only where the resolution gave all its residents to one unit, "sole"; a split
// one asks which part the home is in), and what changed near a place since a year (expressways opened, from
// living_roads.json; the former province's population, from timeline.json). No guessing: unknown stays unknown.

/** Fold for matching: no tone marks, đ → d, lower case, single spaces. */
export const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s*[-–—]\s*/g, "-").replace(/\s+/g, " ").trim();
const RESIDENTS = new Set(["w", "a", "p", "r"]); // shares that carry people (former.json rules.shares; "o" = area only)
const bare = (s) => String(s || "").replace(/^(Tỉnh|Thành phố|Huyện|Quận|Thị xã|Thị trấn|Xã|Phường)\s+/i, "").trim();

/** former = former.json, communes = communes.json → the index the panel searches. */
export function memIndex(former, communes) {
  const units = new Map((communes?.communes || []).map((c) => [c.id, c]));
  const kinds = communes?.kinds || [];
  const old = (former?.former || []).map((f) => ({ code: f[0], name: f[1], district: former.districts[f[2]] || "", province: former.provinces[f[3]] || "", to: f[4] || [], sole: f[5] || null, key: fold(bare(f[1])) }));
  const fresh = [...units.values()].map((c) => ({ c, key: fold(c.n) }));
  const newName = (c) => `${kinds[c.k] || ""} ${c.n}`.trim();
  /** Name search, old units first (where the place was), then the 2025 units; exact names before prefixes before parts. */
  function search(q, n = 12) {
    const k = fold(bare(q));
    if (k.length < 2) return [];
    const rank = (key) => (key === k ? 0 : key.startsWith(k) ? 1 : key.includes(k) ? 2 : 9);
    const a = old.map((o) => [rank(o.key), o]).filter((r) => r[0] < 9).sort((x, y) => x[0] - y[0]).slice(0, n)
      .map(([, o]) => ({ type: "old", code: o.code, label: o.name, sub: [o.district, o.province].filter(Boolean).join(", ") }));
    const b = fresh.map((o) => [rank(o.key), o.c]).filter((r) => r[0] < 9).sort((x, y) => x[0] - y[0]).slice(0, n)
      .map(([, c]) => ({ type: "new", code: c.id, label: newName(c), sub: c.p }));
    return [...a, ...b].slice(0, n);
  }
  /** An old unit → {old, sole (the 2025 unit, when certain), parts (the 2025 units its residents went to)}. */
  function resolve(code) {
    const o = old.find((x) => x.code === code);
    if (!o) return null;
    const parts = [...new Set(o.to.filter((d) => RESIDENTS.has(d[1])).map((d) => d[0]))].map((id) => units.get(id)).filter(Boolean);
    return { old: o, sole: (o.sole && units.get(o.sole)) || null, parts };
  }
  /** The former province (name) a 2025 unit's people came from, when one; via the old units it took in. */
  function formerProvinceOf(newCode) {
    const ps = new Set(old.filter((o) => o.to.some((d) => d[0] === newCode && RESIDENTS.has(d[1]))).map((o) => o.province));
    return ps.size === 1 ? [...ps][0] : null;
  }
  return { search, resolve, unit: (id) => units.get(id) || null, newName, formerProvinceOf };
}

/** Expressway links opened after `year` within `km` of map point (x, y) (5 map units per km): grouped by route name
 *  (infrastructure.json roads carry it) → [{name, year}] newest first. cell(i) → [x, y] of hex i. */
export function roadsSince(livingRoads, infra, cell, x, y, year, km = 25) {
  const names = new Map((infra?.roads || []).map((r) => [`${Math.min(r[0], r[1])}-${Math.max(r[0], r[1])}`, r[3]]));
  const by = new Map(), R = km * 5;
  for (const [a, b, yr] of livingRoads?.links || []) {
    if (yr == null || yr <= year) continue;
    const [ax, ay] = cell(a), [bx, by2] = cell(b);
    if (Math.hypot((ax + bx) / 2 - x, (ay + by2) / 2 - y) > R) continue;
    const name = names.get(`${Math.min(a, b)}-${Math.max(a, b)}`) || "";
    const k = name || `?${yr}`;
    if (!by.has(k) || by.get(k).year > yr) by.set(k, { name, year: yr });
  }
  return [...by.values()].sort((p, q) => q.year - p.year);
}

/** A former province's population then (the first published year ≥ `year`) and in the latest year, from timeline.json
 *  series.population (63 provinces, 2010–) → {from: [year, n], to: [year, n]} or null. geoid: counties.json's. */
export function popTrend(timeline, geoid, year) {
  const s = timeline?.series?.population?.levels?.["63"]?.[geoid];
  if (!s) return null;
  const ys = Object.keys(s).map(Number).filter((y) => s[y] != null).sort((a, b) => a - b);
  if (ys.length < 2) return null;
  const y0 = ys.find((y) => y >= year) ?? ys[0], y1 = ys[ys.length - 1];
  return y0 === y1 ? null : { from: [y0, s[y0]], to: [y1, s[y1]] };
}
/** counties.json geoid of a former province by name ("Tỉnh Hà Giang", "Thành phố Hà Nội", "Thừa Thiên Huế"…). */
export function geoidOf(counties, name) {
  const k = fold(bare(name)).replace(/^tp\. /, "");
  const ix = counties?.columns?.indexOf("name") ?? 1;
  const row = (counties?.rows || []).find((r) => { const n = fold(String(r[ix]).replace(/^TP\. /, "")); return n === k || (k === "hue" && n === "thua thien hue"); });
  return row ? row[0] : null;
}
