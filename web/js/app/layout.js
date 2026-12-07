// The layout manager: one placement pass decides where every floating overlay sits, desktop and phone, so that no two
// visible overlays overlap; overlays register once (app.layout.add) instead of guarding against each other. The
// contract, slot table and the eviction rule: docs/DATA_CONTRACTS.md "Layout". Rank: fixed > user (latest opened
// first) > ambient (by priority); the lower rank of a conflict gives way (a user overlay close()s, an ambient one hides
// until there is room again). Passes run in a microtask, never an animation frame.

export const PANEL_OVER_DOCK_W = 1180; // desktops up to this width: an open province panel covers a right dock
// Every floating box that must not overlap another (regress "no visible overlay overlaps" reads this line, and the
// zoombar's free-spot search avoids the same set, so a new overlay added here counts for both)
export const FLOATING = ".panel, #topbar, #conditions, #attrib-mini, .toast, #toast, .gd-tip, .gd-try";
export const MM_LEFT = 266; // #lens-area's left edge beside the minimap (css/style.css)
const M = 10, GAP = 8, Z = 24; // margin to the area's edge, gap between overlays, the anchor zone

const rank = (e) => (e.kind === "fixed" ? 1e9 : e.kind === "user" ? 1e6 + e.at : e.priority || 0);
const overlap = (a, b) => Math.min(a.r, b.r) - Math.max(a.x, b.x) > 2 && Math.min(a.b, b.b) - Math.max(a.y, b.y) > 2;

/**
 * The pure placement: entries are {id, slot, order, kind, at, priority, minW, minH, w0, h0, rect?, heightAt?(w)};
 * pinned ones (slot null) carry their rect {x, y, r, b}. → {rects: [{x, y, r, b, e}]} or {loser} (an entry that must
 * give way before anything can be placed without an overlap).
 */
export function solve(entries, A) {
  const rects = [];
  const lose = (a, b) => (rank(a) < rank(b) ? a : b); // (a tie: the later one)
  for (const e of entries) {
    if (e.slot) continue;
    const q = { x: Math.max(e.rect.x, A.x0), y: Math.max(e.rect.y, A.y0), r: Math.min(e.rect.r, A.x1), b: Math.min(e.rect.b, A.y1), e };
    // mostly outside the map area (behind a sheet, a panel or a dock): an ambient one steps out of sight; no obstacle
    const half = q.b - q.y < (e.rect.b - e.rect.y) / 2 || q.r - q.x < (e.rect.r - e.rect.x) / 2;
    if (half && e.kind === "ambient") return { loser: e };
    if (q.r - q.x <= 2 || q.b - q.y <= 2) continue;
    for (const o of rects) if (overlap(o, q) && (o.e.kind !== "fixed" || e.kind !== "fixed")) return { loser: lose(o.e, e) };
    rects.push(q);
  }
  const placed = entries.filter((e) => e.slot).sort((a, b) => (a.slot[0] === b.slot[0] ? a.order - b.order : a.slot[0] === "b" ? -1 : 1));
  for (const e of placed) {
    const top = e.slot[0] === "t", side = e.slot[1];
    // a reader's card short of room with nobody to blame (a narrow map) still opens, smaller; down to MIN px
    const soft = e.kind === "user", MIN = 60;
    const minW = Math.min(e.w0, e.minW || e.w0), hb = Math.min(e.h0, e.minH || e.h0, soft ? MIN : Infinity);
    const ax = side === "l" ? A.x0 + M : side === "r" ? A.x1 - M : (A.x0 + A.x1) / 2;
    let edge = top ? A.y0 + M : A.y1 - M, x = 0, w = 0, stack = [];
    for (let k = 0; ; k++) {
      const y0 = top ? edge : edge - hb, y1 = top ? edge + hb : edge;
      // the slot is full: the lowest rank of this one and what it stacked past gives way
      if (y0 < A.y0 + M - 1 || y1 > A.y1 - M + 1 || k > 20) return { loser: stack.reduce((a, q) => lose(a, q.e), e) };
      const band = rects.filter((q) => q.b > y0 && q.y < y1);
      // what sits on the anchor zone (its minimum width from the corner: an item earlier in this slot, the bottom row
      // under the bottom slots): stack past it
      const z = Math.max(Z, minW), z0 = side === "l" ? ax : side === "r" ? ax - z : ax - z / 2;
      const on = band.filter((q) => q.x < z0 + z && q.r > z0);
      if (on.length) { stack.push(...on); edge = top ? Math.max(...on.map((q) => q.b)) + GAP : Math.min(...on.map((q) => q.y)) - GAP; continue; }
      let l = A.x0 + M, r = A.x1 - M, by = null;
      for (const q of band) {
        if (q.r < ax && q.r + GAP > l) { l = q.r + GAP; if (side !== "l") by = q; }
        if (q.x > ax && q.x - GAP < r) { r = q.x - GAP; if (side !== "r") by = q; }
      }
      if (side === "l") l = ax; else if (side === "r") r = ax;
      w = Math.min(e.w0, r - l);
      if (w < (soft && !by ? MIN : minW)) return { loser: by ? lose(by.e, e) : e };
      x = side === "l" ? l : side === "r" ? r - w : Math.max(l, Math.min(ax - w / 2, r - w));
      break;
    }
    const hn = w < e.w0 && e.heightAt ? e.heightAt(w) : e.h0;
    // shorter where something lies across its column further from the corner
    let lim = top ? A.y1 - M : A.y0 + M, by = null;
    for (const q of rects) {
      if (Math.min(q.r, x + w) - Math.max(q.x, x) <= 2) continue;
      if (top && q.y >= edge - 1 && q.y - GAP < lim) { lim = q.y - GAP; by = q; }
      if (!top && q.b <= edge + 1 && q.b + GAP > lim) { lim = q.b + GAP; by = q; }
    }
    const h = Math.min(hn, top ? lim - edge : edge - lim);
    if (h < Math.min(hn, soft && !by && !stack.length ? MIN : e.minH || hn)) return { loser: [...stack, ...(by ? [by] : [])].reduce((a, q) => lose(a, q.e), e) };
    const q = { x, y: top ? edge : edge - h, r: x + w, b: top ? edge + h : edge, e, w, h, short: h < hn };
    for (const o of rects) if (overlap(o, q)) return { loser: lose(o.e, e) }; // (a last check)
    rects.push(q);
  }
  return { rects };
}

export function createLayout({ area, isPhone, onPass }) {
  const items = [];
  const body = document.body;
  let seq = 0, queued = false, last = [];
  const watched = new WeakSet();
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => schedule()) : null;
  const elOf = (it) => (typeof it.el === "function" ? it.el() : it.el);
  const watch = (el) => { if (el && ro && !watched.has(el)) { watched.add(el); ro.observe(el); } };
  const off = (it, el, v) => { if (it.hide) it.hide(v); else el.classList.toggle("lo-off", v); it.off = v; };
  const unplace = (el) => { const s = el.style; s.left = s.top = s.right = s.bottom = s.maxWidth = s.maxHeight = s.transform = ""; };

  function schedule() {
    if (queued) return;
    queued = true;
    queueMicrotask(pass);
  }

  function pass() {
    queued = false;
    const phone = isPhone();
    // Not a collision rule, kept here so the width lives in one place: up to PANEL_OVER_DOCK_W an open province panel
    // covers a right dock (css body.panel-over-dock: --dock-right 0) instead of leaving ~290 px of map beside both.
    body.classList.toggle("panel-over-dock", !phone && innerWidth <= PANEL_OVER_DOCK_W && body.classList.contains("panel-open"));
    const A = area();
    // The minimap gives way when the bottom row (the Map button) has no room beside it.
    const dock = document.getElementById("lens-dock");
    body.classList.toggle("mm-off", !phone && A.x1 - A.x0 - MM_LEFT - M < GAP + (dock?.offsetWidth || 170));
    // and the bottom row itself when a left dock and the province panel leave it a sliver (an 820 px tablet)
    body.classList.toggle("la-off", !phone && A.x1 - A.x0 < 120);
    const live = [];
    for (const it of items) {
      const el = elOf(it);
      if (!el) continue;
      watch(el);
      const spec = phone && it.phone ? { ...it, ...it.phone } : it;
      const on = !(phone && it.phone === false) && el.isConnected && !el.hidden && el.getClientRects().length > 0;
      if (!on) {
        it.shown = false;
        if (it.off) off(it, el, false);
        if (it.placed) { unplace(el); it.placed = false; }
        continue;
      }
      if (!it.shown) { it.shown = true; it.at = ++seq; }
      const kind = typeof spec.kind === "function" ? spec.kind() : spec.kind || "ambient";
      live.push({ it, el, id: it.id, slot: spec.slot || null, order: spec.order || 0, kind, at: it.at, priority: spec.priority || 0, minW: spec.minW || 0, minH: spec.minH || 0 });
    }
    // natural sizes: every placed overlay back to its CSS size first (one layout for all of them), then read
    for (const e of live) if (e.slot) { const s = e.el.style; s.maxWidth = s.maxHeight = ""; s.left = s.top = "0px"; s.right = s.bottom = "auto"; s.transform = "none"; }
    for (const e of live) {
      if (e.slot) {
        e.w0 = e.el.offsetWidth; e.h0 = e.el.offsetHeight;
        e.heightAt = (w) => { e.el.style.maxWidth = `${Math.floor(w)}px`; const h = e.el.offsetHeight; e.el.style.maxWidth = ""; return h; };
      } else { const r = e.el.getBoundingClientRect(); e.rect = { x: r.left, y: r.top, r: r.right, b: r.bottom }; }
    }
    // phones: one placed user card at a time, the latest
    const gone = new Set(phone ? live.filter((e) => e.slot && e.kind === "user").sort((a, b) => b.at - a.at).slice(1) : []);
    let res = null;
    for (let k = 0; k <= live.length; k++) {
      res = solve(live.filter((e) => !gone.has(e)), A);
      if (!res.loser) break;
      gone.add(res.loser);
    }
    const at = new Map((res?.rects || []).map((q) => [q.e, q]));
    for (const e of live) {
      const q = at.get(e), s = e.el.style;
      if (gone.has(e) && e.kind === "user" && e.it.close) { e.it.close(); if (e.el.hidden || !e.el.getClientRects().length) continue; }
      off(e.it, e.el, gone.has(e) || (!q && !!e.slot));
      if (!e.slot) continue;
      e.it.placed = true;
      if (!q) continue;
      s.left = `${Math.round(q.x)}px`; s.top = `${Math.round(q.y)}px`;
      s.maxWidth = q.w < e.w0 ? `${Math.floor(q.w)}px` : "";
      s.maxHeight = q.short ? `${Math.floor(q.h)}px` : "";
    }
    last = (res?.rects || []).map((q) => ({ id: q.e.id, slot: q.e.slot, kind: q.e.kind, x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.r - q.x), h: Math.round(q.b - q.y) }));
    onPass?.();
  }

  if (typeof MutationObserver === "function") {
    const mo = new MutationObserver(schedule);
    mo.observe(body, { attributes: true, attributeFilter: ["class", "style"], childList: true }); // panel-open, dock-open, --dock-*, overlays added
    mo.observe(body, { attributes: true, attributeFilter: ["hidden"], subtree: true }); // cards and panels shown / hidden
  }
  addEventListener("resize", schedule);
  return {
    /** Register an overlay (see above); → remove(). */
    add(spec) {
      const it = { ...spec, at: 0, shown: false, off: false, placed: false };
      items.push(it);
      schedule();
      return () => {
        const i = items.indexOf(it);
        if (i >= 0) items.splice(i, 1);
        const el = elOf(it);
        if (el) { if (it.off) off(it, el, false); if (it.placed) unplace(el); }
        schedule();
      };
    },
    /** The overlays as placed by the last pass (tests, the hex card): [{id, slot, kind, x, y, w, h}]. */
    rects: () => last,
    schedule,
    pass,
  };
}
