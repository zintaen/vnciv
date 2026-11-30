// "Nature now" (phase N2) on the 2D map: five switches, all off by default (Map panel, groups nature and geography).
// Only the switches live here; the drawing code (./layer.js) is imported the first time one is turned on, and each
// layer fetches its file only when it is on and drawn at the current zoom. Rules: ./plan.js (LAYERS).
import { t } from "../../i18n.js";

export const SWITCHES = [
  { id: "nature-fires", group: "nature", icon: "🔥", nature: "measured", label: "Fires seen from space (7 days)",
    title: "Active-fire detections of the VIIRS satellites (NASA FIRMS, 375 m pixels) in the last 7 days of the snapshot, coloured by age. A detection is a hot pixel: field and forest burning, but also flares and factories; clouds hide fires." },
  { id: "nature-lights", group: "nature", icon: "🌃", nature: "measured", label: "Satellite night lights 2014 / 2024",
    title: "Mean VIIRS night-light radiance per hex in 2024 (Earth Observation Group VNL V2.1); the tooltip compares it with 2014. Light seen from space, not population or electricity use." },
  { id: "nature-air", group: "nature", icon: "🌫️", nature: "modelled", label: "Fine dust PM2.5 by month (2024)",
    natureNote: "Satellite-derived monthly means (2024), indicative only",
    title: "Monthly mean PM2.5 of 2024 on a 0.25° grid, estimated from satellite aerosol data and a chemical transport model (SatPM V6.GL.03), for the map's month. Coloured by the US EPA bands, which are meant for 24-hour means: indicative only." },
  { id: "nature-quakes", group: "geography", icon: "〰️", nature: "measured", label: "Earthquakes in history",
    title: "Earthquakes of magnitude 4.5 or more since 1917 in and around Vietnam (USGS ComCat); with a history year picked, only those up to that year." },
  { id: "nature-reefs", group: "nature", icon: "🪸", nature: "modelled", label: "Coral reefs and seagrass",
    natureNote: "Satellite classification (Allen Coral Atlas), shallow water only",
    title: "Coral reef and seagrass area per 0.05° cell, mapped from satellite imagery by the Allen Coral Atlas (shallow, clear water only). From a regional zoom." },
];

export function install(app) {
  if (!app.ui?.addMapToggle || !app.registerStaticLayer) return;
  const on = Object.fromEntries(SWITCHES.map((s) => [s.id, false]));
  let mod = null;
  const attach = () => (mod ||= import("./layer.js").then((m) => m.attach(app, on), (e) => { mod = null; console.warn("nature layers failed to load", e); }));
  for (const s of SWITCHES) {
    app.ui.addMapToggle({
      id: s.id, group: s.group, icon: s.icon, default: false, label: t(s.label), title: t(s.title),
      nature: s.nature, natureNote: s.natureNote || "", // (English: app/provenance.js natureBadge translates it)
      get: () => on[s.id],
      set: (v) => { on[s.id] = !!v; if (v) attach(); app.requestDraw?.(); },
    });
  }
}
