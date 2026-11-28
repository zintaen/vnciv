// First-visit intro (~8 s): the camera falls from far out onto the S of the coast while dusk sweeps over the country
// and the city lights come on (ext/daynight, the real sun for those hours), a "Việt Nam" title card, then the light runs
// on to the real time of day (through the dawn when it is daytime now) and the map hands over to the welcome card.
// The map has already painted underneath: this is a DOM overlay plus camera and day–night moves, nothing waits for it.
// Only on a first plain visit: no hash or query (but lang), not in an embed, not in automated runs (navigator.webdriver),
// not with Effects off or reduced motion (app.motion.enabled); once per browser (localStorage "vnciv-intro"; a storage
// error = treat as seen; a browser that has seen the welcome card counts as seen). Any key, click or tap skips; "Bỏ qua".
// Hidden preview: ?intro=1 plays it anyway (not in an embed). Ends with app.emit("intro:done"); app.intro.active.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { EMBED } from "../../app/embed.js";
import { hash01 } from "../../hex.js";
import { sweep, simAt, sm } from "./clock.js";

const clamp01 = (v) => Math.min(1, Math.max(0, v));

const KEY = "vnciv-intro";
const MS = 8000; // the whole intro
const FLY_MS = 5600; // far out → the home view
const FAR = 0.3; // the start scale, as a fraction of the home view's

function wanted(M) {
  const q = new URLSearchParams(location.search);
  if (EMBED) return false;
  if (q.get("intro") === "1") return true;
  if (navigator.webdriver || location.hash.length > 1 || [...q.keys()].some((k) => k !== "lang") || !M?.enabled) return false;
  try {
    if (localStorage.getItem(KEY) || localStorage.getItem("vnciv-welcome")) return false;
    localStorage.setItem(KEY, "1");
    return true;
  } catch {
    return false;
  }
}

export function install(app) {
  const M = app.motion, cam = app.cam;
  let run = null;
  app.intro = { get active() { return !!run; }, play: () => play(), skip: () => finish() };
  if (!M?.tween || !cam || !wanted(M)) return;
  play();

  function play() {
    if (run || !M.enabled) return;
    injectStyle();
    const home = { x: cam.x, y: cam.y, s: cam.scale }, min0 = cam.minScale;
    const keys = sweep(Date.now());
    const dn = () => (app.daynight?.on ? app.daynight : null); // (ext/daynight installs after this one)
    const el = document.createElement("div");
    el.className = "vn-intro";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Việt Nam");
    el.innerHTML = `<div class="vi-space"><div class="vi-stars"></div></div>
      <div class="vi-card"><p class="vi-title">Việt Nam</p><p class="vi-line">${esc(t("An S-shaped land, from Lũng Cú to Cà Mau"))}</p></div>
      <button type="button" class="vi-skip">${esc(t("Skip"))} <span aria-hidden="true">›</span></button>`;
    el.querySelector(".vi-stars").style.boxShadow = stars();
    document.body.appendChild(el);
    document.body.classList.add("intro-on");
    const space = el.querySelector(".vi-space"), card = el.querySelector(".vi-card");
    el.querySelector(".vi-skip").focus({ preventScroll: true });

    cam.stop();
    cam.minScale = home.s * FAR * 0.8;
    cam.scale = home.s * FAR;
    cam.x = home.x; cam.y = home.y;
    cam.flyTo(home.x, home.y, home.s, FLY_MS);
    app.requestDraw();

    // The skipping key is the intro's alone: its keydown here, and its keyup / keypress (Space clicks a focused button
    // on keyup) once the welcome card has the focus, so one press never also acts on the card.
    const eat = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const onKey = (e) => {
      eat(e);
      const code = e.code;
      const after = (ev) => { if (ev.code !== code) return; eat(ev); if (ev.type === "keyup") off(); };
      const off = () => { removeEventListener("keyup", after, true); removeEventListener("keypress", after, true); };
      addEventListener("keyup", after, true); addEventListener("keypress", after, true);
      setTimeout(off, 1500); // (a keyup that never comes: focus left the window)
      finish();
    };
    const onDown = (e) => { e.preventDefault(); finish(); };
    addEventListener("keydown", onKey, true);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("click", onDown); // (the Skip button by keyboard: Enter / Space come as a click)

    // The world's rectangular border fades into the dark of space (in world units, so the gradients are made once),
    // full while the camera falls, gone by the end. ~4 gradient fills per frame.
    const W = app.w.raw.width, H = app.w.raw.height, B = 0.09 * Math.min(W, H);
    let edgeK = 1, grads = null;
    const unEdge = M.register({
      id: "intro-edge", z: 95, active: () => false, // (the intro's tween keeps the frames coming)
      draw(ctx) {
        if (!run || edgeK <= 0) return;
        grads ||= [[0, 0, B, 0], [W, 0, W - B, 0], [0, 0, 0, B], [0, H, 0, H - B]].map(([x0, y0, x1, y1]) => {
          const g = ctx.createLinearGradient(x0, y0, x1, y1);
          g.addColorStop(0, "rgba(2,5,13,1)"); g.addColorStop(0.45, "rgba(2,5,13,.55)"); g.addColorStop(1, "rgba(2,5,13,0)");
          return g;
        });
        ctx.globalAlpha = edgeK;
        ctx.fillStyle = "#02050d"; // outside the world: space
        ctx.beginPath(); ctx.rect(-20 * W, -20 * H, 41 * W, 41 * H); ctx.rect(0, 0, W, H); ctx.fill("evenodd");
        ctx.fillStyle = grads[0]; ctx.fillRect(0, 0, B, H);
        ctx.fillStyle = grads[1]; ctx.fillRect(W - B, 0, B, H);
        ctx.fillStyle = grads[2]; ctx.fillRect(0, 0, W, B);
        ctx.fillStyle = grads[3]; ctx.fillRect(0, H - B, W, B);
        ctx.globalAlpha = 1;
      },
    });

    const cancel = M.tween({
      from: 0, to: 1, ms: MS, ease: "linear",
      onUpdate: (p) => {
        space.style.opacity = String(1 - sm(clamp01((p * MS - 300) / 2900)));
        const ci = clamp01((p * MS - 2400) / 900), co = clamp01((p * MS - 6600) / 900);
        card.style.opacity = String(sm(ci) * (1 - sm(co)));
        card.style.transform = `translate(-50%, -50%) scale(${(0.96 + 0.04 * sm(ci) + 0.02 * co).toFixed(4)})`;
        dn()?.preview(simAt(p, keys));
        edgeK = 1 - sm(clamp01((p * MS - 5800) / 1800));
      },
      onDone: () => finish(),
    });
    run = { el, home, min0, cancel, onKey, unEdge };
  }

  function finish() {
    if (!run) return;
    const { el, home, min0, cancel, onKey, unEdge } = run;
    run = null; // (app.intro.active is false from here: before the welcome card shows or takes the focus)
    cancel();
    unEdge();
    removeEventListener("keydown", onKey, true);
    app.daynight?.preview?.(null);
    // Land on the home view (where the flight was going), unless something since moved the camera elsewhere.
    if (cam.flight && Math.abs(cam.flight.x1 - home.x) + Math.abs(cam.flight.y1 - home.y) < 1e-6) {
      cam.stop(); cam.scale = home.s; cam.x = home.x; cam.y = home.y;
    }
    cam.minScale = Math.min(min0, cam.scale);
    el.classList.add("vi-out");
    setTimeout(() => el.remove(), 500); // (it keeps catching clicks while it fades)
    document.body.classList.add("intro-fade");
    document.body.classList.remove("intro-on");
    setTimeout(() => document.body.classList.remove("intro-fade"), 700);
    app.requestDraw();
    // The welcome card (opened by main.js meanwhile, hidden under the intro) gets the focus it asked for.
    const wc = document.querySelector(".modal.welcome");
    (wc?.querySelector(".wc-tour") || wc?.querySelector(".wc-explore") || document.getElementById("map"))?.focus({ preventScroll: true });
    app.emit?.("intro:done", {});
  }
}

// ~140 stars as one element's box-shadow (fixed by a hash: the same sky every time)
function stars() {
  const out = [];
  for (let k = 0; k < 140; k++) {
    const x = (hash01(k, 31) * 100).toFixed(2), y = (hash01(k, 32) * 100).toFixed(2), b = 0.35 + 0.65 * hash01(k, 33);
    out.push(`${x}vw ${y}vh 0 ${hash01(k, 34) < 0.1 ? 1 : 0}px rgba(255,255,255,${b.toFixed(2)})`);
  }
  return out.join(",");
}

function injectStyle() {
  if (document.getElementById("vi-style")) return;
  const s = document.createElement("style");
  s.id = "vi-style";
  s.textContent = `
.vn-intro { position: fixed; inset: 0; z-index: 1000; cursor: pointer; transition: opacity .45s ease; }
.vn-intro.vi-out { opacity: 0; }
.vi-space { position: absolute; inset: 0; background: radial-gradient(circle 32vmin at 50% 50%, rgba(2,6,16,0) 0%, rgba(2,6,16,.55) 60%, #02050d 100%); }
.vi-stars { position: absolute; left: 0; top: 0; width: 1px; height: 1px; border-radius: 50%; }
.vi-card { position: absolute; left: 50%; top: 42%; transform: translate(-50%, -50%); opacity: 0; text-align: center; pointer-events: none;
  width: min(92vw, 640px); color: #fff3d6; text-shadow: 0 2px 18px rgba(0,0,0,.75), 0 0 2px rgba(0,0,0,.9); }
.vi-title { margin: 0; font: 700 clamp(44px, 11vw, 96px)/1 var(--serif, Georgia, serif); letter-spacing: .04em; color: #ffd98a; }
.vi-line { margin: 12px 0 0; font: 500 clamp(15px, 3.6vw, 21px)/1.35 var(--serif, Georgia, serif); }
.vi-skip { position: absolute; right: 18px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); min-height: 44px; padding: 0 18px; border-radius: 22px;
  border: 1px solid rgba(255,217,138,.6); background: rgba(8,14,28,.62); color: #ffe7b0; font: 600 15px system-ui, sans-serif; cursor: pointer; }
.vi-skip:hover, .vi-skip:focus-visible { background: rgba(40,30,10,.8); outline: 2px solid #ffd98a; outline-offset: 2px; }
/* the app's chrome waits under the intro and fades in after it (the map itself shows from the start) */
body.intro-fade > :not(#map):not(.vn-intro):not(script):not(style) { transition: opacity .6s ease; }
body.intro-on > :not(#map):not(.vn-intro):not(script):not(style) { opacity: 0 !important; }
body.intro-on .modal.welcome { visibility: hidden; }`;
  document.head.appendChild(s);
}
