import { loadMore } from "../i18n.js";

// Extension loader. Each entry is a folder under web/js/ext/ whose index.js exports install(app) (sync or async).
// `app` is the API object built in main.js (also window.__app). A missing folder is fine: it is reported with
// console.info and skipped, so an extension can be left out without breaking the app. A failing install() is logged
// as an error and does not stop the others. Modules are fetched in parallel and installed in list order.
// layers/: static map layers (roads, rail, ports, forts, wonders, trade routes) and their toggles.
// Feature extensions (communes, everyday places, environment, society, timeline): a missing folder is skipped.
const MODULES = ["./basemap/index.js", "./intro/index.js", "./cityView/index.js", "./advisors/index.js", "./layers/index.js", "./communes/index.js", "./poi/index.js",
  "./environment/index.js", "./society/index.js", "./motion/index.js", "./traffic/index.js", "./flows/index.js",
  "./daynight/index.js", "./tour/index.js",
  "./geo/index.js", "./islands2d/index.js", "./water2d/index.js", "./living/index.js", "./atmos/index.js", "./land/index.js", "./now/index.js", "./sky/index.js", "./world/index.js", "./twofive/index.js", "./street/index.js", "./people/index.js", "./regions/index.js", "./wildlife/index.js",
  "./flora/index.js", "./sacred/index.js", "./livelihood/index.js", "./nature/index.js", // N1–N4: switches only; code and data load when one is on
  // timeline and story wait for their data (timeline.json ~340 kB gzipped, history, ...), holding back every install
  // after them: so after the map's own art (ambient, day–night, weather, live layers), and before story / analysis /
  // borders, whose links set the timeline's year
  "./timeline/index.js", "./story/index.js", "./hexlife/index.js",
  "./explore/index.js", "./borders/index.js", "./notebook/index.js", "./tableview/index.js", "./home/index.js", "./guide/index.js", "./timeseek/index.js", "./video/index.js", "./analysis/index.js", "./npc/index.js", "./timelapse/index.js",
  "./h3/index.js", "./game/index.js"]; // the detailed grid (phase I-3): off by default, loads nothing until switched on
// Not needed for the first screens (opt-in: the detailed grid is off by default, the role-play mode is a menu item):
// fetched only once the rest is installed and the page is idle, so they don't compete with the first load. A link
// that names one (#layers=…h3, h3t=…, game=…) loads it with the rest; keys of a late module wait in the hash meanwhile.
const LATE = { "./h3/index.js": /[#&](layers=[^&]*\bh3\b|h3t=)/, "./game/index.js": /[#&]game=/ };

export async function installExtensions(app, list = MODULES, done = null) {
  const hash = typeof location === "undefined" ? "" : location.hash.replace(/%2C/gi, ","); // (the app writes layers=a%2Cb)
  const late = done ? [] : list.filter((s) => s in LATE && !(LATE[s] && LATE[s].test(hash)));
  list = list.filter((s) => !late.includes(s));
  // An extension module may call t() as it runs, so none runs before the rest of the dictionary is in (i18n.js
  // loadMore); meanwhile <link rel=modulepreload> fetches them (and their imports) in parallel with it.
  const more = loadMore();
  if (typeof document !== "undefined") {
    for (const spec of list) document.head.append(Object.assign(document.createElement("link"), { rel: "modulepreload", href: new URL(`js/ext/${spec.slice(2)}`, document.baseURI).href }));
  }
  const loads = list.map((spec) => more.then(() => import(spec)).then((m) => ({ m }), (err) => ({ err })));
  const installed = [...(done || [])];
  for (let k = 0; k < list.length; k++) {
    const spec = list[k];
    const { m, err } = await loads[k];
    if (err) {
      console.info(`extension ${spec} not loaded (${err.message || err})`);
      continue;
    }
    if (typeof m.install !== "function") {
      console.info(`extension ${spec} has no install(app); skipped`);
      continue;
    }
    try {
      await m.install(app);
      installed.push(spec);
    } catch (e) {
      console.error(`extension ${spec} failed to install`, e);
    }
  }
  app.extensions = installed;
  app.emit?.("extensions", installed);
  if (late.length) {
    const idle = typeof requestIdleCallback === "function" ? (fn) => requestIdleCallback(fn, { timeout: 1500 }) : (fn) => setTimeout(fn, 200);
    let go = () => { go = null; installExtensions(app, late, installed); };
    idle(() => go?.());
    hurry = () => go?.();
    if (hurried) hurry();
  }
  return installed;
}
let hurry = null;
/** Load the late modules now instead of at idle time (a click on 🎮 before the role-play module is in). A call made
 *  before the first install has finished counts once it has. */
export function hurryLate() {
  if (hurry) hurry();
  else hurried = true;
}
let hurried = false;
