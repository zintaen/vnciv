// Street names over the city (index.js, from s 24), from the street tiles' road graph (OpenStreetMap): each street once
// per tile, on its straightest run, along the street; placed on the settled view (off the map's labels and icons, a name
// not again within REPEAT px) and then only carried along by the camera. Drawn over the 2.5D world and the night shade,
// so they read by night. With them the mapped places (villages, hamlets, small towns: the country tiles' points), and,
// where neither has a name in view, the commune's, so that no view is without one.
import { nightness, sunElevation, mapToLonLat } from "../daynight/sun.js";
import { decodeRoads } from "../../core/roads.js";
import { PRIORITY } from "../../app/declutter.js";

export const NAMES_S = 24;
const REPEAT = 340, MAX = 90, MIN_S = [24, 24, 24, 32, 60, 100, 110], M = 200;
const FONT = 'Be Vietnam Pro, -apple-system, "Segoe UI", system-ui, sans-serif';

/** A street tile's named streets → [{n, cls, x, y (map units), a (rad, −π/2…π/2), L (map units: its straight run)}]. */
export function streetNames(T, cx, cy) {
  if (!T?.core) return [];
  const by = new Map(), H = (T.half_m || 400) + 20, out = [];
  for (const e of decodeRoads(T.core, (c) => c <= 6).edges) {
    if (!e.name) continue;
    let g = by.get(e.name);
    if (!g) by.set(e.name, (g = { cls: 9, p: [] }));
    g.cls = Math.min(g.cls, e.cls);
    for (let i = 0; i < e.pts.length; i += 2) if (Math.abs(e.pts[i]) < H && Math.abs(e.pts[i + 1]) < H) g.p.push([e.pts[i], e.pts[i + 1]]);
  }
  for (const [n, { cls, p }] of by) {
    if (p.length < 2) continue;
    const mx = p.reduce((s, q) => s + q[0], 0) / p.length, my = p.reduce((s, q) => s + q[1], 0) / p.length;
    const c = p.reduce((q, r) => (Math.hypot(r[0] - mx, r[1] - my) < Math.hypot(q[0] - mx, q[1] - my) ? r : q)); // (on the street)
    // the run through c: its points within 15 m of the line to the farthest one that keeps them there
    const near = p.map(([x, y]) => [x - c[0], y - c[1]]).sort((q, r) => Math.hypot(...r) - Math.hypot(...q));
    for (const [dx, dy] of near) {
      const d = Math.hypot(dx, dy);
      if (d < 20) break;
      const u = near.filter(([x, y]) => Math.hypot(x, y) <= d), off = Math.max(...u.map(([x, y]) => Math.abs(x * dy - y * dx) / d));
      if (off > 15) continue;
      const t = u.map(([x, y]) => (x * dx + y * dy) / d), a0 = Math.min(...t), a1 = Math.max(...t), m = (a0 + a1) / 2;
      let a = Math.atan2(-dy, dx);
      if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI;
      out.push({ n, cls, x: cx + (c[0] + (dx / d) * m) / M, y: cy - (c[1] + (dy / d) * m) / M, a, L: (a1 - a0) / M });
      break;
    }
  }
  return out;
}

const PLACE = { city: 14, town: 14, village: 13, hamlet: 12 }, LATIN = /^[\u0000-\u024F\u0300-\u036F\u1E00-\u1EFF]+$/; // (a neighbour's village across the border: no name in another script)

export function namesLayer(app, tiles, on, places) {
  let key = "", placed = [], at = 0;
  app.streetNames = () => placed.length;
  const px = (cls) => PLACE[cls] || (cls <= 1 ? 13 : cls <= 3 ? 12 : 11);
  function place(ctx, cam, f) {
    const v = cam.view(), s = cam.scale, all = [], seen = new Map();
    for (const e of tiles()) for (const q of e.names || []) if (s >= MIN_S[q.cls] && q.x > v.x0 && q.x < v.x1 && q.y > v.y0 && q.y < v.y1) all.push(q);
    all.sort((p, q) => p.cls - q.cls || q.L - p.L);
    placed = [];
    const spots = places(v).filter((p) => PLACE[p[0]] && LATIN.test(p[1]) && p[2] > v.x0 && p[2] < v.x1 && p[3] > v.y0 && p[3] < v.y1).map(([cls, n, x, y]) => ({ cls, n, x, y, a: 0, L: 1e9 }));
    spots.sort((p, q) => PLACE[q.cls] - PLACE[p.cls]);
    all.unshift(...spots);
    for (const q of all) put(q);
    if (!placed.length && s >= 40) { // (the commune under the view's middle, at its own middle or as near it as the view goes)
      const c = app.communes?.at?.(cam.x, cam.y), m = 90 / s;
      if (c) for (const up of [0, 1.2, -1.2, 2.4, -2.4]) if (!placed.length) put({ cls: "town", n: c.n, x: Math.max(v.x0 + 3 * m, Math.min(v.x1 - 3 * m, c.x)), y: Math.max(v.y0 + 1.6 * m, Math.min(v.y1 - m, c.y)) - up * m, a: 0, L: 1e9 });
    }
    function put(q) {
      if (placed.length >= MAX) return;
      ctx.font = `600 ${px(q.cls)}px ${FONT}`;
      const w = ctx.measureText(q.n).width / 2 + 3, h = px(q.cls) * 0.62;
      if (q.L * s < w * 2) return;
      const same = seen.get(q.n) || [];
      if (same.some((p) => Math.hypot(p.x - q.x, p.y - q.y) * s < REPEAT)) return;
      const c = Math.abs(Math.cos(q.a)), d = Math.abs(Math.sin(q.a)), bx = (w * c + h * d) / s, by = (w * d + h * c) / s;
      // (a slanted name's box is mostly empty: tested against the others along it, by circles; against the map's labels by its box)
      const cs = []; for (let t = -w + h; t <= w - h + 0.1; t += h * 1.6) cs.push([q.x + (Math.cos(q.a) * t) / s, q.y + (Math.sin(q.a) * t) / s]);
      if (placed.some((p) => p.cs.some(([x, y]) => cs.some(([X, Y]) => Math.hypot(X - x, Y - y) * s < h + p.h + 1)))) return;
      if (f.declutter && !f.declutter.free(q.x - bx, q.y - by, q.x + bx, q.y + by, PRIORITY.icon, "street-names")) return;
      placed.push({ ...q, cs, h });
      seen.set(q.n, [...same, q]);
    }
  }
  return {
    id: "street-names", z: 97, ambient: false,
    active: () => false,
    draw(ctx, cam, _a, f) {
      if (!on() || cam.scale < NAMES_S) { placed = []; key = ""; return; }
      ctx.save();
      ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
      const k = `${Math.round(cam.x * 4)},${Math.round(cam.y * 4)},${cam.scale.toFixed(1)},${tiles.version()}`, now = performance.now();
      if (k !== key && (!f.moving || now - at > 400)) { key = k; at = now; place(ctx, cam, f); }
      const [lo, la] = mapToLonLat(cam.x, cam.y), night = nightness(sunElevation(la, lo, app.daynight?.now?.() ?? Date.now())) > 0.5;
      ctx.strokeStyle = night ? "rgba(10,14,28,.85)" : "rgba(255,252,242,.92)";
      ctx.fillStyle = night ? "#e9dfc4" : "#3b342b";
      ctx.lineWidth = 3;
      for (const q of placed) {
        const [x, y] = cam.toScreen(q.x, q.y);
        ctx.save();
        ctx.translate(x, y); ctx.rotate(q.a);
        ctx.font = `600 ${px(q.cls)}px ${FONT}`;
        ctx.strokeText(q.n, 0, 0); ctx.fillText(q.n, 0, 0);
        ctx.restore();
      }
      ctx.restore();
    },
  };
}
