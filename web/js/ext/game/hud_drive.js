// Sunwind frosted-glass driving HUD (bottom-right circular radial speedometer, QCVN speed-limit sign,
// gear/cadence pill, miniature authentic VN license plate badge, vehicle name, durability bar).
// Strictly hidden (display: none) when on foot (car == null) so default HUD regress gates remain clean.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { provincePlateCodes, resolveStateAbbr, stateAbbrFromCityId } from "./world/plates.js";

const STYLE_ID = "gm-drivehud-css";
const DIAL_CX = 80;
const DIAL_CY = 76;
const ARC_R = 49;
const A0_DEG = 135;
const A1_DEG = 405;
const SWEEP_DEG = A1_DEG - A0_DEG;
const A0 = (A0_DEG * Math.PI) / 180;
const A1 = (A1_DEG * Math.PI) / 180;
const ARC_LEN = ARC_R * (A1 - A0);
const X0 = (DIAL_CX + ARC_R * Math.cos(A0)).toFixed(2);
const Y0 = (DIAL_CY + ARC_R * Math.sin(A0)).toFixed(2);
const X1 = (DIAL_CX + ARC_R * Math.cos(A1)).toFixed(2);
const Y1 = (DIAL_CY + ARC_R * Math.sin(A1)).toFixed(2);
const ARC_PATH = `M ${X0} ${Y0} A ${ARC_R} ${ARC_R} 0 1 1 ${X1} ${Y1}`;

const VEH_KEYS = {
  bicycle: "Bicycle",
  xichlo: "Cyclo",
  underbone: "Underbone",
  scooter: "Scooter",
  bagac: "Three-wheeler",
  sedan: "Sedan",
  suv: "SUV",
  ambulance: "Ambulance",
  bus: "Bus",
  xuong: "Sampan",
  boat_motor: "Motorboat",
};

const UNPLATED_KINDS = new Set(["bicycle", "xichlo", "xuong"]);
const CITY_CODE_HINT = {
  hn: "29", hcm: "51", dn: "43", "hai-phong": "15", "can-tho": "65", hue: "75",
  "nha-trang": "79", "da-lat": "49", "vung-tau": "72", "ba-ria": "72", "thu-dau-mot": "61",
  "bien-hoa": "60", "binh-duong": "61", "ha-long": "14", vinh: "37", "thanh-hoa": "36",
  "quy-nhon": "77", "buon-ma-thuot": "47", "phan-thiet": "86", "phu-quoc": "68",
  "rach-gia": "68", "long-xuyen": "67", "nam-dinh": "18", "thai-binh": "17",
  "hai-duong": "34", "bac-giang": "98", "bac-ninh": "99", "phan-rang-thap-cham": "85",
  "tam-ky": "92", "tuy-hoa": "78", "my-tho": "63", "ben-tre": "71", "tra-vinh": "84",
};

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/**
 * Resolve a miniature authentic Vietnamese license plate badge `{ text, tone }` for a vehicle,
 * or `null` for unplated human-powered rides (bicycle, cyclo, sampan) unless `plate` is explicitly given.
 * `tone`: `"white"` (civilian), `"yellow"` (commercial/bus), or `"blue"` (police/official).
 */
export function formatVnPlate({ plate = null, kind = "", variant = "", cityId = "", stateAbbr = "", id = "" } = {}) {
  const vLow = String(variant || "").toLowerCase();
  const isPolice = vLow === "police" || vLow === "police_moto" || vLow === "ambulance" || vLow === "procuracy" || vLow === "rescue" || vLow === "fire" || /^police/i.test(vLow);
  const isComm = kind === "bus" || kind === "bagac" || vLow === "taxi" || vLow === "ridehail" || vLow === "delivery" || vLow === "coach";
  const tone = isPolice ? "blue" : isComm ? "yellow" : "white";

  if (plate != null && String(plate).trim()) {
    return { text: String(plate).trim().toUpperCase().slice(0, 14), tone };
  }
  if (UNPLATED_KINDS.has(kind)) return null;

  const cid = String(cityId || "").trim().toLowerCase();
  const resolvedAbbr = (stateAbbr && String(stateAbbr).trim()) || stateAbbrFromCityId(cid) || "";
  const canonicalAbbr = resolveStateAbbr(resolvedAbbr, cid);
  let code = CITY_CODE_HINT[cid] || provincePlateCodes(canonicalAbbr)[0] || "29";
  const isMoto = kind === "scooter" || kind === "underbone";
  if ((code === "51" || canonicalAbbr === "HCM") && isMoto && (!CITY_CODE_HINT[cid] || cid === "hcm")) {
    code = "59";
  }

  const h = hash32(`${cid}|${canonicalAbbr}|${kind}|${vLow}|${id}`);
  const letters = "ABCDEFGHKLMNPSTUVXYZ";
  const ser = letters[h % letters.length];
  const n1 = String(100 + ((h >>> 5) % 900)).padStart(3, "0");
  const n2 = String((h >>> 15) % 100).padStart(2, "0");
  if (isMoto) {
    const sub = 1 + ((h >>> 22) % 9);
    return { text: `${code}${ser}${sub}-${n1}.${n2}`, tone };
  }
  if (kind === "boat_motor") {
    return { text: `VN-${code}${String(100 + ((h >>> 8) % 900))}`, tone };
  }
  const carSer = isPolice ? "A" : isComm ? "B" : letters[h % 8];
  return { text: `${code}${carSer}-${n1}.${n2}`, tone };
}

function scaleMaxFor(kind, explicitMax) {
  if (Number.isFinite(explicitMax) && explicitMax > 0) {
    return Math.max(60, Math.ceil(explicitMax / 20) * 20);
  }
  if (kind === "sedan" || kind === "suv" || kind === "ambulance") return 160;
  if (UNPLATED_KINDS.has(kind)) return 60;
  return 120;
}

function buildTicksMarkup(maxSpd) {
  const parts = [];
  for (let v = 0; v <= maxSpd; v += 5) {
    const ratio = v / maxSpd;
    const ang = A0 + ratio * (A1 - A0);
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const isMajor = v % 20 === 0;
    const isMinor = !isMajor && v % 10 === 0;
    const r0 = isMajor ? 55 : isMinor ? 57 : 58.6;
    const r1 = 61.5;
    const x1 = (DIAL_CX + r0 * cos).toFixed(2);
    const y1 = (DIAL_CY + r0 * sin).toFixed(2);
    const x2 = (DIAL_CX + r1 * cos).toFixed(2);
    const y2 = (DIAL_CY + r1 * sin).toFixed(2);
    const cls = isMajor ? "gm-dh-tick-maj" : isMinor ? "gm-dh-tick-min" : "gm-dh-tick-sub";
    parts.push(`<line class="${cls}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
    if (isMajor) {
      const lx = (DIAL_CX + 69 * cos).toFixed(2);
      const ly = (DIAL_CY + 69 * sin + 2.4).toFixed(2);
      parts.push(`<text class="gm-dh-num" x="${lx}" y="${ly}">${v}</text>`);
    }
  }
  return parts.join("");
}

export const DRIVE_HUD_CSS = `
.gm-drivehud {
  position: absolute;
  right: 18px;
  bottom: 26px;
  z-index: 3;
  width: 226px;
  padding: 10px 13px 11px;
  border-radius: 20px;
  background: var(--glass, rgba(10, 15, 25, 0.44));
  border: 1px solid var(--glass-line, rgba(255, 250, 240, 0.18));
  color: var(--hud-ink, #f6eef2);
  -webkit-backdrop-filter: blur(20px) saturate(1.2);
  backdrop-filter: blur(20px) saturate(1.2);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.12);
  font: 400 12px/1.3 var(--sans, system-ui);
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: 5px;
  transition: border-color .2s ease, box-shadow .2s ease;
}
.gm-drivehud[hidden] { display: none !important; }
.gm-drivehud[data-state="smoke"] { border-color: rgba(245, 176, 65, 0.55); }
.gm-drivehud[data-state="fire"] { border-color: rgba(255, 82, 64, 0.82); box-shadow: 0 10px 28px rgba(255, 68, 48, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.12); }
.gm-dh-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 18px; }
.gm-dh-name { flex: 1; font-size: 9.8px; font-weight: 500; letter-spacing: .07em; text-transform: uppercase; color: rgba(255, 250, 242, 0.92); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gm-dh-plate { flex: none; position: relative; padding: 1.5px 6px; border-radius: 3.5px; font: 700 9.5px/1.25 ui-monospace, "SF Mono", monospace; letter-spacing: .04em; background: #f8f6ee; color: #151820; border: 1px solid #2b313d; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.32), inset 0 0 0 0.5px rgba(255, 255, 255, 0.5); font-variant-numeric: tabular-nums; }
.gm-dh-plate[data-tone="yellow"] { background: #f2b929; color: #14161b; border-color: #825e0e; }
.gm-dh-plate[data-tone="blue"] { background: #19479e; color: #ffffff; border-color: #8eb7ff; }
.gm-dh-plate[hidden], .gm-dh-gear[hidden], .gm-dh-limit[hidden], .gm-dh-fire[hidden] { display: none; }
.gm-dh-dial { position: relative; display: grid; place-items: center; height: 138px; margin: 1px 0 -2px; }
.gm-dh-svg { width: 158px; height: 142px; display: block; overflow: visible; }
.gm-dh-ring { fill: none; stroke: rgba(255, 250, 240, 0.12); stroke-width: 1; }
.gm-dh-tick-maj { stroke: rgba(255, 250, 240, 0.88); stroke-width: 1.6; stroke-linecap: round; }
.gm-dh-tick-min { stroke: rgba(255, 250, 240, 0.52); stroke-width: 1.1; stroke-linecap: round; }
.gm-dh-tick-sub { stroke: rgba(255, 250, 240, 0.24); stroke-width: 0.75; stroke-linecap: round; }
.gm-dh-num { fill: rgba(255, 250, 240, 0.66); font: 500 7.2px/1 var(--sans, system-ui); text-anchor: middle; font-variant-numeric: tabular-nums; }
.gm-dh-track { fill: none; stroke: rgba(246, 238, 242, 0.14); stroke-width: 4.5; stroke-linecap: round; }
.gm-dh-arc { fill: none; stroke-width: 5; stroke-linecap: round; transition: stroke-dashoffset .07s linear, stroke .2s ease; }
.gm-drivehud[data-over="1"] .gm-dh-arc { stroke: #ff7b54 !important; }
.gm-drivehud[data-state="fire"] .gm-dh-arc { stroke: #ff4d3d !important; }
.gm-dh-pointer { transform-box: view-box; transform-origin: 80px 76px; transition: transform .07s linear; }
.gm-dh-needle { stroke: #fff8e2; stroke-width: 1.6; stroke-linecap: round; opacity: .9; }
.gm-dh-tiphalo { fill: rgba(245, 196, 81, 0.42); }
.gm-dh-tip { fill: #fff8de; stroke: #f2b63d; stroke-width: 1.1; }
.gm-drivehud[data-over="1"] .gm-dh-tip { stroke: #ff7b54; }
.gm-drivehud[data-over="1"] .gm-dh-tiphalo { fill: rgba(255, 123, 84, 0.45); }
.gm-dh-read { position: absolute; inset: 4px 0 22px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.gm-dh-spd { font: 500 31px/1 var(--sans, system-ui); font-style: italic; font-variant-numeric: tabular-nums; letter-spacing: -.03em; color: #fffdf8; text-shadow: 0 2px 10px rgba(0, 0, 0, 0.42); }
.gm-dh-unit { font-size: 8.5px; font-weight: 600; letter-spacing: .2em; text-transform: uppercase; color: rgba(255, 250, 240, 0.72); margin-top: 3px; }
.gm-dh-sub { position: absolute; left: 0; right: 0; bottom: 2px; display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 22px; }
.gm-dh-gear { font: 600 9.5px/1 var(--sans, system-ui); padding: 3.5px 8px; border-radius: 999px; background: rgba(255, 250, 240, 0.12); border: 1px solid rgba(255, 250, 240, 0.22); letter-spacing: .06em; color: #fffaf0; }
.gm-dh-limit { width: 22px; height: 22px; border-radius: 50%; background: #f8f6f0; color: #16181d; border: 2.5px solid #d92d20; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35); display: grid; place-items: center; font: 700 9.5px/1 var(--sans, system-ui); font-variant-numeric: tabular-nums; flex: none; }
.gm-dh-limit.is-over { animation: gm-dh-over .55s infinite alternate; }
@keyframes gm-dh-over { from { transform: scale(1); } to { transform: scale(1.09); box-shadow: 0 0 10px rgba(217, 45, 32, 0.78); } }
.gm-dh-hp { display: flex; flex-direction: column; gap: 4px; border-top: 1px solid rgba(255, 250, 240, 0.12); padding-top: 6px; }
.gm-dh-hprow { display: flex; align-items: center; justify-content: space-between; font-size: 9.5px; letter-spacing: .08em; text-transform: uppercase; color: rgba(255, 250, 240, 0.82); }
.gm-dh-hplab { display: inline-flex; align-items: center; gap: 4px; }
.gm-dh-fire { color: #ff6248; display: inline-flex; align-items: center; }
.gm-dh-hppct { font-variant-numeric: tabular-nums; font-weight: 600; color: #fffaf0; }
.gm-dh-bar { height: 4.5px; border-radius: 99px; background: rgba(246, 238, 242, 0.14); overflow: hidden; }
.gm-dh-fill { display: block; height: 100%; width: 100%; border-radius: 99px; background: linear-gradient(90deg, #1ea878, #5ee0aa); transition: width .12s linear, background .2s ease; }
.gm-drivehud[data-state="smoke"] .gm-dh-fill { background: linear-gradient(90deg, #d9822b, #f5b041); }
.gm-drivehud[data-state="fire"] .gm-dh-fill { background: linear-gradient(90deg, #d93829, #ff6248); animation: gm-dh-fire .5s infinite alternate; }
@keyframes gm-dh-fire { from { opacity: .75; } to { opacity: 1; } }
html.no-motion :is(.gm-dh-limit.is-over, .gm-drivehud[data-state="fire"] .gm-dh-fill) { animation: none; }
html.no-motion :is(.gm-dh-arc, .gm-dh-pointer) { transition: none; }
`;

let styleRefs = 0;
let hudUid = 0;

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
  const uid = ++hudUid;
  const goldId = `gm-dh-gold-${uid}`;
  const bgId = `gm-dh-bg-${uid}`;
  const glowId = `gm-dh-glow-${uid}`;

  const el = doc.createElement("div");
  el.className = "gm-drivehud";
  el.setAttribute("aria-live", "off");
  el.hidden = true;
  el.style.display = "none";
  el.dataset.state = "ok";
  el.innerHTML = `<div class="gm-dh-head">
      <span class="gm-dh-name"></span>
      <span class="gm-dh-plate" hidden></span>
    </div>
    <div class="gm-dh-dial">
      <svg class="gm-dh-svg" viewBox="0 0 160 144" aria-hidden="true">
        <defs>
          <linearGradient id="${goldId}" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#f7e8bc"/>
            <stop offset="55%" stop-color="#f5c65c"/>
            <stop offset="100%" stop-color="#e89a2c"/>
          </linearGradient>
          <radialGradient id="${bgId}" cx="50%" cy="46%" r="54%">
            <stop offset="0%" stop-color="rgba(12,18,30,0.34)"/>
            <stop offset="78%" stop-color="rgba(12,18,30,0.14)"/>
            <stop offset="100%" stop-color="rgba(12,18,30,0)"/>
          </radialGradient>
          <filter id="${glowId}" x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="2.1" result="b"/>
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        <circle cx="${DIAL_CX}" cy="${DIAL_CY}" r="62" fill="url(#${bgId})"/>
        <circle cx="${DIAL_CX}" cy="${DIAL_CY}" r="62" class="gm-dh-ring"/>
        <g class="gm-dh-ticks">${buildTicksMarkup(120)}</g>
        <path class="gm-dh-track" d="${ARC_PATH}"/>
        <path class="gm-dh-arc" d="${ARC_PATH}" stroke="url(#${goldId})" filter="url(#${glowId})" stroke-dasharray="${ARC_LEN.toFixed(2)}" stroke-dashoffset="${ARC_LEN.toFixed(2)}"/>
        <g class="gm-dh-pointer" transform="rotate(${A0_DEG} ${DIAL_CX} ${DIAL_CY})" style="transform:rotate(${A0_DEG}deg)">
          <line x1="${DIAL_CX + 42}" y1="${DIAL_CY}" x2="${DIAL_CX + 57}" y2="${DIAL_CY}" class="gm-dh-needle"/>
          <circle cx="${DIAL_CX + ARC_R}" cy="${DIAL_CY}" r="6.5" class="gm-dh-tiphalo"/>
          <circle cx="${DIAL_CX + ARC_R}" cy="${DIAL_CY}" r="3.3" class="gm-dh-tip"/>
        </g>
      </svg>
      <div class="gm-dh-read"><b class="gm-dh-spd">0</b><span class="gm-dh-unit">km/h</span></div>
      <div class="gm-dh-sub">
        <span class="gm-dh-gear" hidden></span>
        <span class="gm-dh-limit" hidden></span>
      </div>
    </div>
    <div class="gm-dh-hp">
      <div class="gm-dh-hprow">
        <span class="gm-dh-hplab">
          <span class="gm-dh-fire" hidden><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 1.8c.2 2.4-1.8 3.6-1.8 5.5 0 1 .7 1.7 1.6 1.7 1.1 0 1.8-.9 1.7-2.2 1.7 1.1 2.7 2.8 2.7 4.7a4.7 4.7 0 0 1-9.4 0c0-2.6 1.8-4.7 3.6-6.7.6-.7 1.2-1.7 1.6-3z"/></svg></span>
          <span class="gm-dh-hptxt">${esc(t("Durability"))}</span>
        </span>
        <span class="gm-dh-hppct">100%</span>
      </div>
      <div class="gm-dh-bar"><i class="gm-dh-fill"></i></div>
    </div>`;
  root.appendChild(el);

  const nameEl = el.querySelector(".gm-dh-name");
  const plateEl = el.querySelector(".gm-dh-plate");
  const ticksEl = el.querySelector(".gm-dh-ticks");
  const gearEl = el.querySelector(".gm-dh-gear");
  const limitEl = el.querySelector(".gm-dh-limit");
  const arcEl = el.querySelector(".gm-dh-arc");
  const pointerEl = el.querySelector(".gm-dh-pointer");
  const spdEl = el.querySelector(".gm-dh-spd");
  const fireEl = el.querySelector(".gm-dh-fire");
  const hpTxtEl = el.querySelector(".gm-dh-hptxt");
  const hpPctEl = el.querySelector(".gm-dh-hppct");
  const fillEl = el.querySelector(".gm-dh-fill");

  let shown = false;
  let prevName = "";
  let prevPlateKey = "";
  let prevScaleMax = 120;
  let prevGear = "";
  let prevLimit = "";
  let prevSpd = -1;
  let prevOffset = "";
  let prevDeg = "";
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
        shown = false;
        el.hidden = true;
        el.style.display = "none";
        return;
      }
      if (!shown) {
        shown = true;
        el.hidden = false;
        el.style.display = "";
      }

      const st = car.st || car;
      const kind = st.kind || "";
      const maxSpd = scaleMaxFor(kind, snap.maxSpeedKmh);
      if (maxSpd !== prevScaleMax) {
        prevScaleMax = maxSpd;
        ticksEl.innerHTML = buildTicksMarkup(maxSpd);
      }

      const spdRaw = Number.isFinite(snap.speedKmh) ? snap.speedKmh : Math.abs(st.v || 0) * 3.6;
      const spd = Math.max(0, Math.round(spdRaw));
      const ratio = Math.max(0, Math.min(1, spdRaw / maxSpd));
      const offset = (ARC_LEN * (1 - ratio)).toFixed(2);
      const deg = (A0_DEG + ratio * SWEEP_DEG).toFixed(1);

      const hp = Number.isFinite(snap.hp) ? snap.hp : (st.health?.hp ?? 100);
      const maxHp = Math.max(1, Number.isFinite(snap.maxHp) ? snap.maxHp : (st.health?.maxHp ?? 100));
      const hpPct = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
      const fire = !!(snap.onFire ?? (st.health?.stage >= 3 || hpPct <= 10));
      const smoke = !fire && (st.health?.stage >= 1 || hpPct <= 60);
      const state = fire ? "fire" : smoke ? "smoke" : "ok";

      const rawName = snap.modelLabel ?? st.modelLabel ?? car.modelLabel ?? snap.name ?? st.kind ?? "Vehicle";
      const label = VEH_KEYS[rawName] ? t(VEH_KEYS[rawName]) : String(rawName);
      if (label !== prevName) {
        prevName = label;
        nameEl.textContent = label;
      }

      const plateInfo = formatVnPlate({
        plate: snap.plate ?? st.plate ?? car.plate ?? car.plateSpec?.text ?? null,
        kind,
        variant: snap.variant ?? car.variant ?? st.variant ?? "",
        cityId: snap.cityId ?? "",
        stateAbbr: snap.stateAbbr ?? st.plateSpec?.localStateAbbr ?? car.plateSpec?.localStateAbbr ?? "",
        id: car.id ?? st.id ?? "",
      });
      const plateKey = plateInfo ? `${plateInfo.tone}|${plateInfo.text}` : "";
      if (plateKey !== prevPlateKey) {
        prevPlateKey = plateKey;
        plateEl.hidden = !plateInfo;
        if (plateInfo) {
          plateEl.dataset.tone = plateInfo.tone;
          plateEl.textContent = plateInfo.text;
        }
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
      if (deg !== prevDeg) {
        prevDeg = deg;
        pointerEl.setAttribute("transform", `rotate(${deg} ${DIAL_CX} ${DIAL_CY})`);
        pointerEl.style.transform = `rotate(${deg}deg)`;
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
