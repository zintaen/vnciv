// Standalone entrypoint for `/travel`: runs 3D Role-play without instantiating the 2D atlas canvas or layers.
import { EMBED } from "./app/embed.js";
import { lang, loadMore } from "./i18n.js";
import { setSimWorker } from "./core/simclient.js";
import { setAreaWorker, setCountryWorker, setDetailWorker, setPlanWorker } from "./ext/game/detail/spawn.js";
import { reducedMotion } from "./app/motion.js";
import { hashCity } from "./ext/game/logic.js";
import { touchOnly } from "./core/touch.js";

document.documentElement.classList.toggle("no-motion", reducedMotion.matches); // (the atlas's Effects switch, else the system's setting: mode/css.js, hud.js)
if (lang === "en") document.title = "Role-play 3D — Atlas VN";
const bootEl = document.getElementById("travel-boot");
if (bootEl?.firstElementChild && lang === "en") bootEl.firstElementChild.textContent = "Loading 3D role-play…";

setSimWorker(() => new Worker(new URL("./core/simworker.js", import.meta.url), { type: "module" }));
setDetailWorker(() => new Worker(new URL("./ext/game/detail/worker.js", import.meta.url), { type: "module" }));
setPlanWorker(() => new Worker(new URL("./ext/game/planworker.js", import.meta.url), { type: "module" }));
setCountryWorker(() => new Worker(new URL("./ext/game/countryworker.js", import.meta.url), { type: "module" }));
setAreaWorker(() => new Worker(new URL("./ext/game/farworker.js", import.meta.url), { type: "module" }));

async function boot() {
  if (touchOnly()) { // (a phone: nothing of the 3D is fetched)
    const a = Object.assign(document.createElement("a"), { href: ".", textContent: lang === "en" ? "Open the map" : "Mở bản đồ" });
    a.style.cssText = "color:inherit;display:block;padding:14px"; const p = document.createElement("p"); p.style.cssText = "text-align:center;padding:0 24px;line-height:1.5";
    p.append(lang === "en" ? "The 3D mode is for computers: it needs a keyboard and a mouse." : "Chế độ 3D dành cho máy tính: cần bàn phím và chuột.", a);
    bootEl?.replaceChildren(p); return;
  }
  const modeP = import("./ext/game/mode.js"); modeP.catch(() => {}); // (waited for below)
  const statesP = fetch(new URL("data/states.json", document.baseURI))
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => []);
  const [, states] = await Promise.all([loadMore(), statesP]), { open } = await modeP;
  const loads = new Map(); // (as the atlas's, main.js: a data file is asked for once; one that failed again 10 s later at the soonest, however often it is wanted)
  const loadData = (name) => {
    if (!loads.has(name)) loads.set(name, fetch(new URL(`data/${name}.json`, document.baseURI)).then((r) => { if (!r.ok) throw new Error(`data/${name}.json: HTTP ${r.status}`); return r.json(); })
      .then((d) => (app.data[name] = d), (e) => { setTimeout(() => loads.delete(name), 10000); throw e; }));
    return loads.get(name);
  };
  const app = {
    data: { states: Array.isArray(states) ? states : [] },
    standaloneTravel: true,
    loadData,
    embed: EMBED,
  };
  const going = open(app, {
    city: hashCity(location.hash) || undefined,
    standalone: true,
  });
  bootEl?.remove(); // (the game's own loading screen is up; what fails from here on, app/fresh.js says)
  await going;
}

/** What went wrong is said by app/fresh.js, which loads this file. */
export const ready = boot();
