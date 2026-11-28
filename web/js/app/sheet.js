// Phone bottom sheets with three heights: peek (the title row), half (the default) and full (up to the top bar).
// Used for the selection panel (#city-panel), the extension docks (app.ui.dock) and panels an extension hands to
// app.ui.sheet(el) (the season calendar). Each sheet gets a handle on its top edge: a button placed right after the
// sheet in the DOM, outside it, so the owner's content (and its child count) stays its own.
//   * drag the handle (or the selection panel's title block) to resize; on release the sheet snaps to the nearest
//     height, or the next one in a flick's direction; dragging the selection panel below its peek closes it;
//   * tap / Enter / Space: the next height (peek → half → full → half); ↑ / ↓ one step; Home / End: peek / full.
// Desktop (wider than the phone layout) leaves the elements alone: no handle, no inline height.
import { t } from "../i18n.js";

export const SNAPS = ["peek", "half", "full"];
const PEEK_PX = 128;
const CLOSE_PX = 35; // released this far below the peek height: close (sheets that can close)
const HANDLE_H = 26;

/**
 * createSheets({isPhone() → bool, topbarH() → px, onChange(sheet)}) →
 *   {attach(el, {onClose?}), top() → px | null (the highest open sheet's resting top edge), snap(el, name?), layout()}
 * onChange runs after a sheet opens, closes or changes height (main.js re-frames the map).
 */
export function createSheets({ isPhone, topbarH, onChange }) {
  const sheets = new Map(); // el → {snap, onClose, handle, open}

  const heightOf = (snap) => {
    const h = innerHeight;
    if (snap === "peek") return Math.min(PEEK_PX, h * 0.4);
    if (snap === "full") return h - topbarH() - 6;
    return Math.round(h * (h < 500 ? 0.5 : 0.55)); // (landscape phones: half, the map keeps a strip above it)
  };
  const shown = (el) => !el.hidden && el.isConnected;
  const setH = (el, s, px) => {
    el.style.height = `${px}px`;
    s.handle.style.bottom = `${px - HANDLE_H}px`;
  };

  // --sheet-top on <html>: the highest open sheet's top edge (100vh without one), so a floating card can end above it
  // (ext/timeline .tl-card on phones)
  const publish = () => { const y = top(); document.documentElement.style.setProperty("--sheet-top", y == null ? "100vh" : `${Math.round(y)}px`); };
  function apply(el, s) {
    try { place(el, s); } finally { publish(); }
  }
  function place(el, s) {
    if (el.isConnected && s.handle.previousElementSibling !== el) el.after(s.handle); // (an owner that moved its element)
    if (!isPhone()) {
      el.style.removeProperty("height");
      delete el.dataset.snap;
      s.handle.hidden = true;
      return;
    }
    s.handle.hidden = !shown(el);
    el.dataset.snap = s.snap;
    setH(el, s, heightOf(s.snap));
    const names = { peek: t("title only"), half: t("half the screen"), full: t("full screen") };
    s.handle.setAttribute("aria-label", t("Panel size: {size}. Drag, or press to change", { size: names[s.snap] }));
  }

  function setSnap(el, snap) {
    const s = sheets.get(el);
    if (!s || !SNAPS.includes(snap)) return;
    const changed = s.snap !== snap;
    s.snap = snap;
    apply(el, s);
    if (changed) onChange?.(el);
  }

  function attach(el, { onClose = null } = {}) {
    if (!el || sheets.has(el)) return;
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "sheet-handle";
    if (el.id) handle.setAttribute("aria-controls", el.id);
    const s = { snap: "half", onClose, handle, open: shown(el) };
    sheets.set(el, s);
    el.classList.add("app-sheet");
    apply(el, s);
    if (typeof MutationObserver === "function") {
      new MutationObserver(() => {
        const open = shown(el);
        if (open === s.open) return;
        s.open = open;
        if (open) s.snap = "half";
        apply(el, s);
        onChange?.(el);
      }).observe(el, { attributes: true, attributeFilter: ["hidden"] });
    }

    const step = (d) => setSnap(el, SNAPS[Math.max(0, Math.min(2, SNAPS.indexOf(s.snap) + d))]);
    handle.addEventListener("keydown", (e) => {
      const k = { ArrowUp: 1, ArrowDown: -1 }[e.key];
      if (k) { e.preventDefault(); step(k); } else if (e.key === "Home") { e.preventDefault(); setSnap(el, "peek"); } else if (e.key === "End") { e.preventDefault(); setSnap(el, "full"); }
    });
    handle.addEventListener("click", () => {
      if (drag?.moved) return;
      setSnap(el, s.snap === "peek" ? "half" : s.snap === "half" ? "full" : "half");
    });

    // Dragging: from the handle, or (selection panel) its title block; from the content only downwards while the
    // content is scrolled to the top (the old swipe-to-close).
    let drag = null;
    const down = (e) => {
      if (!isPhone() || (e.pointerType === "mouse" && e.button !== 0)) return;
      const head = e.currentTarget === handle || !!e.target.closest(".cp-head");
      if (!head && (el.scrollTop > 0 || e.pointerType === "mouse")) return;
      if (e.currentTarget === el && e.target.closest("a, input, select, textarea, button")) return;
      drag = { y: e.clientY, h: el.getBoundingClientRect().height, id: e.pointerId, moved: false, head, v: 0, ly: e.clientY, lt: e.timeStamp };
    };
    const move = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = e.clientY - drag.y;
      if (!drag.moved) {
        if (Math.abs(dy) < 6 || (!drag.head && dy < 0)) return;
        drag.moved = true;
        el.classList.add("dragging-sheet");
        handle.classList.add("dragging-sheet");
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* already released */ }
      }
      drag.v = (e.clientY - drag.ly) / Math.max(1, e.timeStamp - drag.lt); // px/ms, + = down
      drag.ly = e.clientY;
      drag.lt = e.timeStamp;
      setH(el, s, Math.max(40, Math.min(heightOf("full"), drag.h - dy)));
    };
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      setTimeout(() => { if (drag === d) drag = null; }, 0); // after the click that may follow
      if (!d.moved) { drag = null; return; }
      el.classList.remove("dragging-sheet");
      handle.classList.remove("dragging-sheet");
      const h = el.getBoundingClientRect().height, hs = SNAPS.map(heightOf);
      if (s.onClose && (h < hs[0] - CLOSE_PX || (d.v > 0.5 && h < hs[0] + 10))) { apply(el, s); s.onClose(); return; }
      // A flick (> 0.5 px/ms) goes to the next height in its direction; otherwise to the nearest height.
      let k = hs.reduce((b, x, i) => (Math.abs(x - h) < Math.abs(hs[b] - h) ? i : b), 0);
      if (d.v < -0.5) { const i = hs.findIndex((x) => x > h + 4); k = i < 0 ? 2 : i; }
      else if (d.v > 0.5) k = Math.max(0, hs.findLastIndex((x) => x < h - 4));
      if (SNAPS[k] === s.snap) apply(el, s);
      else setSnap(el, SNAPS[k]);
    };
    for (const x of [el, handle]) {
      x.addEventListener("pointerdown", down);
      x.addEventListener("pointermove", move);
      x.addEventListener("pointerup", end);
      x.addEventListener("pointercancel", end);
    }
  }

  function top() {
    if (!isPhone()) return null;
    let y = null;
    // (a sheet that just opened, before its observer ran, opens at half height)
    for (const [el, s] of sheets) if (shown(el)) y = Math.min(y ?? Infinity, innerHeight - heightOf(s.open ? s.snap : "half"));
    return y;
  }

  const layout = () => { for (const [el, s] of sheets) apply(el, s); };
  addEventListener("resize", layout);
  return { attach, top, snap: (el, name) => (name ? setSnap(el, name) : sheets.get(el)?.snap ?? null), layout };
}
