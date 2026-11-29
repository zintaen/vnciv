// ?perf=1: an on-screen meter for measuring on a real phone (no DevTools needed): frames per second over the last
// second, the JS heap (Chromium only), long tasks so far, and in the role-play mode the first-scene time and the GPU
// objects (three.js geometries / textures). Nothing is sent anywhere; loaded only with the flag (app/telemetry.js).
const el = document.createElement("div");
el.setAttribute("aria-hidden", "true");
el.style.cssText = "position:fixed;left:4px;bottom:4px;z-index:2147483647;pointer-events:none;font:11px/1.3 ui-monospace,monospace;"
  + "background:#000c;color:#9f9;padding:3px 6px;border-radius:4px;white-space:pre";
document.body.appendChild(el);
let frames = 0, longTasks = null, peak = 0;
try { longTasks = 0; new PerformanceObserver((l) => { longTasks += l.getEntries().length; }).observe({ type: "longtask", buffered: true }); } catch { longTasks = null; }
const tick = () => { frames++; requestAnimationFrame(tick); };
requestAnimationFrame(tick);
setInterval(() => {
  const mb = performance.memory ? performance.memory.usedJSHeapSize / 2 ** 20 : 0;
  peak = Math.max(peak, mb);
  const g = window.__game, m = g?.world?.renderer?.info?.memory;
  el.textContent = `${frames} fps · heap ${mb ? `${mb.toFixed(0)} MB (peak ${peak.toFixed(0)})` : "n/a"} · long tasks ${longTasks ?? "n/a"}`
    + (g ? `\nrole-play ${g.cityId || "…"} · first ${g.firstMs ?? "…"} ms · scene ${g.loadMs ?? "…"} ms${m ? ` · geo ${m.geometries} tex ${m.textures}` : ""}` : "");
  frames = 0;
}, 1000);
