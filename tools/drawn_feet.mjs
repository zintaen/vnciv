// What is drawn against what the feet feel, in the street squares: a grid of points STEP m apart, each asked of the code
// the 3D runs (detail/draw.js swims and islesOf, detail/groundpaint.js paintGround on a canvas of points).
//   dryOnWater  the feet find land where water is drawn: one walks on it;  wetOnLand  they swim where land is drawn.
import { polyGrid, riverGrid, inRing, segDist } from "../web/js/core/space.js";
import { paintGround } from "../web/js/ext/game/detail/groundpaint.js";
import { islesOf, paintOf, swims } from "../web/js/ext/game/detail/draw.js";
const STEP = 25;
/** A 2D context that knows of its picture only whether each point of P (px) is painted (no blur: a soft edge is where the hard one was). */
function pointCanvas(P) {
  const on = new Uint8Array(P.length); let path = [], cur = null, clip = null; const kept = [];
  const box = (r) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); b = Math.min(b, r[i + 1]); c = Math.max(c, r[i]); d = Math.max(d, r[i + 1]); } return [a, b, c, d]; };
  const put = (k) => { if (!clip || clip[k]) on[k] = ctx.globalCompositeOperation === "destination-out" ? 0 : 1; };
  const count = (x, y, R) => { let n = 0; for (const { r, b } of R) if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inRing(r, x, y)) n++; return n; };
  const rings = () => path.filter((r) => r.length > 5).map((r) => ({ r, b: box(r) }));
  const inside = (rule) => { const R = rings(); return ([x, y]) => { const n = count(x, y, R); return rule === "evenodd" ? n % 2 === 1 : n > 0; }; };
  const ctx = { globalCompositeOperation: "source-over", lineWidth: 1, save() { kept.push([clip, ctx.globalCompositeOperation, ctx.lineWidth]); }, restore() { [clip, ctx.globalCompositeOperation, ctx.lineWidth] = kept.pop(); }, beginPath() { path = []; cur = null; },
    moveTo(x, y) { path.push((cur = [x, y])); }, lineTo(x, y) { if (cur) cur.push(x, y); else ctx.moveTo(x, y); }, closePath() { cur?.push(cur[0], cur[1]); cur = null; }, rect(x, y, w, h) { path.push([x, y, x + w, y, x + w, y + h, x, y + h, x, y]); cur = null; },
    fillRect() { P.forEach((_, k) => put(k)); }, clip(rule) { const f = inside(rule); clip = P.map((p, k) => (!clip || clip[k]) && f(p)); }, fill(rule) { const f = inside(rule); P.forEach((p, k) => { if (f(p)) put(k); }); },
    stroke() { const w = ctx.lineWidth / 2; for (const r of path) { const b = box(r); P.forEach(([x, y], k) => { if (x < b[0] - w || y < b[1] - w || x > b[2] + w || y > b[3] + w) return; for (let i = 0; i + 3 < r.length; i += 2) if (segDist(x, y, r[i], r[i + 1], r[i + 2], r[i + 3]) <= w) return put(k); }); } } };
  return [ctx, on];
}
/** One square: plan (tiles.js planTile, unpacked), cls (its 8 × 8 classes) → {n, dryOnWater, wetOnLand, at: [[x, y] of the first few]}. */
export function drawnFeet(plan, cls, H = 400) {
  const e = { plan, cls, H }, P = [], o = { n: 0, dryOnWater: 0, wetOnLand: 0, at: [] };
  for (let y = H - STEP / 2; y > -H; y -= STEP) for (let x = STEP / 2 - H; x < H; x += STEP) P.push([x, y]);
  const [ctx, on] = pointCanvas(P.map(([x, y]) => [x + H, H - y])); paintGround(ctx, 2 * H, H, paintOf(e)); // (1 px = 1 m)
  const f = islesOf(plan), W = polyGrid(plan.water || []), holes = (plan.water || []).map((w) => polyGrid(f(w))), R = riverGrid(plan.rivers), own = (x, y) => { let on = R.clear(x, y, 1) < 0; W.each(x, y, x, y, (w) => { on ||= inRing(plan.water[w], x, y) && holes[w].inside(x, y) < 0; }); return on; };
  P.forEach(([x, y], k) => {
    const s = swims(e, x, y); if (s < 0 && e.dryBy.clear(x, y, 1) < 0) return; o.n++; // (on a street over the water; a house's ground counts)
    const c = cls[Math.floor((H - y) / 100) * (H / 50) + Math.floor((x + H) / 100)], water = own(x, y) || (!(c > 1) && !on[k]);
    if (water !== s > 0) { o[water ? "dryOnWater" : "wetOnLand"]++; if (o.at.length < 3) o.at.push([x, y]); }
  });
  return o;
}
