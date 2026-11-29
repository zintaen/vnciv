// Seamless base map, real boundaries (phase K; Anh, 2026-11-29: no hex look on the 2D map). The land is one blended
// surface (render/art/base.js, drawn by render/map.js); this module loads the real province outlines (admin_geo.json,
// pipeline/build/ext_basemap.py) right after the first frame and hands them to the renderer:
//   w.admin             render/art/admin.js prepareAdmin: borders, colour bands and lens fills on the 34 / 63 outlines
//   w.stateOutlines     world.js stateOutline's cache, filled with the 34 real outlines (the selected province's glow)
//   w.provinceAt(x, y)  the province whose outline holds a map point (the click test; null: fall back to the hex)
// Until the file is in (or if it fails), the map draws the hex-edge borders it always had. Nothing animates.
import { prepareAdmin } from "../../render/art/admin.js";
import { t } from "../../i18n.js";

export function install(app) {
  const w = app.w;
  // The coloured band inside each border (render/map.js drawAdminBorders): a map key and an off switch (phase K).
  app.ui?.addMapToggle?.({
    id: "bands", group: "display", icon: "🎨", hash: false, default: true,
    label: t("Province colours"),
    title: t("A soft band of colour inside each province border, so neighbouring provinces never share a colour (12 colours: red, blue, yellow, green, purple, orange …). The colour carries no data."),
    get: () => w.showBands !== false,
    set: (v) => { w.showBands = !!v; (app.refreshLens || app.requestDraw)?.call(app); },
  });
  app.loadData("admin_geo").then((doc) => {
    if (!doc?.["34"]) return;
    const admin = prepareAdmin(w, doc), A = admin["34"];
    w.admin = admin;
    w.stateOutlines = new Map();
    const boxes = new Map();
    for (const [i, loops] of A.loops) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of loops) for (let k = 0; k < p.length; k += 2) {
        if (p[k] < x0) x0 = p[k]; if (p[k] > x1) x1 = p[k]; if (p[k + 1] < y0) y0 = p[k + 1]; if (p[k + 1] > y1) y1 = p[k + 1];
      }
      const bbox = { x0, y0, x1, y1 };
      boxes.set(i, bbox);
      w.stateOutlines.set(i, { loops, path: A.unitPath.get(i), bbox });
    }
    let probe = null;
    w.provinceAt = (x, y) => {
      probe ??= document.createElement("canvas").getContext("2d");
      for (const [i, b] of boxes) {
        if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
        if (probe.isPointInPath(A.unitPath.get(i), x, y, "evenodd")) return i;
      }
      return null;
    };
    (app.refreshLens || app.requestDraw)?.call(app); // re-render the cached map with the real borders
  }, (err) => console.warn("basemap: admin_geo failed to load", err));
}
