// /travel's first script. The page itself always comes from the network, but a service worker of an older build (sw.js, put there by a
// visit to the map) answers its scripts and data from that build's store: new page, old scripts, and pieces the server no longer has.
// So: a worker of another build than this page's is let go and the page loaded once more, straight from the network (the map registers
// the new one on its next visit; saves are not touched). Then ../travel.js; what cannot load ends in words and two ways on.
// It stands alone (no i18n.js: that may be what failed) and compares with the page's own <meta name="build"> (tools/build.py), so an old
// copy of this file does the same.
const RELOADED = "vnciv-fresh";
/** The build of the worker that answers this page's requests; "" when it does not say (the workers before 2026.12.6 do not). */
export function buildOf(sw, ms = 1500) {
  return new Promise((ok) => {
    const c = new MessageChannel();
    c.port1.onmessage = (e) => ok(String(e.data || ""));
    setTimeout(ok, ms, "");
    sw.postMessage("build", [c.port2]);
  });
}
/** → true: the page is being loaded again. */
export async function letOldGo(build, nav = navigator, store = sessionStorage, reload = () => location.reload()) {
  const sw = nav.serviceWorker?.controller;
  if (!build) return false;
  // (free of it: next time it may be let go again. A map page kept for the browser's Back, or another tab, keeps the old worker registered,
  // and the map's next visit takes it up once more: with "once a tab" the second way into the game ran the old scripts)
  if (!sw || (await buildOf(sw)) === build) { store.removeItem(RELOADED); return false; }
  if (store.getItem(RELOADED) === build) return false; // (loaded again and still there: never round and round)
  store.setItem(RELOADED, build);
  await (await nav.serviceWorker.getRegistration())?.unregister();
  reload();
  return true;
}
/** Words in place of the waiting line, a button to load again and the way back to the map. why: "webgl" or anything else. */
export function say(why) {
  let en = false;
  try { const q = new URLSearchParams(location.search).get("lang"); en = q === "en" || (q !== "vi" && localStorage.getItem("vnciv-lang") === "en"); } catch { /* storage blocked */ }
  let el = document.getElementById("travel-boot");
  if (!el) { el = document.createElement("div"); el.id = "travel-boot"; el.className = "tv-boot"; document.body.append(el); }
  const box = document.createElement("div"), p = document.createElement("p"), b = document.createElement("button"), a = document.createElement("a");
  p.setAttribute("role", "alert");
  p.textContent = why === "webgl"
    ? (en ? "Role-play needs 3D graphics (WebGL 2), which this browser does not offer. Update the browser, switch its graphics acceleration on, or use another computer." : "Chế độ Nhập vai cần đồ họa 3D (WebGL 2), trình duyệt này không có. Hãy cập nhật trình duyệt, bật tăng tốc đồ họa trong phần cài đặt, hoặc dùng máy khác.")
    : (en ? "Could not load the role-play. Check the connection, switch off an ad blocker for this page, then load it again." : "Không tải được chế độ Nhập vai. Hãy kiểm tra kết nối mạng, tắt tiện ích chặn quảng cáo cho trang này rồi tải lại.");
  b.type = "button"; b.textContent = en ? "Load again" : "Tải lại"; b.onclick = () => location.reload();
  a.href = "./"; a.textContent = en ? "Back to the map" : "Về bản đồ";
  box.append(p, b, a); el.replaceChildren(box);
}
async function start() {
  const build = document.querySelector('meta[name="build"]')?.getAttribute("content");
  if (await letOldGo(build).catch((e) => { console.warn("travel: worker", e); return false; })) return; // (storage or workers blocked: on as it is)
  await (await import("../travel.js")).ready;
}
if (typeof document !== "undefined") start().catch((e) => { console.error("travel:", e); say(e?.why); });
