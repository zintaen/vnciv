// One collision registry for the map's icons (2D now; the 2.5D entity layer can use the same calls): every icon,
// marker or sprite group claims its box before it draws, and draws only when the claim is granted, so icons of
// different layers never sit on each other at any zoom.
//
//   const d = createDeclutter();
//   d.reset(cell)                     a new frame (or a new static render); cell = grid size in the box units
//   d.seed(boxes, p, owner)           boxes [[x0, y0, x1, y1], …] already on the map (labels, static icons)
//   d.claim(x0, y0, x1, y1, p, owner) → true: free, recorded (draw it); false: hide it (or count it into a badge)
//   d.free(x0, y0, x1, y1, p, owner, pmax)  the same test without recording (pmax: boxes above it ignored)
//
// Units are the caller's (the atlas uses map units, so static boxes seed the frame unchanged). A box only collides
// with boxes of another owner (a crowd's figures may touch each other; a layer declutters within itself as it likes)
// of priority >= its own in this frame, and of higher priority from the previous frame: an important icon that draws
// later in the frame still wins (one frame late, invisible for icons that stay put). Priorities: see PRIORITY.
export const PRIORITY = Object.freeze({
  label: 100, // names and plates (in the static map)
  site: 90, // wonders, forts, ports and airports, geo points (static)
  icon: 70, // stationary motion icons: regional architecture, plumes, turbines, festivals
  crowd: 50, // people at markets, in the fields, at the parks
  moving: 30, // vehicles, flows, boats
});

export function createDeclutter() {
  let cell = 1;
  let cur = { b: [], g: new Map() }, prev = { b: [], g: new Map() };
  const key = (gx, gy) => gx * 1048576 + gy;
  function add(T, x0, y0, x1, y1, p, o) {
    const i = T.b.length;
    T.b.push([x0, y0, x1, y1, p, o]);
    for (let gx = Math.floor(x0 / cell), gx1 = Math.floor(x1 / cell); gx <= gx1; gx++) {
      for (let gy = Math.floor(y0 / cell), gy1 = Math.floor(y1 / cell); gy <= gy1; gy++) {
        const k = key(gx, gy), a = T.g.get(k);
        if (a) a.push(i); else T.g.set(k, [i]);
      }
    }
  }
  function hits(T, x0, y0, x1, y1, p, o, strict, pmax = Infinity) {
    for (let gx = Math.floor(x0 / cell), gx1 = Math.floor(x1 / cell); gx <= gx1; gx++) {
      for (let gy = Math.floor(y0 / cell), gy1 = Math.floor(y1 / cell); gy <= gy1; gy++) {
        const a = T.g.get(key(gx, gy));
        if (!a) continue;
        for (const i of a) {
          const q = T.b[i];
          if (q[5] === o || (strict ? q[4] <= p : q[4] < p) || q[4] > pmax) continue;
          if (x0 < q[2] && q[0] < x1 && y0 < q[3] && q[1] < y1) return true;
        }
      }
    }
    return false;
  }
  const d = {
    get count() { return cur.b.length; },
    reset(c = 1) {
      [prev, cur] = [cur, prev];
      cur.b.length = 0;
      cur.g.clear();
      // the previous frame's grid was built for its cell size: rebuild it if the zoom changed
      if (c !== cell) {
        cell = c > 0 ? c : 1;
        const old = prev.b.slice();
        prev.b.length = 0;
        prev.g.clear();
        for (const q of old) add(prev, ...q);
      }
    },
    seed(boxes, p = PRIORITY.label, owner = "static") {
      for (const q of boxes || []) add(cur, q[0], q[1], q[2], q[3], p, owner);
    },
    free: (x0, y0, x1, y1, p = 0, owner = "", pmax = Infinity) => !hits(cur, x0, y0, x1, y1, p, owner, false, pmax) && !hits(prev, x0, y0, x1, y1, p, owner, true, pmax),
    claim(x0, y0, x1, y1, p = 0, owner = "") {
      if (!d.free(x0, y0, x1, y1, p, owner)) return false;
      add(cur, x0, y0, x1, y1, p, owner);
      return true;
    },
  };
  return d;
}
