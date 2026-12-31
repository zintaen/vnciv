// Role-play HUD (owner 2026-12-06), fetched as the mode opens (features/hud.js): top left a round minimap (heading-up,
// or north-up with Y), drawn on a small 2D canvas from the scene's own roads, water, parks and buildings (not the
// atlas's renderer: memory), with an N badge, compass perimeter ticks, FOV cone, the player's arrow and their own
// vehicle's dot; under it the street in capitals and "Phường X, <province>" (web/data/game/hud/<scene>.json,
// pipeline/build/game_hud.py; two-level units since 2025-07-01, no districts); top centre the clock (Vietnam time)
// with the live weather and °C; a landmark's name in the middle on arrival; M the whole scene's map (to look at: no teleport).
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { rainLevel, vnHour, freshWeather, now as clockNow } from "../../core/clock.js";
import * as L from "./logic.js";
import { decodeAdmin, ringPoints } from "../../render/art/admin.js";
import { levelAtMap } from "../../core/build_level.js";
import { createDriveHud } from "./hud_drive.js";
import { AGE_CLASS, ageText, healthText, warnDue } from "./age.js";

const CELL = 100; // m: the index's cells
const COL = {
  ground: "#ebe4d1",
  park: "#9bc479",
  parkEdge: "#7ea85d",
  water: "#6ab8d6",
  waterRim: "#9ed9ee",
  bld: "#cfc2aa",
  bldEdge: "#b3a48a",
  road: "#fffef8",
  roadCase: "#b7a788",
  major: "#f6d482",
  majorCase: "#c79744",
  majorHi: "#fce9b6",
};
const NORTH = "vnciv-game-northup";

const SVG_HEART = `<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M8 14s-5.5-3.4-5.5-7.4A3.3 3.3 0 0 1 8 4.3a3.3 3.3 0 0 1 5.5 2.3C13.5 10.6 8 14 8 14z"/></svg>`;
const SVG_BOLT = `<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M9.3 1.3 3.4 8.8h4.1l-.8 5.9 5.9-7.5H8.5l.8-5.9z"/></svg>`;
const SVG_SHIELD = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.7 13 3.8v3.7c0 3.2-2.1 5.6-5 6.8-2.9-1.2-5-3.6-5-6.8V3.8L8 1.7z"/><path d="M8 4.4v6.7" stroke-width="1.2" opacity=".75"/></svg>`;
function compassTicksSvg() {
  const ticks = [];
  for (let i = 0; i < 24; i++) {
    const deg = i * 15;
    const isCard = i % 6 === 0;
    const isInter = !isCard && i % 3 === 0;
    const r0 = isCard ? 72.5 : isInter ? 74 : 75.5;
    const r1 = 78.5;
    const sw = isCard ? 1.5 : isInter ? 1.1 : 0.75;
    const op = isCard ? 0.85 : isInter ? 0.52 : 0.28;
    ticks.push(`<line x1="80" y1="${r0}" x2="80" y2="${r1}" stroke="#fffaf0" stroke-width="${sw}" stroke-linecap="round" opacity="${op}" transform="rotate(${deg} 80 80)"/>`);
  }
  return `<svg class="gm-mini-compass" viewBox="0 0 160 160" aria-hidden="true">
    <circle cx="80" cy="80" r="78.5" fill="none" stroke="rgba(255,250,238,0.42)" stroke-width="1"/>
    <circle cx="80" cy="80" r="76.5" fill="none" stroke="rgba(16,22,32,0.22)" stroke-width="0.9"/>
    ${ticks.join("")}
  </svg>`;
}

/** The scene's shapes in 100 m cells: [kind, row, start] (start: the first coordinate's index in the row). */
function index(C) {
  const g = new Map(), add = (kind, row, s) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = s; i + 1 < row.length; i += 2) { const x = row[i], y = row[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) {
      const k = i * 4099 + j; (g.get(k) || g.set(k, []).get(k)).push([kind, row, s]);
    }
  };
  for (const r of C.parks || []) add("park", r, 0);
  for (const r of C.water || []) add("water", r, 0);
  for (const r of C.land || []) add("ground", r, 0); // (the islands in it)
  for (const r of C.rivers || []) add("river", r, 1);
  for (const r of C.buildings || []) add("bld", r, 2);
  for (const r of C.buildings_ms || []) add("bld", r, 2);
  for (const r of C.roads || []) add("road", r, 1);
  return g;
}
const ORDER = { park: 0, water: 1, ground: 2, river: 3, bld: 4, road: 5 };

/** Draw the shapes within radius R (m) of (x, y) on ctx (already centred, scaled to m, y up = north). */
function drawShapes(ctx, g, x, y, R, extra) {
  const seen = new Set(), list = [];
  for (let i = Math.floor((x - R) / CELL); i <= Math.floor((x + R) / CELL); i++) for (let j = Math.floor((y - R) / CELL); j <= Math.floor((y + R) / CELL); j++)
    for (const e of g.get(i * 4099 + j) || []) if (!seen.has(e[1])) { seen.add(e[1]); list.push(e); }
  list.sort((a, b) => ORDER[a[0]] - ORDER[b[0]] || (a[0] === "road" ? b[1][0] - a[1][0] : 0)); // (small roads under the main ones)
  const path = (row, s, close) => { ctx.beginPath(); ctx.moveTo(row[s] - x, row[s + 1] - y); for (let i = s + 2; i + 1 < row.length; i += 2) ctx.lineTo(row[i] - x, row[i + 1] - y); if (close) ctx.closePath(); };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const roads = [];
  for (const [kind, row, s] of list) {
    if (kind === "road") {
      const w = [14, 12, 10, 8, 6, 4][row[0]] ?? 5;
      roads.push({ row, s, w, cls: row[0], major: row[0] <= 2 });
    } else if (kind === "river") {
      const w = Math.max(6, row[0] || 0);
      path(row, s, false);
      ctx.strokeStyle = COL.waterRim; ctx.lineWidth = w + 2.4; ctx.stroke();
      ctx.strokeStyle = COL.water; ctx.lineWidth = w; ctx.stroke();
      ctx.strokeStyle = "rgba(224, 248, 255, 0.32)"; ctx.lineWidth = Math.max(1.8, w * 0.28); ctx.stroke();
    } else {
      path(row, s, true);
      ctx.fillStyle = COL[kind];
      ctx.fill();
      if (kind === "park") { ctx.strokeStyle = COL.parkEdge; ctx.lineWidth = 1.2; ctx.stroke(); }
      else if (kind === "water") { ctx.strokeStyle = COL.waterRim; ctx.lineWidth = 1.6; ctx.stroke(); }
      else if (kind === "bld") { ctx.strokeStyle = COL.bldEdge; ctx.lineWidth = 0.85; ctx.stroke(); }
    }
  }
  // Named streets outside the square share the local road look
  const extraRows = [];
  for (const [, ways] of extra || []) for (const w of ways) {
    if (Math.abs(w[0] - x) > R + 400 && Math.abs(w[1] - y) > R + 400) continue;
    extraRows.push(w);
  }
  // Pass 1: warm road casings for clean seamless intersections
  for (const r of roads) {
    path(r.row, r.s, false);
    ctx.strokeStyle = r.major ? COL.majorCase : COL.roadCase;
    ctx.lineWidth = r.w + 2.4;
    ctx.stroke();
  }
  ctx.strokeStyle = COL.roadCase;
  ctx.lineWidth = 7.4;
  for (const w of extraRows) {
    ctx.beginPath(); ctx.moveTo(w[0] - x, w[1] - y);
    for (let i = 2; i + 1 < w.length; i += 2) ctx.lineTo(w[i] - x, w[i + 1] - y);
    ctx.stroke();
  }
  // Pass 2: inner road surfaces & golden boulevard center highlights
  for (const r of roads) {
    path(r.row, r.s, false);
    ctx.strokeStyle = r.major ? COL.major : COL.road;
    ctx.lineWidth = r.w;
    ctx.stroke();
    if (r.cls <= 1) {
      ctx.strokeStyle = COL.majorHi;
      ctx.lineWidth = Math.max(2, r.w * 0.26);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = COL.road;
  ctx.lineWidth = 5;
  for (const w of extraRows) {
    ctx.beginPath(); ctx.moveTo(w[0] - x, w[1] - y);
    for (let i = 2; i + 1 < w.length; i += 2) ctx.lineTo(w[i] - x, w[i + 1] - y);
    ctx.stroke();
  }
}
/** The two archipelagos by their own area of the map [name, province, x0, y0, x1, y1]: Hoàng Sa and Trường Sa are named by where one is, whichever scene lends the world and whatever has loaded.
 *  (All their mapped islands lie in these: hud_province.test.mjs. The communes' outlines have not every island, the provinces' next to none.) */
export const ARCHIPELAGOS = [["Đặc khu Hoàng Sa", "DNA", 6600, 3300, 8300, 4800], ["Đặc khu Trường Sa", "KHO", 7000, 6300, 11300, 9700]];
/** What the name plate says of map point (x, y) → [commune or "", province's abbreviation or "" (not known yet)]. hud: the lending scene's names. (Not the street square's province: a square on the border has one for all of it.) */
export function placeOf(lands, hud, x, y) {
  const a = ARCHIPELAGOS.find(([, , x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1); if (a) return [a[0], a[1]];
  const q = hud?.q || 1, c = hud?.wards?.find(([, , rings]) => { let n = 0; for (const r of rings) if (inRing(r, x * q, y * q)) n++; return n % 2 === 1; });
  return c ? [c[0], c[1]] : ["", provinceIn(lands, x, y)];
}
/** The provinces' outlines the 2D map draws (web/data/admin_geo.json) → [[abbreviation, rings]…]. states: app.data.states. */
export const landsOf = (doc, states) => { const A = decodeAdmin(doc)["34"]; return A.units.map((u) => [states[u.i].abbr, u.rings.map((r) => ringPoints(A, r))]); };
/** The abbreviation of the province map point (x, y) lies in, or, off them all (an islet, a pier), of the nearest one within 20 km; "": none, or lands is not in yet. */
export function provinceIn(lands, x, y, reach = 100) {
  let best = "", bd = reach;
  for (const [a, rings] of lands || []) { let n = 0; for (const r of rings) if (inRing(r, x, y)) n++; if (n % 2) return a; }
  for (const [a, rings] of lands || []) for (const r of rings) for (let k = 0; k + 3 < r.length; k += 2) { const d = segD(x, y, r[k], r[k + 1], r[k + 2], r[k + 3]); if (d < bd) { bd = d; best = a; } }
  return best;
}
const segD = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0; return Math.hypot(ax + u * dx - px, ay + u * dy - py); };
function inRing(r, x, y) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; }
  return inside;
}

/** No HUD box on another (owner 2026-12-07). The floating boxes (FLOAT, in order) are laid out after every
 *  other visible box of the mode (the top bar's buttons and pills, the minimap, the corner buttons, a
 *  feature's own): each moves down (translate) just clear of a box over its top edge, or, when a box lies across its
 *  lower part, ends above it (max-height: the card scrolls). One read pass, one write pass. → the boxes moved. */
const FLOAT = [".gm-clock", ".gm-place", ".gm-toast"];
const SKIP = /\b(gm-c|gm-loading|gm-dialog|gm-set|gm-note|gm-lmtitle|gm-lbanner|gm-drivehud)\b/; // (the canvas, overlays, the landmark's passing title, 115 banner and driving HUD)
const GROUP = /\b(gm-top|gm-hud)\b/; // (holders: their children are the boxes)
export function settle(root) {
  const fl = FLOAT.map((q) => root.querySelector(q)).filter(Boolean);
  for (const e of fl) { e.style.translate = ""; e.style.maxHeight = ""; }
  const boxes = new Map(), { width: W, height: H } = root.getBoundingClientRect();
  const take = (e) => {
    if (typeof e.className !== "string" || SKIP.test(e.className) || e.hidden) return;
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden") return;
    if (GROUP.test(e.className)) { for (const c of e.children) take(c); return; }
    const r = e.getBoundingClientRect();
    if (r.width >= W - 1 && r.height >= H - 1) return; // (a whole-view overlay: not a box)
    if (r.width > 1 && r.height > 1) boxes.set(e, [r.left, r.top, r.right, r.bottom]);
  };
  for (const c of root.children) take(c);
  const placed = [...boxes].filter(([e]) => !fl.includes(e)).map(([, r]) => r);
  let moved = 0;
  for (const e of fl) {
    const r0 = boxes.get(e);
    if (!r0) continue;
    const r = [...r0], scroll = getComputedStyle(e).overflowY === "auto";
    for (let k = 0; k < 12; k++) {
      const hit = placed.find((p) => Math.min(r[2], p[2]) - Math.max(r[0], p[0]) > 1 && Math.min(r[3], p[3]) - Math.max(r[1], p[1]) > 1);
      if (!hit) break;
      if (scroll && hit[1] > r[1] + 40) r[3] = hit[1] - 6; // (a box across its lower part: the card ends above it)
      else { const h = r[3] - r[1]; r[1] = hit[3] + 6; r[3] = r[1] + h; } // (a box over its top: below it)
    }
    if (r[1] !== r0[1]) { e.style.translate = `0 ${Math.round(r[1] - r0[1])}px`; moved++; }
    if (r[3] - r[1] < r0[3] - r0[1] - 1) e.style.maxHeight = `${Math.round(r[3] - r[1])}px`;
    placed.push(r);
  }
  return moved;
}

export function attach(S) {
  const el = document.createElement("div");
  el.className = "gm-hud";
  el.innerHTML = `<div class="gm-mini"><canvas width="160" height="160" aria-hidden="true"></canvas>${compassTicksSvg()}<span class="gm-nbadge" aria-hidden="true">${esc(t("N"))}</span></div>
    <div class="gm-place" aria-live="polite"><b class="gm-street"></b><i class="gm-ward"></i></div>
    <div class="gm-clock" aria-live="off"><b></b><span class="gm-age" role="img" aria-label="${esc(ageText())}">${AGE_CLASS}</span><small></small></div>
    <div class="gm-lmtitle" aria-live="polite" hidden></div>
    <div class="gm-living" aria-live="off" data-hp="ok">
      <div class="gm-lrow"><span class="gm-llab gm-lheart" role="img" aria-label="${esc(t("Health"))}">${SVG_HEART}</span><div class="gm-lbar"><i class="gm-hpfill"></i></div><b class="gm-hpval">100</b><span class="gm-shield" hidden role="img" aria-label="${esc(t("Shield"))}">${SVG_SHIELD}</span></div>
      <div class="gm-lrow"><span class="gm-llab gm-lbolt" role="img" aria-label="${esc(t("Stamina"))}">${SVG_BOLT}</span><div class="gm-lbar"><i class="gm-stfill"></i></div><b class="gm-stval">100</b></div>
      <div class="gm-down" role="status"></div>
      <div class="gm-vehinfo" hidden></div>
    </div>
    <div class="gm-lbanner" aria-live="assertive" hidden></div>`;
  S.el.appendChild(el);
  S.el.classList.add("gm-hud-on");
  // laid out again (next frame, once) when a box shows, hides, comes or goes, or changes size (a toast, the card, the
  // street's lines, the Tết pill, the top bar)
  let fitQ = 0, fitDirty = false;
  const fit = () => {
    if (S.looked === false || document.hidden) { fitDirty = true; return; }
    if (!fitQ) fitQ = requestAnimationFrame(() => { fitQ = 0; fitDirty = false; settle(S.el); });
  };
  const onHudBlur = () => { if (fitQ) { cancelAnimationFrame(fitQ); fitQ = 0; fitDirty = true; } };
  const onHudFocus = () => { if (fitDirty) fit(); };
  addEventListener("blur", onHudBlur);
  addEventListener("focus", onHudFocus);
  const ro = new ResizeObserver(fit), mo = new MutationObserver((list) => {
    const insideSkip = (n) => {
      const el = n?.nodeType === 1 ? n : n?.parentElement;
      return !!(el && el.closest?.(".gm-c,.gm-loading,.gm-dialog,.gm-set,.gm-note,.gm-lmtitle,.gm-lbanner,.gm-drivehud"));
    };
    if (list.every((m) => insideSkip(m.target))) return;
    fit();
    for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1 && !SKIP.test(n.className || "")) ro.observe(n);
  });
  const watch = (e) => { ro.observe(e); if (e === S.el || GROUP.test(e.className)) for (const c of e.children) watch(c); };
  watch(S.el);
  mo.observe(S.el, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
  const mini = el.querySelector(".gm-mini"), cv = mini.querySelector("canvas"), ctx = cv.getContext("2d");
  const badge = el.querySelector(".gm-nbadge"), compass = el.querySelector(".gm-mini-compass");
  const px = 160, dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = cv.height = Math.round(px * dpr); cv.style.width = cv.style.height = `${px}px`;
  let grid = null, hud = null, C = null, drawT = 0, playT = 0, placeT = 0, at = null, lastLm = null, lmT = 0, banT = 0, loaded = Promise.resolve();
  const livingEl = el.querySelector(".gm-living");
  const hpFill = el.querySelector(".gm-hpfill"), hpVal = el.querySelector(".gm-hpval"), shEl = el.querySelector(".gm-shield"), downEl = el.querySelector(".gm-down");
  const stFill = el.querySelector(".gm-stfill"), stVal = el.querySelector(".gm-stval");
  const vehEl = el.querySelector(".gm-vehinfo"), banEl = el.querySelector(".gm-lbanner");
  const driveHud = createDriveHud(S.el);
  let lastVehSnap = null; let lands = null, asked = null;
  let north = (() => { try { return localStorage.getItem(NORTH) === "1"; } catch { return false; } })();
  const R = 130; // m from the centre to the minimap's rim
  function entered() {
    C = S.C; grid = C ? index(C) : null; hud = null; at = null;
    loaded = C?.open ? Promise.resolve() : fetch(new URL(`data/game/hud/${S.cityId}.json`, document.baseURI)).then((r) => (r.ok ? r.json() : null)).then((d) => { if (C === S.C) { hud = d; at = null; place(); } }).catch(() => {});
  }
  function draw() {
    if (!grid) return;
    const x = S.px, y = S.py, rot = north ? 0 : S.yaw, k = (px * dpr) / (2 * R);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COL.ground; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.setTransform(k, 0, 0, -k, cv.width / 2, cv.height / 2); // (metres, y up)
    ctx.rotate(rot); // heading-up: the view's yaw (0 = north) turned to the top
    const off = Math.max(Math.abs(x), Math.abs(y)) > C.half_m - R * 1.42, tiles = off ? S.world?.stage?.far?.mini?.(x, y, R * 1.42) || [] : []; // (off the square: the street tiles' own shapes)
    for (const { X, Y, turn, C: T } of tiles) {
      ctx.save(); ctx.rotate(-turn); ctx.fillStyle = COL.water; for (const [u, v, n] of T.sea) ctx.fillRect(u - X - 0.5, v - Y - 0.5, n + 1, n + 1);
      ctx.fillStyle = COL.ground; for (const r of T.coast) { ctx.beginPath(); for (let i = 0; i < r.length; i += 2) ctx.lineTo(r[i] - X, r[i + 1] - Y); ctx.fill(); }
      drawShapes(ctx, T.grid ||= index(T), X, Y, R * 1.42, null); ctx.restore();
    }
    drawShapes(ctx, grid, x, y, R * 1.42, hud && !tiles.length && !(Math.abs(x) < C.half_m && Math.abs(y) < C.half_m) ? hud.streets : null);
    const bike = S.myBike?.(); // (the player's own vehicle: PR5's B)
    if (bike) { ctx.fillStyle = "#c0392b"; ctx.beginPath(); ctx.arc(bike.x - x, bike.y - y, 6, 0, 7); ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.stroke(); }

    // Camera FOV heading-cone wedge behind the player arrow
    ctx.setTransform(1, 0, 0, 1, cv.width / 2, cv.height / 2);
    ctx.save();
    ctx.rotate((S.yaw || 0) - rot);
    const fovHalf = Math.min(0.68, Math.max(0.32, ((S.fov || 55) * Math.PI) / 180 * 0.62));
    const coneR = 54 * dpr;
    const coneGrad = ctx.createRadialGradient(0, 0, 2 * dpr, 0, 0, coneR);
    coneGrad.addColorStop(0, "rgba(255, 224, 140, 0.42)");
    coneGrad.addColorStop(0.55, "rgba(246, 212, 130, 0.16)");
    coneGrad.addColorStop(1, "rgba(246, 212, 130, 0)");
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, coneR, -Math.PI / 2 - fovHalf, -Math.PI / 2 + fovHalf);
    ctx.closePath();
    ctx.fillStyle = coneGrad;
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 248, 226, 0.22)";
    ctx.lineWidth = 0.9 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(Math.sin(-fovHalf) * coneR * 0.72, -Math.cos(-fovHalf) * coneR * 0.72);
    ctx.moveTo(0, 0); ctx.lineTo(Math.sin(fovHalf) * coneR * 0.72, -Math.cos(fovHalf) * coneR * 0.72);
    ctx.stroke();
    ctx.restore();

    // Player arrow: their true heading against the map's up
    ctx.save();
    ctx.rotate((S.ph || 0) - rot);
    const a = 9 * dpr;
    ctx.beginPath(); ctx.moveTo(0, -a * 1.24); ctx.lineTo(a * 0.8, a); ctx.lineTo(0, a * 0.44); ctx.lineTo(-a * 0.8, a); ctx.closePath();
    ctx.fillStyle = "#e03e28"; ctx.fill();
    ctx.strokeStyle = "#fffdf8"; ctx.lineWidth = 1.6 * dpr; ctx.stroke();
    ctx.restore();

    // Subtle inner lens vignette + upright E/S/W cardinal letters on perimeter
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const halfPx = cv.width / 2;
    const vig = ctx.createRadialGradient(halfPx, halfPx, halfPx * 0.72, halfPx, halfPx, halfPx);
    vig.addColorStop(0, "rgba(12, 18, 28, 0)");
    vig.addColorStop(0.84, "rgba(12, 18, 28, 0.12)");
    vig.addColorStop(1, "rgba(12, 18, 28, 0.34)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, cv.width, cv.height);

    const cr = (px / 2 - 12) * dpr;
    ctx.font = `700 ${Math.round(7.5 * dpr)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const [lbl, ang] of [["E", Math.PI / 2], ["S", Math.PI], ["W", -Math.PI / 2]]) {
      const ca = ang - rot;
      const lx = halfPx + Math.sin(ca) * cr, ly = halfPx - Math.cos(ca) * cr;
      ctx.fillStyle = "rgba(12, 18, 28, 0.55)";
      ctx.fillText(lbl, lx, ly + 0.7 * dpr);
      ctx.fillStyle = "rgba(255, 250, 236, 0.9)";
      ctx.fillText(lbl, lx, ly);
    }

    const r = px / 2 - 10; // the N badge on the rim, where north is
    badge.style.transform = `translate(${Math.sin(-rot) * r}px, ${-Math.cos(-rot) * r}px)`;
    if (compass) compass.style.transform = `rotate(${-rot}rad)`;
  }
  function place() {
    if (!C) return;
    const x = S.px, y = S.py;
    if (at && Math.hypot(x - at[0], y - at[1]) < 8) return;
    at = [x, y];
    let street = "", bd = 25;
    for (const [n, ways] of hud?.streets || []) for (const w of ways) {
      if (Math.abs(w[0] - x) > 3000) continue;
      for (let i = 0; i + 3 < w.length; i += 2) { const d = segD(x, y, w[i], w[i + 1], w[i + 2], w[i + 3]); if (d < bd) { bd = d; street = n; } }
    }
    if (!street) street = levelAtMap(...L.toMap(C, x, y))?.street?.name || ""; // (outside the squares' own names: a street of level.json)
    const [mx, my] = L.toMap(C, x, y), [ward, prov] = placeOf(lands, hud, mx, my);
    S.province = prov || ""; // (where one is: the vehicles' plates, the voices' region, the sound; "": not known yet)
    if (!ward && !lands) { at = null; asked ||= S.app.loadData("admin_geo").then((d) => { if (d) lands = landsOf(d, S.app.data.states); }).catch(() => { asked = null; }); } // (asked again; till then none: never the lending scene's, Côn Đảo was Cần Thơ by it)
    el.querySelector(".gm-street").textContent = street.toLocaleUpperCase("vi");
    el.querySelector(".gm-ward").textContent = [ward, prov && S.provinceName(prov)].filter(Boolean).join(", ");
  }
  function clock() {
    const h = S.fixedHour() ?? vnHour(clockNow()), hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
    const wx = freshWeather(S.clock?.weather);
    const sky = !wx ? "" : rainLevel(wx.mm) > 0 ? t("Rain") : wx.cloud > 70 ? t("Overcast") : wx.cloud > 30 ? t("Partly cloudy") : t("Clear sky");
    el.querySelector(".gm-clock b").textContent = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    el.querySelector(".gm-clock small").textContent = wx ? `${sky} · ${Math.round(wx.t)}°C` : "";
  }
  return {
    entered,
    frame() { // (on the wall clock, not the game's frame time: a slow page (CI) still updates twice a second)
      const now = performance.now();
      if (fitDirty) { fitDirty = false; settle(S.el); }
      if (warnDue(playT && now - playT)) S.toast(healthText(), { label: t("Close"), run() {} }); // (with its button a line stays 15 s)
      playT = now;
      if (now - drawT >= 66) { drawT = now; draw(); } // (≤ 15 a second)
      if (now - placeT >= 500) { placeT = now; place(); clock(); }
      if (lmT && performance.now() > lmT) { lmT = 0; el.querySelector(".gm-lmtitle").hidden = true; }
      if (banT && performance.now() > banT) { banT = 0; banEl.hidden = true; }
      const car = S.live?.car || null;
      if (!car && driveHud.el && (!driveHud.el.hidden || driveHud.el.style.display !== "none")) {
        driveHud.update({ car: null });
      } else if (car && !lastVehSnap) {
        driveHud.update({
          car,
          name: car.st?.kind,
          limitKmh: car.st?.limit ? Math.round(car.st.limit * 3.6) : 0,
          plate: car.st?.plate ?? null,
          cityId: S.cityId,
          stateAbbr: S.C?.state_abbr,
        });
      }
    },
    /** Update desktop HUD bars: hp, stamina, shield, vehicle readout { label, kmh, mode, hpPct, fire, plate }. */
    living(snap = {}) {
      const hp = Math.max(0, Math.min(100, Math.round(snap.hp ?? 100)));
      const st = Math.max(0, Math.min(100, Math.round(snap.stamina ?? 100)));
      hpFill.style.width = `${hp}%`; hpVal.textContent = String(hp);
      livingEl.dataset.hp = hp <= 25 ? "crit" : hp <= 50 ? "low" : "ok";
      stFill.style.width = `${st}%`; stVal.textContent = String(st);
      shEl.hidden = !snap.shield; if (downEl.textContent !== (snap.down || "")) downEl.textContent = snap.down || ""; // (why the keys do nothing just now)
      lastVehSnap = snap.veh || null;
      const car = S.live?.car || null;
      const plate = snap.veh?.plate ?? car?.st?.plate ?? null;
      if (!car && plate) {
        vehEl.hidden = false;
        vehEl.innerHTML = `${snap.veh?.label ? `<span>${esc(snap.veh.label)}</span>` : ""}<span class="gm-vplate">${esc(String(plate).trim().toUpperCase())}</span>`;
      } else {
        vehEl.hidden = true;
      }
      driveHud.update(car ? {
        car,
        name: snap.veh?.label || car.st?.kind,
        speedKmh: snap.veh?.kmh ?? (Math.abs(car.st?.v || 0) * 3.6),
        limitKmh: snap.veh?.limitKmh ?? (car.st?.limit ? Math.round(car.st.limit * 3.6) : 0),
        gear: snap.veh?.mode || (car.st?.dyn?.gear ? t("Gear {n}", { n: car.st.dyn.gear }) : ""),
        hp: snap.veh?.hp ?? car.st?.health?.hp ?? snap.veh?.hpPct ?? 100,
        maxHp: snap.veh?.maxHp ?? car.st?.health?.maxHp ?? 100,
        onFire: snap.veh?.fire ?? (car.st?.health?.stage >= 3),
        plate,
        cityId: S.cityId,
        stateAbbr: S.C?.state_abbr,
      } : { car: null });
    },
    /** Show a lighthearted center banner ("ĐI CẤP CỨU 115!" or "Mời về phường uống nước chè!"). */
    banner(text, tone = "med", ms = 3000) {
      if (!text) return;
      banEl.textContent = text;
      banEl.dataset.tone = tone;
      banEl.hidden = false;
      banT = performance.now() + ms;
    },
    /** A landmark within reach: its name in the middle of the screen, once per arrival. */
    near(best) {
      const n = best?.kind === "landmark" ? best.data.name : null;
      if (n && n !== lastLm) { const d = el.querySelector(".gm-lmtitle"); d.textContent = n; d.hidden = false; lmT = performance.now() + 4000; }
      if (n || !best) lastLm = n;
    },
    northUp(on = !north) { north = on; try { localStorage.setItem(NORTH, on ? "1" : "0"); } catch { /* this session only */ } draw(); return on; },
    get north() { return north; },
    /** The scene's HUD names (streets, wards) fetched and placed: a Promise (regress 250 waits on it). */
    get ready() { return loaded; },
    /** The whole scene's map, north up, with the player's arrow and the landmarks: to look at, never to move. */
    bigMap() {
      if (!grid) return;
      const H = C.half_m, size = Math.min(innerWidth - 60, innerHeight - 140, 900);
      const d = S.dialog(`<h2>🗺 ${esc(S.cityName())}</h2><canvas class="gm-bigmap" width="${Math.round(size * dpr)}" height="${Math.round(size * dpr)}" style="width:${size}px;height:${size}px" role="img" aria-label="${esc(t("Map of {city}", { city: S.cityName() }))}"></canvas>
        <p class="gm-muted">${esc(t("North is up. The map shows where you are."))}</p><div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
      d.querySelector(".gm-dbox").classList.add("gm-dmap");
      const c = d.querySelector("canvas"), x = c.getContext("2d"), k = c.width / (2 * H);
      x.fillStyle = COL.ground; x.fillRect(0, 0, c.width, c.height);
      x.setTransform(k, 0, 0, -k, c.width / 2, c.height / 2);
      drawShapes(x, grid, 0, 0, H * 1.01, null);
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.font = `${12 * dpr}px system-ui, sans-serif`; x.textAlign = "center"; x.fillStyle = "#3b2f1e";
      const names = []; // the boxes of the names written: one that would cover another, or be cut by the edge, moves under its dot or stays off
      for (const l of C.landmarks || []) {
        const u = c.width / 2 + l.x * k, v = c.height / 2 - l.y * k; x.beginPath(); x.arc(u, v, 3 * dpr, 0, 7); x.fill();
        const w = x.measureText(l.name).width / 2 + 2 * dpr, h = 13 * dpr, m = Math.min(Math.max(u, w), c.width - w);
        const y = [v - 6 * dpr, v + 15 * dpr].find((y) => !names.some(([p, q, r]) => Math.abs(p - m) < r + w && Math.abs(q - y) < h));
        if (y != null && u > 0 && u < c.width) { names.push([m, y, w]); x.fillText(l.name, m, y); }
      }
      const u = c.width / 2 + S.px * k, v = c.height / 2 - S.py * k;
      x.translate(u, v); x.rotate(S.ph || 0); const a = 10 * dpr;
      x.beginPath(); x.moveTo(0, -a * 1.2); x.lineTo(a * 0.8, a); x.lineTo(0, a * 0.45); x.lineTo(-a * 0.8, a); x.closePath(); x.fillStyle = "#d9412b"; x.fill(); x.strokeStyle = "#fff"; x.lineWidth = 2 * dpr; x.stroke();
    },
    dispose() { removeEventListener("blur", onHudBlur); removeEventListener("focus", onHudFocus); driveHud.dispose(); ro.disconnect(); mo.disconnect(); cancelAnimationFrame(fitQ); el.remove(); S.el.classList.remove("gm-hud-on"); },
  };
}

export const CSS = `
.gm-hud-on .gm-title { display: none; }
.gm-mini { position: absolute; left: 18px; top: 18px; width: 160px; height: 160px; border-radius: 50%; overflow: hidden; box-shadow: 0 0 0 2px rgba(255, 251, 240, 0.86), 0 0 0 4.5px rgba(20, 26, 36, 0.4), 0 8px 22px rgba(0, 0, 0, 0.36); pointer-events: none; line-height: 0; background: #ebe4d1; }
.gm-mini::after { content: ""; position: absolute; inset: 0; border-radius: 50%; box-shadow: inset 0 2px 6px rgba(255, 255, 255, 0.24), inset 0 -3px 10px rgba(10, 14, 22, 0.28); pointer-events: none; z-index: 1; }
.gm-mini canvas { display: block; border-radius: 50%; }
.gm-mini-compass { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 1; }
.gm-nbadge { position: absolute; left: 50%; top: 50%; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%; background: rgba(24, 32, 44, 0.92); border: 1.5px solid rgba(255, 250, 236, 0.9); color: #f6d58e; font: 700 10px/15px system-ui, sans-serif; text-align: center; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45); z-index: 2; }
.gm-place { position: absolute; left: 4px; top: 186px; width: max-content; min-width: 188px; max-width: 250px; box-sizing: border-box; padding: 5px 10px 6px; border-radius: 12px; background: rgba(12, 18, 28, 0.34); border: 1px solid rgba(255, 250, 240, 0.16); -webkit-backdrop-filter: blur(14px) saturate(1.15); backdrop-filter: blur(14px) saturate(1.15); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18); text-wrap: balance; text-align: center; color: #fffaf2; text-shadow: 0 1px 2px rgba(0, 0, 0, 0.55); pointer-events: none; display: flex; flex-direction: column; gap: 1px; }
.gm-street { font: 600 10.5px/15px var(--sans, system-ui); letter-spacing: .12em; } /* (in two lines at most, never cut: the longest name of a street in the data, 40 letters, fits the card's full width) */
.gm-place > :not(.gm-street) { width: 0; min-width: 100%; } /* (only a long street makes the card wider) */
.gm-ward { font-style: normal; font-size: 10.5px; line-height: 14px; color: rgba(246, 238, 242, 0.84); }
.gm-clock { position: absolute; left: 50%; top: 10px; transform: translateX(-50%); padding: 5px 16px 6px; border-radius: 999px; background: rgba(12, 18, 28, 0.34); border: 1px solid rgba(255, 250, 240, 0.16); -webkit-backdrop-filter: blur(14px) saturate(1.15); backdrop-filter: blur(14px) saturate(1.15); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18); text-align: center; color: #fffaf2; text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5); pointer-events: none; white-space: nowrap; }
.gm-clock b { display: inline-block; font: 500 17px/1.15 var(--sans, system-ui); letter-spacing: .1em; font-variant-numeric: tabular-nums; }
.gm-age { display: inline-block; margin-left: 9px; padding: 0 6px; border-radius: 5px; background: #c62828; color: #fff; font: 700 12.5px/18px var(--sans, system-ui); letter-spacing: 0; text-shadow: none; vertical-align: 2px; }
.gm-clock small { display: block; font-size: 10.5px; line-height: 1.25; letter-spacing: .14em; text-transform: uppercase; color: rgba(246, 238, 242, 0.8); }
.gm-clock small:empty { display: none; }
.gm-lmtitle { position: absolute; left: 50%; top: 13%; transform: translate(-50%, 0); font: 400 34px var(--sans, system-ui); text-transform: uppercase; color: #fff; text-shadow: 0 2px 12px #000a; letter-spacing: .2em; pointer-events: none; text-align: center; max-width: 80%; animation: gm-lm 4s ease both; }
.gm-lmtitle[hidden] { display: none; }
@keyframes gm-lm { 0% { opacity: 0; } 15%, 80% { opacity: 1; } 100% { opacity: 0; } }
.gm-dmap { width: min(940px, 100%) !important; text-align: center; }
.gm-bigmap { border-radius: 8px; max-width: 100%; height: auto !important; }
.gm-living { position: absolute; left: 18px; bottom: 58px; width: 192px; padding: 8px 11px; border-radius: 12px; background: var(--glass, rgba(10, 16, 26, 0.48)); border: 1px solid var(--glass-line, rgba(246, 238, 242, 0.18)); -webkit-backdrop-filter: blur(16px) saturate(1.18); backdrop-filter: blur(16px) saturate(1.18); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.08); color: var(--hud-ink, #f6eef2); font: 500 11px/1.3 var(--sans, system-ui); display: flex; flex-direction: column; gap: 5px; pointer-events: none; z-index: 3; transition: border-color .2s ease, box-shadow .2s ease; }
.gm-living[data-hp="low"] { border-color: rgba(245, 184, 73, 0.42); }
.gm-living[data-hp="crit"] { border-color: rgba(255, 82, 71, 0.72); box-shadow: 0 6px 22px rgba(220, 38, 38, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.08); }
.gm-lrow { display: flex; align-items: center; gap: 7px; }
.gm-llab { width: 14px; height: 14px; display: inline-grid; place-items: center; flex: none; opacity: .92; }
.gm-lheart { color: #ff7a6b; }
.gm-lbolt { color: #6be8b4; }
.gm-lbar { flex: 1; height: 5px; border-radius: 99px; background: rgba(246, 238, 242, 0.15); overflow: hidden; }
.gm-hpfill, .gm-stfill { display: block; height: 100%; border-radius: 99px; transition: width .12s linear, background .2s ease; }
.gm-hpfill { background: linear-gradient(90deg, #dc4336, #ff7461); width: 100%; }
.gm-living[data-hp="low"] .gm-hpfill { background: linear-gradient(90deg, #d9822b, #f5b849); }
.gm-living[data-hp="crit"] .gm-hpfill { background: linear-gradient(90deg, #c92020, #ff4d42); animation: gm-hp-pulse .55s infinite alternate; }
@keyframes gm-hp-pulse { from { opacity: .72; } to { opacity: 1; } }
.gm-stfill { background: linear-gradient(90deg, #1ea878, #5ee0aa); width: 100%; }
.gm-hpval, .gm-stval { width: 24px; text-align: right; font-variant-numeric: tabular-nums; font-size: 11px; color: #fffaf2; }
.gm-shield { display: inline-grid; place-items: center; color: #72c8ff; filter: drop-shadow(0 0 4px rgba(114, 200, 255, 0.5)); }
.gm-shield[hidden], .gm-down:empty { display: none; }
.gm-down { font-size: 12px; line-height: 1.35; padding-top: 4px; color: #fffaf2; }
.gm-vehinfo[hidden], .gm-lbanner[hidden] { display: none; }
.gm-vehinfo { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11px; opacity: .95; border-top: 1px solid rgba(255, 255, 255, 0.12); padding-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gm-vplate { padding: 1px 5px; border-radius: 3px; background: #f8f6ee; color: #151820; border: 1px solid #2f3540; font: 700 9.5px/1.2 ui-monospace, monospace; letter-spacing: .04em; }
.gm-lbanner { position: absolute; left: 50%; top: 22%; transform: translateX(-50%); z-index: 6; padding: 10px 20px; border-radius: 12px; font: 700 22px var(--sans, system-ui); letter-spacing: .04em; color: #fff; background: rgba(18, 25, 34, 0.88); border: 2px solid #ffd447; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.45); pointer-events: none; text-align: center; }
.gm-lbanner[data-tone="police"] { border-color: #4aa3ff; }
html.no-motion .gm-living[data-hp="crit"] .gm-hpfill { animation: none; }
`;
