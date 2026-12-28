// Wildlife & migration (phase W, owner 2026-11-29: "thể hiện tất cả các loại động vật sinh sống và hoạt động ở từng vùng,
// kể cả khi chúng di cư"). Switch "Động vật hoang dã / Wildlife" (Map panel, group nature, off by default):
//   species    flagship and regional species at the protected areas their sources name (wildlife.json: quoted
//              sentences, GBIF CC0 / CC BY records, IUCN category via GBIF), drawn as Blender sprites far larger than
//              life (symbolic), each with its behaviour: cranes and elephants walking, waders feeding, flocks and
//              hornbills circling, turtles crawling up the beach at night, primates in the canopy, otters and dugongs
//              swimming, a crocodile resting. Only in their months (the Season calendar's month, else this month).
//   migration  seasonal routes as moving flocks: the East Asian–Australasian Flyway down the coast (southward in the
//              first months of the stopover season, northward in the last), sarus cranes from Cambodia to Tràm Chim in
//              the dry season, sea turtles coming in to Côn Đảo to nest (at night, peak months), cá linh riding the Mekong
//              flood into the delta (more as the water rises).
// Sensitive species (IUCN CR/EN) sit only at the protected area their source names; two are generalised to provinces.
// LOD: national view = small plates and flocks; region view (hex radius MID_RPX) = figures, two of each; close
// (NEAR_RPX) = three, bigger, capped at 64 css px up to the closest zoom (5 m per px). Click → species / migration card.
// One motion item (z 94, belowLabels), 30 fps cap, still while the window is unfocused; Effects off = still figures and
// route lines with arrows (every item stays clickable). Motion, counts, routes between the places and the icon scale are
// illustrative (the switch's title says so).
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import { clock, inSeason, flywayPhase, visitPhase, inHours, smoothPath, measure, pointAt, iconPx, crowd, MID_RPX, NEAR_RPX, hash01 } from "./plan.js";
import { wildReady, drawWild } from "./sprites.js";
import { createCard, nameOf, GROUP_ICON } from "./card.js";
import { glowSprite } from "../flows/pulse.js";
import { landAt } from "../../render/art/water.js";
import { stroll, strolling } from "../../core/util.js";

const TAU = Math.PI * 2;
const FRAME = 2.3; // a sprite's framing is ~2.3× the animal: icon size = the animal
const STATUS_RING = { CR: "#b3261e", EN: "#d0602a", VU: "#c79a1c", NT: "#7a8f3a", LC: "#3d7a4a", NE: "#8a8a8a", DD: "#8a8a8a" };
const ROUTE_COL = { eaaf: "#f2d27a", sarus: "#f0a0a0", turtles: "#8fd3c8", ca_linh: "#bfe3f5" };
const CAP_HITS = 400;

export function install(app) {
  const M = app.motion;
  if (!M?.register) return;
  const w = app.w, R = w.grid.R;
  const now = () => app.daynight?.now?.() ?? Date.now();
  const month = () => app.living?.month?.() ?? clock(now()).m;
  let on = false, D = null, loading = null;
  const card = createCard(app, () => D, month);

  // --- data ------------------------------------------------------------------------------------------------------------
  let anchors = [], migs = [];
  const ensure = () => (loading ||= app.loadData("wildlife").then((d) => {
    if (!d?.species) { loading = null; return; }
    D = d;
    const sp = new Map(d.species.map((s) => [s.id, s]));
    const place = new Map([...d.sites.map((s) => [s.id, s]), ...d.regions.map((r) => [r.id, r])]);
    const by = new Map();
    d.links.forEach((l, k) => {
      const at = l.site || l.region, a = place.get(at), s = sp.get(l.sp);
      if (!a || !s) return;
      if (!by.has(at)) by.set(at, { id: at, a, list: [] });
      by.get(at).list.push({ l, s, k, ph: hash01(k, 3), show: false });
    });
    anchors = [...by.values()];
    migs = d.migrations.map((m, j) => {
      const paths = (m.paths || []).map((p) => measure(m.river ? Float32Array.from(p) : smoothPath(p, 14)));
      const order = (m.stops?.find((s) => s.months)?.months) || m.months;
      return { m, j, paths, order, phase: null, lv: 0 };
    });
    key = NaN;
    app.requestDraw?.();
  }, () => { loading = null; }));

  // --- the clock: what is in season, recomputed when the (simulated) minute or the picked month changes -------------
  let key = NaN, curM = 0, curH = 12;
  function update() {
    const ms = now(), m = month(), k = Math.floor(ms / 6e4) * 13 + m;
    if (k === key) return;
    key = k; curM = m; curH = clock(ms).h;
    for (const A of anchors) for (const it of A.list) it.show = inSeason(it.l.months, m);
    for (const g of migs) {
      const mm = g.m;
      g.lv = 0; g.phase = null;
      if (!inSeason(mm.months, m)) continue;
      if (mm.id === "eaaf") { g.phase = flywayPhase(g.order, m); g.lv = g.phase === "stay" ? 0.35 : 1; }
      else if (mm.id === "sarus") { g.phase = visitPhase(mm.months, m); g.lv = g.phase === "stay" ? 0 : 1; }
      else if (mm.id === "turtles") { g.phase = "arrive"; g.lv = (mm.peak?.includes(m) ? 1 : 0.5) * (inHours(mm.hours, curH) ? 1 : 0.4); }
      else if (mm.id === "ca_linh") { g.phase = "down"; g.lv = mm.level?.[String(m)] || 0; }
    }
  }
  const phaseText = (g) => {
    const p = g?.phase;
    if (!p) return t("not in season this month");
    return t({ south: "heading south this month", north: "heading north this month", stay: "staying for the winter",
      arrive: "arriving this month", leave: "leaving this month", down: "coming down with the flood" }[p] || p);
  };

  // --- hits: what the last frame drew --------------------------------------------------------------------------------
  const hx = new Float32Array(CAP_HITS), hy = new Float32Array(CAP_HITS), hr = new Float32Array(CAP_HITS);
  const hitObj = new Array(CAP_HITS);
  let nh = 0;
  const hit = (x, y, r, o) => { if (nh < CAP_HITS) { hx[nh] = x; hy[nh] = y; hr[nh] = r; hitObj[nh] = o; nh++; } };

  // --- drawing ---------------------------------------------------------------------------------------------------------
  let s = 1, px = 1, Rpx = 4, tm = 0, still = false, spr = false, animated = 0, drawn = 0;
  const P4 = new Float32Array(4);
  function plate(ctx, x, y, r, ring) {
    ctx.globalAlpha = 0.25; ctx.fillStyle = "#1a140e";
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.95, r * 0.8, r * 0.22, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.92; ctx.fillStyle = "#f6f0e2";
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.lineWidth = 2 * px; ctx.strokeStyle = ring; ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function glyph(ctx, sp, x, y, S) { // vector fallback until the sheet is in
    ctx.font = `${Math.round(S * 0.7 * s)}px system-ui, sans-serif`;
    ctx.save(); ctx.translate(x, y); ctx.scale(px, px);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(GROUP_ICON[sp.group] || "🐾", 0, -S * 0.35 * s);
    ctx.restore();
  }
  // one figure of a species at (x, y), S = framing size (world units), doing its behaviour
  function figure(ctx, it, x, y, S, j) {
    const sp = it.s, [kind, v] = sp.sprite, ph = it.ph * TAU + j * 2.4, tt = still ? 0 : tm;
    let dx = 1, dy = 0, fx = x, fy = y, time = still ? NaN : tt + j, frame = -1, k = kind;
    switch (sp.act) {
      case "walk": { // a few steps, a stop to graze or look round, a few steps on (core/util.js stroll): back and forth,
        // facing the way it goes, its walk frames only while it walks (at one pace, so they keep step with the ground)
        const tw = tt + ph * 4, s = stroll(tw, 10, 4) * 0.1 * S, Lw = 1.1 * S, u = (((s / Lw) % 2) + 2) % 2;
        dx = u < 1 ? 1 : -1; dy = 0;
        fx = x + ((u < 1 ? u : 2 - u) - 0.5) * Lw; fy = y + Math.sin(ph) * S * 0.2;
        time = still || !strolling(tw, 10, 4) ? NaN : tt + j;
        break;
      }
      case "fly": case "flock": { // circling over the place
        const a = ph + tt * (sp.act === "flock" ? 0.22 : 0.3), r = S * (sp.act === "flock" ? 0.9 : 0.7);
        fx = x + Math.cos(a) * r; fy = y + Math.sin(a) * r * 0.55 - S * 0.25; dx = -Math.sin(a); dy = Math.cos(a) * 0.55;
        if (still) { fx = x + (j - 0.5) * S * 0.6; fy = y - S * 0.25; dx = 1; dy = 0; time = 0; }
        break;
      }
      case "wade": fx = x + Math.sin(ph) * S * 0.4; fy = y + Math.cos(ph) * S * 0.15; dx = Math.cos(ph); dy = Math.sin(ph) * 0.4; break;
      case "crawl": { // up the beach at night (data hours), out at sea by day
        const night = D.migrations.find((m) => m.id === "turtles")?.hours;
        if (inHours(night, curH)) {
          const p = still ? 0.5 : (tt * 0.06 + it.ph + j * 0.33) % 1;
          fx = x + S * (0.9 - p * 1.1); fy = y + S * (0.7 - p * 0.8); dx = -1.1; dy = -0.8;
        } else { const a = ph + tt * 0.08; fx = x + S * (1.2 + 0.3 * Math.cos(a)); fy = y + S * (0.9 + 0.2 * Math.sin(a)); dx = -Math.sin(a); dy = Math.cos(a); }
        break;
      }
      case "swim": { const a = ph + tt * 0.1; fx = x + Math.cos(a) * S * 0.6; fy = y + Math.sin(a) * S * 0.3; dx = -Math.sin(a); dy = Math.cos(a) * 0.5; break; }
      case "school": { const a = ph + tt * 0.25; fx = x + Math.cos(a) * S * 0.7; fy = y + Math.sin(a) * S * 0.35; dx = -Math.sin(a); dy = Math.cos(a) * 0.5; break; }
      case "rest": fx = x + (j - 0.5) * S * 0.7; time = still ? NaN : tt * 0.5 + j; break;
      case "canopy": { // perched, reaching, shifting, settling: one frame every ~1.4 s, out of step
        fx = x + (j - (crowd(Rpx) - 1) / 2) * S * 0.7; fy = y - (j % 2) * S * 0.25; dx = j % 2 ? -1 : 1;
        frame = still ? 0 : Math.floor(tt / 1.4 + it.ph * 4 + j) % 4; break;
      }
      default: break;
    }
    // (a swimmer or a school only in water: a dugong's round from a coastal anchor crossed Côn Đảo's plain, loop 2D)
    if ((sp.act === "swim" || sp.act === "school") && landAt(app.w, fx, fy)) return [fx, fy];
    if (!(spr && drawWild(ctx, k, v, dx, dy, time, fx, fy, S * FRAME, frame))) glyph(ctx, sp, fx, fy, S);
    return [fx, fy];
  }

  function drawAnchors(ctx, v) {
    const icon = iconPx(Rpx), S = icon * px, far = Rpx < MID_RPX, n0 = crowd(Rpx);
    const pad = S * 3;
    for (const A of anchors) {
      const a = A.a;
      if (a.x < v.x0 - pad || a.x > v.x1 + pad || a.y < v.y0 - pad || a.y > v.y1 + pad) continue;
      const list = A.list.filter((it) => it.show);
      if (!list.length) continue;
      // one entry per species (two links of one species at one place cannot happen; dedupe anyway)
      const seen = new Set(), sps = list.filter((it) => (seen.has(it.s.id) ? false : seen.add(it.s.id)));
      if (far) { // the national view: one plate per place, its first species inside, a ring in its IUCN colour
        const it = sps[0], r = S * 0.62;
        plate(ctx, a.x, a.y - r, r, STATUS_RING[worst(sps)] || "#8a8a8a");
        if (!(spr && drawWild(ctx, it.s.sprite[0], it.s.sprite[1], 1, 0.2, NaN, a.x, a.y - r * 0.45, r * 2.6, 0))) glyph(ctx, it.s, a.x, a.y - r * 0.3, r * 1.6);
        if (sps.length > 1) badge(ctx, a.x + r * 0.8, a.y - r * 1.7, sps.length);
        hit(a.x, a.y - r, r * 1.2, { kind: "species", it, at: A.id });
        drawn++;
        continue;
      }
      const ring = S * (0.55 + 0.32 * sps.length) * (Rpx >= NEAR_RPX ? 1.15 : 1);
      sps.forEach((it, q) => {
        const ang = -Math.PI / 2 + (q / sps.length) * TAU + it.ph * 0.6;
        const cx = sps.length > 1 ? a.x + Math.cos(ang) * ring : a.x, cy = sps.length > 1 ? a.y + Math.sin(ang) * ring * 0.62 : a.y;
        const n = it.s.act === "flock" || it.s.act === "school" ? 1 : n0;
        for (let j = 0; j < n; j++) {
          const [fx, fy] = figure(ctx, it, cx, cy, S, j);
          hit(fx, fy - S * 0.3, S * 0.6, { kind: "species", it, at: A.id });
        }
        if (it.s.sensitive && Rpx >= NEAR_RPX) { ctx.globalAlpha = 0.5; ctx.fillStyle = STATUS_RING[it.s.iucn.code]; ctx.beginPath(); ctx.arc(cx, cy + S * 0.18, 2.5 * px, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }
        drawn++;
      });
      if (!still) animated++;
    }
  }
  function worst(sps) {
    const rank = { CR: 5, EN: 4, VU: 3, NT: 2, LC: 1 };
    let b = "NE";
    for (const it of sps) if ((rank[it.s.iucn.code] || 0) > (rank[b] || 0)) b = it.s.iucn.code;
    return b;
  }
  function badge(ctx, x, y, n) {
    const r = 6.5 * px;
    ctx.fillStyle = "#2f6b3a"; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(x, y); ctx.scale(px, px); ctx.fillStyle = "#ffffff"; ctx.font = "600 9px system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(n), 0, 0.5); ctx.restore();
  }

  function routeLine(ctx, L, col, alpha, dir, v) {
    const p = L.pts, n = p.length / 2, m = 40 * px;
    const out = (i) => { const x = p[2 * i], y = p[2 * i + 1]; return (x < v.x0 - m) | ((x > v.x1 + m) << 1) | ((y < v.y0 - m) << 2) | ((y > v.y1 + m) << 3); };
    ctx.globalAlpha = alpha; ctx.strokeStyle = col; ctx.lineWidth = 2 * px; ctx.setLineDash([6 * px, 7 * px]);
    // only the segments near the view: close in, a whole route is ~10^5 css px of dashes (19 ms a frame on a slow phone)
    ctx.beginPath();
    let pen = false, o0 = out(0);
    for (let i = 1; i < n; i++) {
      const o1 = out(i);
      if (o0 & o1) pen = false; // both ends off the same side: not in view
      else { if (!pen) ctx.moveTo(p[2 * i - 2], p[2 * i - 1]); ctx.lineTo(p[2 * i], p[2 * i + 1]); pen = true; }
      o0 = o1;
    }
    ctx.stroke(); ctx.setLineDash([]);
    // arrows every ~220 css px along it, pointing the way the animals go this month
    const step = Math.max(220 * px, L.len / 40);
    ctx.fillStyle = col;
    for (let d = step * 0.5; d < L.len; d += step) {
      pointAt(L, d, P4);
      if (P4[0] < v.x0 - m || P4[0] > v.x1 + m || P4[1] < v.y0 - m || P4[1] > v.y1 + m) continue;
      const a = Math.atan2(P4[3], P4[2]) + (dir < 0 ? Math.PI : 0), r = 5 * px;
      ctx.beginPath();
      ctx.moveTo(P4[0] + Math.cos(a) * r, P4[1] + Math.sin(a) * r);
      ctx.lineTo(P4[0] + Math.cos(a + 2.5) * r, P4[1] + Math.sin(a + 2.5) * r);
      ctx.lineTo(P4[0] + Math.cos(a - 2.5) * r, P4[1] + Math.sin(a - 2.5) * r);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  let hovMig = null; // the migration whose animal the pointer is on (its route shows)
  function drawMigrations(ctx, v, f) {
    const icon = Math.max(18, iconPx(Rpx) * (Rpx < MID_RPX ? 1.15 : 0.95)), S = icon * px;
    const pad = S * 2;
    for (const g of migs) {
      if (!g.phase || g.lv <= 0.02) continue;
      const mm = g.m, dir = g.phase === "north" || g.phase === "leave" ? -1 : 1, col = ROUTE_COL[mm.id] || "#ffffff";
      for (const L of g.paths) {
        if (!L.len) continue;
        // (the dashed route: in Toàn cảnh, or while one of its animals is pointed at; main.js state.mapDetail)
        if ((app.state?.mapDetail ?? 2) >= 2 || hovMig === g) routeLine(ctx, L, col, mm.id === "ca_linh" ? 0.35 : 0.55, dir, v);
        // moving animals: one every ~170 css px of route (at most 64 per route), drawn only in view. The route holds 2^k
        // evenly spaced, so zooming in only adds animals between those drawn (each keeps its id, j), and they move by a
        // phase carried from frame to frame, so a change of speed with the zoom never moves them (loop 2D r3: every
        // spacing and phase was a function of the zoom, and Côn Đảo's turtles all jumped at each wheel step, 16 % a frame)
        const want = Math.max(170 * px / Math.max(0.3, g.lv), L.len / 64);
        const k = Math.max(0, Math.min(6, Math.floor(Math.log2(L.len / want)))), n = 2 ** k, spacing = L.len / n;
        const speed = (mm.id === "ca_linh" ? 14 : mm.id === "turtles" ? 10 : 34) * px; // css px per second
        if (!still && L.t0 != null) L.ph = ((L.ph || 0) + Math.max(0, Math.min(0.25, tm - L.t0)) * speed) % L.len;
        L.t0 = still ? null : tm;
        const off = still ? 0.5 * L.len / 64 : L.ph || 0;
        for (let i = 0; i < n; i++) {
          const j = i * (64 / n);
          let d = (off + i * spacing) % L.len;
          if (dir < 0) d = L.len - d;
          pointAt(L, d, P4);
          const x = P4[0], y = P4[1];
          if (x < v.x0 - pad || x > v.x1 + pad || y < v.y0 - pad || y > v.y1 + pad) continue;
          const wob = hash01(g.j * 97 + j, 5) - 0.5, nx = -P4[3], ny = P4[2], nl = Math.hypot(nx, ny) || 1;
          const fx = x + (nx / nl) * wob * S * 0.8, fy = y + (ny / nl) * wob * S * 0.8;
          const [kind, vv] = mm.sprite;
          if (!(spr && drawWild(ctx, kind, vv, P4[2] * dir, P4[3] * dir, still ? 0 : tm + j * 0.37, fx, fy, S * FRAME))) {
            ctx.globalAlpha = 0.9; ctx.drawImage(glowSprite(col), fx - S * 0.3, fy - S * 0.3, S * 0.6, S * 0.6); ctx.globalAlpha = 1;
          }
          hit(fx, fy - S * 0.2, S * 0.55, { kind: "migration", g });
          drawn++;
        }
        if (!still) animated++;
      }
    }
  }

  function frame(ctx, cam, f, clockS) {
    update();
    s = cam.scale; px = 1 / s; Rpx = R * s; tm = clockS; still = f.still;
    nh = 0; animated = 0; drawn = 0;
    if (!D) return;
    const v = cam.view();
    spr = wildReady(app);
    drawMigrations(ctx, v, f);
    drawAnchors(ctx, v);
    ctx.globalAlpha = 1;
  }

  // --- the motion item ---------------------------------------------------------------------------------------------------
  const cap = M.frameCap(1000 / 30);
  const perf = app.perf ? (app.perf.wildlife = []) : [];
  let clockMs = 0, clockAt = 0, wasAnimated = false;
  const running = () => on && !!D && wasAnimated && !M.idle && M.enabled;
  M.register({
    id: "wildlife", z: 94, belowLabels: true,
    active: () => running() && cap.due(),
    draw(ctx, cam, _a, f) {
      if (!on) { nh = 0; wasAnimated = false; return; }
      if (!D) { ensure(); return; }
      const t0 = performance.now();
      if (running()) { clockMs += clockAt ? Math.min(t0 - clockAt, 250) : 0; clockAt = t0; } else clockAt = 0;
      cap.drew();
      frame(ctx, cam, f, clockMs / 1000);
      wasAnimated = animated > 0;
      if (drawn && perf.push(performance.now() - t0) > 240) perf.shift();
    },
  });

  // --- hover and click: a static layer that draws nothing and hits last frame's figures ----------------------------------
  app.registerStaticLayer({
    id: "wildlife", z: 96, snapshot: false,
    visible: () => on,
    draw() {},
    hit(x, y) {
      let best = -1, bd = Infinity;
      for (let k = 0; k < nh; k++) { const d = (x - hx[k]) ** 2 + (y - hy[k]) ** 2; if (d < hr[k] * hr[k] && d < bd) { bd = d; best = k; } }
      const o = best < 0 ? null : hitObj[best], g = o?.kind === "migration" ? o.g : null;
      if (g !== hovMig) { hovMig = g; app.requestDraw(); }
      return o;
    },
    tooltip(o) {
      if (o.kind === "migration") return `<b>${esc(nameOf(o.g.m))}</b><br><span class="muted">${esc(phaseText(o.g))}</span><br>${esc(t("Click: migration card"))}`;
      const sp = o.it.s;
      return `<b>${esc(nameOf(sp))}</b> <i>${esc(sp.sci)}</i><br><span class="muted">IUCN ${esc(sp.iucn.code)} · ${esc(lang === "en" ? sp.iucn.en : sp.iucn.vi)}</span><br>${esc(t("Click: species card"))}`;
    },
    click(o) {
      if (o.kind === "migration") card.openMigration(o.g.m, phaseText(o.g));
      else card.openSpecies(o.it.s, o.at);
      return true;
    },
  });

  app.ui?.addMapToggle?.({
    id: "wildlife", group: "nature", icon: "🦜", default: false, label: t("Wildlife"), nature: "measured",
    title: t("Flagship species at the protected areas their sources name (Wikipedia, park interviews, GBIF CC0 / CC BY records; IUCN category via GBIF), in their months, and seasonal migrations: the East Asian–Australasian Flyway, sarus cranes at Tràm Chim, sea turtles nesting on Côn Đảo, cá linh with the Mekong flood. Animals are drawn far larger than life (symbolic); motion, numbers and the routes between the places are illustrative. Sensitive species are never placed precisely."),
    get: () => on,
    set: (val) => { on = !!val; if (on) ensure(); else card.close(); key = NaN; wasAnimated = true; app.requestDraw(); },
  });

  app.wildlife = {
    get on() { return on; }, card, get data() { return D; }, get anchors() { return anchors; }, get migrations() { return migs; },
    get state() { return { month: curM, hour: curH, drawn, hits: nh, animated, sprites: spr }; },
    at: (k) => (k < nh ? { x: hx[k], y: hy[k], o: hitObj[k] } : null), phaseText,
  };
}
