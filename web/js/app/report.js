// "Report a fault": the red bug button and its key (U), the same on the 2D map, in 2.5D and in the role-play
// (ext/game/features/report.js). The picture is taken in the press itself, before any window opens; the window
// (app/reportpanel.js) and its words load only then. Nothing runs before that but a list of the page's last errors.
import { t, lang } from "../i18n.js";
import { mapToLonLat } from "../core/util.js";
import { now, vnParts, isoDate, vnTimeText } from "../core/clock.js";
import { RELEASE, VERSION } from "./version.js";

export const REPORT_KEY = "u";
export const SITE = "https://atlasvn.online/";
export const MAX_PX = 1600;
export const BUG = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ff5a4d" stroke-width="2" stroke-linecap="round"><path d="M8.5 7.5a3.5 3.5 0 0 1 7 0M3 13h4M17 13h4M4.5 6.5 7.6 9M19.5 6.5 16.4 9M4.5 20l3.2-2.8M19.5 20l-3.2-2.8M9 4 7.5 2.5M15 4l1.5-1.5"/><path fill="#e0301e" stroke="#ff5a4d" d="M7 11.5a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4V15a5 5 0 0 1-10 0z"/><path stroke="#fff" stroke-width="1.6" d="M12 9.5v9"/></svg>';

const errors = [];
const keep = (m) => { m = String(m || "").replace(/https?:\/\/[^/\s)]+/g, "").replace(/[?#][^\s):]*/g, "").slice(0, 200); if (m && !errors.includes(m)) { errors.push(m); if (errors.length > 5) errors.shift(); } };
if (typeof addEventListener === "function") {
  addEventListener("error", (e) => { if (e.message && !/^ResizeObserver loop/.test(e.message)) keep(`${e.message} (${String(e.filename || "").split("/").pop()}:${e.lineno || 0})`); });
  addEventListener("unhandledrejection", (e) => keep(e.reason?.message || e.reason));
}

/** The canvases one sees under `root` as one picture (the map or the 3D view, the small maps); no words, so no name: they are
 *  the page's own elements. → a canvas, or null (nothing to draw, or the browser keeps the pixels to itself). */
export function grab(root = document.body) {
  try {
    const W = innerWidth, H = innerHeight, k = Math.min(devicePixelRatio || 1, MAX_PX / Math.max(W, H));
    const out = document.createElement("canvas"), c = out.getContext("2d");
    out.width = Math.round(W * k); out.height = Math.round(H * k);
    c.fillStyle = "#10161d"; c.fillRect(0, 0, out.width, out.height);
    let n = 0;
    for (const cv of root.querySelectorAll("canvas")) {
      const r = cv.getBoundingClientRect();
      if (!cv.width || !cv.height || r.width < 2 || r.height < 2 || cv.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) continue;
      c.save();
      if (getComputedStyle(cv).borderRadius === "50%") { c.beginPath(); c.ellipse((r.x + r.width / 2) * k, (r.y + r.height / 2) * k, (r.width / 2) * k, (r.height / 2) * k, 0, 0, 7); c.clip(); }
      c.drawImage(cv, r.x * k, r.y * k, r.width * k, r.height * k);
      c.restore(); n++;
    }
    c.getImageData(0, 0, 1, 1); // (throws when a picture from elsewhere has locked the canvas)
    return n ? out : null;
  } catch (e) { console.warn("report: no picture", e); return null; }
}

/** The browser's family and the system, no version: enough to find a fault, too little to know somebody by. */
export function device(ua = navigator.userAgent, touch = navigator.maxTouchPoints) {
  const pick = (l) => l.find(([, re]) => re.test(ua))?.[0] || "?";
  return {
    browser: pick([["Edge", /Edg/], ["Opera", /OPR/], ["Samsung Internet", /Samsung/], ["Firefox", /Firefox|FxiOS/], ["Chrome", /Chrome|CriOS/], ["Safari", /Safari/]]),
    system: /Macintosh/.test(ua) && touch > 1 ? "iPadOS" : pick([["Android", /Android/], ["iOS", /iPhone|iPad/], ["Windows", /Windows/], ["ChromeOS", /CrOS/], ["macOS", /Mac OS/], ["Linux", /Linux/]]),
  };
}

/** What goes along by itself. ctx: {mode: "2d" | "play", at: [map x, map y], hour, weather, graphics}. No name, no save, no address. */
export function facts(ctx) {
  const [lon, lat] = mapToLonLat(...ctx.at), ms = now(), h = ctx.hour;
  // (a postcard link carries its writer's own words: only the place of it goes)
  const hash = ctx.mode === "play" || /[#&]pc=/.test(location.hash) ? `#at=${ctx.at.map((v) => v.toFixed(3))},${ctx.mode === "play" ? 14 : 5}` : location.hash;
  return {
    mode: ctx.mode, place: (SITE + hash).slice(0, 1000), version: RELEASE, build: VERSION, lang,
    pos: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
    time: `${isoDate(vnParts(ms))} ${h == null ? vnTimeText(ms, lang) : `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")}`}`,
    weather: ctx.weather || "", graphics: ctx.graphics || "", ...device(), screen: `${innerWidth}×${innerHeight} @${+(devicePixelRatio || 1).toFixed(2)}`,
    errors: [...errors],
  };
}

let open = false;
/** Take the picture and open the window. ctx: as facts(), and root (what to picture), hold(on) (the game stands still), say(words). */
export async function openReport(ctx) {
  if (open) return;
  open = true;
  const shot = grab(ctx.root), meta = facts(ctx);
  ctx.hold?.(true);
  try { await (await import("./reportpanel.js")).show({ shot, meta }); } catch (e) { console.warn("report", e); ctx.say?.(t("Could not open the report window: check the connection and try again.")); }
  open = false;
  ctx.hold?.(false);
}
