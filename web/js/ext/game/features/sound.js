// Spatial ambient & contextual audio (owner 2026-12-10: ../sound.js, fetched lazily on open / audio toggle).
// Hooks registered: open, entered, frame, near, exit, exited (NOTE: uses frame, NOT move, so bicycles and fun mode
// are always covered). Keybind "n" toggles sound (non-colliding with map "m" and 256_fun_keys); UI sits in ⚙️ Settings Audio tab.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey } from "../keys.js";
import { current } from "../mode.js";
import { vnHour, freshWeather, rainLevel, now as clockNow } from "../../../core/clock.js";
import { KINDS as VKINDS } from "../drive/vehicle.js";

const EMPTY_ARR = [];
const STORE_KEY = "vnciv-game-sound";
const MAX_EMIT = 6;
const SOUTH_STATES = new Set(["HCM", "DNI", "TNI", "VLO", "CTH", "AGI", "DTH", "CMA", "BDU", "BRI", "BLI", "BTR", "KGI", "LAN", "STG", "TVI", "HGI"]);
const CENTRAL_STATES = new Set(["DNA", "HUE", "QTR", "QNG", "KHO", "GLA", "DLA", "LDO", "HTI", "NAN", "THO", "QBI", "QNA", "BDI", "PYE", "NTH", "BTH", "KTU", "DNO"]);
const NORTH_STATES = new Set(["HN", "HPH", "QNI", "BNI", "HYE", "NBI", "PTH", "TNG", "TQU", "LCA", "LCH", "SLA", "DBI", "CBA", "LSO"]);

export function regionOf(C) {
  if (C?.region === "north" || C?.region === "central" || C?.region === "south") return C.region;
  const abbr = typeof C?.state_abbr === "string" ? C.state_abbr.toUpperCase() : "";
  if (SOUTH_STATES.has(abbr)) return "south";
  if (CENTRAL_STATES.has(abbr)) return "central";
  if (NORTH_STATES.has(abbr)) return "north";
  const lat = C?.origin?.lat ?? C?.lat;
  if (Number.isFinite(lat)) return lat >= 19.2 ? "north" : lat >= 12.0 ? "central" : "south";
  return "north";
}

const wantsSound = () => { try { return localStorage.getItem(STORE_KEY) !== "off"; } catch { return true; } };

// Pre-allocated scratch buffers (zero per-frame / per-tick allocations)
const nearVehScratch = Array.from({ length: MAX_EMIT }, () => ({ id: "", dx: 0, dz: 0, dist: 0, cls: "car", speed: 0, radialV: 0 }));
const activeVehScratch = [];
const nearTrainScratch = [{ id: "", dx: 0, dz: 0, dist: 0, cls: "train", speed: 0, radialV: 0 }];
const activeTrainScratch = [];
const stateScratch = {
  C: null, x: 0, y: 0, yaw: 0, pitch: 0, hour: 12, region: "north",
  rain: 0, wind: 0, thunder: false, vehicle: "walk", speed: 0,
  shelter: 0, waterDist: Infinity, jam: false, nearPho: false, pursuitSiren: false, emsSiren: false,
  nearVehicles: activeVehScratch, nearTrains: activeTrainScratch,
};

function pushNearest(list, activeLen, maxLen, id, dx, dz, dist, cls, speed, radialV) {
  let pos = activeLen;
  while (pos > 0 && list[pos - 1].dist > dist) pos--;
  if (pos >= maxLen) return activeLen;
  const nextLen = Math.min(maxLen, activeLen + 1);
  for (let k = nextLen - 1; k > pos; k--) {
    const d = list[k], p = list[k - 1];
    d.id = p.id; d.dx = p.dx; d.dz = p.dz; d.dist = p.dist; d.cls = p.cls; d.speed = p.speed; d.radialV = p.radialV;
  }
  const slot = list[pos];
  slot.id = id; slot.dx = dx; slot.dz = dz; slot.dist = dist; slot.cls = cls; slot.speed = speed; slot.radialV = radialV;
  return nextLen;
}

export const vehicleCue = (kind) => (kind === "bicycle" ? "bike_whirr" : "scooter");

export function readTelemetry(S) {
  const w = S.world;
  if (!w || !S.C) return null;
  const px = S.px || 0, py = S.py || 0;
  const car = S.live?.car;
  const pvx = car ? Math.cos(car.st.h || 0) * (car.st.v || 0) : (S.vel?.[0] || 0);
  const pvz = car ? -Math.sin(car.st.h || 0) * (car.st.v || 0) : -(S.vel?.[1] || 0);

  const wx = w.weather?.();
  const fw = freshWeather(S.clock?.weather);
  const rain = wx ? (wx.rain || 0) : (S.rainFix ?? (fw ? rainLevel(fw.mm) : 0));
  const wsKmh = fw?.ws ?? 0;
  const wind = Math.min(1, Math.max(0, wsKmh / 45 + (wx?.cloud || 0) * 0.25));

  // Nearby vehicles from shared-sim agents (zero allocation)
  const agents = w.agents?.() || S.live?.sim?.agents || EMPTY_ARR;
  let vn = 0;
  let stoppedNear = 0;
  for (let i = 0; i < agents.length; i++) {
    const a = agents[i];
    if (!a || (a.alpha != null && a.alpha < 0.3)) continue;
    const dx = a.x - px, dz = -(a.y - py);
    if (Math.abs(dx) > 85 || Math.abs(dz) > 85) continue;
    const dist = Math.hypot(dx, dz);
    if (dist > 85) continue;
    const spd = Math.abs(a.v || 0);
    if (spd < 0.25) {
      if (dist <= 55) stoppedNear++;
      continue;
    }
    const vx = Math.cos(a.h || 0) * (a.v || 0), vz = -Math.sin(a.h || 0) * (a.v || 0);
    const radialV = dist > 0.1 ? (dx * (vx - pvx) + dz * (vz - pvz)) / dist : 0;
    const cls = a.kind === 0 ? "bike" : a.kind === 2 ? "big" : "car";
    vn = pushNearest(nearVehScratch, vn, MAX_EMIT, a.id ?? i, dx, dz, dist, cls, spd, radialV);
  }
  activeVehScratch.length = vn;
  for (let i = 0; i < vn; i++) activeVehScratch[i] = nearVehScratch[i];

  // Trains (live position from systems/vessels.js update)
  const trains = w.trains?.() || EMPTY_ARR;
  let tn = 0;
  for (let i = 0; i < trains.length; i++) {
    const tr = trains[i];
    if (!tr?.active || !tr.live) continue;
    const tx = tr.live[0], ty = tr.live[1], th = tr.live[2] || 0;
    const dx = tx - px, dz = -(ty - py), dist = Math.hypot(dx, dz);
    if (dist <= 85) {
      const spd = tr.kind === "metro" ? 11 : 12;
      const tvx = Math.cos(th) * spd, tvz = -Math.sin(th) * spd;
      const radialV = dist > 0.1 ? (dx * (tvx - pvx) + dz * (tvz - pvz)) / dist : 0;
      tn = pushNearest(nearTrainScratch, tn, 1, tr.id || `tr${i}`, dx, dz, dist, "train", spd, radialV);
    }
  }
  activeTrainScratch.length = tn;
  for (let i = 0; i < tn; i++) activeTrainScratch[i] = nearTrainScratch[i];

  // Canopy / awning shelter check
  let shelter = 0;
  const crowns = w.crowns?.(px, py, 8);
  if (crowns?.length) {
    for (let i = 0; i < crowns.length; i++) {
      const c = crowns[i];
      if (Math.hypot(c[0] - px, c[1] - py) < (c[3] || 3) * 0.95) { shelter = Math.max(shelter, 0.7); break; }
    }
  }
  if (shelter < 0.7 && w.kitHouses?.length) {
    for (let i = 0; i < w.kitHouses.length; i++) {
      const h = w.kitHouses[i];
      if (Math.abs(h.x - px) < 10 && Math.abs(h.y - py) < 10) {
        const mx = (h.ax + h.bx) * 0.5 + Math.sin(h.yaw) * 1.4;
        const my = (h.ay + h.by) * 0.5 - Math.cos(h.yaw) * 1.4;
        if (Math.hypot(mx - px, my - py) < 2.2) { shelter = Math.max(shelter, 0.85); break; }
      }
    }
  }
  const ld = S.livingData;
  if (shelter < 0.85 && ld?.shelters?.length) {
    for (let i = 0; i < ld.shelters.length; i++) {
      const sh = ld.shelters[i];
      if (sh && Math.hypot(sh.x - px, sh.y - py) < (sh.r || 2.5)) { shelter = Math.max(shelter, 0.85); break; }
    }
  }

  // Phở hub / stall proximity (< 18 m)
  let distToPho = S.near?.kind === "eat_pho" ? 0 : Infinity;
  const phoHub = ld?.hubs?.phoShop;
  if (phoHub) distToPho = Math.min(distToPho, Math.hypot(phoHub.x - px, phoHub.y - py));
  const stalls = ld?.world?.stalls;
  if (distToPho >= 18 && stalls?.length) {
    for (let i = 0; i < stalls.length; i++) {
      const st = stalls[i];
      if (st && (st.kind === "pho" || st.id === "hub_pho")) {
        const d = Math.hypot(st.x - px, st.y - py);
        if (d < distToPho) distToPho = d;
      }
    }
  }

  // Pursuit siren check (stars >= 3 && closest patrol/pursuit vehicle < 85 m)
  const stars = ld?.world?.wanted?.stars ?? S.stars ?? 0;
  let closestVehDist = Infinity;
  if (stars >= 3) {
    const scanPursuit = (col) => {
      if (!col) return;
      if (Array.isArray(col)) {
        for (let i = 0; i < col.length; i++) {
          const u = col[i];
          if (!u) continue;
          const d = Math.hypot((u.x ?? 0) - px, (u.y ?? 0) - py);
          if (d < closestVehDist) closestVehDist = d;
        }
      } else if (typeof col.values === "function") {
        for (const u of col.values()) {
          if (!u) continue;
          const d = Math.hypot((u.x ?? 0) - px, (u.y ?? 0) - py);
          if (d < closestVehDist) closestVehDist = d;
        }
      }
    };
    scanPursuit(ld?.pursuit?.units);
    scanPursuit(ld?.pursuitVehs);
    if (closestVehDist >= 85 && ld?.world?.vehicles?.size) {
      for (const v of ld.world.vehicles.values()) {
        if (v && (v.isPolice || v.police || v.pursuit || /^pol/i.test(v.id))) {
          const d = Math.hypot((v.x ?? 0) - px, (v.y ?? 0) - py);
          if (d < closestVehDist) closestVehDist = d;
        }
      }
    }
    if (closestVehDist >= 85 && vn > 0) closestVehDist = nearVehScratch[0].dist;
  }

  const waterH = w.water?.(px, py);
  stateScratch.C = S.C;
  stateScratch.x = px;
  stateScratch.y = py;
  stateScratch.yaw = S.yaw || 0;
  stateScratch.pitch = S.pitch || 0;
  stateScratch.hour = S.fixedHour?.() ?? S.hour ?? vnHour(clockNow());
  stateScratch.region = regionOf(S.C);
  stateScratch.rain = rain;
  stateScratch.wind = wind;
  stateScratch.thunder = rain > 0.75;
  stateScratch.vehicle = car
    ? (VKINDS[car.st.kind]?.watercraft ? "ferry" : VKINDS[car.st.kind]?.bike ? "bike" : "car")
    : S.air ? "air" : S.swim ? "swim" : "walk";
  stateScratch.speed = car ? Math.abs(car.st.v || 0) : Math.hypot(S.vel?.[0] || 0, S.vel?.[1] || 0);
  stateScratch.shelter = shelter;
  stateScratch.waterDist = waterH != null ? 0 : Infinity;
  stateScratch.jam = stoppedNear >= 4;
  stateScratch.nearPho = distToPho < 18;
  stateScratch.pursuitSiren = stars >= 3 && closestVehDist < 85;
  stateScratch.emsSiren = !!S.livingData?.world?.ems?.siren?.audible;
  return stateScratch;
}

function loadSound(S) {
  return (S.soundP ||= import("../sound.js").then((m) => {
    if (!current(S)) return null;
    S.sound = m.createSound({
      state: () => readTelemetry(S),
      onChange: () => { if (S.tab === "audio" && S.panelOpen?.()) S.renderTab(); },
    });
    return S.sound;
  }).catch((err) => { console.warn("game: sound.js", err); S.soundP = null; return null; }));
}

function toggleSound(S) {
  if (!S.sound) {
    loadSound(S).then((snd) => {
      if (!snd || !current(S)) return;
      const on = snd.toggle();
      S.toast?.(on ? t("Sound on") : t("Sound off"));
    });
    return;
  }
  const on = S.sound.toggle();
  S.toast?.(on ? t("Sound on") : t("Sound off"));
  if (S.tab === "audio" && S.panelOpen?.()) S.renderTab();
}

function attachFocus(S) {
  if (S._soundFocus) return;
  const onBlur = () => S.sound?.suspend?.();
  const onFocus = () => S.sound?.resume?.();
  const onVis = () => { if (document.hidden) S.sound?.suspend?.(); else S.sound?.resume?.(); };
  window.addEventListener("blur", onBlur);
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVis);
  S._soundFocus = { onBlur, onFocus, onVis };
}

function detachFocus(S) {
  const f = S._soundFocus;
  if (!f) return;
  window.removeEventListener("blur", f.onBlur);
  window.removeEventListener("focus", f.onFocus);
  document.removeEventListener("visibilitychange", f.onVis);
  S._soundFocus = null;
}

function openSound(S) {
  S.loadSound = () => loadSound(S);
  if (wantsSound()) loadSound(S);
}

function enteredSound(S) {
  attachFocus(S);
  S._sndTrack = {
    px: S.px || 0, py: S.py || 0, stride: 0,
    wasCar: false, wasSwim: false, lastWhirr: 0,
    lastLm: "", lastChime: 0, lastNearId: null,
  };
  S.sound?.resume?.();
}

function frameSound(S, dt) {
  const st = S._sndTrack;
  const snd = S.sound;
  if (!st || !snd || !S.world) return;
  const now = performance.now();
  const px = S.px || 0, py = S.py || 0;
  const car = S.live?.car;

  // Footsteps & contextual vehicle/water cues
  if (snd.playing) {
    if (car && !st.wasCar && car.st.kind === "bicycle") snd.cue("bike_bell");
    if (car && Math.abs(car.st.v || 0) > 3.5 && now - st.lastWhirr > 650) {
      st.lastWhirr = now;
      snd.cue(vehicleCue(car.st.kind), { speed: Math.abs(car.st.v || 0) });
    }
    if (S.swim && !st.wasSwim) snd.cue("boat_swish");
    if (!car && !S.air && !S.swim && dt > 0) {
      const moved = Math.hypot(px - st.px, py - st.py);
      if (moved < 4) {
        st.stride += moved;
        const stepLen = S.keys?.has("run") ? 1.05 : 0.78;
        if (st.stride >= stepLen) {
          st.stride = 0;
          const surf = S.world.groundKind?.(px, py)
            ?? (S.world.water?.(px, py) != null ? "water" : S.world.park?.(px, py) > -Infinity ? "park" : "pave");
          snd.cue("step", { surface: surf, run: !!S.keys?.has("run") });
        }
      } else {
        st.stride = 0;
      }
    }
    const lmEl = S.$?.(".gm-lmtitle");
    const lmTitle = lmEl && !lmEl.hidden && lmEl.style?.display !== "none" ? (lmEl.textContent || "") : "";
    if (lmTitle && lmTitle !== st.lastLm && now - st.lastChime > 8000) {
      st.lastChime = now;
      snd.cue("landmark");
    }
    st.lastLm = lmTitle;
  }
  st.px = px; st.py = py;
  st.wasCar = !!car; st.wasSwim = !!S.swim;
}

function nearSound(S, best) {
  const st = S._sndTrack;
  if (best?.id && st && S.sound?.playing && best.id !== st.lastNearId) {
    const now = performance.now();
    if (now - st.lastChime > 8000) {
      st.lastChime = now;
      S.sound.cue("ui");
    }
  }
  if (st) st.lastNearId = best?.id ?? null;
  return best;
}

function exitSound(S) {
  detachFocus(S);
  S.sound?.suspend?.();
}

function exitedSound(S) {
  detachFocus(S);
  S.sound?.dispose?.();
  S.sound = null;
  S.soundP = null;
  S._sndTrack = null;
}

addKey({ action: "sound", default: "n", order: 49, group: () => t("World"), label: () => t("Mute sound"), run: toggleSound });

register("feature", {
  id: "sound", order: 6,
  open: (S) => openSound(S),
  entered: (S) => enteredSound(S),
  frame: (S, dt) => frameSound(S, dt),
  near: (S, best) => nearSound(S, best),
  exit: (S) => exitSound(S),
  exited: (S) => exitedSound(S),
});
