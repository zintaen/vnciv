// The city view's search: the area's streets, places and house numbers (web/assets/game/far/<scene>.names.json.gz,
// pipeline/build/game_far.py). The atlas's search box knows cities, provinces and communes, not streets; its two spellings
// of a name (norm: no accents; exact: as typed) are used here. find() is pure: tested by flight.test.mjs.
import { norm, exact } from "../../app/search.js";

const STREET = /^(duong|pho|d) /;
/** The index of a names document ({wards, places, numbers}). */
export function indexOf(doc) {
  const rows = doc.places.map(([name, kind, x, y, ward, alt, head]) => ({ name, kind, x, y, head, ward: doc.wards[ward] || "", n: norm(name), x1: exact(name), alt: alt?.map(norm) }));
  for (const r of rows) { r.sub = norm(r.ward); if (r.kind === "station" && !r.n.startsWith("ga ")) (r.alt ||= []).push(`ga ${r.n}`); } // ("ga Bình Triệu": the map says Bình Triệu)
  const numbers = new Map(Object.entries(doc.numbers).map(([s, l]) => [norm(s).replace(STREET, ""), l.map(([num, x, y]) => ({ num, x, y, street: s }))]));
  return { rows, numbers };
}
const same = (a, b) => a.toLowerCase().replace(/\s/g, "") === b.toLowerCase().replace(/\s/g, "");
/** How well a name answers the query's words: 0 the name itself, 1 its start, 2 a word's start, 3 every word somewhere in
 *  the name and its ward; -1 not at all. */
function rank(n, sub, q, words) {
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  if (` ${n}`.includes(` ${q}`)) return 2;
  const all = ` ${n} ${sub}`;
  return words.every((w) => all.includes(` ${w}`)) && words.some((w) => ` ${n}`.includes(` ${w}`)) ? 3 : -1;
}
/**
 * What a typed text finds: [{name, kind, x, y, ward, head? (a street's, degrees), missing?}], the best first. "66 tôn thất thiệp" finds the house
 * number where OpenStreetMap has it, else the street itself with `missing` = the number that is not on the map.
 */
export function find({ rows, numbers }, text, max = 8) {
  const q0 = norm(text), out = [];
  if (q0.length < 2) return out;
  const m = /^\s*(?:số\s+|so\s+|nhà\s+)?(\d+[^\s,]*)[\s,]+(\D.*)$/i.exec(String(text).normalize("NFC")), num = m?.[1], q1 = m && norm(m[2]).replace(STREET, "");
  const names = (q, x) => {
    const words = q.split(" "), hits = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      let k = rank(r.n, r.sub, q, words);
      if (k !== 0 && r.alt) for (const a of r.alt) { const j = rank(a, r.sub, q, words); if (j >= 0 && (k < 0 || j < k)) k = j; }
      if (k >= 0) hits.push([k - (r.x1.includes(x) ? 0.5 : 0), i, r]); // (typed with its accents: that name first)
    }
    return hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((h) => h[2]); // (then the document's order: the most important first)
  };
  if (num && q1) {
    for (const h of numbers.get(q1) || []) if (same(h.num, num)) out.push({ name: `${h.num} ${h.street}`, kind: "house", x: h.x, y: h.y, ward: "" });
    if (!out.length) for (const r of names(q1, exact(m[2])).filter((r) => r.kind === "street").slice(0, 3)) out.push({ ...r, missing: num });
  }
  const q = q0.replace(STREET, "") || q0;
  for (const r of names(q, exact(text).replace(/^(đường|phố) /, ""))) { if (out.length >= max) break; out.push(r); }
  return out.slice(0, max);
}
export const loadPlaces = async (at, C) => indexOf(await (await import("./farcity.js")).farNames(...at, C));
