// Land filled in from the sea after the height models were flown (web/data/game/filled.json, pipeline/build/filled_land.py): the corners of the near tiles' 100 m cells that rise from the old sea bed, and to what height
// (inferred, no measure). The ground (country.js getTile) and the told heights of roads, bridges and railways (detail/archive.js getHeights → core/profile.js toldHeights) rise by the same list. Pure but for `reader`; node: filled.test.mjs.
const G = 64, NONE = { tiles: {} }; // cells a side of a z9 tile (6.4 km)

/** read() → Promise<the file's JSON> → a function that gives it, read once (a failure: nothing is filled, asked again next time). */
export const reader = (read) => { let p = null; return () => (p ??= read().catch((e) => { p = null; console.warn("game: filled land", e); return NONE; })); };

/** Tile t (z9) with its filled corners raised, in place: t.h (dm) and t.up, the rise by corner (dm; none: no `up`). */
export function raise(t, doc) {
  const r = doc.tiles[`${t.x}/${t.y}`]; if (!r || t.G !== G) return t;
  t.up = new Uint8Array(t.h.length); for (let i = 0; i < r.length; i += 3) for (let k = r[i]; k < r[i] + r[i + 1]; k++) { t.h[k] = r[i + 2]; t.up[k] = r[i + 2]; }
  const c = doc.cls?.[`${t.x}/${t.y}`] || []; for (let i = 0; i < c.length; i += 3) t.cls.fill(c[i + 2], c[i], c[i] + c[i + 1]); // (no rice, no pond, no cattle on dredged sand, and no boat over it)
  return t;
}

export const REACH = 3, WIDE = 8 + 2 * REACH + 1; // the corners over a street tile of 800 m and 300 m past it, where its roads' heights are told on
/** The rise (dm) at the corners round street tile x, y (z12), rows from the north, or null: no filled land there. */
export function roundTile(x, y, doc) {
  const out = new Array(WIDE * WIDE).fill(0), at = new Map(); let any = false;
  for (let b = 0; b < WIDE; b++) for (let a = 0; a < WIDE; a++) {
    const i = x * 8 - REACH + a, j = y * 8 - REACH + b, tx = Math.floor(i / G), ty = Math.floor(j / G), r = doc.tiles[`${tx}/${ty}`]; if (!r) continue;
    let m = at.get(r); if (!m) { m = new Map(); for (let q = 0; q < r.length; q += 3) for (let k = r[q]; k < r[q] + r[q + 1]; k++) m.set(k, r[q + 2]); at.set(r, m); }
    const v = m.get((j - ty * G) * (G + 1) + i - tx * G); if (v) { out[b * WIDE + a] = v; any = true; }
  }
  return any ? out : null;
}
