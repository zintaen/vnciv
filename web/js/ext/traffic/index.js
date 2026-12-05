// Moving traffic: planes on the 30 air arcs, ships on the port lanes, trains on the rail lines (motion_routes.json).
// All of it is illustrative (how many, how fast, when): the toggle and every tooltip say so. Drawn through app.motion
// in world space over the cached map; sprites are painted once, positions go into preallocated arrays (no allocation
// per frame), everything is culled to the view and capped at MAX sprites. With Effects off nothing is drawn: the
// static rail, port and air-route layers already show the same routes.
// On the map as drawn (routes.js; flows/onroad.test.mjs checks it): trains ride the rail layer's own curves (shifted
// beside a road like the layer), ships keep to the sea (hidden on an inland port's land stretch, fading in at the water;
// side offsets shrink near land). Nothing pops: every craft fades in and out at its trip's ends, and the extra planes
// and train cars fade in over the zoom where they start. By night trains show lit windows, ships a deck lamp and
// planes their navigation lights.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { atLen as atLenP, P, polyline, ramp } from "../street/geom.js";
import { SPEED_TRAIN, railNet, railLine, seaLane, seaShips, shipAt } from "./routes.js";
import { glowSprite } from "../flows/pulse.js";
import { waterDrawnAt } from "../../render/art/water.js";
import { roadGround } from "../../render/art/improvements.js";

const MAX = 200;
const FAR_AIRLINES = 4; // out to the region view (hex radius < 6 px): planes only on routes flown by at least this many airlines
const PLANE_PX = 13, SHIP_PX = 9, CAR_PX = 6; // css px at home zoom (scaled up a little when zoomed in)
const SHIP_SIZE = { special: 1, I: 0.85, II: 0.72, III: 0.62 };
const SHIP_COUNT = { special: 3, I: 2 };
const TRAIL = 5; // contrail segments

const NOTE = {
  plane: "Illustrative, not a flight schedule; air routes from Wikipedia's airport articles (2026)",
  ship: "Illustrative ship movement, not real shipping lanes or traffic",
  train: "Illustrative train frequency, not a timetable",
};

// --- sprites (painted once, pointing +x) ---------------------------------------------------------------------------
function sprite(wpx, hpx, paint) {
  const k = 4, c = document.createElement("canvas");
  c.width = wpx * k; c.height = hpx * k;
  const g = c.getContext("2d");
  g.scale(k, k);
  g.lineJoin = "round";
  paint(g, wpx, hpx);
  return c;
}
const SPR = {};
function makeSprites() {
  SPR.plane = sprite(16, 16, (g) => {
    g.beginPath();
    g.moveTo(15, 8); g.lineTo(11, 9); g.lineTo(7, 14.5); g.lineTo(5.5, 14.5); g.lineTo(7.5, 9.2); g.lineTo(3.5, 9.3);
    g.lineTo(2, 11.5); g.lineTo(1, 11.5); g.lineTo(1.8, 8); g.lineTo(1, 4.5); g.lineTo(2, 4.5); g.lineTo(3.5, 6.7);
    g.lineTo(7.5, 6.8); g.lineTo(5.5, 1.5); g.lineTo(7, 1.5); g.lineTo(11, 7); g.closePath();
    g.lineWidth = 1.4; g.strokeStyle = "#1d2a36"; g.stroke();
    g.fillStyle = "#ffffff"; g.fill();
  });
  SPR.ship = sprite(18, 8, (g) => {
    g.beginPath();
    g.moveTo(17, 4); g.lineTo(13, 1); g.lineTo(1.5, 1); g.lineTo(1.5, 7); g.lineTo(13, 7); g.closePath();
    g.lineWidth = 1.2; g.strokeStyle = "#1d2a36"; g.stroke();
    g.fillStyle = "#c8503c"; g.fill();
    g.fillStyle = "#f2f2ee"; g.fillRect(2.5, 2.3, 3.5, 3.4); // bridge
    g.fillStyle = "#3d6f9c"; g.fillRect(7, 2.3, 2.5, 3.4); g.fillRect(10, 2.3, 2.5, 3.4); // containers
  });
  SPR.barge = sprite(14, 6, (g) => {
    g.beginPath(); g.rect(1, 1, 12, 4);
    g.lineWidth = 1; g.strokeStyle = "#2a2418"; g.stroke();
    g.fillStyle = "#8a6a3c"; g.fill();
    g.fillStyle = "#c9b48a"; g.fillRect(3, 2, 7, 2);
  });
  SPR.loco = sprite(12, 6, (g) => {
    g.beginPath(); g.roundRect(1, 1, 10, 4, [1, 2.5, 2.5, 1]);
    g.lineWidth = 1; g.strokeStyle = "#1d2a36"; g.stroke();
    g.fillStyle = "#d8402e"; g.fill();
    g.fillStyle = "#f5d76e"; g.fillRect(8, 2, 1.5, 2);
  });
  const car = (lit) => sprite(12, 6, (g) => {
    g.beginPath(); g.roundRect(1, 1, 10, 4, 1);
    g.lineWidth = 1; g.strokeStyle = "#1d2a36"; g.stroke();
    g.fillStyle = "#2f6db5"; g.fill();
    g.fillStyle = lit ? "#ffd86a" : "#dbe8f5"; // by night: lit windows
    if (lit) for (const x of [2.4, 4.6, 6.8]) g.fillRect(x, 2.2, 1.6, 1.6); else g.fillRect(2.5, 2.3, 7, 1.4);
  });
  SPR.car = car(false); SPR.carLit = car(true);
}

// Scratch output of the samplers (no arrays returned per frame).
let PX = 0, PY = 0, DX = 1, DY = 0;
function atLen(pl, d) { atLenP(pl, d); PX = P.x; PY = P.y; DX = P.dx; DY = P.dy; }
function bez(r, u) {
  const a = 1 - u;
  PX = a * a * r.p0[0] + 2 * a * u * r.c[0] + u * u * r.p1[0];
  PY = a * a * r.p0[1] + 2 * a * u * r.c[1] + u * u * r.p1[1];
  DX = 2 * (a * (r.c[0] - r.p0[0]) + u * (r.p1[0] - r.c[0]));
  DY = 2 * (a * (r.c[1] - r.p0[1]) + u * (r.p1[1] - r.c[1]));
}

export function install(app) {
  const M = app.motion;
  if (!M?.register) return;
  let on = true; // on by default everywhere (Anh, 2026-11-28: no battery saving); a switch in the Map panel
  let model = null, loading = false;

  // Live positions of the sprites drawn last frame, for hover: x, y, radius (world), kind index into `who`.
  const hx = new Float32Array(MAX), hy = new Float32Array(MAX), hr = new Float32Array(MAX);
  const who = new Array(MAX).fill(null);
  let nHit = 0;
  // Planes that drew this frame (for the batched contrails).
  const tp = new Int16Array(MAX), tu = new Float32Array(MAX), ta = new Float32Array(MAX);

  function build(d, infra) {
    const w = app.w, grid = w.grid, R = grid.R;
    const sea = (x, y) => { const c = grid.cellAt(x, y); return c >= 0 && (w.water[c] === 1 || w.water[c] === 2); };
    const sprites = [];
    for (const r of d.air || []) {
      const n = (r.international || r.b === r.airport_b) ? Math.min(2, r.airlines || 1) : Math.min(4, (r.airlines || 1) + (r.rank <= 3 ? 1 : 0)); // fewer on the international arcs (b = the foreign IATA code: the flag is missing from the published file)
      const T = 10 + (r.dist_km || 500) / 45; // seconds per flight, illustrative
      const len = Math.hypot(r.p1[0] - r.p0[0], r.p1[1] - r.p0[1]) * 1.05;
      for (let j = 0; j < n; j++) {
        const back = j % 2 === 1;
        sprites.push({ kind: "plane", j, r, T, len, phase: (j / n + r.rank * 0.137) % 1, back,
          label: back ? `${r.airport_b} → ${r.airport_a}` : `${r.airport_a} → ${r.airport_b}` });
      }
    }
    for (const s of d.sea || []) {
      for (const o of seaShips(s, seaLane(s.pts, sea, R), SHIP_COUNT[s.class] || 1, R)) {
        sprites.push(Object.assign(o, { kind: "ship", s, size: SHIP_SIZE[s.class] || 0.62,
          label: s.seaport && s.seaport !== s.name ? `${s.seaport} · ${s.name}` : s.name }));
      }
    }
    const net = railNet(grid, infra, 0);
    for (const r of d.rail || []) {
      // on the drawn rail (its hex cells through the layer's curves); the hex centres smoothed if the network is missing
      const pl = polyline(net.size && r.cells?.length > 1 ? railLine(grid, r.cells, net) : r.pts.flat());
      const n = r.kind === "main" ? 6 : 2, T = pl.len / SPEED_TRAIN;
      for (let j = 0; j < n; j++) {
        sprites.push({ kind: "train", r, pl, T, phase: (j / n) * 2, main: r.kind === "main",
          label: r.id === "north_south" ? t("North–South railway") : t("Railway {a} – {b}", { a: r.from, b: r.to }) });
      }
    }
    sprites.length = Math.min(sprites.length, MAX);
    // One bounding box per route (a Bézier stays inside its control points' hull), for active().
    const boxes = [];
    const box = (xs, ys) => boxes.push(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    for (const r of d.air || []) box([r.p0[0], r.c[0], r.p1[0]], [r.p0[1], r.c[1], r.p1[1]]);
    for (const r of [...(d.sea || []), ...(d.rail || [])]) box(r.pts.map((p) => p[0]), r.pts.map((p) => p[1]));
    makeSprites();
    return { sprites, boxes: new Float64Array(boxes), ground: roadGround(app.w, infra?.bridges) };
  }
  function ensure() {
    if (model || loading) return;
    loading = true;
    Promise.all([app.loadData("motion_routes"), app.loadData("infrastructure").catch(() => null)]).then(([d, infra]) => {
      if (d?.air) { model = build(d, infra); app.requestDraw(); }
    }).catch((e) => console.error("traffic: motion_routes", e));
  }

  // Draw one sprite centred at world (x, y), heading (dx, dy), css width wpx; ctx in screen device px for this call.
  let F = null; // the frame (motion f): planes, ships and trains pass under icons and labels (app/declutter.js)
  function stamp(ctx, img, x, y, dx, dy, wpx, cam, dpr, alpha) {
    const s = cam.scale, L = Math.hypot(dx, dy) || 1, c = dx / L, si = dy / L;
    if (F?.claim) { const h = wpx / 2 / s; if (!F.claim(x - h, y - h, x + h, y + h, F.PRIORITY.moving)) return; }
    const sx = dpr * (cam.w / 2 + (x - cam.x) * s), sy = dpr * (cam.h / 2 + (y - cam.y) * s);
    const h = (wpx * img.height) / img.width;
    ctx.globalAlpha = alpha;
    ctx.setTransform(dpr * c, dpr * si, -dpr * si, dpr * c, sx, sy);
    ctx.drawImage(img, -wpx / 2, -h / 2, wpx, h);
  }
  function remember(x, y, r, sp) {
    if (nHit >= MAX) return;
    hx[nHit] = x; hy[nHit] = y; hr[nHit] = r; who[nHit] = sp; nHit++;
  }

  // night lights collected while drawing: position, alpha, kind (0 ship, 1 train, 2 plane)
  const GX = new Float32Array(MAX), GY = new Float32Array(MAX), GA = new Float32Array(MAX), GK = new Uint8Array(MAX);
  let nG = 0, night = 0, skyAt = -1e9;
  const GLOW = {};
  const SH = { out: true };
  function light(x, y, a, kind) { if (nG < MAX && night > 0.25) { GX[nG] = x; GY[nG] = y; GA[nG] = a; GK[nG] = kind; nG++; } }

  function draw(ctx, cam, f, tm) {
    nHit = 0; nG = 0;
    if (f.still || !model) return;
    const now = performance.now();
    if (now - skyAt > 1000) {
      skyAt = now;
      night = app.daynight?.on ? 1 - app.daynight.daylight(cam.x, cam.y) : 0;
      if (!GLOW.y) { GLOW.y = glowSprite("#ffd98a"); GLOW.w = glowSprite("#ffffff"); }
    }
    const s = cam.scale, Rpx = app.w.grid.R * s, dpr = f.dpr;
    const zoom = Math.min(2.2, Math.max(1, Math.sqrt(Rpx / 2.3)));
    const v = cam.view(), pad = 40 / s;
    const inView = (x, y) => x > v.x0 - pad && x < v.x1 + pad && y > v.y0 - pad && y < v.y1 + pad;
    const detail = Rpx >= 3; // zoom gate: contrails, full trains
    // Planes per route by zoom: out to the region view one on each route flown by at least 4 airlines (20 of the 55;
    // 6 on a phone's narrow map: 9 routes; all of them read as a swarm over the country), one per route at region
    // zoom, two closer, all up close, each extra one fading in over its zoom; drawn a little smaller far out and never
    // more than 1.3× (they are the biggest sprites on the map and crowded out the country's own life). Illustrative.
    const minAirlines = cam.w < 700 ? 6 : FAR_AIRLINES;
    const sp = model.sprites;
    let nT = 0, drawn = 0;
    ctx.imageSmoothingEnabled = true;
    for (let i = 0; i < sp.length; i++) {
      const o = sp[i];
      if (o.kind === "plane") {
        // the second plane of a route fades in from Rpx 10, the third and fourth from 18, the routes flown by fewer
        // airlines from 6 (no popping as the zoom crosses a threshold)
        const zf = (o.j === 0 ? 1 : o.j === 1 ? ramp(Rpx, 10, 12) : ramp(Rpx, 18, 21)) * (o.r.airlines < minAirlines ? ramp(Rpx, 6, 7.5) : 1);
        if (zf <= 0) continue;
        let u = ((tm / o.T + o.phase) % 1) * 1.12; // 12% of the cycle on the ground
        if (u > 1) continue;
        const a = Math.min(1, u / 0.04, (1 - u) / 0.04) * zf;
        if (o.back) u = 1 - u;
        bez(o.r, u);
        if (!inView(PX, PY)) continue;
        const wpx = PLANE_PX * (Rpx < 3 ? 0.8 : Math.min(zoom, 1.3));
        stamp(ctx, SPR.plane, PX, PY, o.back ? -DX : DX, o.back ? -DY : DY, wpx, cam, dpr, a);
        remember(PX, PY, (wpx * 0.6) / s, o);
        if (detail && !f.moving && nT < MAX) { tp[nT] = i; tu[nT] = u; ta[nT] = a; nT++; }
        light(PX, PY, a, 2);
      } else if (o.kind === "ship") {
        // out to sea and back: 0..1 out, 1..1.1 turn at sea, 1.1..2.1 back, 2.1..2.3 in port (routes.js shipAt)
        const a = shipAt(o, tm, app.w.grid.R, SH);
        if (a <= 0 || !inView(P.x, P.y) || !waterDrawnAt(app.w, P.x, P.y, s, 3 / s)) continue; // (only on water the map draws: the lane was laid on the hex sea)
        const wpx = SHIP_PX * o.size * zoom, out = SH.out;
        stamp(ctx, SPR.ship, P.x, P.y, out ? P.dx : -P.dx, out ? P.dy : -P.dy, wpx, cam, dpr, a);
        remember(P.x, P.y, (wpx * 0.7) / s, o);
        light(P.x, P.y, a, 0);
      } else {
        const c = (tm / o.T + o.phase) % 2, fwd = c < 1, u = fwd ? c : 2 - c;
        const pl = o.pl, head = u * pl.len, carW = (CAR_PX * zoom) / s, sgn = fwd ? 1 : -1;
        atLen(pl, head);
        if (!inView(PX, PY)) continue;
        // two cars far out, all of them (fading in) from Rpx 3
        const cars = o.main ? 5 : 4, cz = ramp(Rpx, 2.5, 3.5);
        const a = Math.min(1, Math.min(head, pl.len - head) / (carW * cars) + 0.1); // fades in and out at the ends
        const car = night > 0.4 ? SPR.carLit : SPR.car;
        for (let k = cars - 1; k >= 0; k--) {
          const ak = k < 2 ? a : a * cz;
          if (ak <= 0) continue;
          atLen(pl, head - sgn * (k + 0.5) * carW * 1.05);
          if (!model.ground(PX, PY)) continue; // (where the rail layer cuts the line off the land: no car over the sea)
          stamp(ctx, k ? car : SPR.loco, PX, PY, sgn * DX, sgn * DY, CAR_PX * zoom * 1.05, cam, dpr, ak);
        }
        atLen(pl, head + sgn * carW * 0.4);
        light(PX, PY, a, 1);
        atLen(pl, head);
        remember(PX, PY, (CAR_PX * zoom * 1.5) / s, o);
      }
      if (++drawn >= MAX) break;
    }
    // Contrails, batched by fade step: one stroke per step for all planes (no per-plane gradient).
    if (nT) {
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cam.w / 2 - cam.x * s), dpr * (cam.h / 2 - cam.y * s));
      ctx.strokeStyle = "#ffffff";
      ctx.lineCap = "round";
      ctx.lineWidth = (1.6 * zoom) / s;
      for (let k = 0; k < TRAIL; k++) {
        ctx.globalAlpha = 0.42 * (1 - k / TRAIL);
        ctx.beginPath();
        for (let j = 0; j < nT; j++) {
          const o = sp[tp[j]], step = Math.min(0.016, (28 * zoom) / s / o.len) / TRAIL * (o.back ? -1 : 1);
          const u0 = tu[j] - step * (k + 0.6), u1 = u0 - step;
          if (u1 < 0 || u1 > 1) continue;
          bez(o.r, u0); ctx.moveTo(PX, PY);
          bez(o.r, u1); ctx.lineTo(PX, PY);
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  // By night (above the night shade, z 91): the lights collected by draw() this frame
  function drawLights(ctx, cam, f, tm) {
    if (!nG || night <= 0.25 || f.still) return;
    const s = cam.scale, dpr = f.dpr, zoom = Math.min(2.2, Math.max(1, Math.sqrt((app.w.grid.R * s) / 2.3)));
    // deck lamps (ships), headlights (trains), blinking navigation lights (planes), added light
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    const na = Math.min(1, (night - 0.25) * 2), blink = Math.sin(tm * 6) > 0.4;
    for (let k = 0; k < nG; k++) {
      const kind = GK[k];
      if (kind === 2 && !blink) continue;
      const g = (kind === 0 ? 9 : kind === 1 ? 8 : 6) * Math.min(zoom, 1.4) * dpr;
      const sxp = dpr * (cam.w / 2 + (GX[k] - cam.x) * s), syp = dpr * (cam.h / 2 + (GY[k] - cam.y) * s);
      ctx.globalAlpha = na * GA[k] * (kind === 2 ? 0.9 : 0.75);
      ctx.drawImage(kind === 2 ? GLOW.w : GLOW.y, sxp - g / 2, syp - g / 2, g, g);
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }
  // Something of ours may be on screen: a route's box meets the view (padded by a sprite).
  function anyVisible() {
    const v = app.cam.view(), b = model.boxes, pad = 40 / app.cam.scale;
    for (let k = 0; k < b.length; k += 4) {
      if (b[k] < v.x1 + pad && b[k + 2] > v.x0 - pad && b[k + 1] < v.y1 + pad && b[k + 3] > v.y0 - pad) return true;
    }
    return false;
  }

  const perf = app.perf ? (app.perf.traffic = []) : [];
  // Battery (same policy as the Living map, ext/motion/index.js): frames capped at 30 fps and paused
  // while the window is unfocused. Between capped frames active() is false so the loop idles; a timer asks for the
  // next frame ~8 ms early and re-checks when it fires (a frame drawn meanwhile by something else counts). Frames the
  // app draws anyway still show the traffic at its own clock, which stops while paused: glyphs hold still.
  const cap = M.frameCap(1000 / 30);
  let clock = 0, clockAt = 0;
  // Before the data arrives: true, so draw() runs and loads it; then only while a route is on screen.
  const running = () => on && (!model || anyVisible()) && !M.idle;
  M.register({
    id: "motion-traffic", z: 88, belowLabels: true,
    active: () => running() && cap.due(),
    draw(ctx, cam, a, f) {
      if (!on) { nHit = 0; return; }
      ensure();
      const now = performance.now();
      if (running()) { clock += clockAt ? Math.min(now - clockAt, 250) : 0; clockAt = now; } else clockAt = 0;
      cap.drew();
      F = f;
      draw(ctx, cam, f, clock / 1000);
      if (!f.still && perf.push(performance.now() - now) > 240) perf.shift();
    },
  });
  M.register({
    id: "motion-traffic-lights", z: 91, belowLabels: true,
    active: () => false, // (frames come from the traffic item)
    draw(ctx, cam, a, f) {
      if (!on || !nG) return;
      const t0 = performance.now();
      drawLights(ctx, cam, f, clock / 1000);
      if (perf.length) perf[perf.length - 1] += performance.now() - t0;
    },
  });

  // Hover: a static layer that draws nothing and hit-tests the sprites drawn last frame.
  app.registerStaticLayer({
    id: "traffic", z: 95, snapshot: false,
    visible: () => on,
    draw() {},
    hit(x, y) {
      if (!M.enabled) return null;
      let best = null, bd = Infinity;
      for (let k = 0; k < nHit; k++) {
        const d = (x - hx[k]) ** 2 + (y - hy[k]) ** 2;
        if (d <= hr[k] * hr[k] && d < bd) { bd = d; best = who[k]; }
      }
      return best;
    },
    tooltip: (o) => `<b>${esc(o.label)}</b><br><span class="muted">${esc(t(NOTE[o.kind]))}</span>`,
  });

  // Debugging handle: the sprites drawn last frame (world km), e.g. to hover one from a test.
  app.traffic = { drawn: () => nHit, at: (k) => (k < nHit ? { x: hx[k], y: hy[k], label: who[k].label, kind: who[k].kind } : null) };

  app.ui?.addMapToggle?.({
    id: "traffic", group: "transport", icon: "✈️", default: true, nature: "illustrative",
    label: t("Moving traffic"),
    title: t("Planes on the air routes, ships at the seaports and trains on the railways. Illustrative, not a flight schedule; air routes from Wikipedia's airport articles (2026). Ship and train frequency are illustrative too. Off with Effects off or reduced motion.") +
      ` ${t("By night: lit train windows and headlights, ships' deck lamps, planes' blinking navigation lights.")}`,
    get: () => on,
    set: (v) => { on = !!v; app.requestDraw(); },
  });
}
