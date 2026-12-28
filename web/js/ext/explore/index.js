// Explore (phase D, owner 2026-11-28): three tools in one extension.
//   photos.js   real photos (Wikimedia Commons, free licences only) in ext/hexlife's place card, also after a search
//               pick or a click on a site (everyday places, geography, wonders)
//   fly.js      "Bay dọc tuyến / Fly along the route" on real lines: the North–South railway, down the Mekong, down the
//               Red River; each is the last step of its story (ext/story), and fly=<id> links still start one
//   seasons     the old "Lịch mùa / Season calendar" panel is folded into 📊 Số liệu › Mùa nào đi đâu (ext/analysis/when.js,
//               owner 2026-11-30: one season calendar, one opener); app.explore.seasons stays as a small shim for callers
//               (journeys set the Rice seasons month) and an old layers=…seasoncal link opens that tab
// Phase J (owner 2026-11-29): "Đo & phạm vi" (path, radius, travel time) is gone. What was useful in it is one section
// of the province panel, "Đi từ đây / Getting there": the network distance to Hà Nội and TP. Hồ Chí Minh by rail,
// direct flight and road over the role-play travel network (data/game/travel.json, fetched the first time a province
// panel opens), and a driving time at the legal national-road maximum (data/travel.json, Circular 38/2024): estimates,
// labelled as such. Old links measure=…, travel=…, view3d=1 and year=… (the removed year bar: the map is now) are dropped
// from the address without error.
// API: app.explore = {fly(id), stopFly(), journeys, flyer, photos, seasons}.
import { t } from "../../i18n.js";
import { esc, int, fixed } from "../../format.js";
import { installPhotos, PHOTO_CSS } from "./photos.js";
import { installFly, FLY_CSS, JOURNEYS } from "./fly.js";
import { routeKm } from "./geom.js";

export function install(app) {
  const st = document.createElement("style");
  st.id = "xp-style";
  st.textContent = PHOTO_CSS + FLY_CSS + TRIP_CSS;
  document.head.appendChild(st);

  const photos = installPhotos(app);
  const flyer = installFly(app);
  // the season calendar lives in 📊 (an=when); the month of the Rice seasons layer is ext/living's
  const seasons = {
    open: () => app.analysis?.open("when"),
    close: () => { if (app.analysis?.view === "when") app.setMode(null); },
    get on() { return app.analysis?.view === "when"; },
    setMonth: (y, m) => app.living?.setMonth?.(m),
    thisMonth: () => app.living?.setMonth?.(null),
  };
  // an old link that had the calendar open (layers=…seasoncal) opens its tab
  if (/[#&]layers=[^&]*\bseasoncal\b/.test(location.hash.replace(/%2C/gi, ","))) app.on("extensions", function go() { app.off?.("extensions", go); seasons.open(); });
  // old links of the removed tools: read, ignored, gone from the address at the next write
  for (const k of ["measure", "travel", "view3d", "year"]) app.hash.register(k, { get: () => null, set(v) { if (v) app.hash.update(true); } }); // (view3d=1: the removed 3D view, year=: the removed year bar; the rewrite replaces the link's entry)
  installTripLine(app);

  app.explore = { fly: (id) => flyer.fly(id), stopFly: () => flyer.stop(), journeys: JOURNEYS.map((j) => ({ id: j.id, title: t(j.title), sub: t(j.sub), icon: j.icon })),
    flyer, photos, seasons };
}

// --- "Đi từ đây": the province panel's travel section ------------------------------------------------------------------
const MODES = [["rail", "🚆", "by train"], ["air", "✈", "direct flight"], ["road", "🚗", "by road"]];
function installTripLine(app) {
  const panel = document.getElementById("city-panel");
  if (!panel || typeof MutationObserver !== "function") return;
  let net = null, speeds = null;
  const load = () => (net ??= Promise.all([
    fetch(new URL("data/game/travel.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)),
    app.loadData("travel").catch(() => null),
  ]).then(([g, s]) => { speeds = s?.speeds?.car || null; return g?.nodes ? g : null; }, () => { net = null; return null; }));
  async function add() {
    if (panel.dataset.kind !== "state" || panel.querySelector(".xp-trip") || !panel.querySelector(".cp-foot")) return;
    const abbr = app.w.raw.states[app.state.selectedState]?.abbr;
    if (!abbr) return;
    const g = await load();
    if (!g || panel.dataset.kind !== "state" || panel.querySelector(".xp-trip") || app.w.raw.states[app.state.selectedState]?.abbr !== abbr) return;
    const html = tripHtml(g, abbr, speeds);
    if (!html) return;
    const sec = document.createElement("section");
    sec.className = "cp-section xp-trip";
    sec.innerHTML = html;
    panel.querySelector(".cp-foot")?.before(sec);
  }
  new MutationObserver(add).observe(panel, { childList: true });
}

/** The section's HTML for a 2025 province (its centre node of travel.json) → to Hà Nội and TP. Hồ Chí Minh. */
export function tripHtml(g, abbr, speeds) {
  const from = g.nodes.find((n) => n.kind === "centre" && n.state_abbr === abbr);
  if (!from) return "";
  const name = (id) => g.nodes.find((n) => n.id === id)?.name || id;
  const rows = ["hn", "hcm"].filter((id) => id !== from.id).map((to) => {
    const parts = MODES.map(([mode, ic, label]) => {
      const r = routeKm(g.legs, mode, from.id, to);
      if (!r || (mode === "air" && r.legs !== 1)) return "";
      let s = `<span aria-hidden="true">${ic}</span> ${esc(t(label))} ≈ ${esc(int(r.km))} km`;
      const v = speeds?.national;
      if (mode === "road" && v > 0) s += ` (${esc(t("≈ {h} h at {v} km/h", { h: fixed(r.km / v, 1), v }))})`;
      return `<li>${s}</li>`;
    }).filter(Boolean);
    return parts.length ? `<p class="xp-trip-to"><b>${esc(t("To {place}", { place: name(to) }))}</b></p><ul>${parts.join("")}</ul>` : "";
  }).join("");
  if (!rows) return "";
  return `<h3>${esc(t("Getting there (estimate)"))}</h3>${rows}
    <p class="muted">${esc(t("Distances along the role-play travel network: OpenStreetMap rail (Vietnam Railways' timetable km where one train runs the whole way) and main roads, direct domestic flights (great-circle). Driving time: non-stop at the legal maximum on national roads (Circular 38/2024), so real trips take longer. Not a timetable."))}</p>`;
}

const TRIP_CSS = `
.xp-trip .xp-trip-to { margin: 6px 0 2px; font-size: 13px; }
.xp-trip ul { margin: 0 0 4px; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 13px; font-variant-numeric: tabular-nums; }`;
