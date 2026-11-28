// The installable app (manifest.webmanifest) and its service worker (sw.js): registered once the map is up, on https or
// localhost, never inside an embed (a third-party iframe gets the network as before). A local checkout (version
// "dev") registers only with ?sw=1, so editing files never fights a cache. A new build waiting to take over shows a
// small "Bản mới — tải lại" toast; its button activates that build and reloads into it.
import { VERSION } from "./version.js";
import { EMBED } from "./embed.js";
import { t } from "../i18n.js";

export function initPwa() {
  if (EMBED || !("serviceWorker" in navigator) || !isSecureContext) return;
  if (VERSION === "dev" && !new URLSearchParams(location.search).has("sw")) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (reloading) location.reload(); });
  navigator.serviceWorker.register("sw.js").then((reg) => {
    const offer = (sw) => {
      if (!sw || !navigator.serviceWorker.controller) return; // (the first install: nothing to replace)
      document.querySelector(".pwa-toast")?.remove();
      const el = document.createElement("div");
      el.className = "panel pwa-toast";
      el.setAttribute("role", "status");
      el.innerHTML = `<span></span> — <button type="button" class="btn"></button>`;
      el.querySelector("span").textContent = t("New version");
      const b = el.querySelector("button");
      b.textContent = t("reload");
      b.setAttribute("aria-label", t("A new version of the map is ready. Reload"));
      b.onclick = () => { reloading = true; b.disabled = true; sw.postMessage("skip"); };
      document.body.appendChild(el);
    };
    if (reg.waiting) offer(reg.waiting);
    // The first visit fetched everything before the worker existed: hand it the list to keep (sw.js "message").
    if (!navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then((r) => r.active?.postMessage({ cache: performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.startsWith(location.origin)) }));
    }
    reg.addEventListener("updatefound", () => {
      const sw = reg.installing;
      sw?.addEventListener("statechange", () => { if (sw.state === "installed") offer(sw); });
    });
    // A tab left open for hours: look for a new build when it comes back to the front.
    document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch((err) => console.warn("service worker not registered", err));
}
