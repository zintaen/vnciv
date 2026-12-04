// The OpenStreetMap lakes, reservoirs and ponds of 0.1 km² and more (ext/water2d's lazy chunk; web/assets/map/
// lakes2d.json.gz, pipeline/build/ext_water2d.py): decoded, drawn like the lagoons in the grid's lake colour, and water
// for every layer through w.lakeAt (render/art/water.js landAt) and w.lakePaths (clipLand, fillWater, the city tiles).
import { LAKE_RGB } from "../../render/art/water.js";
import { gunzip } from "../../app/worldbin.js";

const LAKES_URL = "assets/map/lakes2d.json.gz";
const LAKE = `rgb(${LAKE_RGB.join(",")})`, LAKE_RIM = "rgba(214,206,160,.42)", G = 4; // G: the lake index's bucket (map units, 800 m)

// rings (delta-encoded integers × q) → [{xs, ys}] and the Path2D of them all, with the box
function decode(o, q) {
  const P = new Path2D(), rings = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const ring of o.r) {
    const n = ring.length / 2, xs = new Float64Array(n), ys = new Float64Array(n);
    let x = 0, y = 0;
    for (let k = 0; k < n; k++) {
      x += ring[2 * k]; y += ring[2 * k + 1];
      const X = (xs[k] = x / q), Y = (ys[k] = y / q);
      k ? P.lineTo(X, Y) : P.moveTo(X, Y);
      if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
    }
    P.closePath();
    rings.push({ xs, ys });
  }
  return { P, rings, box: [x0, y0, x1, y1] };
}

// The lakes' point test: G-unit buckets, each with the lake edges crossing it and, per lake, whether the bucket's
// middle is inside (even-odd: islands are holes). A point is in a lake when the crossings between it and its bucket's
// middle flip that lake's parity to odd: one Map lookup and a few edges a call.
export function lakeIndex(lakes) {
  const B = new Map(), key = (bx, by) => bx * 65536 + by;
  const at = (bx, by) => { const k = key(bx, by); let b = B.get(k); if (!b) B.set(k, (b = { ids: [], ins: [], e: [] })); return b; };
  const slot = (b, li) => { let j = b.ids.indexOf(li); if (j < 0) { j = b.ids.push(li) - 1; b.ins.push(0); } return j; };
  lakes.forEach((L, li) => {
    for (const { xs, ys } of L.rings) for (let k = 0, j = xs.length - 1; k < xs.length; j = k++) {
      const ax = xs[j], ay = ys[j], bx = xs[k], by = ys[k];
      for (let gx = Math.floor(Math.min(ax, bx) / G); gx <= Math.floor(Math.max(ax, bx) / G); gx++)
        for (let gy = Math.floor(Math.min(ay, by) / G); gy <= Math.floor(Math.max(ay, by) / G); gy++) {
          const b = at(gx, gy);
          b.e.push(ax, ay, bx, by, slot(b, li));
        }
    }
    // the buckets' middles, row by row (a scanline over the lake's edges)
    const [x0, y0, x1, y1] = L.box;
    for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G); gy++) {
      const y = (gy + 0.5) * G, X = [];
      for (const { xs, ys } of L.rings) for (let k = 0, j = xs.length - 1; k < xs.length; j = k++)
        if ((ys[k] > y) !== (ys[j] > y)) X.push(xs[j] + ((xs[k] - xs[j]) * (y - ys[j])) / (ys[k] - ys[j]));
      X.sort((a, b) => a - b);
      for (let gx = Math.floor(x0 / G), m = 0; gx <= Math.floor(x1 / G); gx++) {
        const x = (gx + 0.5) * G;
        while (m < X.length && X[m] < x) m++;
        if (m % 2) { const b = at(gx, gy); b.ins[slot(b, li)] = 1; }
      }
    }
  });
  const side = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax) > 0;
  return (x, y) => {
    const gx = Math.floor(x / G), gy = Math.floor(y / G), b = B.get(key(gx, gy));
    if (!b) return false;
    const cx = (gx + 0.5) * G, cy = (gy + 0.5) * G, par = b.ins.slice(), e = b.e;
    for (let k = 0; k < e.length; k += 5) {
      const ax = e[k], ay = e[k + 1], bx = e[k + 2], by = e[k + 3];
      if (side(ax, ay, bx, by, x, y) !== side(ax, ay, bx, by, cx, cy) && side(x, y, cx, cy, ax, ay) !== side(x, y, cx, cy, bx, by)) par[e[k + 4]] ^= 1;
    }
    return par.includes(1);
  };
}

/** Fetch and decode the lakes; publish w.lakeAt and w.lakePaths; → {draw(ctx, vp, o)} (the static layer), or null. */
export async function loadLakes(app) {
  const w = app.w, r = await fetch(new URL(LAKES_URL, document.baseURI));
  const b = r.ok ? await gunzip(await r.arrayBuffer()) : null;
  const d = b && JSON.parse(new TextDecoder().decode(b));
  if (!d?.lakes) return null;
  const lakes = d.lakes.map((o) => decode(o, d.q || 20));
  // the lakes in view of ctx's (world) transform, at least a device pixel across: {lakes: their Path2D, out: the view's
  // rectangle with them cut out, even-odd} (render/art/water.js clipLand, fillWater); null when none
  let last = null;
  function lakePaths(ctx) {
    const m = ctx.getTransform(), a = m.a, x0 = -m.e / a, y0 = -m.f / m.d, x1 = x0 + ctx.canvas.width / a, y1 = y0 + ctx.canvas.height / m.d;
    const ids = [];
    lakes.forEach((L, i) => { const b = L.box; if (b[2] > x0 && b[0] < x1 && b[3] > y0 && b[1] < y1 && Math.max(b[2] - b[0], b[3] - b[1]) * a >= 1) ids.push(i); });
    if (!ids.length) return null;
    const k = ids.join(",");
    if (last?.k === k && last.x0 <= x0 && last.y0 <= y0 && last.x1 >= x1 && last.y1 >= y1) return last;
    const out = new Path2D(), all = new Path2D(), pad = x1 - x0 + y1 - y0;
    out.rect(x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad);
    for (const i of ids) { out.addPath(lakes[i].P); all.addPath(lakes[i].P); }
    return (last = { k, lakes: all, out, x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad });
  }

  w.lakeAt = lakeIndex(lakes);
  w.lakePaths = lakePaths;
  w.coastV = (w.coastV || 0) + 1; // (the land mask changed: glyph tiles and the road network are rebuilt, ext/islands2d)
  app.invalidate?.();
  return {
    draw(ctx, vp, o) {
      const s = vp.s;
      ctx.lineJoin = "round";
      for (const L of lakes) {
        const b = L.box;
        if (b[2] < vp.x0 || b[0] > vp.x1 || b[3] < vp.y0 || b[1] > vp.y1 || Math.max(b[2] - b[0], b[3] - b[1]) * s < 1.5) continue;
        // a pale grassy-sand rim (its outer half shows), the lake water over it, then a pale waterline (water.js lake shores)
        if (!o.lens) {
          ctx.strokeStyle = LAKE_RIM;
          ctx.lineWidth = Math.max(2.2 / s, 0.3);
          ctx.stroke(L.P);
        }
        ctx.fillStyle = o.lens ? "rgba(120,170,210,.7)" : LAKE;
        ctx.fill(L.P, "evenodd");
        ctx.strokeStyle = "rgba(236,248,246,.7)";
        ctx.lineWidth = 1 / s;
        ctx.stroke(L.P);
      }
    },
  };
}
