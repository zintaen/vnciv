// The first frame's data, asked for as soon as this tiny module arrives (index.html loads it async, beside main.js's
// module tree), not after that tree has run. Not <link rel="preload" as="fetch">: WebKit never hands a preload to
// fetch(), so Safari downloaded each of these files twice. main.js takes each response once (bootFetch) and fetches
// anything missing or failed itself. main.js imports this module too: whichever loads it first, it runs once, before
// main.js's body.
export const BOOT = ["data/world.bin", "data/cities.json", "data/nation.json", "data/states.json", "data/resources.json", "data/lenses_index.json"];
globalThis.__vnBoot ||= Object.fromEntries(BOOT.map((u) => [u, fetch(u).catch(() => null)]));
// A module of the page that never arrives (a dropped connection, a deploy mid-load) stops main.js's whole tree before
// it runs, so main.js cannot report it: the loading line does (no t(): i18n.js may be the module that failed). The
// script's error event can fire before this module runs (WebKit), hence also the check after the page's load event.
function failed(slow = false) {
  const el = document.getElementById("loading");
  if (!el || el.dataset.going || el.classList.contains("error")) return;
  let en = false;
  try { en = new URLSearchParams(location.search).get("lang") === "en" || (!/[?&]lang=vi/.test(location.search) && localStorage.getItem("vnciv-lang") === "en"); } catch { /* storage blocked */ }
  if (slow) { el.textContent = en ? "The network is slow: still loading. You can also reload the page." : "Mạng chậm: vẫn đang tải. Bạn cũng có thể tải lại trang."; return; }
  el.classList.add("error");
  el.textContent = en ? "Could not load the map. Check the connection and reload the page." : "Không tải được bản đồ. Hãy kiểm tra kết nối mạng và tải lại trang.";
}
addEventListener("error", (e) => { if (e.target instanceof HTMLScriptElement || /module/i.test(e.message || "")) failed(); }, true);
addEventListener("load", () => setTimeout(() => globalThis.__vnMain || failed(), 3000));
setTimeout(failed, 25000, true); // (a request that hangs is no error: the line said "loading" for ever)
