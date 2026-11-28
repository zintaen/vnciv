// Street life at close zoom: illustrative motorbikes on the national roads and small boats on the rivers.
//
// Motorbikes ride the national roads (infrastructure.json road class 1, OpenStreetMap highway=trunk), never the
// expressways (class 0: motorbikes are not allowed on cao tốc), along the same curves the road layer draws
// (geom.js chainRoads), keeping to the right. Boats drift along the bigger rivers of the base map (world.json rivers,
// rank ≤ BOAT_RANK). How many, how fast and where they are is made up (a hash per road chain / river), not traffic
// data: the switch and the tooltips say so. Only from hex radius BIKE_RPX / BOAT_RPX (street zoom), only what is in
// view, at most MAX at once. Drawn through app.motion (30 fps cap, still while the window is unfocused) as a few
// batched strokes per frame from preallocated arrays; nothing with Effects off or reduced motion (the roads and
// rivers are on the map anyway).
import { t } from "../../i18n.js";
import { chainRoads, polyline, atLen, P, hash2 } from "./geom.js";

const MAX = 600; // sprites drawn at most per frame
const BIKE_RPX = 20, BOAT_RPX = 24; // hex radius (css px) from which they show; density rises up to FULL_RPX
const FULL_RPX = 60;
const BIKE_GAP = 0.5, BOAT_GAP = 2.5; // hex radii of road / river per bike / boat at full density
const BIKE_SPEED = 0.45, BOAT_SPEED = 0.1; // hex radii per second (illustrative)
const BOAT_RANK = 6; // rivers of rank ≤ this (1 = biggest) carry boats
const SHIRTS = ["#d8483a", "#2f6db5", "#e9c547", "#3d9a5b", "#f2efe6"]; // riders' raincoats / shirts
const NOTE = { bike: "Illustrative motorbike, not traffic data", boat: "Illustrative boat, not traffic data" };

export function install(app) {
  const M = app.motion;
  if (!M?.register) return;
  const grid = app.w.grid, R = grid.R;
  let on = true, model = null, loading = false, seen = false;

  // per drawn sprite: position, heading, kind (0 bike, 1 boat), colour index — for the batched strokes and hover
  const sx = new Float32Array(MAX), sy = new Float32Array(MAX), hx = new Float32Array(MAX), hy = new Float32Array(MAX);
  const kind = new Uint8Array(MAX), col = new Uint8Array(MAX);
  let n = 0, nBike = 0, hitR = 0;

  // Movers: chain index, phase (0..1 of the chain), speed factor, direction (+1 / −1), rank (0..1: shown when below
  // the zoom's density), colour. One flat set for bikes, one for boats.
  function movers(lines, gap, salt) {
    let total = 0;
    const per = lines.map((pl) => { const k = Math.max(1, Math.round(pl.len / (gap * R))); total += k; return k; });
    const m = { lines, first: new Int32Array(lines.length + 1), phase: new Float32Array(total), speed: new Float32Array(total),
      dir: new Int8Array(total), rank: new Float32Array(total), col: new Uint8Array(total) };
    let k = 0;
    lines.forEach((pl, i) => {
      m.first[i] = k;
      for (let j = 0; j < per[i]; j++, k++) {
        m.phase[k] = (j + hash2(i * 31 + salt, j)) / per[i];
        m.speed[k] = 0.7 + 0.6 * hash2(i, j * 7 + salt);
        m.dir[k] = hash2(i + salt, j * 3) < 0.5 ? 1 : -1;
        m.rank[k] = hash2(j + salt, i * 5);
        m.col[k] = Math.floor(hash2(i * 13, j + salt) * SHIRTS.length);
      }
    });
    m.first[lines.length] = k;
    return m;
  }
  function build(infra) {
    const roads = chainRoads(grid, infra?.roads || [], 1);
    const rivers = (app.w.raw.rivers || []).filter((r) => r.rank <= BOAT_RANK && r.pts?.length >= 4).map((r) => polyline(r.pts));
    model = { bikes: movers(roads, BIKE_GAP, 1), boats: movers(rivers, BOAT_GAP, 2) };
    app.requestDraw();
  }
  function ensure() {
    if (model || loading) return;
    loading = true;
    app.loadData("infrastructure").then(build, (e) => console.warn("street: infrastructure failed to load", e));
  }

  // One set of movers into the sprite arrays; returns false when MAX is reached.
  function place(m, v, pad, density, speed, side, tm, k0) {
    const L = m.lines;
    for (let i = 0; i < L.length; i++) {
      const pl = L[i];
      if (pl.x1 < v.x0 - pad || pl.x0 > v.x1 + pad || pl.y1 < v.y0 - pad || pl.y0 > v.y1 + pad) continue;
      for (let k = m.first[i], e = m.first[i + 1]; k < e; k++) {
        if (m.rank[k] >= density) continue;
        let s = (m.phase[k] * pl.len + m.dir[k] * m.speed[k] * speed * tm) % pl.len;
        if (s < 0) s += pl.len;
        atLen(pl, s);
        const dx = P.dx * m.dir[k], dy = P.dy * m.dir[k];
        const x = P.x - dy * side, y = P.y + dx * side; // keep right (map y points down)
        if (x < v.x0 - pad || x > v.x1 + pad || y < v.y0 - pad || y > v.y1 + pad) continue;
        sx[n] = x; sy[n] = y; hx[n] = dx; hy[n] = dy; kind[n] = k0; col[n] = m.col[k];
        if (++n >= MAX) return false;
      }
    }
    return true;
  }

  function draw(ctx, cam, f, tm) {
    n = 0; nBike = 0;
    const Rpx = R * cam.scale;
    seen = false;
    if (!on || f.still || Rpx < BIKE_RPX) return;
    ensure();
    if (!model) return;
    const s = cam.scale, v = cam.view(), pad = 12 / s;
    const density = Math.min(1, 0.3 + 0.7 * (Rpx - BIKE_RPX) / (FULL_RPX - BIKE_RPX));
    const roadW = Math.min(5.5, Math.max(1.1, Rpx * 0.06)) / s; // the national road's width (improvements.js roadWidths)
    if (app.mapArt?.on?.roads !== false) place(model.bikes, v, pad, density, BIKE_SPEED * R, roadW * 0.28, tm, 0);
    nBike = n;
    if (Rpx >= BOAT_RPX && n < MAX) place(model.boats, v, pad, density, BOAT_SPEED * R, 0.9 / s, tm, 1);
    if (!n) return;
    seen = true;
    // sizes in css px → world
    const bl = Math.min(8, Math.max(3.4, Rpx * 0.1)) / s, bw = Math.min(3.6, Math.max(1.9, Rpx * 0.05)) / s;
    const ol = Math.min(13, Math.max(5.5, Rpx * 0.16)) / s, ow = Math.min(4, Math.max(2.2, Rpx * 0.055)) / s;
    hitR = Math.max(bl, ol);
    ctx.lineCap = "round";
    // shadow / outline under every sprite, then the bodies, then the riders' helmets and the boats' awnings
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = "#1f1810";
    ctx.lineWidth = bw + 1.1 / s;
    capsules(ctx, 0, nBike, bl);
    ctx.lineWidth = ow + 1.1 / s;
    capsules(ctx, nBike, n, ol);
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = bw;
    for (let c = 0; c < SHIRTS.length; c++) {
      ctx.strokeStyle = SHIRTS[c];
      capsules(ctx, 0, nBike, bl, c);
    }
    ctx.strokeStyle = "#8a5a2e"; // wooden hulls
    ctx.lineWidth = ow;
    capsules(ctx, nBike, n, ol);
    ctx.strokeStyle = "#2a2622"; // helmets: a dot a little ahead of the middle
    ctx.lineWidth = bw * 0.8;
    dots(ctx, 0, nBike, bl * 0.12);
    ctx.strokeStyle = "#d9c79a"; // the boat's woven awning, a little aft
    ctx.lineWidth = ow * 0.75;
    ctx.beginPath();
    for (let k = nBike; k < n; k++) {
      ctx.moveTo(sx[k] - hx[k] * ol * 0.2, sy[k] - hy[k] * ol * 0.2);
      ctx.lineTo(sx[k] + hx[k] * ol * 0.05, sy[k] + hy[k] * ol * 0.05);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function capsules(ctx, a, b, len, c = -1) {
    ctx.beginPath();
    const h = len / 2;
    for (let k = a; k < b; k++) {
      if (c >= 0 && col[k] !== c) continue;
      ctx.moveTo(sx[k] - hx[k] * h, sy[k] - hy[k] * h);
      ctx.lineTo(sx[k] + hx[k] * h, sy[k] + hy[k] * h);
    }
    ctx.stroke();
  }
  function dots(ctx, a, b, ahead) {
    ctx.beginPath();
    for (let k = a; k < b; k++) {
      const x = sx[k] + hx[k] * ahead, y = sy[k] + hy[k] * ahead;
      ctx.moveTo(x, y); ctx.lineTo(x + hx[k] * 0.01, y + hy[k] * 0.01);
    }
    ctx.stroke();
  }

  const perf = app.perf ? (app.perf.street = []) : [];
  const cap = M.frameCap(1000 / 30);
  let clock = 0, clockAt = 0;
  const running = () => on && seen && !M.idle;
  M.register({
    id: "street", z: 87,
    active: () => running() && cap.due(),
    draw(ctx, cam, _a, f) {
      const t0 = performance.now();
      if (running()) { clock += clockAt ? Math.min(t0 - clockAt, 250) : 0; clockAt = t0; } else clockAt = 0;
      cap.drew();
      draw(ctx, cam, f, clock / 1000);
      if (n && perf.push(performance.now() - t0) > 240) perf.shift();
    },
  });

  // Hover: a static layer that draws nothing and hit-tests the sprites drawn last frame.
  app.registerStaticLayer({
    id: "street", z: 94, snapshot: false,
    visible: () => on,
    draw() {},
    hit(x, y) {
      if (!M.enabled) return null;
      let best = -1, bd = hitR * hitR;
      for (let k = 0; k < n; k++) {
        const d = (x - sx[k]) ** 2 + (y - sy[k]) ** 2;
        if (d < bd) { bd = d; best = k; }
      }
      return best < 0 ? null : { kind: kind[best] ? "boat" : "bike" };
    },
    tooltip: (o) => `<b>${t(o.kind === "boat" ? "Boat" : "Motorbike")}</b><br><span class="muted">${t(NOTE[o.kind])}</span>`,
  });

  app.street = {
    drawn: () => n,
    at: (k) => (k < n ? { x: sx[k], y: sy[k], kind: kind[k] ? "boat" : "bike" } : null),
    get model() { return model; },
  };

  app.ui?.addMapToggle?.({
    id: "street", group: "transport", icon: "🛵", default: true,
    label: t("Street life"),
    title: t("Motorbikes on the national roads and small boats on the rivers when zoomed in close. Illustrative, not traffic data: the roads are OpenStreetMap's national roads (no motorbikes on expressways), the rivers those of the base map. Off with Effects off or reduced motion."),
    get: () => on,
    set: (v) => { on = !!v; app.requestDraw(); },
  });
}
