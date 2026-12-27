// Living land (phase I-2 "lively3", stream land): the country's industry, power, farms, forests, highlands and coast at
// work, at every zoom and without hover. One app.motion item draws it all (30 fps cap, still while the window is
// unfocused, nothing with Effects off or reduced motion, hidden under a lens like the sea and rivers):
//   industry  smoke and steam rising from industrial parks (≥ 100 ha) and coal / gas / oil power plants, carried by the
//             GFS 10 m wind (illustrative plumes: no emission data)                                   land.json plumes
//   power     foam at the spillways of hydro dams (illustrative), wind-turbine rotors on every OpenStreetMap turbine
//             turning with the GFS wind (still below 3 m/s; pace illustrative), solar farms glinting while the sun is
//             up (by the sun's elevation at the view)                          land.json dams, turbines, windfarms, solar
//   farms     salt fields sparkling by day, aquaculture ponds rippling (aerators; illustrative)    land.json salt, ponds
//   canopy    gusts rolling over the forests along the GFS wind (monsoon side when there is no weather file), from
//             national zoom up to where the living map's trees sway one by one (living/sway.js)        world cover
//   mist      morning mist on high ground (≥ MIST_M) where the GFS humidity is high, from 21:00 until the sun is 18° up
//   water     surf foam along the coast by the NOAA WAVEWATCH III wave height (waves.json, when published), and the
//             Mekong's rivers running brown and full in the flood season (living.json flood months)
// LOD: far out the turbines merge into one rotor per ~30 km, small parks and dams drop out, the forest and mist samples
// thin out to a capped lattice; the counts halve in app.motion.lowPower. Debug handle app.land.
import { freshDoc } from "../../core/clock.js";
import { t } from "../../i18n.js";
import { hash01 } from "../../hex.js";
import { COVER } from "../../terrain.js";
import { mapToLonLat, sunState, elevationAt } from "../daynight/sun.js";
import { windField, sampleField } from "../atmos/geo.js";
import { DATA as WEATHER_URL } from "../atmos/index.js";
import { gridAt, foam, mistAmount, rotorOmega, cluster } from "./field.js";
import { farAmount, glowSprite } from "../flows/pulse.js";
import { surfArcs, traceSurfArc } from "../../render/art/water.js";

// waves.json is written by pipeline/live/waves.py; the coordinator turns this on once the weather workflow uploads it
// (until then a fetch would only log a 404). ?land=waves tries it anyway.
const WAVES_LIVE = true; // weather.yml uploads waves.json every 3 h (vnciv-weather-upload accepts it since 2026-11-29)
const WAVES_URL = WEATHER_URL.replace(/now\.json$/, "waves.json");
const MIST_M = 800; // m: high ground that gets morning mist (Sa Pa ~1,550 m, Đà Lạt ~1,500 m, Mộc Châu ~1,050 m)
const TREES_RPX = 22; // living/sway.js SWAY_MIN_RPX: from here the trees sway one by one
const CAP = { canopy: 900, mist: 150 };
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const frac = (v) => v - Math.floor(v);

export function install(app) {
  const M = app.motion;
  if (!M?.register) return;
  const w = app.w, grid = w.grid, R = grid.R, raw = w.raw, water = w.water;
  const on = { industry: true, power: true, farms: false, canopy: true, mist: true, water: true };
  let D = null, loading = false, flood = null, waves = null, wavesTried = false;
  let wantWaves = WAVES_LIVE;
  try { wantWaves ||= (new URLSearchParams(location.search).get("land") || "").split(",").includes("waves"); } catch { /* no location */ }

  // --- data ------------------------------------------------------------------------------------------------------
  let turb = null, farFar = null, farMid = null;
  function ensure() {
    if (D || loading) return;
    loading = true;
    app.loadData("land").then((d) => {
      loading = false;
      if (!d?.plumes) return;
      D = d;
      turb = new Float32Array(d.turbines.length * 3);
      d.turbines.forEach((p, k) => { turb[3 * k] = p[0]; turb[3 * k + 1] = p[1]; turb[3 * k + 2] = 1; });
      for (const f of d.windfarms) d.turbines.push([f[0], f[1]]); // (a plant with no mapped turbines: one rotor)
      farMid = cluster(d.turbines, (x, y) => grid.cellAt(x, y));
      farFar = cluster(d.turbines, (x, y) => Math.floor(x / 150) * 1e4 + Math.floor(y / 150)); // ~30 km blocks
      app.requestDraw();
    }, () => { loading = false; });
    app.loadData("living").then((L) => {
      const f = L?.flood;
      if (!f?.cells) return;
      const cells = new Set(f.cells);
      const rivers = (raw.rivers || []).filter((r) => {
        const p = r.pts || [];
        for (let k = 0; k < p.length; k += 2) if (cells.has(grid.cellAt(p[k], p[k + 1]))) return true;
        return false;
      }).map((r) => r.pts);
      flood = { months: f.months, rivers };
    }, () => {});
  }
  function ensureWaves() {
    if (wavesTried || !wantWaves) return;
    wavesTried = true;
    fetch(WAVES_URL, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.h) setWaves(d); }, () => {});
  }
  function setWaves(d) { waves = d; key = ""; app.requestDraw(); }

  // --- wind (GFS now.json via ext/atmos) ----------------------------------------------------------------------------
  let windDoc = null, field = null;
  const uv = [0, 0];
  function wind(x, y) { // → uv (m/s along map x, y); false when there is no weather file
    const doc = freshDoc(app.atmos?.doc); // stale or missing: neutral (core/clock.js)
    if (doc !== windDoc) { windDoc = doc; field = doc ? windField(doc, raw.width, raw.height, 100) : null; key = ""; }
    if (field && sampleField(field, x, y, uv)) return true;
    uv[0] = uv[1] = 0;
    return false;
  }
  // illustrative monsoon side when there is no weather file (as living/sway.js): north-east Oct–Apr, south-west May–Sep
  const monsoon = (m) => (m >= 10 || m <= 4 ? [-0.86, 0.5] : [0.82, -0.57]);

  // --- clock ------------------------------------------------------------------------------------------------------
  const now = () => app.daynight?.now?.() ?? Date.now();
  let sunMs = -1e12, sunElev = 0, vnHour = 12, month = 1;
  function sky(cam) { // the sun at the view's middle, once a second (the view spans well under an hour of solar time)
    const ms = now();
    if (Math.abs(ms - sunMs) < 1000) return;
    sunMs = ms;
    const [lon, lat] = mapToLonLat(cam.x, cam.y);
    sunElev = elevationAt(lat, lon, sunState(ms));
    const d = new Date(ms + 7 * 3600e3);
    vnHour = d.getUTCHours() + d.getUTCMinutes() / 60;
    month = d.getUTCMonth() + 1;
  }

  // --- view-dependent samples (rebuilt when the camera settles) --------------------------------------------------------
  const nC = CAP.canopy, nMi = CAP.mist;
  const cx = new Float32Array(nC), cy = new Float32Array(nC), cdx = new Float32Array(nC), cdy = new Float32Array(nC), cw = new Float32Array(nC);
  const mx = new Float32Array(nMi), my = new Float32Array(nMi), mrh = new Float32Array(nMi), mph = new Float32Array(nMi);
  let nCan = 0, nMist = 0, mistR = 0, key = "";
  // coast: the smoothed sea shore's broken crests (render/art/water.js surfArcs), each with its wave-height bin
  // (rebuilt once when the coast kinds arrive, ext/water2d: no surf off mangroves and mud)
  let arcs = surfArcs(w), nSeg = arcs.n, segBin = new Int8Array(nSeg).fill(-1);
  const BINS = [0.6, 1.5, 2.7, 4].map(foam); // foam by wave height: < 1 m, < 2 m, < 3.5 m, more
  const binOf = (h) => (h == null || h < 0.25 ? -1 : h < 1 ? 0 : h < 2 ? 1 : h < 3.5 ? 2 : 3);
  let wavesKeyed = null;

  // A jittered power-of-two lattice of cells passing test(i), at most cap: the stride starts from the share of the view's
  // cells expected to pass and halves while too few did (a view that is mostly forest or mostly sea).
  function lattice(v, cap, test, out, share) {
    const g = grid.range(v.x0, v.y0, v.x1, v.y1);
    const cells = (g.r1 - g.r0 + 1) * (g.c1 - g.c0 + 1);
    let st = 1;
    while ((cells * share) / (st * st) > cap) st *= 2;
    for (;;) {
      let n = 0;
      for (let r = g.r0 - (g.r0 % st); r <= g.r1 && n < cap; r += st) {
        for (let c = g.c0 - (g.c0 % st); c <= g.c1 && n < cap; c += st) {
          const i0 = r * grid.cols + c;
          const x = grid.cx(i0) + (hash01(i0, 41) - 0.5) * grid.W * st, y = grid.cy(i0) + (hash01(i0, 42) - 0.5) * grid.H * st;
          const i = grid.cellAt(x, y);
          if (i >= 0 && test(i)) out(n++, x, y, i);
        }
      }
      if (n * 4 >= cap || st === 1) return [n, st];
      st /= 2;
    }
  }
  const forest = (i) => { const c = w.cover[i]; return !water[i] && raw.owner[i] >= 0 && (c === COVER.DECIDUOUS || c === COVER.EVERGREEN || c === COVER.MIXED); };
  const high = (i) => !water[i] && raw.owner[i] >= 0 && raw.elev[i] >= MIST_M;

  function rebuild(cam, lowPower) {
    if (surfArcs(w) !== arcs) { arcs = surfArcs(w); nSeg = arcs.n; segBin = new Int8Array(nSeg).fill(-1); wavesKeyed = undefined; key = ""; }
    const v = cam.view(), s = cam.scale;
    const k = `${s.toFixed(4)}|${Math.round(v.x0 / R)}|${Math.round(v.y0 / R)}|${Math.round(v.x1 / R)}|${Math.round(v.y1 / R)}|${lowPower}|${!!windDoc}|${month}`;
    if (k === key) return;
    key = k;
    const thin = lowPower ? 0.5 : 1;
    const [mo0, mo1] = monsoon(month);
    [nCan] = lattice(v, Math.floor(CAP.canopy * thin), forest, (n, x, y) => {
      cx[n] = x; cy[n] = y;
      let ux = mo0 * 4, uy = mo1 * 4; // m/s
      if (wind(x, y)) { ux = uv[0]; uy = uv[1]; }
      const ws = Math.hypot(ux, uy) || 1;
      cdx[n] = ux / ws; cdy[n] = uy / ws; cw[n] = ws;
    }, 0.12);
    const doc = freshDoc(app.atmos?.doc);
    let st;
    [nMist, st] = doc?.rh ? lattice(v, Math.floor(CAP.mist * thin), high, (n, x, y) => {
      const [lon, lat] = mapToLonLat(x, y);
      mx[n] = x; my[n] = y; mrh[n] = gridAt(doc, doc.rh, lon, lat) ?? 0; mph[n] = hash01(n * 13 + Math.round(x), 7) * TAU;
    }, 0.04) : [0, 1];
    mistR = Math.max(R * 1.4 * Math.sqrt(st), 16 / s);
    if (waves !== wavesKeyed) { // wave height per coast segment: once per file (the coast does not move)
      wavesKeyed = waves;
      for (let q = 0; q < nSeg; q++) {
        if (!waves) { segBin[q] = -1; continue; }
        const p = arcs.start[q] + (arcs.len[q] >> 1), [lon, lat] = mapToLonLat(arcs.x[p] + arcs.nx[p] * R, arcs.y[p] + arcs.ny[p] * R);
        segBin[q] = binOf(gridAt(waves, waves.h, lon, lat));
      }
    }
  }

  // --- sprites ----------------------------------------------------------------------------------------------------
  let steam = null, smoke = null, blob = null;
  function sprite(c0, c1, size = 32) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d"), h = size / 2, gr = g.createRadialGradient(h, h, 0, h, h, h);
    gr.addColorStop(0, c0); gr.addColorStop(0.55, c1); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, size, size);
    return c;
  }
  function sprites() {
    if (steam) return;
    steam = sprite("rgba(250,250,248,0.95)", "rgba(240,242,245,0.45)");
    smoke = sprite("rgba(105,104,108,0.9)", "rgba(130,130,136,0.42)");
    blob = sprite("rgba(255,255,255,0.75)", "rgba(250,252,255,0.35)", 64);
  }

  // --- drawing ----------------------------------------------------------------------------------------------------
  const inView = (x, y, v, pad) => x > v.x0 - pad && x < v.x1 + pad && y > v.y0 - pad && y < v.y1 + pad;
  let drawn = 0;
  const day = () => clamp((sunElev + 4) / 10, 0, 1);

  // Surf: a foam band on the shore breathing with the waves, and crests rolling in from the sea (reach and period by
  // the wave height), in css px at least, so the coast reads from national zoom.
  function drawSurf(ctx, v, s, tm) {
    const near = Math.min(1, (13 - s) / 5); // (as ext/motion's)
    if (!waves) return;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#ffffff";
    const pad = R * 2;
    ctx.lineJoin = "round";
    const bb = arcs.bbox;
    const path = (b, g, d) => {
      ctx.beginPath();
      let any = false;
      for (let k = 0; k < nSeg; k++) {
        if (segBin[k] !== b || (g >= 0 && arcs.group[k] !== g)) continue;
        const o = 4 * k;
        if (bb[o + 2] < v.x0 - pad || bb[o] > v.x1 + pad || bb[o + 3] < v.y0 - pad || bb[o + 1] > v.y1 + pad) continue;
        if (app.islands2d?.covers((bb[o] + bb[o + 2]) / 2, (bb[o + 1] + bb[o + 3]) / 2)) continue; // (an islet drawn from its real outline)
        traceSurfArc(ctx, arcs, k, d, tm);
        any = true;
      }
      if (any) { ctx.stroke(); drawn++; }
    };
    for (let b = 0; b < 4; b++) {
      const F = BINS[b];
      ctx.lineWidth = (F.w + 0.8) / s;
      ctx.globalAlpha = near * F.a * (0.55 + 0.25 * Math.sin((tm * TAU) / F.T));
      path(b, -1, 0.6 / s);
      ctx.lineWidth = (F.w + 0.4) / s;
      for (let g = 0; g < 4; g++) {
        const p = frac(tm / F.T + g / 4); // 0: far out → 1: on the shore
        const d = Math.max(0.4 + 0.5 * F.reach, (4 + 14 * F.reach) / s) * (1 - p); // (crests within the surf zone, ~80-180 m, and at least a few css px: at 0.4-1 km they were lines out in the bay at the city zoom)
        ctx.globalAlpha = near * F.a * Math.sin(p * Math.PI) * 0.9;
        path(b, g, d);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawFlood(ctx, v, s, tm) {
    const mw = flood?.months?.[month];
    if (!mw) return;
    const dash = 7 / s, gap = 9 / s;
    ctx.setLineDash([dash, gap]);
    ctx.lineDashOffset = -((tm * (10 + 14 * mw)) / s % (dash + gap));
    ctx.strokeStyle = "#c79a55";
    ctx.lineWidth = (1.2 + 1.8 * mw) / s;
    ctx.lineCap = "butt";
    ctx.globalAlpha = 0.35 + 0.35 * mw;
    ctx.beginPath();
    const min = 2.5 / s;
    for (const p of flood.rivers) {
      let lx = p[0], ly = p[1], inside = false;
      ctx.moveTo(lx, ly);
      for (let k = 2; k < p.length; k += 2) {
        const x = p[k], y = p[k + 1];
        if (k < p.length - 2 && Math.abs(x - lx) + Math.abs(y - ly) < min) continue;
        ctx.lineTo(x, y);
        inside ||= inView(x, y, v, 0);
        lx = x; ly = y;
      }
      if (inside) drawn++;
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  function patches(ctx, v, s, list, color, alpha, maxHa, rows = false) { // salt / ponds / solar fields as small squares (rows: panel rows)
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    const m = 3 / s;
    let n = 0;
    for (const it of list) {
      const h = Math.max(0.5 * Math.sqrt(Math.min(it[2], maxHa)), m) / 2;
      if (!inView(it[0], it[1], v, h)) continue;
      if (!rows) ctx.rect(it[0] - h, it[1] - h, 2 * h, 2 * h);
      else if (h * s >= 3) for (let r = -0.7; r < 0.8; r += 0.45) ctx.rect(it[0] - h * 0.85, it[1] + h * r, h * 1.7, Math.max(h * 0.12, 0.6 / s));
      n++;
    }
    if (n) { ctx.fill(); drawn += n; }
    ctx.globalAlpha = 1;
  }
  function sparkles(ctx, v, s, list, tm, amount, color, salt) { // glints that come and go
    if (amount < 0.02) return;
    ctx.fillStyle = color;
    const r = 1.6 / s;
    for (let bin = 0; bin < 3; bin++) {
      ctx.globalAlpha = amount * (0.35 + 0.3 * bin);
      ctx.beginPath();
      let any = false;
      for (let k = 0; k < list.length; k++) {
        const it = list[k];
        if (!inView(it[0], it[1], v, r)) continue;
        const q = Math.sin(tm * 0.9 + hash01(k, salt) * TAU);
        if (q < 0.55) continue;
        if (Math.min(2, Math.floor(((q - 0.55) / 0.45) * 3)) !== bin) continue;
        const h = Math.max(0.5 * Math.sqrt(Math.min(it[2], 600)), 2.2 / s) / 2;
        const x = it[0] + (hash01(k, salt + 1) - 0.5) * h, y = it[1] + (hash01(k, salt + 2) - 0.5) * h;
        ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU);
        any = true;
      }
      if (any) ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function ripples(ctx, v, s, list, tm) { // aerator rings on ponds, where a pond is at least 5 css px
    ctx.strokeStyle = "#e8fbff";
    ctx.lineWidth = 1 / s;
    for (let bin = 0; bin < 3; bin++) {
      ctx.globalAlpha = 0.5 - 0.15 * bin;
      ctx.beginPath();
      let any = false;
      for (let k = 0; k < list.length; k++) {
        const it = list[k], h = 0.25 * Math.sqrt(Math.min(it[2], 400));
        if (h * s < 2.5 || !inView(it[0], it[1], v, h)) continue;
        const p = frac(tm * 0.35 + hash01(k, 61));
        if (Math.min(2, Math.floor(p * 3)) !== bin) continue;
        const rr = h * (0.15 + 0.85 * p);
        ctx.moveTo(it[0] + rr, it[1]); ctx.arc(it[0], it[1], rr, 0, TAU);
        any = true;
      }
      if (any) ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawCanopy(ctx, s, Rpx, tm) {
    if (!nCan || Rpx >= TREES_RPX) return;
    const L = clamp(4 + Rpx * 0.6, 4, 14) / s, kk = TAU / 220;
    ctx.strokeStyle = "#f4ffd0";
    ctx.lineWidth = 1.9 / s;
    ctx.lineCap = "round";
    for (let bin = 0; bin < 3; bin++) {
      ctx.globalAlpha = 0.22 + 0.16 * bin;
      ctx.beginPath();
      let any = false;
      for (let k = 0; k < nCan; k++) {
        const dx = cdx[k], dy = cdy[k];
        const wave = Math.sin(tm * (0.5 + 0.08 * Math.min(cw[k], 15)) - (cx[k] * dx + cy[k] * dy) * kk);
        if (wave < 0.55) continue;
        if (Math.min(2, Math.floor(((wave - 0.55) / 0.45) * 3)) !== bin) continue;
        // a crest: across the wind, pushed a little downwind as it brightens
        const push = (wave - 0.55) * L * 0.8, x = cx[k] + dx * push, y = cy[k] + dy * push;
        ctx.moveTo(x - dy * L / 2, y + dx * L / 2);
        ctx.lineTo(x + dy * L / 2, y - dx * L / 2);
        any = true;
      }
      if (any) { ctx.stroke(); drawn++; }
    }
    ctx.globalAlpha = 1;
  }

  function drawDams(ctx, v, s, Rpx, tm) {
    const min = Rpx < 4 ? 300 : Rpx < 10 ? 100 : 30;
    const rr = clamp(Rpx * 0.45, 3, 16) / s;
    ctx.strokeStyle = "#f4fdff";
    ctx.lineWidth = 1.2 / s;
    for (let bin = 0; bin < 3; bin++) {
      ctx.globalAlpha = 0.7 - 0.22 * bin;
      ctx.beginPath();
      let any = false;
      for (let k = 0; k < D.dams.length; k++) {
        const d = D.dams[k];
        if (d[2] < min || !inView(d[0], d[1], v, rr)) continue;
        for (let j = 0; j < 2; j++) {
          const p = frac(tm * 0.7 + hash01(k, 71) + j / 2);
          if (Math.min(2, Math.floor(p * 3)) !== bin) continue;
          const r = rr * (0.2 + 0.8 * p);
          ctx.moveTo(d[0] + r, d[1]); ctx.arc(d[0], d[1], r, 0, TAU);
          any = true;
        }
      }
      if (any) { ctx.stroke(); drawn++; }
    }
    ctx.globalAlpha = 1;
  }

  function drawTurbines(ctx, v, s, Rpx, tm) {
    // one rotor per ~30 km block far out, per hex in between, every turbine only up close (they stand ~300 m apart)
    const list = Rpx < 5 ? farFar : Rpx < 60 ? farMid : turb;
    if (!list) return;
    const single = list === turb;
    const lineW = 1.1 / s;
    let n = 0;
    // masts, then blades (dark outline, then white)
    for (let pass = 0; pass < 3; pass++) {
      ctx.beginPath();
      for (let k = 0; k < list.length; k += 3) {
        const x = list[k], y = list[k + 1], c = list[k + 2];
        const Lpx = single ? clamp(1.1 * s, 4, 16) : Math.max(4, Math.min(12, 4.5 + 1.5 * Math.log2(c + 1), Rpx * 0.45));
        const L = Lpx / s;
        if (!inView(x, y, v, L * 2)) continue;
        if (pass === 0) { ctx.moveTo(x, y); ctx.lineTo(x, y + L * 1.25); n++; continue; }
        let om = 1.4; // no weather file: an illustrative pace
        if (wind(x, y)) om = rotorOmega(Math.hypot(uv[0], uv[1]));
        const a0 = hash01(k, 81) * TAU + om * tm;
        for (let b = 0; b < 3; b++) {
          const a = a0 + (b * TAU) / 3;
          ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L);
        }
      }
      if (pass === 0) { ctx.strokeStyle = "#8d949c"; ctx.lineWidth = lineW; ctx.globalAlpha = 0.9; }
      else if (pass === 1) { ctx.strokeStyle = "#36404a"; ctx.lineWidth = lineW * 2.2; ctx.globalAlpha = 0.45; }
      else { ctx.strokeStyle = "#ffffff"; ctx.lineWidth = lineW; ctx.globalAlpha = 0.95; }
      ctx.lineCap = "round";
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    drawn += n;
  }

  function drawPlumes(ctx, v, s, Rpx, tm, lowPower) {
    sprites();
    const thr = Rpx < 2.2 ? 1.2 : Rpx < 5 ? 0.6 : Rpx < 12 ? 0.25 : 0;
    const puffs = lowPower ? 2 : 3;
    const nightA = 0.45 + 0.55 * day();
    for (let k = 0; k < D.plumes.length; k++) {
      const [x, y, size, kind] = D.plumes[k];
      const wt = kind === 0 ? size / 400 : size ? size / 400 : 0.6;
      if (wt < thr) continue;
      const H = (clamp(14 + Rpx * 1.4, 16, 80) * (0.75 + 0.25 * Math.min(wt, 2) / 2)) / s;
      if (!inView(x, y, v, H * 1.6)) continue;
      let dx = 0, dy = 0, drift = 0.25;
      if (wind(x, y)) {
        const ws = Math.hypot(uv[0], uv[1]);
        if (ws > 0.2) { dx = uv[0] / ws; dy = uv[1] / ws; drift = Math.min(1.4, ws / 6); }
      }
      const img = kind === 1 ? smoke : steam, ph = hash01(k, 91);
      for (let j = 0; j < puffs; j++) {
        const p = frac(tm * 0.11 + ph + j / puffs);
        const r = H * (0.1 + 0.3 * p);
        const px = x + dx * drift * H * p * p + Math.sin(tm * 0.6 + ph * 9 + p * 3) * H * 0.03;
        const py = y - H * p * (1 - 0.35 * Math.min(1, drift)) + dy * drift * H * p * p * 0.5;
        ctx.globalAlpha = 0.75 * nightA * (1 - p) * Math.min(1, p * 5);
        ctx.drawImage(img, px - r, py - r, 2 * r, 2 * r);
      }
      drawn++;
    }
    ctx.globalAlpha = 1;
  }

  function drawMist(ctx, v, tm) {
    if (!nMist) return;
    sprites();
    const r = mistR;
    for (let k = 0; k < nMist; k++) {
      const a = mistAmount(vnHour, sunElev, mrh[k]);
      if (a < 0.02) continue;
      const x = mx[k] + Math.sin(tm * 0.05 + mph[k]) * r * 0.35, y = my[k] + Math.cos(tm * 0.04 + mph[k]) * r * 0.12;
      if (!inView(x, y, v, r)) continue;
      ctx.globalAlpha = 0.3 * a * (0.75 + 0.25 * Math.sin(tm * 0.2 + mph[k]));
      ctx.drawImage(blob, x - r, y - r * 0.6, 2 * r, 1.2 * r);
      drawn++;
    }
    ctx.globalAlpha = 1;
  }

  function draw(ctx, cam, f, tm) {
    drawn = 0;
    ensure();
    if (on.water) ensureWaves();
    sky(cam);
    if (!f.moving) rebuild(cam, f.lowPower);
    const v = cam.view(), s = cam.scale, Rpx = R * s;
    if (on.water) { if (s < 13) drawSurf(ctx, v, s, tm); drawFlood(ctx, v, s, tm); }
    if (D && on.farms) {
      patches(ctx, v, s, D.ponds, "#3f8796", 0.5, 400);
      patches(ctx, v, s, D.salt, "#f1f5f6", 0.65, 600);
      ripples(ctx, v, s, D.ponds, tm);
      sparkles(ctx, v, s, D.salt, tm, day(), "#ffffff", 51);
    }
    if (D && on.power) {
      patches(ctx, v, s, D.solar, "#2a3d66", 0.6, 600);
      patches(ctx, v, s, D.solar, "#7f9cc9", 0.35, 600, true);
      sparkles(ctx, v, s, D.solar, tm, sunElev > 2 ? Math.min(1, Math.sin((sunElev * Math.PI) / 180) * 1.4) : 0, "#fffbe6", 55);
    }
    if (on.canopy) drawCanopy(ctx, s, Rpx, tm);
    if (D && on.power) { drawDams(ctx, v, s, Rpx, tm); drawTurbines(ctx, v, s, Rpx, tm); }
    if (D && on.industry) drawPlumes(ctx, v, s, Rpx, tm, f.lowPower);
    if (on.mist) drawMist(ctx, v, tm);
  }

  // --- the motion item ----------------------------------------------------------------------------------------------
  const perf = app.perf ? (app.perf.land = []) : [];
  const cap = M.frameCap(1000 / 30);
  let clock = 0, clockAt = 0, seen = true;
  const any = () => on.industry || on.power || on.farms || on.canopy || on.mist || on.water;
  const shows = () => any() && !app.state.lens && !app.shownLens?.(); // a lens's data comes first (as the sea and rivers)
  const running = () => shows() && seen && !M.idle;
  M.register({
    id: "land", z: 40, belowLabels: true, // (plumes, rotors, glints never cover a place name)
    active: () => running() && cap.due(),
    draw(ctx, cam, _a, f) {
      if (f.still || !shows()) { seen = true; return; }
      const t0 = performance.now();
      if (running()) { clock += clockAt ? Math.min(t0 - clockAt, 250) : 0; clockAt = t0; } else clockAt = 0;
      cap.drew();
      draw(ctx, cam, f, clock / 1000);
      seen = drawn > 0 || !D; // nothing of ours in view: no frames for us (the next pan or zoom draws and asks again)
      if (perf.push(performance.now() - t0) > 240) perf.shift();
    },
  });

  // Far out (national and region views) the plumes are a few px: the big industrial parks (300 ha or more) and power
  // plants (300 MW or more, or untagged) breathe with a warm glow instead, above the night shade (z 93), each on its
  // own slow beat (illustrative: no output data), fading out as the plumes grow (flows/pulse.js FAR).
  const FAR_HA = 300, FAR_MW = 300;
  const farCap = M.frameCap(1000 / 30);
  let farN = 0, farClock = 0, farAt = 0;
  const farPerf = app.perf ? (app.perf["land-far"] = []) : [];
  const farOn = () => on.industry && shows() && farAmount(R * app.cam.scale) > 0 && !M.idle;
  M.register({
    id: "land-far", z: 93,
    active: () => farOn() && !!D && farN > 0 && farCap.due(),
    draw(ctx, cam, _a, f) {
      farN = 0;
      if (f.still || !D || !on.industry || !shows()) return;
      const Rz = R * cam.scale, far = farAmount(Rz);
      if (far <= 0) return;
      farCap.drew();
      const t0 = performance.now();
      if (farOn()) { farClock += farAt ? Math.min(t0 - farAt, 250) : 0; farAt = t0; } else farAt = 0;
      const tm = farClock / 1000, s = cam.scale, dpr = f.dpr, v = cam.view();
      const nt = 1 - day(), k0 = Math.min(1, Math.sqrt(cam.w / 1100));
      const park = glowSprite(nt > 0.5 ? "#ff9f4a" : "#ff9a3c"), plant = glowSprite(nt > 0.5 ? "#ff7a3a" : "#e0603a");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = nt > 0.5 ? "lighter" : "source-over";
      for (let k = 0; k < D.plumes.length; k++) {
        const [x, y, size, kind] = D.plumes[k];
        if (kind === 0 ? size < FAR_HA : size && size < FAR_MW) continue;
        if (!inView(x, y, v, 30 / s)) continue;
        const wt = Math.min(2.5, (size || 400) / 400), ph = hash01(k, 93) * TAU;
        const g = (5 + 4 * wt) * k0 * Math.sqrt(Math.max(1, Rz / 4)) * (0.9 + 0.15 * Math.sin(tm * 1.1 + ph));
        const sx = cam.w / 2 + (x - cam.x) * s, sy = cam.h / 2 + (y - cam.y) * s;
        ctx.globalAlpha = Math.sqrt(far) * (0.42 + 0.2 * nt) * (0.6 + 0.4 * Math.sin(tm * 0.9 + ph));
        ctx.drawImage(kind ? plant : park, sx - g, sy - g, 2 * g, 2 * g);
        farN++;
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      if (farPerf.push(performance.now() - t0) > 240) farPerf.shift();
    },
  });

  app.land = { get data() { return D; }, get farDrawn() { return farN; }, get waves() { return waves; }, setWaves, drawn: () => drawn, on,
    get samples() { return { canopy: nCan, mist: nMist, surf: segBin.reduce((a, b) => a + (b >= 0), 0) }; } };

  // --- toggles ------------------------------------------------------------------------------------------------------
  const ILL = t("Off with Effects off or reduced motion.");
  const add = (id, icon, label, title) => app.ui?.addMapToggle?.({
    id: `land-${id}`, group: "living", icon, default: on[id], nature: "illustrative", // farms: Everything only (small, mostly illustrative)
    label: t(label), title: `${t(title)}${id === "industry" ? ` ${t("Far out, the biggest parks (300 ha or more) and plants (300 MW or more) breathe with a warm glow instead (illustrative).")}` : ""} ${ILL}`,
    get: () => on[id], set: (val) => { on[id] = !!val; key = ""; app.requestDraw(); },
  });
  add("industry", "🏭", "Factory smoke & steam",
    "Smoke and steam rising from industrial parks (100 ha or more) and coal, gas and oil power plants (OpenStreetMap), carried by the GFS model's wind. The plumes are illustrative: no emission data.");
  add("power", "🌀", "Dams, wind & solar at work",
    "Wind-turbine rotors on every turbine mapped in OpenStreetMap, turning with the GFS model's wind (still below 3 m/s; the pace is illustrative); solar farms glinting while the sun is up; foam at the spillways of hydropower dams (illustrative: no data on gate openings).");
  add("farms", "🧂", "Salt fields & fish ponds",
    "Salt fields sparkling by day and aquaculture ponds with rippling aerators, where OpenStreetMap maps them (many Mekong Delta ponds are not mapped). The motion is illustrative.");
  add("canopy", "🌳", "Wind over the forests",
    "Gusts rolling over the forests along the GFS model's 10 m wind (the monsoon's side when there is no weather file), until the trees sway one by one up close. The pace is illustrative.");
  add("mist", "🌫️", "Morning mist",
    "Mist on high ground (800 m and up: Sa Pa, Mộc Châu, Đà Lạt…) where the GFS model's humidity is 80% or more, from 21:00 until the sun is well up. Illustrative of where mist is likely, not an observation.");
  add("water", "🌊", "Surf & flood-season rivers",
    "Surf foam along the coast by the NOAA WAVEWATCH III model's wave height (when its file is available), and the Mekong's rivers running brown and full in the flood season (July–December). The pace is illustrative.");
}
