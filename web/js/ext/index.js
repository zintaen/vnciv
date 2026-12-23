import { loadMore } from "../i18n.js";
import { MODULES, LATE } from "./list.js";

// Extension loader. Each entry is a folder under web/js/ext/ whose index.js exports install(app) (sync or async) and
// whose manifest.json gives its install order ("order") and, for a late one, "late" (below). ext/list.js is generated
// from the manifests (tools/regen.py): adding an extension edits no shared file. `app` is the API object built in
// main.js (also window.__app). A missing folder is fine: it is reported with console.info and skipped, so an extension
// can be left out without breaking the app. A failing install() is logged as an error and does not stop the others.
// Modules are fetched in parallel and installed in list order.
// Late modules (manifest "late": a hash pattern) are not needed for the first screens (opt-in: the detailed grid is off
// by default, the role-play mode is a menu item): fetched only once the rest is installed and the page is idle, so they
// don't compete with the first load. A link that matches the pattern (#layers=…h3, h3t=…, game=…) loads it with the
// rest; keys of a late module wait in the hash meanwhile.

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
  const installed = [...(done || app.extensions || [])]; // (a link into the role-play installed that one before the rest: main.js mapShown)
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
