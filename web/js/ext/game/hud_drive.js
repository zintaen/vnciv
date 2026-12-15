// Sunwind frosted-glass driving HUD (bottom-right speedometer, speed-limit badge, vehicle name, durability bar).
// Strictly hidden (display: none) when on foot (car == null) so default HUD regress gates remain clean.
import { t } from "../../i18n.js";

const STYLE_ID = "gm-drivehud-css";
const ARC_R = 42;
const ARC_CX = 60;
const ARC_CY = 52;
const A0 = (155 * Math.PI) / 180;
const A1 = (385 * Math.PI) / 180;
const ARC_LEN = ARC_R * (A1 - A0);
const X0 = (ARC_CX + ARC_R * Math.cos(A0)).toFixed(2);
const Y0 = (ARC_CY + ARC_R * Math.sin(A0)).toFixed(2);
const X1 = (ARC_CX + ARC_R * Math.cos(A1)).toFixed(2);
const Y1 = (ARC_CY + ARC_R * Math.sin(A1)).toFixed(2);
const ARC_PATH = `M ${X0} ${Y0} A ${ARC_R} ${ARC_R} 0 1 1 ${X1} ${Y1}`;

export const DRIVE_HUD_CSS = `
.gm-drivehud {
  position: absolute;
  right: 16px;
  bottom: 26px;
  z-index: 3;
  width: 212px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--glass, rgba(8, 12, 22, 0.42));
  border: 1px solid var(--glass-line, rgba(246, 238, 242, 0.18));
  color: var(--hud-ink, #f6eef2);
  -webkit-backdrop-filter: blur(18px) saturate(1.15);
  backdrop-filter: blur(18px) saturate(1.15);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
  font: 400 12px/1.3 var(--sans, system-ui);
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: border-color .2s ease, box-shadow .2s ease;
}
.gm-drivehud[hidden] { display: none !important; }
.gm-drivehud[data-state="smoke"] { border-color: rgba(245, 176, 65, 0.55); }
.gm-drivehud[data-state="fire"] { border-color: rgba(255, 82, 64, 0.8); box-shadow: 0 8px 26px rgba(255, 68, 48, 0.28); }
.gm-dh-head { display: flex; align-items: center; gap: 6px; min-height: 22px; }
.gm-dh-name { flex: 1; font-size: 11px; letter-spacing: .12em; text-transform: uppercase; opacity: .88; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gm-dh-gear { font: 600 10px/1 var(--sans, system-ui); padding: 3px 6px; border-radius: 999px; background: rgba(246, 238, 242, 0.14); border: 1px solid rgba(246, 238, 242, 0.2); letter-spacing: .06em; }
.gm-dh-gear[hidden], .gm-dh-limit[hidden], .gm-dh-fire[hidden] { display: none; }
.gm-dh-limit { width: 22px; height: 22px; border-radius: 50%; background: #f8f6f0; color: #16181d; border: 2.5px solid #d93829; display: grid; place-items: center; font: 700 10px/1 var(--sans, system-ui); font-variant-numeric: tabular-nums; flex: none; }
.gm-dh-limit.is-over { animation: gm-dh-over .55s infinite alternate; }
@keyframes gm-dh-over { from { transform: scale(1); } to { transform: scale(1.08); box-shadow: 0 0 8px rgba(217, 56, 41, 0.7); } }
.gm-dh-dial { position: relative; display: grid; place-items: center; height: 74px; }
.gm-dh-svg { width: 120px; height: 76px; display: block; overflow: visible; }
.gm-dh-track { fill: none; stroke: rgba(246, 238, 242, 0.16); stroke-width: 6; stroke-linecap: round; }
.gm-dh-arc { fill: none; stroke: #ecd08e; stroke-width: 6; stroke-linecap: round; transition: stroke-dashoffset .08s linear, stroke .2s ease; }
.gm-drivehud[data-over="1"] .gm-dh-arc { stroke: #ff7b54; }
.gm-drivehud[data-state="fire"] .gm-dh-arc { stroke: #ff4d3d; }
.gm-dh-read { position: absolute; inset: 18px 0 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.gm-dh-spd { font: 500 24px/1 var(--sans, system-ui); font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
.gm-dh-unit { font-size: 9px; letter-spacing: .16em; text-transform: uppercase; opacity: .66; margin-top: 2px; }
.gm-dh-hp { display: flex; flex-direction: column; gap: 4px; }
.gm-dh-hprow { display: flex; align-items: center; justify-content: space-between; font-size: 10px; letter-spacing: .08em; text-transform: uppercase; opacity: .82; }
.gm-dh-hplab { display: inline-flex; align-items: center; gap: 4px; }
.gm-dh-fire { color: #ff6248; display: inline-flex; align-items: center; }
.gm-dh-hppct { font-variant-numeric: tabular-nums; font-weight: 600; }
.gm-dh-bar { height: 5px; border-radius: 99px; background: rgba(246, 238, 242, 0.15); overflow: hidden; }
.gm-dh-fill { display: block; height: 100%; width: 100%; border-radius: 99px; background: linear-gradient(90deg, #1ea878, #5ee0aa); transition: width .12s linear, background .2s ease; }
.gm-drivehud[data-state="smoke"] .gm-dh-fill { background: linear-gradient(90deg, #d9822b, #f5b041); }
.gm-drivehud[data-state="fire"] .gm-dh-fill { background: linear-gradient(90deg, #d93829, #ff6248); animation: gm-dh-fire .5s infinite alternate; }
@keyframes gm-dh-fire { from { opacity: .75; } to { opacity: 1; } }
`;

let styleRefs = 0;

function ensureStyle(doc) {
  if (!doc?.head) return;
  styleRefs++;
  if (doc.getElementById(STYLE_ID)) return;
  const s = doc.createElement("style");
  s.id = STYLE_ID;
  s.textContent = DRIVE_HUD_CSS;
  doc.head.appendChild(s);
}

function releaseStyle(doc) {
  styleRefs = Math.max(0, styleRefs - 1);
  if (styleRefs === 0 && doc) {
    doc.getElementById(STYLE_ID)?.remove?.();
  }
}

/**
 * Create the Sunwind frosted-glass driving HUD inside `root` (defaults to `document.body`).
 * Strictly hidden (`display: none`) until `update({ car, ... })` receives a non-null `car`.
 */
export function createDriveHud(root = globalThis.document?.body) {
  const doc = root?.ownerDocument || globalThis.document;
  if (!doc || !root) {
    return { el: null, update() {}, dispose() {} };
  }
  ensureStyle(doc);

  const el = doc.createElement("div");
  el.className = "gm-drivehud";
  el.setAttribute("aria-live", "off");
  el.hidden = true;
  el.style.display = "none";
  el.dataset.state = "ok";
  el.innerHTML = `<div class="gm-dh-head">
      <span class="gm-dh-name"></span>
      <span class="gm-dh-gear" hidden></span>
      <span class="gm-dh-limit" hidden></span>
    </div>
    <div class="gm-dh-dial">
      <svg class="gm-dh-svg" viewBox="0 0 120 76" aria-hidden="true">
        <path class="gm-dh-track" d="${ARC_PATH}"/>
        <path class="gm-dh-arc" d="${ARC_PATH}" stroke-dasharray="${ARC_LEN.toFixed(2)}" stroke-dashoffset="${ARC_LEN.toFixed(2)}"/>
      </svg>
      <div class="gm-dh-read"><b class="gm-dh-spd">0</b><span class="gm-dh-unit">km/h</span></div>
    </div>
    <div class="gm-dh-hp">
      <div class="gm-dh-hprow">
        <span class="gm-dh-hplab">
          <span class="gm-dh-fire" hidden><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 1.8c.2 2.4-1.8 3.6-1.8 5.5 0 1 .7 1.7 1.6 1.7 1.1 0 1.8-.9 1.7-2.2 1.7 1.1 2.7 2.8 2.7 4.7a4.7 4.7 0 0 1-9.4 0c0-2.6 1.8-4.7 3.6-6.7.6-.7 1.2-1.7 1.6-3z"/></svg></span>
          <span class="gm-dh-hptxt">${t("Durability")}</span>
        </span>
        <span class="gm-dh-hppct">100%</span>
      </div>
      <div class="gm-dh-bar"><i class="gm-dh-fill"></i></div>
    </div>`;
  root.appendChild(el);

  const nameEl = el.querySelector(".gm-dh-name");
  const gearEl = el.querySelector(".gm-dh-gear");
  const limitEl = el.querySelector(".gm-dh-limit");
  const arcEl = el.querySelector(".gm-dh-arc");
  const spdEl = el.querySelector(".gm-dh-spd");
  const fireEl = el.querySelector(".gm-dh-fire");
  const hpTxtEl = el.querySelector(".gm-dh-hptxt");
  const hpPctEl = el.querySelector(".gm-dh-hppct");
  const fillEl = el.querySelector(".gm-dh-fill");

  let shown = false;
  let prevName = "";
  let prevGear = "";
  let prevLimit = "";
  let prevSpd = -1;
  let prevOffset = "";
  let prevHpPct = -1;
  let prevState = "ok";
  let prevOver = "";
  let disposed = false;

  return {
    el,
    update(snap = {}) {
      if (disposed) return;
      const car = snap?.car;
      if (car == null || car === false) {
        if (shown) {
          shown = false;
          el.hidden = true;
          el.style.display = "none";
        }
        return;
      }
      if (!shown) {
        shown = true;
        el.hidden = false;
        el.style.display = "";
      }

      const st = car.st || car;
      const spdRaw = Number.isFinite(snap.speedKmh) ? snap.speedKmh : Math.abs(st.v || 0) * 3.6;
      const spd = Math.max(0, Math.round(spdRaw));
      const maxSpd = Number.isFinite(snap.maxSpeedKmh) && snap.maxSpeedKmh > 0 ? snap.maxSpeedKmh : 120;
      const ratio = Math.max(0, Math.min(1, spdRaw / maxSpd));
      const offset = (ARC_LEN * (1 - ratio)).toFixed(2);

      const hp = Number.isFinite(snap.hp) ? snap.hp : (st.health?.hp ?? 100);
      const maxHp = Math.max(1, Number.isFinite(snap.maxHp) ? snap.maxHp : (st.health?.maxHp ?? 100));
      const hpPct = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
      const fire = !!(snap.onFire ?? (st.health?.stage >= 3 || hpPct <= 10));
      const smoke = !fire && (st.health?.stage >= 1 || hpPct <= 60);
      const state = fire ? "fire" : smoke ? "smoke" : "ok";

      const rawName = snap.name ?? st.kind ?? "Vehicle";
      const label = t(rawName);
      if (label !== prevName) {
        prevName = label;
        nameEl.textContent = label;
      }

      const gear = snap.gear != null && snap.gear !== "" ? String(snap.gear) : (st.v < -0.2 ? "R" : "");
      if (gear !== prevGear) {
        prevGear = gear;
        gearEl.hidden = !gear;
        gearEl.textContent = gear;
      }

      const lim = Number.isFinite(snap.limitKmh) ? Math.round(snap.limitKmh) : (st.limit ? Math.round(st.limit * 3.6) : 0);
      const limStr = lim > 0 ? String(lim) : "";
      if (limStr !== prevLimit) {
        prevLimit = limStr;
        limitEl.hidden = !limStr;
        limitEl.textContent = limStr;
      }
      const over = lim > 0 && spd > lim + 2 ? "1" : "0";
      if (over !== prevOver) {
        prevOver = over;
        el.dataset.over = over;
        limitEl.classList.toggle("is-over", over === "1");
      }

      if (spd !== prevSpd) {
        prevSpd = spd;
        spdEl.textContent = String(spd);
      }
      if (offset !== prevOffset) {
        prevOffset = offset;
        arcEl.setAttribute("stroke-dashoffset", offset);
      }

      if (hpPct !== prevHpPct) {
        prevHpPct = hpPct;
        hpPctEl.textContent = `${hpPct}%`;
        fillEl.style.width = `${hpPct}%`;
      }
      if (state !== prevState) {
        prevState = state;
        el.dataset.state = state;
        fireEl.hidden = state !== "fire";
        hpTxtEl.textContent = state === "fire" ? t("Vehicle on fire!") : t("Durability");
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      el.remove();
      releaseStyle(doc);
    },
  };
}
