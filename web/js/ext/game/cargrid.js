// The vehicles near the player in squares, once a picture: whoever asks who drives at a place looks into a few of them, not
// through all (a rush hour's hundreds, for each walker and each dog). settle(true): nobody of it moves until settle(false);
// in between, and before the first settle, the whole list answers. in(…) gives a superset of who is in the box, in the list's
// own order: the asker's own test on each stays, so the answers are those of the whole list.
const CELL = 12, MANY = 400; // (m a square; a box over more of them than this: the list is quicker)

export function carGrid() {
  let on = false, built = null, n = 0; const cells = new Map(), hit = [];
  const key = (i, j) => i * 65536 + j, at = (v) => Math.floor(v / CELL);
  return {
    settle: (yes) => { on = yes; built = null; },
    in(list, x0, y0, x1, y1) {
      const i0 = at(x0), i1 = at(x1), j0 = at(y0), j1 = at(y1);
      if (!on || !((i1 - i0 + 1) * (j1 - j0 + 1) <= MANY)) return list;
      if (built !== list || n !== list.length) { cells.clear(); list.forEach((a, m) => { const k = key(at(a.x), at(a.y)), l = cells.get(k); if (l) l.push(m); else cells.set(k, [m]); }); built = list; n = list.length; }
      hit.length = 0; for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const l = cells.get(key(i, j)); if (l) for (const m of l) hit.push(m); }
      return hit.sort((a, b) => a - b).map((m) => list[m]);
    },
  };
}
