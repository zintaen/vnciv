// Flora & seasons (phase N1, rendered): two switches in the Map panel's Nature group, both off by default, so the first
// screen is unchanged. Nothing loads until one is on: then ./layer.js (the static layers) and, once the zoom shows
// something, data/flora.json and the sprites-n sheet.
//   flora-green   the land tinted by its satellite greenness (MODIS NDVI, mean of 2015–2024) for the map's month
//   flora-plants  the main crop of each hex (MapSPAM 2010), mangroves (Global Mangrove Watch 2020) from the region
//                 view, the quoted flower and fruit seasons only in their months, landmark trees close in
import { t } from "../../i18n.js";

export function install(app) {
  if (!app.registerStaticLayer || !app.ui?.addMapToggle) return;
  const st = { green: false, plants: false };
  let mod = null;
  const load = () => (mod ||= import("./layer.js").then((m) => m.install(app, st), (e) => { mod = null; console.warn("flora: layer failed to load", e); }));
  const set = (k) => (v) => { st[k] = !!v; if (st[k]) load(); app.requestDraw(); };
  app.ui.addMapToggle({
    id: "flora-green", group: "nature", icon: "🌿", default: false, label: t("Seasonal greenness"), nature: "measured",
    title: t("How green the land is in the map's month: MODIS satellite NDVI, the mean of each calendar month over 2015–2024 (NASA). Brown = dry or bare, deep green = dense vegetation."),
    get: () => st.green, set: set("green"),
  });
  app.ui.addMapToggle({
    id: "flora-plants", group: "nature", icon: "🌾", default: false, label: t("Crops, mangroves and blooms"), nature: "modelled",
    natureNote: "Crop areas from MapSPAM 2010 (a model); mangroves from Global Mangrove Watch (satellite); how many plants are drawn and where inside a hex is illustrative",
    title: t("From the region view: the largest crop of each hex (MapSPAM 2010), rice in its season's colour, mangroves (Global Mangrove Watch 2020); flower and fruit seasons only in their quoted months; heritage and landmark trees close in (OpenStreetMap)."),
    get: () => st.plants, set: set("plants"),
  });
  app.flora = st;
}
