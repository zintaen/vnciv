"""tools/regress checks: the City View on real units, one boundary system, admin outlines on land only (owner, 2026-12-01).

TP.HCM and Bà Rịa (a former province now inside TP.HCM): the City View draws no hexes (no hex highlight, no per-hex
tiles; the detailed grid only under its own switch), its outline is the very path a click on the province outlines
(world.js stateOutline: admin_geo.json's 34) and its communes and wards carry the badges. The focus and the City View
border are drawn alone into a blank canvas and sampled against the map's land (render/art/water.js landAt): nothing
bright may fall on the sea, and every sea pixel must be dimmed (no lit hex cell over the water: a province selected
before admin_geo.json arrived kept a hex-edge dim mask, so lit hexes showed over the sea along Bà Rịa's coast)."""
from regress.common import *  # noqa: F401,F403

# Draws fn(ctx) in the live camera's world transform into a blank canvas and samples every 3rd pixel: painted (bright,
# opaque) pixels over the sea, and sea pixels left undimmed. → {painted, paintedSea, sea, seaLit}
SAMPLE = """async (fn) => {
  const { landAt } = await import('./js/render/art/water.js');
  const cam = __app.cam, w = __app.w, s = cam.scale, cv = document.createElement('canvas');
  cv.width = cam.w; cv.height = cam.h;
  const ctx = cv.getContext('2d');
  ctx.setTransform(s, 0, 0, s, cam.w / 2 - cam.x * s, cam.h / 2 - cam.y * s);
  fn(ctx, cam, w);
  const d = ctx.getImageData(0, 0, cv.width, cv.height).data, r = { painted: 0, paintedSea: 0, sea: 0, seaLit: 0 };
  for (let y = 1; y < cv.height; y += 3) for (let x = 1; x < cv.width; x += 3) {
    const k = 4 * (y * cv.width + x), a = d[k + 3], bright = a > 24 && d[k] + d[k + 1] + d[k + 2] > 180;
    const [wx, wy] = cam.toWorld(x + 0.5, y + 0.5), land = landAt(w, wx, wy);
    // (a bright pixel on the sea within 2 px of the land is the outline's antialiased edge along the coast: the OSM
    // coast, ext/islands2d, is longer and more detailed than the grid's smoothed shore; 97 of 98 at Bà Rịa)
    if (bright) { r.painted++; if (!land && ![[-2, 0], [2, 0], [0, -2], [0, 2]].some(([a, b]) => landAt(w, wx + a / s, wy + b / s))) r.paintedSea++; }
    if (!land) { r.sea++; if (a < 60) r.seaLit++; }
  }
  return r;
}"""
OK = "(r) => r.sea > 2000 && r.painted > 200 && r.paintedSea <= 0.01 * r.painted && r.seaLit <= 0.005 * r.sea"
UNITS = "!!(__app.cityView?.model?.units?.length)"
CV = ("(async () => { const { stateOutline } = await import('./js/world.js'); const m = __app.cityView.model, w = __app.w;"
      " const idx = w.raw.owner[m.seat.cell];"
      f" window.__CV = {{ hexes: !!__app.state.highlight?.cells || 'tiles' in m || !!({ON})('h3'), unit: m.unit.index === idx,"
      " same: __app.cityView.layer.unitPath(m) === stateOutline(w, idx).path, units: m.units.length, pop: m.city.population === __app.data.states[idx].population,"
      f" px: await ({SAMPLE})((ctx, cam) => __app.cityView.layer.border.draw(ctx, cam)) }}; }})()")
FOCUS = ("(async () => { const { drawOverlay } = await import('./js/render/map.js'); const si = __app.state.selectedState;"
         f" window.__FO = await ({SAMPLE})((ctx, cam, w) => drawOverlay(ctx, cam, w, {{ selectedState: si }}, 0)); }})()")
CV_EXPECT = (f"__CV.unit && __CV.same && !__CV.hexes && __CV.units === 168 && __CV.pop && ({OK})(__CV.px) || (console.log(JSON.stringify(__CV)), false)")

CHECKS = []
for q, mode in (("", "sprites"), ("?twofive=1", "models")):
    for cid, name in (("SG", "TP.HCM"), ("43", "Bà Rịa")):
        CHECKS.append(dict(
            name=f"city view units: {name} on its 2025 province's communes, no hexes, the focus outline, nothing over the sea ({mode})",
            url=f"{q}#city={cid}&view=city",
            steps=[("until", UNITS, 30000), ("settle",), ("js", CV), ("until", "!!window.__CV", 30000)],
            expect=CV_EXPECT))
    CHECKS.append(dict(
        name=f"city view units: Bà Rịa's province focus on land only, no lit hex over the sea ({mode})",
        url=f"{q}#state=HCM",
        steps=[("until", "!!__app.w.stateOutlines", 30000), ("js", "__app.panels.close?.(); __app.flyTo(4760, 7400, 2.2, 0)"),
               ("settle",), ("js", FOCUS), ("until", "!!window.__FO", 30000)],
        expect=f"__app.state.selectedState != null && ({OK})(__FO) || (console.log(JSON.stringify(__FO)), false)"))
