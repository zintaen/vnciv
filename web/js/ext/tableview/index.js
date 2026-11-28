// Accessibility: colour-blind-safe palettes and high contrast.
//  * Palette (color.js applyPalette): "Mặc định", "An toàn cho người mù màu" (cvd) or "Tương phản cao" (hc = the
//    cvd ramps plus thick black-and-white province outlines and stronger panel text). Two switches in the Map panel's
//    Display group; the choice is kept in localStorage ("vnciv.palette"); with nothing stored, prefers-contrast: more
//    starts in hc. The ramps are edited in place, so the legend, share image, split view and story use them too.
//  * The table view (a sortable table of the current theme) moved into the data hub's "Xếp hạng / bảng" tab
//    (ext/analysis); app.tableView.open() opens it there.
import { t } from "../../i18n.js";
import { applyPalette } from "../../color.js";
import { strokeSegs } from "../../render/art/water.js";

const KEY = "vnciv.palette";
const MODES = ["default", "cvd", "hc"];
const CSS = `
html.pal-hc { --ink: #ffffff; --ink-dim: #e8dfc8; --line: #ecd08e; }
html.pal-hc .panel { border-width: 2px; }
`;

export function install(app) {
  if (!document.getElementById("tv-style")) {
    const st = document.createElement("style");
    st.id = "tv-style";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // --- palette ----------------------------------------------------------------------------------------------------
  let mode = "default";
  try { mode = localStorage.getItem(KEY) || ""; } catch { /* storage blocked */ }
  if (!MODES.includes(mode)) mode = matchMedia("(prefers-contrast: more)").matches ? "hc" : "default";
  const lenses = () => app.data.lenses?.lenses || [];
  function setMode(m, save = true) {
    mode = MODES.includes(m) ? m : "default";
    if (save) try { localStorage.setItem(KEY, mode); } catch { /* fine */ }
    applyPalette(lenses(), mode);
    document.documentElement.classList.toggle("pal-cvd", mode !== "default");
    document.documentElement.classList.toggle("pal-hc", mode === "hc");
    if (app.state.lens) app.refreshLens(); else app.invalidate();
    app.emit("data", { name: "palette", data: mode }); // the split view re-renders its right side on "data"
  }
  setMode(mode, false);
  app.palette = { get: () => mode, set: setMode };

  // thick outlines in high contrast (above rivers and borders, under cities)
  app.registerStaticLayer({
    id: "a11y-outlines", z: 52, snapshot: true,
    visible: () => mode === "hc",
    draw(ctx, vp, w, o) {
      ctx.lineJoin = ctx.lineCap = "round";
      strokeSegs(ctx, w.stateLines, "#000000", 4 / o.s);
      strokeSegs(ctx, w.stateLines, "#ffffff", 1.6 / o.s);
      strokeSegs(ctx, w.nationLines, "#000000", 6 / o.s);
      strokeSegs(ctx, w.nationLines, "#ffe7a3", 2.6 / o.s);
    },
  });

  // The Map panel's Display group: one three-way choice (a setting: never in the URL, and the presets leave it)
  app.ui.addMapToggle({
    id: "palette", group: "display", hash: false, preset: false, icon: "👁", label: t("Colour palette"),
    title: t("Colour-blind safe: colours that stay distinct for every kind of colour blindness (viridis, cividis, inferno). High contrast: those colours plus thick province outlines and stronger text."),
    options: [{ value: "default", label: t("Default") }, { value: "cvd", label: t("Colour-blind safe") }, { value: "hc", label: t("High contrast") }],
    get: () => mode, set: (v) => setMode(v),
  });
}
