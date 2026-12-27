// Standalone entrypoint for `/travel`: runs 3D Role-play without instantiating the 2D atlas canvas or layers.
import { EMBED } from "./app/embed.js";
import { lang, loadMore } from "./i18n.js";
import { setSimWorker } from "./core/simclient.js";
import { setAreaWorker, setDetailWorker } from "./ext/game/detail/spawn.js";
import { setPlanWorker } from "./ext/game/planworker.js";
import { setCountryWorker } from "./ext/game/stream.js";
import { hashCity } from "./ext/game/logic.js";
import { open } from "./ext/game/mode.js";

if (lang === "en") document.title = "Role-play 3D — Atlas VN";
const bootEl = document.getElementById("travel-boot");
if (bootEl && lang === "en") bootEl.textContent = "Loading 3D role-play…";

setSimWorker(() => new Worker(new URL("./core/simworker.js", import.meta.url), { type: "module" }));
setDetailWorker(() => new Worker(new URL("./ext/game/detail/worker.js", import.meta.url), { type: "module" }));
setPlanWorker(() => new Worker(new URL("./ext/game/planworker.js", import.meta.url), { type: "module" }));
setCountryWorker(() => new Worker(new URL("./ext/game/countryworker.js", import.meta.url), { type: "module" }));
setAreaWorker(() => new Worker(new URL("./ext/game/farworker.js", import.meta.url), { type: "module" }));

async function boot() {
  const statesP = fetch(new URL("data/states.json", document.baseURI))
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => []);
  const [, states] = await Promise.all([loadMore(), statesP]);
  const app = {
    data: { states: Array.isArray(states) ? states : [] },
    standaloneTravel: true,
    embed: EMBED,
  };
  await open(app, {
    city: hashCity(location.hash) || undefined,
    standalone: true,
  });
  bootEl?.remove();
}

boot().catch((err) => {
  console.error("travel:", err);
  if (bootEl) bootEl.textContent = lang === "en" ? "Could not load 3D role-play." : "Không tải được chế độ Nhập vai 3D.";
});
