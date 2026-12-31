// Which part of a house that reaches over water stands on posts (geom.js massing). The builders mark a house on posts from 2 m² of it over mapped water on (pipeline/build/shore_houses.py);
// where its wall meets land it goes down to the ground like any other: a block on Ninh Kiều's paved quay stood on posts all round, for one corner over the river.
const LEAST = 1.5; // m of wall over the water, in one piece: less is the outline's own noise
/** row: a house [levels, height, x, y, …]; wet(x, y): the water as it is drawn → {wet: m of its walls over water, dry: [[x0, y0, x1, y1], …] the stretches of wall that stand on land} */
export function shoreOf(row, wet) {
  const dry = []; let over = 0;
  for (let i = 2; i + 1 < row.length; i += 2) {
    const j = i + 3 < row.length ? i + 2 : 2, ax = row[i], ay = row[i + 1], bx = row[j], by = row[j + 1], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L)), runs = []; if (L < 0.05) continue;
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, w = !!wet(ax + (bx - ax) * t, ay + (by - ay) * t), q = runs[runs.length - 1]; if (q?.w === w) q.b = k + 1; else runs.push({ w, a: k, b: k + 1 }); }
    for (const r of runs) if (r.w && ((r.b - r.a) * L) / n < LEAST && runs.length > 1) r.w = false;
    let from = null; for (const r of [...runs, { w: true, a: n, b: n }]) { if (!r.w) from ??= r.a; else { if (from != null) dry.push([from, r.a].flatMap((k) => [ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n])); from = null; over += ((r.b - r.a) * L) / n; } }
  }
  let area = 0; for (let i = 2, j = row.length - 2; i + 1 < row.length; j = i, i += 2) area += row[j] * row[i + 1] - row[i] * row[j + 1];
  return { wet: over, dry: area < 0 ? dry.map(([a, b, c, d]) => [c, d, a, b]) : dry }; // (counter-clockwise, as geom.js draws them)
}
/** For the rows that stand on posts: row.dry = [[x0, y0, z0, x1, y1, z1], …], the walls that go down to land, in pieces of 4 m at most, with the ground at their ends; none over water at all: no posts. */
export function shoreFeet(rows, wet, ground) {
  for (const row of rows) if (row.posts) {
    const s = shoreOf(row, wet); if (!s.wet) { row.posts = false; continue; }
    row.dry = s.dry.flatMap(([ax, ay, bx, by]) => { const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 4), p = [...Array(n + 1).keys()].map((k) => { const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n; return [x, y, ground(x, y)]; }); return p.slice(1).map((q, k) => [...p[k], ...q]); });
  }
}
