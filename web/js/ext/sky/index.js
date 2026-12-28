// Night sky (Map → Display → "Night sky", ON by default; needs Day–night): while it is night in the middle of the view,
// the moon at its real phase for the Vietnam date and time (moon.js: Meeus new moons, the Astronomical Almanac's
// low-precision moon; it shows only while it is above the horizon of the view's centre), faint stars over the sea, and
// on the 15th of the lunar month (rằm) a warm glow over the cities; on Trung thu (15/8, the date from seasons.json,
// Hồ Ngọc Đức's tables) a brighter moon and a few lanterns drifting up from the big cities. The phase, the lunar day
// and the moon's position are computed; the stars, the glow and the lanterns are illustrative (the switch says so).
// The moon is drawn in screen space in the sky band under the status chips, as seen facing south (east on the left,
// the waxing moon lit on the right). Cost: a few hundred rects and sprites per frame, drawn on frames the map draws
// anyway; only the Trung thu lanterns ask for frames (30 fps cap, not while the window is unfocused).
// Hidden preview: ?sky=t2026-09-25T20:00 (Vietnam time; also sets the day–night shade to that time).
import { solarOf } from "../../core/clock.js";
import { t } from "../../i18n.js";
import { mapToLonLat } from "../daynight/sun.js";
import { lunarDay, moonState } from "./moon.js";

const STAR_FRAC = 0.07; // share of sea hexes that may carry a star
const STAR_PX2 = 4500; // css px² of screen per star at most (zoom-thinned to this density)
const N_GLOW = 40, N_LANTERN_CITIES = 12, LANTERNS = 5; // cities that glow on rằm / send lanterns on Trung thu

function hash(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
function sprite(r, stops) {
  const c = document.createElement("canvas");
  c.width = c.height = 2 * r;
  const g = c.getContext("2d"), grd = g.createRadialGradient(r, r, 0, r, r, r);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, 2 * r, 2 * r);
  return c;
}

const SKY_S = [0.6, 1.4]; // css px per map unit: whole below, none above
export function install(app) {
  const M = app.motion, w = app.w, grid = w.grid;
  if (!M?.register) return;
  let on = true;
  const q = /^t(\d{4}-\d\d-\d\dT\d\d:\d\d)$/.exec(new URLSearchParams(location.search).get("sky") || "");
  let override = q ? Date.parse(`${q[1]}:00+07:00`) : null;
  if (override != null) app.daynight?.preview?.(override);
  const skyNow = () => override ?? app.daynight?.now?.() ?? Date.now();

  // --- per-minute state ------------------------------------------------------------------------------------------------
  const mo = { fraction: 0, waxing: true, alt: -90, az: 0 };
  let key = NaN, day = 0, trungThu = false, ttDates = null;
  app.loadData("seasons").then((s) => {
    const f = (s?.festivals || []).find((x) => x.month === 8 && x.day === 15);
    ttDates = new Set(Object.values(f ? solarOf(f) : {})); // (computed: core/clock.js)
    for (const d of ttDates) if (lunarDay(Date.parse(`${d}T20:00:00+07:00`)) !== 15) console.warn(`sky: Trung thu ${d} is not lunar day 15 here`);
    key = NaN;
    app.requestDraw();
  }).catch(() => { ttDates = new Set(); });
  function update(ms, cx, cy) {
    // (once a minute or when the view's centre moved ~100 km: no allocation on other frames)
    const k = Math.floor(ms / 6e4) * 1e6 + Math.round(cx / 500) * 1e3 + Math.round(cy / 500);
    if (k === key) return;
    key = k;
    const [lon, lat] = mapToLonLat(cx, cy);
    moonState(ms, lat, lon, mo);
    day = lunarDay(ms);
    trungThu = day === 15 && !!ttDates?.has(new Date(ms + 7 * 36e5).toISOString().slice(0, 10));
  }

  // --- stars: sea hexes, sorted by a random rank so a zoom-thinned draw stops early ------------------------------------
  let sx = null, sy = null, sr = null, ss = null;
  function buildStars() {
    const list = [];
    for (let c = 0; c < grid.size; c++) {
      if ((w.water[c] !== 1 && w.water[c] !== 2) || hash(c, 1) >= STAR_FRAC) continue;
      list.push([hash(c, 2), grid.cx(c) + (hash(c, 3) - 0.5) * grid.R * 1.4, grid.cy(c) + (hash(c, 4) - 0.5) * grid.R * 1.4, hash(c, 5)]);
    }
    list.sort((a, b) => a[0] - b[0]);
    const n = list.length;
    sx = new Float32Array(n); sy = new Float32Array(n); sr = new Float32Array(n); ss = new Float32Array(n);
    list.forEach(([r, x, y, m], k) => { sr[k] = r; sx[k] = x; sy[k] = y; ss[k] = m < 0.9 ? 1 : 1.6; });
  }

  // --- glow and lanterns: the biggest cities -------------------------------------------------------------------------
  let cities = null;
  const glowSpr = sprite(64, [[0, "#ffd89a"], [0.35, "#ffb85a88"], [1, "#ff9a3000"]]);
  const haloSpr = sprite(64, [[0, "#fff6dcff"], [0.18, "#fff1cc66"], [0.5, "#e8e4ff1c"], [1, "#e8e4ff00"]]);
  const lanternSpr = (() => { // a red paper lantern with a candle-lit middle and a faint halo
    const c = sprite(12, [[0, "#ffd27a"], [0.22, "#f0603a"], [0.42, "#c8281eee"], [0.55, "#ff8a3a44"], [1, "#ff8a3a00"]]);
    return c;
  })();

  // --- the moon's place: the sky band under the status chips ----------------------------------------------------------
  let bandTop = 120;
  const measure = () => {
    const c = document.getElementById("conditions"), tb = document.getElementById("topbar");
    const cb = c && c.childElementCount ? c.getBoundingClientRect().bottom : 0;
    bandTop = Math.max(cb, tb ? tb.getBoundingClientRect().bottom : 0) + 34;
  };
  addEventListener("resize", measure);
  const cond = document.getElementById("conditions");
  if (cond && window.ResizeObserver) new ResizeObserver(measure).observe(cond);
  setTimeout(measure, 0);

  const cap = M.frameCap(1000 / 30);
  const perf = app.perf ? (app.perf.sky = []) : [];
  let clock = 0, clockAt = 0, lanternsShown = false;
  const running = () => on && lanternsShown && !M.idle;

  function draw(ctx, cam, f) {
    lanternsShown = false;
    if (!on || !app.daynight?.on) return;
    const v = cam.view(), cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2;
    const night = 1 - (app.daynight.daylight?.(cx, cy) ?? 1);
    // the sky belongs to the country and region views: closer in, the map looks straight down at a town, and a moon that
    // stays at one place on the screen over it reads as a fault (gone by the province view, s 1.5)
    const high = Math.max(0, Math.min(1, (SKY_S[1] - cam.scale) / (SKY_S[1] - SKY_S[0])));
    if (night < 0.05 || !(high > 0)) return;
    const t0 = performance.now();
    update(skyNow(), cx, cy);
    const s = cam.scale, Rpx = grid.R * s, W = f.cssW, H = f.cssH, hw = W / 2, hh = H / 2;
    const nf = Math.min(1, (night - 0.05) / 0.6) * high;
    const ram = day === 15;
    ctx.save();
    ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);

    // stars over the sea
    if (!sx) buildStars();
    const keep = Math.min(1, (2.6 * Rpx * Rpx) / (STAR_PX2 * STAR_FRAC));
    const dl = app.daynight.daylight;
    ctx.beginPath();
    for (let k = 0; k < sr.length && sr[k] < keep; k++) {
      const x = sx[k], y = sy[k];
      if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1 || dl(x, y) > 0.4) continue;
      const z = ss[k];
      ctx.rect(hw + (x - cam.x) * s - z / 2, hh + (y - cam.y) * s - z / 2, z, z);
    }
    ctx.fillStyle = "#f4f1e4";
    ctx.globalAlpha = 0.42 * nf * (ram ? 0.75 : 1); // (a full moon washes out the faint stars a little)
    ctx.fill();

    // rằm: a warm glow over the cities (national to region zoom)
    const gz = Math.max(0, Math.min(1, (40 - Rpx) / 25));
    if (ram && gz > 0) {
      cities ||= [...(app.state.cities || [])].filter((c) => c.population > 0).sort((a, b) => b.population - a.population).slice(0, N_GLOW);
      const zf = Math.min(2.2, Math.max(1, Math.sqrt(Rpx / 2)));
      for (let i = 0; i < cities.length; i++) {
        const c = cities[i], r = (8 + 16 * Math.sqrt(c.population / cities[0].population)) * zf;
        const x = hw + (c.x - cam.x) * s, y = hh + (c.y - cam.y) * s;
        if (x < -r || x > W + r || y < -r || y > H + r) continue;
        ctx.globalAlpha = (trungThu ? 0.3 : 0.16) * nf * gz;
        ctx.drawImage(glowSpr, x - r, y - r, 2 * r, 2 * r);
        if (!trungThu || i >= N_LANTERN_CITIES) continue;
        // Trung thu: lanterns rising from the city and fading (illustrative)
        lanternsShown = true;
        const tm = f.still ? 0 : clock / 1000;
        for (let j = 0; j < LANTERNS; j++) {
          const h1 = hash(i, j), h2 = hash(j, i + 7);
          const p = (tm * (0.03 + 0.03 * h2) + h1) % 1;
          const lx = x + (h2 - 0.5) * r * 1.6 + Math.sin(tm * 0.7 + j) * 3, ly = y - r * 0.4 - p * r * 3.2;
          ctx.globalAlpha = Math.min(0.85, 1.6 * Math.sin(Math.PI * p)) * nf * gz;
          ctx.drawImage(lanternSpr, lx - 5, ly - 5, 10, 10);
        }
      }
    }

    // the moon, while it is up: as seen facing south (east on the left), higher in the sky = higher on screen
    if (mo.alt > -0.5) {
      const r = (W < 600 ? 10 : 13) * (trungThu ? 1.25 : ram ? 1.12 : 1);
      const mx = Math.max(r * 3, Math.min(W - r * 3, W * (0.5 - 0.4 * Math.sin(mo.az * Math.PI / 180))));
      const span = Math.max(40, H * 0.36 - bandTop);
      const my = bandTop + span * (1 - Math.min(90, Math.max(0, mo.alt)) / 90);
      const lit = mo.fraction, hr = r * (trungThu ? 11 : ram ? 8 : 5.5);
      ctx.globalAlpha = nf * (0.25 + 0.75 * lit) * (trungThu ? 1 : ram ? 0.85 : 0.6);
      ctx.drawImage(haloSpr, mx - hr, my - hr, 2 * hr, 2 * hr);
      ctx.globalAlpha = 0.45 * nf; // the dark part, faintly (earthshine)
      ctx.fillStyle = "#26304e";
      ctx.beginPath(); ctx.arc(mx, my, r, 0, 6.2832); ctx.fill();
      // lit part: the bright limb (right when waxing), back along the terminator (an ellipse of half-width r·|1−2k|)
      const sgn = mo.waxing ? 1 : -1, e = r * (1 - 2 * lit) * sgn;
      ctx.beginPath();
      ctx.arc(mx, my, r, -Math.PI / 2, Math.PI / 2, sgn < 0);
      ctx.ellipse(mx, my, Math.max(0.01, Math.abs(e)), r, 0, Math.PI / 2, -Math.PI / 2, e > 0);
      ctx.globalAlpha = nf;
      ctx.fillStyle = "#f6efd6";
      ctx.fill();
    }
    ctx.restore();
    if (perf.push(performance.now() - t0) > 240) perf.shift();
  }

  M.register({
    id: "sky", z: 91, // above the night shade (90), under the city banners
    active: () => running() && cap.due(),
    draw(ctx, cam, _a, f) {
      const now = performance.now();
      if (running() && !f.still) { clock += clockAt ? Math.min(now - clockAt, 250) : 0; clockAt = now; } else clockAt = 0;
      if (lanternsShown) cap.drew();
      draw(ctx, cam, f);
    },
  });

  app.ui?.addMapToggle?.({
    id: "sky", group: "display", icon: "🌙", default: true, hash: false,
    label: t("Night sky"),
    title: t("At night (with Day–night on): the moon at its real phase and position for the Vietnam date and time (computed with standard astronomical formulas), faint stars over the sea, and on the 15th of the lunar month a warm glow over the cities, with lanterns on the Mid-Autumn Festival. The stars, the glow and the lanterns are illustrative."),
    get: () => on,
    set: (v) => { on = !!v; app.requestDraw(); },
  });

  app.sky = {
    lunarDay: (ms = skyNow()) => lunarDay(ms),
    phase: (ms = skyNow()) => moonState(ms, 16, 106, {}),
    preview(ms) { override = ms == null ? null : +ms; key = NaN; app.daynight?.preview?.(override); app.requestDraw(); },
    get state() { return { day, trungThu, ...mo }; },
  };
}
