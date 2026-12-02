// Close-zoom life on the map (illustrative, deterministic per hex): where it goes, and its small sprites.
//   buffalo (trâu)          6% of wet-rice field hexes
//   farmer in a nón lá      5% of wet-rice and terraced field hexes (not those with a buffalo)
//   boat (thuyền)           6% of the land hexes a river crosses, on the river line, along its course
//   ducks (vịt)             a quarter of the delta hexes that have a fish pond (render/art/terrain.js pondSpot)
// Positions are in map units; sprites are painted in R units (1 = the hex radius) like render/art/terrain.js.
import { hash01 } from "../../hex.js";
import { COVER } from "../../terrain.js";
import { fieldArt, isFieldCell, pondSpot } from "../../render/art/terrain.js";

/** The life item of hex i or null: {kind: "buffalo"|"farmer"|"boat"|"ducks", x, y, ang?}. `river` = Map(cell →
 *  [x, y, ang]) from riverSpots(). Rpx: hex radius in css px (field tiles depend on the city tiles drawn). */
export function lifeAt(w, i, river, Rpx = 60) {
  if (w.water[i] || w.raw.owner[i] < 0) return null;
  const g = w.grid, R = g.R, x = g.cx(i), y = g.cy(i);
  const rv = river.get(i);
  if (rv && hash01(i, 803) < 0.06) return { kind: "boat", x: rv[0], y: rv[1], ang: rv[2] };
  if (isFieldCell(w, i, Rpx)) {
    const art = fieldArt(w, i);
    if (art === "paddy" && hash01(i, 801) < 0.06) return { kind: "buffalo", x: x + (hash01(i, 811) - 0.5) * 0.8 * R, y: y + (hash01(i, 812) - 0.3) * 0.6 * R };
    if (art !== "rows" && hash01(i, 802) < 0.05) return { kind: "farmer", x: x + (hash01(i, 813) - 0.5) * 0.8 * R, y: y + (hash01(i, 814) - 0.3) * 0.6 * R };
  }
  const cv = w.cover[i];
  if ((cv === COVER.CROP || cv === COVER.PASTURE) && w.relief[i] === 0 && !w.cityByCell.has(i) && hash01(i, 804) < 0.25) {
    const p = pondSpot(w, i);
    if (p && !p.shrimp) return { kind: "ducks", x: x + p.x * R, y: y + p.y * R };
  }
  return null;
}

/** One spot per land hex a river crosses: the middle of the first river segment in it ([x, y, angle]). */
export function riverSpots(w) {
  const g = w.grid, out = new Map();
  for (const rv of w.raw.rivers || []) {
    const p = rv.pts || [];
    for (let k = 0; k + 3 < p.length; k += 2) {
      const mx = (p[k] + p[k + 2]) / 2, my = (p[k + 1] + p[k + 3]) / 2, c = g.cellAt(mx, my);
      if (c >= 0 && !w.water[c] && !out.has(c)) out.set(c, [mx, my, Math.atan2(p[k + 3] - p[k + 1], p[k + 2] - p[k])]);
    }
  }
  return out;
}
