// Livelihoods (phase N3) on the 2D map. Two switches, both off by default; the code (./layer.js) and the data load the
// first time one is on (crafts: when the Craft villages switch is on and the map is close in):
//   highland-markets (Everyday places)  the market-day markets of livelihood.json, from a regional zoom: a stall icon
//            everywhere, people only on the market's morning (and walkers the afternoon before), illustrative crowds.
//   fishing  (Nature)  Global Fishing Watch apparent fishing effort 2024 (livelihood_fishing.json, CC BY-NC 4.0:
//            non-commercial use only): the month's 0.5° grid far out, the year's 0.1° grid from a regional zoom,
//            boats (hulls by day, lights at night) close in.
//   crafts at work: no switch of its own: while ext/geo's "Craft villages" switch is on, the 48 villages of
//            livelihood.json (the same OSM places) get an artisan at work close in, by the plan's illustrative hours.
import { t } from "../../i18n.js";
export const NEAR_RPX = 30; // px a hex: the close zoom (plan.js re-exports it)

export function install(app) {
  if (!app.motion?.register || !app.ui?.addMapToggle) return;
  const st = { markets: false, fishing: false, crafts: false, L: null };
  let loading = null, crAt = 0;
  const need = () => (loading ||= import("./layer.js").then((m) => { st.L = m.create(app, st); app.requestDraw(); }, (e) => { loading = null; console.warn("livelihood: layer failed", e); }));
  // the Craft villages switch (ext/geo), read at most once a second
  const craftsOn = () => {
    const n = performance.now();
    if (n - crAt > 1000) { crAt = n; st.crafts = !!app.ui.mapToggles?.().find((x) => x.id === "crafts")?.on; }
    return st.crafts;
  };
  app.motion.register({
    id: "livelihood", z: 93, belowLabels: true,
    active: () => !!st.L && st.L.active(),
    draw(ctx, cam, _a, f) {
      if (!st.L) {
        if (st.markets || st.fishing || (cam.scale * app.w.grid.R >= NEAR_RPX && craftsOn())) need();
        return;
      }
      if (st.markets || st.fishing || craftsOn()) st.L.frame(ctx, cam, f);
    },
  });
  const flip = (k) => (v) => { st[k] = !!v; if (st[k]) need(); app.requestDraw(); };
  app.ui.addMapToggle({
    id: "highland-markets", group: "everyday", icon: "🧺", default: false, label: t("Market days"), nature: "measured",
    natureNote: "Market days and places are quoted from their sources; the crowds are illustrative.",
    title: t("Markets that meet on given weekdays (highland chợ phiên, a love market, a weekend night market), their days quoted from Vietnamese Wikipedia and OpenStreetMap opening hours. People gather only on the market's morning, and walk in the afternoon before; crowds and hours without a source are illustrative."),
    get: () => st.markets, set: flip("markets"),
  });
  app.ui.addMapToggle({
    id: "fishing", group: "nature", icon: "🎣", default: false, label: t("Fishing effort"), nature: "modelled",
    natureNote: "Global Fishing Watch's machine-learning model on AIS tracks; CC BY-NC 4.0: non-commercial use only.",
    title: t("Apparent fishing hours of AIS-equipped vessels in 2024 (Global Fishing Watch, CC BY-NC 4.0: non-commercial use only). Far out the map's month, closer in the whole year at 0.1°. Most small Vietnamese boats carry no AIS. Boats drawn close in are illustrative."),
    get: () => st.fishing, set: flip("fishing"),
  });
  app.livelihood = { get state() { return st.L?.state ?? null; }, st };
}
