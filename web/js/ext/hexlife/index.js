// Living tiles: per-hex life and interaction, drawn as app.motion items above the cached static map (which is never
// redrawn for them).
//   hover     (mouse only) only says what a click would do (owner 2026-11-30: hovering made an island's trees appear):
//             a hand pointer over anything clickable, and a faint outline of a province a click would open. Nothing
//             is added or revealed; the life below moves on its own (and the trees sway: ext/living).
//   click     a click on a province not open yet selects it as before (no card). A click inside the open province,
//             or on water or beyond the borders, spreads a ripple ring from the hex, then a small card flips in beside
//             it: terrain, elevation, land cover, the rice-season stage (with "Rice seasons" on), province and commune
//             (and a button that opens the province when it is not the open one: the I key). City tiles, layer sites
//             and modes (City View, advisors) keep their own clicks and get no card. Phones: no hover effects.
//   keyboard  the map has no keyboard hex focus (arrows pan), so I opens the card for the hex in the middle of the
//             map; focus moves to the card, Esc closes it (and goes on to do what Esc did before).
//   life      at close zoom (hex radius ≥ 44 css px) a buffalo or a farmer in a nón lá in some paddies, a boat on some
//             river hexes, ducks on some delta ponds: few, deterministic per hex, illustrative (life.js).
// Frames: a frame cap (30 fps) while the click ring runs, and for the life while it is on
// screen, motion is on and the map is not idle (app.motion.idle, 60 s): zero frames otherwise. Effects off or reduced
// motion: the lift and the life are drawn still, no rustle, ripples or ring.
import { t } from "../../i18n.js";
import { esc, int } from "../../format.js";
import { symbolPxPerM } from "../../core/scale.js";
import { stateOutline } from "../../world.js";
import { bucketPx, getSprite, drawSprite } from "../../render/art/sprites.js";
import { hash01 } from "../../hex.js";
import { gaitT } from "../../core/util.js";
import { atlasReady, drawSprite as drawAtlas } from "../street/atlas.js";
import { CARRIER } from "../twofive/hook.js";
import { riverHalfWidthAt } from "../../render/art/water.js";
import { grazeState, grazeWalk, pingPong, workFrame } from "../people/plan.js";
import { lifeAt, riverSpots, LIFE_SPRITES } from "./life.js";

const LIFE_MIN_RPX = 44, RING_MS = 750;
const PCT = [["forest", "Forest"], ["crop", "Cropland"], ["pasture", "Pasture"], ["grass", "Grassland"], ["shrub", "Shrubland"],
  ["wetland", "Wetland"], ["developed", "Built-up"]];
const STAGE_NAME = { plant: "Transplanting (flooded fields)", grow: "Green rice", ripe: "Ripening", harvest: "Harvest (gold)", fallow: "Fallow" };

export function install(app) {
  const M = app.motion;
  if (!M?.register) return;
  const w = app.w, grid = w.grid, R = grid.R, raw = w.raw;
  const phone = !!app.isMobile?.();
  const perf = app.perf ? (app.perf.hexlife = []) : [];
  let on = true, mouse = false;
  const canvas = document.getElementById("map");
  addEventListener("pointermove", (e) => { mouse = e.pointerType === "mouse"; }, { passive: true, capture: true }); // (capture: known before the map emits "hover")
  const lensOn = () => !!(app.state.lens || app.shownLens?.());
  const cap = M.frameCap(1000 / 30);

  // --- hover: says what a click would do, and nothing else (no tree or ripple appears: owner 2026-11-30) -------------------
  // Over something that takes a click (a layer's item, a city, a province of Vietnam) the pointer becomes a hand; over a
  // province that is not the open one its outline shows faintly (a click opens it). Open sea and land abroad: nothing.
  const hv = { prov: -1 };
  const sel = () => app.state.selectedState;
  app.on("hover", (h) => {
    if (!canvas) return;
    const c = h?.cell ?? -1, own = c >= 0 ? w.raw.owner[c] : -1, land = c >= 0 && !w.water[c] && own >= 0;
    const click = !!(h && (h.item != null || h.city || h.resource)) || land;
    canvas.style.cursor = click ? "pointer" : "";
    const prov = on && mouse && !phone && land && !h.item && !h.city && own !== sel() && !lensOn() ? own : -1;
    if (prov !== hv.prov) { hv.prov = prov; app.requestDraw(); }
  });
  function drawHover(ctx, cam) {
    if (hv.prov < 0 || hv.prov === sel()) return;
    const o = stateOutline(w, hv.prov), s = cam.scale;
    ctx.save();
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(40,26,10,.3)"; ctx.lineWidth = 3.6 / s; ctx.stroke(o.path); // (a thin shade under it: it reads on the pale fields too)
    ctx.strokeStyle = "rgba(255,248,226,.85)"; ctx.lineWidth = 1.5 / s; ctx.stroke(o.path);
    ctx.restore();
  }

  // --- click: the ripple ring and the card -----------------------------------------------------------------------
  const ring = { cell: -1, at: -1e9 };
  const card = document.createElement("div");
  card.className = "panel hl-card";
  card.hidden = true;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", t("Hex details"));
  document.body.appendChild(card);
  let cardCell = -1, cardTimer = 0, opener = null; // opener: what had focus when I opened the card (focus goes back)

  app.on("mapclick", (ev) => {
    if (!on || app.mode || ev.city || ev.layer || !(ev.cell >= 0)) return false;
    // A click on a province not open yet just selects it (a card on top of the new panel was clutter, a whole phone
    // screen of it); a click inside the open province shows the card and takes the click (on touch it replaces the
    // tooltip that tap showed). Water and land beyond the borders: the card, and the click goes on (it deselects).
    if (ev.state != null && ev.state !== app.state.selectedState) { hideCard(); return false; }
    open(ev.cell, false);
    return ev.state != null;
  });
  function open(cell, focus) {
    ring.cell = cell;
    ring.at = performance.now();
    clearTimeout(cardTimer);
    app.requestDraw();
    // the card flips in as the ring spreads (at once with Effects off)
    if (M.enabled) cardTimer = setTimeout(() => showCard(cell, focus), 220);
    else showCard(cell, focus);
  }
  function hideCard() {
    clearTimeout(cardTimer);
    if (card.hidden) return;
    const hadFocus = card.contains(document.activeElement);
    card.hidden = true;
    cardCell = -1;
    // (Esc or ✕ from the keyboard left focus on <body>)
    if (hadFocus) (opener?.isConnected && opener.getClientRects().length ? opener : canvas)?.focus({ preventScroll: true });
    opener = null;
  }

  function cardHtml(i) {
    const rows = [];
    const row = (k, v) => rows.push(`<dt>${esc(k)}</dt><dd>${v}</dd>`);
    const name = (table, id) => t(table.find((x) => x.id === id)?.name || "");
    let title;
    if (w.water[i]) {
      title = name(w.tables.water, w.water[i]) || t("Water");
      if (raw.elev[i] < 0) row(t("Elevation"), esc(t("{n} m deep", { n: int(-raw.elev[i]) })));
    } else {
      title = [w.cover[i] > 0 ? name(w.tables.cover, w.cover[i]) : "", w.relief[i] > 0 ? name(w.tables.relief, w.relief[i]) : ""].filter(Boolean).join(" · ") || t("Land");
      if (!(raw.remote || []).includes(i)) row(t("Elevation"), `${esc(int(raw.elev[i]))} m`);
      if (w.pct) {
        const parts = PCT.map(([k, label]) => [label, w.pct[k]?.[i] || 0]).filter((p) => p[1] >= 5).sort((a, b) => b[1] - a[1]).slice(0, 3);
        if (parts.length) row(t("Land cover"), parts.map(([label, p]) => `${esc(t(label))} ${esc(int(p))}%`).join(" · "));
      }
      const stage = riceStage(i);
      if (stage) row(t("Rice season"), `<i class="hl-sw" style="background:${esc(stage.color)}"></i>${esc(t(STAGE_NAME[stage.id]))}`);
    }
    const o = raw.owner[i];
    if (o >= 0) {
      row(t("Province"), esc(raw.states[o].name));
      const c = commune(i);
      if (c) row(t("Commune"), esc(c));
    } else if (o === -2) rows.push(`<dd class="hl-muted">${esc(t("Beyond the borders (not mapped)"))}</dd>`);
    const btn = o >= 0 && o !== app.state.selectedState ? `<button type="button" class="hl-open">${esc(t("Open {name}", { name: raw.states[o].name }))}</button>` : "";
    return `<div class="hl-in"><button type="button" class="hl-x" aria-label="${esc(t("Close"))}" title="${esc(t("Close"))}">×</button>
      <div class="hl-title">${esc(title)}</div><dl>${rows.join("")}</dl>${btn}
      <div class="hl-note">${esc(t("Farm and village motifs on the map are illustrative."))}</div></div>`;
  }
  let riceIdx = null;
  function riceStage(i) {
    const L = app.living?.data, S = app.living?.seasons;
    if (!L?.rice || !S || !app.living.on?.seasons) return null;
    riceIdx ||= new Map(L.rice.cells.map((c, k) => [c, k]));
    const k = riceIdx.get(i);
    if (k == null) return null;
    const id = S.stageOf(app.living.month())[L.rice.region[k]];
    return id ? { id, color: { plant: "#86c2b4", grow: "#47a838", ripe: "#b9c23a", harvest: "#e7b532", fallow: "#a4855a" }[id] } : null;
  }
  function commune(i) {
    const st = app.communes?.state;
    if (!st?.model) {
      // communes.json is lazy (0.4 MB): load it once a card asks, then fill the line in
      app.communes?.load?.().then(() => { if (cardCell === i && !card.hidden) fill(i); });
      return null;
    }
    const layer = app.staticLayers?.().find((l) => l.id === "communes");
    return layer?.hit?.(grid.cx(i), grid.cy(i))?.full || null;
  }
  function fill(i) {
    card.innerHTML = cardHtml(i);
    app.emit("hexcard", { cell: i, el: card.querySelector(".hl-in") }); // extensions add to the card (ext/explore: photos)
  }
  function showCard(cell, focus) {
    cardCell = cell;
    fill(cell);
    card.hidden = false;
    card.classList.remove("hl-flip");
    void card.offsetWidth; // restart the flip
    card.classList.add("hl-flip");
    place();
    if (focus && !card.contains(document.activeElement)) opener = document.activeElement;
    if (focus) (card.querySelector(".hl-open") || card.querySelector(".hl-x"))?.focus();
  }
  // beside the hex, inside the part of the map free of panels and docks; hidden when the hex leaves it
  function place() {
    if (card.hidden || cardCell < 0) return;
    const cam = app.cam, a = app.visibleArea?.() || { x0: 0, y0: 0, x1: innerWidth, y1: innerHeight };
    const [sx, sy] = cam.toScreen(grid.cx(cardCell), grid.cy(cardCell));
    if (sx < a.x0 || sx > a.x1 || sy < a.y0 || sy > a.y1) { card.style.visibility = "hidden"; return; }
    card.style.visibility = "";
    // no taller than that free part (it scrolls): a landscape phone's ~155 px strip above the province sheet left the
    // 220 px card's foot under the sheet
    card.style.maxHeight = `${Math.max(80, Math.floor(a.y1 - a.y0 - 12))}px`;
    const cw = card.offsetWidth, ch = card.offsetHeight, r = R * cam.scale;
    let x = sx + r + 10;
    if (x + cw > a.x1 - 6) x = sx - r - 10 - cw;
    x = Math.max(a.x0 + 6, Math.min(x, a.x1 - cw - 6));
    let y = sy - ch / 2;
    // No room beside the hex (phones): below it, or above it, so the card never covers the hex and a search pick's
    // pin and label (which sit above the hex).
    if (x < sx + r + 4 && x + cw > sx - r - 4) y = sy + r + 14 + ch <= a.y1 - 6 ? sy + r + 14 : sy - r - 40 - ch;
    y = Math.max(a.y0 + 6, Math.min(y, a.y1 - ch - 6));
    // visibleArea() leaves the overlays of the map's corners in (app/layout.js: the minimap, the status chips, History,
    // the calendar, the checklist...): keep the card off each, beside it on the side away from it (above the bottom
    // corners' ones), else under or over it
    const avoid = (m) => {
      const hit = () => x < m.right && x + cw > m.left && y < m.bottom && y + ch > m.top;
      if (!hit()) return;
      if (m.slot?.[0] === "b" || m.id === "minimap-wrap") { if (m.top - ch - 6 >= a.y0 + 6) y = m.top - ch - 6; }
      else if (m.left + m.right > 2 * x + cw) x = Math.max(a.x0 + 6, m.left - cw - 6); // (it is to the right)
      else x = Math.min(m.right + 6, a.x1 - cw - 6);
      // no room beside it (the full-width History card of a landscape phone): under it, else over it
      if (hit()) {
        if (m.bottom + 6 + ch <= a.y1 - 6) y = m.bottom + 6;
        else if (m.top - ch - 6 >= a.y0 + 6) y = m.top - ch - 6;
      }
    };
    const all = (app.layout?.rects() || []).filter((q) => q.kind !== "fixed" || q.id === "minimap-wrap")
      .map((q) => ({ ...q, left: q.x, top: q.y, right: q.x + q.w, bottom: q.y + q.h }));
    // first a spot beside, under or over one it covers that is clear of all of them (moving off one at a time swung it
    // between the History card and the legend on a 1024 px desktop, ending on one); else the moves one by one
    const hits = (X, Y, m) => X < m.right && X + cw > m.left && Y < m.bottom && Y + ch > m.top;
    const ok = ([X, Y]) => X >= a.x0 + 6 && X + cw <= a.x1 - 6 && Y >= a.y0 + 6 && Y + ch <= a.y1 - 6 && !all.some((m) => hits(X, Y, m));
    if (!ok([x, y])) {
      const c = [];
      for (const m of all) {
        if (!hits(x, y, m)) continue;
        const L = [m.left - cw - 6, y], Rt = [m.right + 6, y], U = [x, m.bottom + 6], O = [x, m.top - ch - 6];
        const away = m.left + m.right > 2 * x + cw ? [L, Rt] : [Rt, L];
        c.push(...(m.slot?.[0] === "b" || m.id === "minimap-wrap" ? [O, ...away, U] : [...away, U, O]));
      }
      const best = c.find(ok);
      if (best) [x, y] = best;
      else for (let k = 0; k < 2; k++) all.forEach(avoid); // (twice: moved off one onto another)
    }
    card.style.left = `${Math.round(x)}px`;
    card.style.top = `${Math.round(y)}px`;
  }
  card.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.classList.contains("hl-x")) hideCard();
    else if (b.classList.contains("hl-open") && raw.owner[cardCell] >= 0) {
      app.selectState(raw.owner[cardCell], { fly: false });
      hideCard();
    }
  });
  app.on("camera", place);
  app.on("resize", place); // a rotation, a dock or sheet: the hex moves on screen without a camera change
  app.on("layout", place); // an overlay opened, closed or moved
  // a tap on the rest of the UI (History, a lens, a story) closes it, like a popover: a panel opening over the card's
  // place left the card on top of it (z 20 after it in the DOM)
  document.addEventListener("pointerdown", (e) => { if (!card.hidden && !card.contains(e.target) && e.target !== canvas) hideCard(); }, true);
  app.ui.esc.register({ id: "hexcard", el: card, isOpen: () => !card.hidden, close: () => hideCard() }); // one Esc: the card only, then the province
  app.on("mode", hideCard);
  window.addEventListener("keydown", (e) => {
    if (!on || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || (e.key !== "i" && e.key !== "I")) return;
    const tg = e.target;
    if (tg && (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || tg.isContentEditable)) return;
    if ([...document.querySelectorAll('[aria-modal="true"]')].some((m) => m.offsetParent)) return; // a dialog is up
    const a = app.visibleArea?.(), cell = a ? app.cellAt((a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2) : -1;
    if (cell < 0) return;
    e.preventDefault();
    open(cell, true);
  });

  // --- close-zoom life ---------------------------------------------------------------------------------------------
  let rivers = null, lifeKey = "";
  const life = [];
  function collectLife(cam) {
    const s = cam.scale, Rpx = R * s, v = cam.view();
    const key = `${s}|${Math.round(v.x0)}|${Math.round(v.y0)}|${Math.round(v.x1)}|${Math.round(v.y1)}`;
    if (key === lifeKey) return;
    lifeKey = key;
    life.length = 0;
    if (Rpx < LIFE_MIN_RPX) return;
    rivers ||= riverSpots(w);
    const g = grid.range(v.x0 - R, v.y0 - R, v.x1 + R, v.y1 + R);
    for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) {
      const i = r * grid.cols + c;
      const it = i >= 0 && i < grid.size ? lifeAt(w, i, rivers, Rpx) : null;
      if (it) { it.ph = hash01(i, 820) * 6.283; life.push(it); }
    }
  }
  function drawLife(ctx, cam, dpr, tt, f = null) {
    const u = symbolPxPerM(R * cam.scale) / cam.scale, k = u / 0.12;
    const upx = bucketPx(k * dpr * cam.scale, { min: 6, max: 256 });
    const spr = (kind) => getSprite(`hexlife:${kind}`, upx, LIFE_SPRITES[kind].box, LIFE_SPRITES[kind].paint);
    const h = 0.25 * k; // (the map's shared declutter: a buffalo or a boat is left out under an icon, a label or a crowd)
    // the rendered figures (street/atlas.js, so the 2.5D layer's models): each faces the way it goes and steps with the
    // ground it covers; until the atlas is in, the painted ones stand still (a painted figure has one facing)
    const at = atlasReady(app); // (the painted buffalo, 2.6 m, is 0.32 k long)
    for (const it of life) {
      const p = it.ph, x = it.x, y = it.y;
      if (f?.claim && !f.claim(x - h, y - 1.5 * h, x + h, y + 0.5 * h, f.PRIORITY.crowd)) continue;
      if (at && lifeFig(ctx, it, tt, u)) continue;
      if (it.kind === "buffalo") drawSprite(ctx, spr("buffalo"), x, y, k);
      else if (it.kind === "farmer") drawSprite(ctx, spr("farmer"), x, y, k);
      else if (it.kind === "boat") drawSprite(ctx, spr("boat"), x, y, k);
      else {
        const d = spr("duck");
        for (let q = 0; q < 4; q++) drawSprite(ctx, d, x + Math.cos(p + q * 1.7) * 0.07 * R, y + Math.sin(p + q * 1.7) * 0.03 * R, k);
      }
    }
  }
  const PP = { p: 0, d: 1 };
  /** One life item as its rendered figure, moving: a buffalo grazes, lifts its head, walks a few steps on (people/plan.js
   *  grazeState); a farmer bent to the transplanting; a boat up and down its stretch of river; a duck flock paddling round. */
  function lifeFig(ctx, it, tt, u) {
    const p = it.ph, x = it.x, y = it.y;
    if (it.kind === "buffalo") {
      const tj = tt + p * 2.6, st = grazeState(tj), s = grazeWalk(tj) * 0.5 * u; // (0.5 m/s while it walks)
      pingPong(s, 0.1 * R, PP);
      const bx = x + (PP.p - 0.5) * 0.1 * R;
      return st === 2 ? drawAtlas(ctx, "buffalo", 0, PP.d, 0, gaitT(s / u), bx, y, u) : drawAtlas(ctx, "buffalo_graze", 0, PP.d, 0, st + 0.5, bx, y, u);
    }
    if (it.kind === "farmer") return drawAtlas(ctx, "plant", 0, p < 3.14 ? 1 : -1, 0, workFrame(tt, p) + 0.5, x, y, u);
    if (it.kind === "boat") { // up and down its stretch, bow first both ways
      const c = Math.cos(it.ang), sn = Math.sin(it.ang), th = tt * 0.16 + p, d = Math.sin(th) * 0.12 * R, go = Math.cos(th) >= 0 ? 1 : -1;
      // (only on the river the map draws there, and no wider than 0.8 of it, core/scale.js carrierFit: its straight
      // stretch left a bend's water, and a 5.8 m sampan on the size law stood 120 px over Hà Nội's old quarter, loop 2D)
      const bx = x + c * d, by = y + sn * d, hw = riverHalfWidthAt(w, bx, by, app.cam.scale);
      if (!hw) return true;
      CARRIER.px = 2 * hw * app.cam.scale;
      const ok = drawAtlas(ctx, "sampan", 0, c * go, sn * go, tt + p, bx, by, 2.5 * u); // (unit: the boat's length, 0.3 k)
      CARRIER.px = 0;
      return ok;
    }
    const a = tt * 0.3 + p; // (ducks: the flock paddles round, on the water)
    return drawAtlas(ctx, "ducks", 0, -Math.sin(a), Math.cos(a) * 0.43, tt + p, x + Math.cos(a) * 0.07 * R, y + Math.sin(a) * 0.03 * R, u);
  }

  // --- the motion item ---------------------------------------------------------------------------------------------
  const ringing = (now) => ring.cell >= 0 && now - ring.at < RING_MS;
  const lifeMoves = () => life.length > 0 && !M.idle && !lensOn();
  let clock = 0, clockAt = 0;
  M.register({
    id: "hexlife", z: 32,
    active: () => {
      if (!on || !M.enabled) return false;
      return (ringing(performance.now()) || lifeMoves()) && cap.due();
    },
    draw(ctx, cam, a, f) {
      if (!on) return;
      const t0 = performance.now();
      const still = f.still || !M.enabled;
      const animate = !still && (ringing(t0) || lifeMoves());
      if (animate) { clock += clockAt ? Math.min(t0 - clockAt, 250) : 0; clockAt = t0; cap.drew(); } else clockAt = 0;
      const tt = clock / 1000;
      collectLife(cam); // (a gesture too: never hidden)
      if (life.length && !lensOn()) drawLife(ctx, cam, f.dpr, tt, f);
      if (!phone) drawHover(ctx, cam);
      if (!still && ringing(t0)) drawRing(ctx, cam, (t0 - ring.at) / RING_MS);
      if (perf.push(performance.now() - t0) > 120) perf.shift();
    },
  });

  function drawRing(ctx, cam, p) {
    const x = grid.cx(ring.cell), y = grid.cy(ring.cell);
    for (const [d, a] of [[0, 0.85], [0.18, 0.5]]) {
      const q = Math.max(0, Math.min(1, (p - d) / (1 - d)));
      if (q <= 0 || q >= 1) continue;
      ctx.beginPath();
      ctx.arc(x, y, R * (0.6 + q * 2.6), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,236,170,${a * (1 - q)})`;
      ctx.lineWidth = Math.max(2 / cam.scale, R * 0.06 * (1 - q * 0.6));
      ctx.stroke();
    }
  }

  // --- the switch ----------------------------------------------------------------------------------------------------
  app.ui?.addMapToggle?.({
    id: "hexlife", group: "display", icon: "⬡", hash: false, default: true,
    label: t("Living tiles"),
    title: t("A hand pointer and a faint outline show where a click opens a province; a click or tap inside the open province (or I for the middle of the map) shows a card about the place. Up close, a few buffaloes, farmers, boats and ducks: illustrative, not real data."),
    get: () => on,
    set: (v) => { on = !!v; if (!on) { hideCard(); hv.prov = -1; } lifeKey = ""; app.requestDraw(); },
  });
  injectStyle();
  app.hexlife = { get on() { return on; }, get life() { return life.length; }, get hover() { return hv.prov; }, open: (cell) => open(cell, false), hideCard, place, get cell() { return card.hidden ? -1 : cardCell; }, perf };
}

function injectStyle() {
  const s = document.createElement("style");
  s.id = "hl-style";
  s.textContent = `
.hl-card { position: fixed; z-index: 20; width: min(250px, calc(100vw - 20px)); overflow-y: auto; overscroll-behavior: contain; padding: 0; font-size: 12px; color: var(--ink); box-sizing: border-box; perspective: 600px; }
.hl-card[hidden] { display: none; }
.hl-in { position: relative; padding: 8px 10px 7px; }
.hl-flip .hl-in { animation: hl-flip .32s cubic-bezier(.2,.8,.3,1) both; transform-origin: left center; }
@keyframes hl-flip { from { transform: rotateY(-88deg); opacity: .2; } to { transform: none; opacity: 1; } }
.no-motion .hl-flip .hl-in { animation: none; }
.hl-title { font: 600 14px var(--serif); color: var(--gold-bright); padding-right: 24px; margin-bottom: 4px; }
.hl-card dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; margin: 0 0 6px; }
.hl-card dt { color: var(--ink-dim); }
.hl-card dd { margin: 0; }
.hl-muted { color: var(--ink-dim); grid-column: 1 / -1; }
.hl-sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; border: 1px solid rgba(0,0,0,.35); }
.hl-x { position: absolute; top: 0; right: 0; width: 30px; height: 30px; padding: 0; background: none; border: 0; color: var(--ink-dim); font-size: 17px; line-height: 1; cursor: pointer; }
.hl-x:hover, .hl-x:focus-visible { color: var(--gold-bright); }
.hl-open { background: none; border: 1px solid var(--line); border-radius: 4px; color: var(--gold-bright); cursor: pointer; font: inherit; padding: 3px 8px; }
.hl-open:hover, .hl-open:focus-visible { background: rgba(201,164,92,.15); }
.hl-note { color: var(--ink-dim); font-size: 10.5px; margin-top: 5px; }
@media (max-width: 700px), (max-height: 500px) and (max-width: 1000px) { .hl-card { width: min(230px, calc(100vw - 12px)); font-size: 11.5px; } .hl-note { display: none; } }`;
  document.head.appendChild(s);
}
