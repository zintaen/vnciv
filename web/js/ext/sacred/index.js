// Landscapes & sacred places (phase N4) on the 2D atlas: switches only. The drawing (layer.js) and its data
// (sacred*.json, poi.json, the sprites-n sheet) load the first time one of them is on, and each layer fetches its file
// only once the zoom shows it. All off by default; none draws at the national view.
//   lighthouses   111 OSM lights; at night each flashes its own character (Effects on; a steady glow with them off)
//   waterfalls    334 OSM waterfalls
//   waterways     OSM canals (from hex radius 10 px) and streams (18 px); the main rivers stay the base map's
//   worship-days  crowds at places of worship on the days their quoted rules name (mùng 1 / rằm, Tết, Phật Đản, Vu
//                 Lan, Sunday Mass, Christmas, Katê, Chôl Chnăm Thmây, the Hương pagoda festival); nothing on other days
//   heritage      martyrs' cemeteries, royal tombs, Cham towers, flag towers, old houses, old wells and the listed
//                 national relics (the special ones stay ext/poi's "relics" switch)
//   ferries       OSM ferry routes; a boat crosses each with Effects on (illustrative timing)
import { t } from "../../i18n.js";

export const TOGGLES = [
  { id: "lighthouses", group: "transport", icon: "t-port", label: "Lighthouses", nature: "measured",
    title: "Lighthouses mapped in OpenStreetMap (seamark tags). At night each flashes its own light character (flash pattern, colour, period) when Effects are on.",
    natureNote: "Places, colours, periods and flash groups are mapped; the timing inside a period is illustrative unless the light has a mapped sequence." },
  { id: "ferries", group: "transport", icon: "t-port", label: "Ferry crossings", nature: "illustrative",
    title: "Ferry and boat crossings mapped in OpenStreetMap, from river ferries (đò, phà) to island boats. With Effects on a boat crosses each route.",
    natureNote: "The routes are mapped; the boats, their kind and timing are illustrative." },
  { id: "waterfalls", group: "geography", icon: "w-natural", label: "Waterfalls", nature: "measured",
    title: "Waterfalls mapped in OpenStreetMap." },
  { id: "waterways", group: "geography", icon: "l-wave", label: "Canals and streams", nature: "measured",
    title: "Canals (closer in) and streams (closest) mapped in OpenStreetMap, under the main rivers." },
  { id: "worship-days", group: "culture", icon: "l-faith", label: "Worship days", nature: "illustrative",
    title: "Crowds at places of worship on the days their sources name: mùng 1 and rằm, Tết, Buddha's birthday, Vu Lan, Sunday Mass, Christmas, Katê and Khmer New Year. Nothing shows on other days.",
    natureNote: "The days are quoted; the crowds are illustrative." },
  { id: "heritage", group: "culture", icon: "w-landmark", label: "Memorials and heritage", nature: "measured",
    title: "Martyrs' cemeteries, royal tombs, Cham towers, flag towers, old houses and old wells (OpenStreetMap) and the listed national relics placed from Wikipedia (the special national relics have their own switch)." },
];

export function install(app) {
  const on = {};
  let loading = null;
  const load = () => (loading ||= import("./layer.js").then((m) => m.mount(app, on), (e) => { loading = null; console.warn("sacred: layer failed to load", e); }));
  for (const T of TOGGLES) {
    app.ui?.addMapToggle?.({
      id: T.id, group: T.group, icon: T.icon, default: false, label: t(T.label), title: t(T.title), nature: T.nature,
      natureNote: T.natureNote || "",
      get: () => !!on[T.id],
      set: (v) => { on[T.id] = !!v; if (v) load(); app.requestDraw(); },
    });
  }
  app.sacred = { on, load };
}
