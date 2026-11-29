// Field performance, once per visit (main.js loads it after the first frame). Coarse buckets only (worker/perf.js FIELDS:
// the same lists): device memory and CPU class, viewport class, the frame rate over one 10 s sample (taken while the
// page is shown and focused; again once in the role-play mode if it opens, which then wins), long tasks in the visit,
// the JS heap (Chromium), the role-play mode's first-scene time. ONE beacon per browser session, when the page is first
// hidden, to the site's own Worker (/api/perf), which only adds 1 to a per-day count per field. Nothing is sent with
// Do-Not-Track / Global Privacy Control, on localhost without ?telemetry=1 (app/telemetry.js quiet), or on a host
// without the Worker (GitHub Pages, `pipeline serve`). No id, no cookie, no time, no URL.
import { quiet, viewport } from "./telemetry.js";
import { apiHost } from "../ext/game/net.js";

const KEY = "vnciv-perf-sent";
const cut = (v, edges, names) => { for (let i = 0; i < edges.length; i++) if (v < edges[i]) return names[i]; return names[edges.length]; };

/** The beacon body from raw readings (exported for the test). */
export function buckets({ mem, cpu, vp, page, fps, longTasks, heapMB, firstMs }) {
  return {
    mem: mem > 0 ? cut(mem, [3, 6], ["le2", "4", "ge8"]) : "?",
    cpu: cpu > 0 ? cut(cpu, [3, 5, 9], ["le2", "le4", "le8", "gt8"]) : "?",
    vp, page,
    fps: cut(fps, [15, 30, 50], ["lt15", "15-30", "30-50", "ge50"]),
    lt: longTasks == null ? "?" : cut(longTasks, [1, 6, 21], ["0", "1-5", "6-20", "gt20"]),
    heap: heapMB > 0 ? cut(heapMB, [100, 250, 500], ["lt100", "100-250", "250-500", "ge500"]) : "?",
    rp: firstMs == null ? "-" : cut(firstMs, [3000, 6000, 12000], ["lt3", "3-6", "6-12", "ge12"]),
  };
}

export function start() {
  let sent = false;
  try { sent = sessionStorage.getItem(KEY) === "1"; } catch { /* storage blocked: at most once per page */ }
  if (quiet || sent || !apiHost()) return;
  let longTasks = null, heapMB = 0, sample = null, firstMs = null; // sample: {fps, page}
  try { new PerformanceObserver((l) => { longTasks += l.getEntries().length; }).observe({ type: "longtask", buffered: true }); longTasks = 0; } catch { /* Safari, Firefox: "?" */ }
  const heap = () => { const m = performance.memory?.usedJSHeapSize; if (m) heapMB = Math.max(heapMB, m / 1048576); };
  const game = () => !!window.__game?.world;
  let busy = false;
  // 10 s of animation frames; dropped (tried again later) if the page is hidden or loses focus meanwhile
  function measure() {
    firstMs ??= window.__game?.firstMs ?? null; // (the session object goes when the mode closes)
    if (busy || document.hidden || !document.hasFocus() || (sample && (sample.page === "game" || !game()))) return;
    busy = true;
    const page = game() ? "game" : "atlas", t0 = performance.now();
    let n = 0;
    const step = (t) => {
      if (document.hidden || !document.hasFocus()) { busy = false; return; }
      if (t - t0 < 10000) { n++; requestAnimationFrame(step); return; }
      busy = false; sample = { fps: (n * 1000) / (t - t0), page }; heap();
    };
    requestAnimationFrame(step);
  }
  const timer = setInterval(measure, 15000); // ponytail: a 15 s check (no frames asked between samples); a hook in the game's open if it must be sooner
  measure();
  function send() {
    if (sent || !sample) return;
    sent = true; clearInterval(timer); heap();
    try { sessionStorage.setItem(KEY, "1"); } catch { /* fine */ }
    const body = JSON.stringify(buckets({ mem: navigator.deviceMemory, cpu: navigator.hardwareConcurrency, vp: viewport(), page: sample.page,
      fps: sample.fps, longTasks, heapMB, firstMs: firstMs ?? window.__game?.firstMs ?? null }));
    const url = new URL("api/perf", document.baseURI).href;
    if (!navigator.sendBeacon?.(url, body)) fetch(url, { method: "POST", body, keepalive: true, credentials: "omit", referrerPolicy: "no-referrer" }).catch(() => {});
  }
  addEventListener("pagehide", send);
  document.addEventListener("visibilitychange", () => { if (document.hidden) send(); });
}
