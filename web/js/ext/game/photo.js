// Photo Mode & Landmark Passport Album (`photo.js`):
// Hides HUD chrome except minimal `.gm-photobar`, adjusts lens focal length (24mm–85mm) & time-of-day (0..24h),
// supports a tethered aerial Drone camera (`drone.js`, maxRadius 180 m, altitude 1.5..120 m),
// captures 480px JPEG snapshots into `journal.js` (MAX_PHOTOS = 24), and stamps `lm:<city>:<name>` in `gamestate.js`.
import { keyName, keyOf } from "./keys.js";
import "../../i18n/vi-drone.js";
import { t } from "../../i18n.js";
import { esc, int } from "../../format.js";
import { vnHour, now as clockNow, freshWeather } from "../../core/clock.js";
import {
  Group, Mesh, MeshStandardMaterial, MeshBasicMaterial,
  CylinderGeometry, BoxGeometry, SphereGeometry, CircleGeometry,
  DoubleSide, Color,
} from "../../vendor/three/three.module.js";
import { toMap } from "./logic.js";
import { loadJ, saveJ, addLandmarkPhoto, landmarkStamps, MAX_PHOTOS } from "./journal.js";
import { earnVnd, formatVnd } from "./economy.js";
import { createDroneState, createDroneMesh, DRONE_MAX_RADIUS, DRONE_MIN_ALT, DRONE_MAX_ALT } from "./drone.js";

const DRONE_THREE = {
  Group, Mesh, MeshStandardMaterial, MeshBasicMaterial,
  CylinderGeometry, BoxGeometry, SphereGeometry, CircleGeometry,
  DoubleSide, Color,
};

export const MIN_MM = 24;
export const MAX_MM = 85;
export const DEFAULT_MM = 35;
export const MAX_PHOTO_PX = 480;
export const LANDMARK_REACH_M = 55;
export const STAMP_BONUS_VND = 10000;

/** Convert 35mm focal length (24..85mm) to vertical FOV degrees (~24°..74°). */
export function mmToFov(mm) {
  const m = Math.max(MIN_MM, Math.min(MAX_MM, Number(mm) || DEFAULT_MM));
  return Math.round((2 * Math.atan(18 / m) * 180) / Math.PI * 10) / 10;
}

/** Convert vertical FOV degrees back to nearest 35mm focal length (24..85mm). */
export function fovToMm(fov) {
  const f = Math.max(15, Math.min(90, Number(fov) || 55));
  const mm = 18 / Math.tan((f * Math.PI) / 360);
  return Math.round(Math.max(MIN_MM, Math.min(MAX_MM, mm)));
}

/** Canonical passport stamp key for a landmark in a city. */
export function formatPhotoStampKey(cityId, lmName) {
  const c = String(cityId || "").trim().slice(0, 40);
  const n = String(lmName || "").trim().slice(0, 120);
  if (!c || !n) return "";
  return `lm:${c}:${n}`;
}

/** Find nearest landmark within `maxD` metres of `(px, py)` from `world.items` or `C.landmarks` / `C.lmRows`. */
export function findNearestLandmark(C, world, px = 0, py = 0, maxD = LANDMARK_REACH_M) {
  let best = null, bd = maxD;
  for (const it of world?.items || []) {
    if (it?.kind !== "landmark" || !it.data?.name) continue;
    const d = Math.hypot(it.x - px, it.y - py);
    const lim = Math.max(maxD, it.r || 0);
    if (d <= lim && d < bd) { bd = d; best = { name: String(it.data.name), x: it.x, y: it.y, dist: d, stamp: it.data.stamp?.stamp || null }; }
  }
  if (best) return best;
  for (const src of [C?.landmarks, C?.lmRows]) {
    for (const lm of src || []) {
      if (!lm?.name || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) continue;
      const d = Math.hypot(lm.x - px, lm.y - py);
      if (d <= maxD && d < bd) { bd = d; best = { name: String(lm.name), x: lm.x, y: lm.y, dist: d, stamp: lm.stamp || null }; }
    }
  }
  return best;
}

/** Capture a downscaled JPEG data URL (max 480px wide/tall) from the game canvas (or mockable canvas factory). */
export function captureCanvasFrame(srcCanvas, { maxPx = MAX_PHOTO_PX, quality = 0.84, makeCanvas } = {}) {
  if (!srcCanvas) return null;
  const sw = srcCanvas.width || srcCanvas.clientWidth || 0;
  const sh = srcCanvas.height || srcCanvas.clientHeight || 0;
  if (sw <= 0 || sh <= 0) return null;
  const scale = Math.min(1, maxPx / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const cv = makeCanvas ? makeCanvas(dw, dh) : document.createElement("canvas");
  cv.width = dw;
  cv.height = dh;
  const ctx = cv.getContext?.("2d");
  if (!ctx) return null;
  ctx.drawImage(srcCanvas, 0, 0, dw, dh);
  const url = cv.toDataURL?.("image/jpeg", quality);
  return /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(url || "") ? url : null;
}

/** Pure capture + journal/gamestate persistence helper (usable in Node tests without DOM). */
export function recordLandmarkCapture({
  storage,
  gs = null,
  cityId = "",
  cityName = "",
  C = null,
  world = null,
  px = 0,
  py = 0,
  droneX = null,
  droneY = null,
  fov = 55,
  hour = 12,
  dataUrl,
  weather = null,
  now = Date.now(),
} = {}) {
  if (!dataUrl || !cityId) return { ok: false, reason: "missing_data" };
  const nearPlayer = findNearestLandmark(C, world, px, py);
  const hasDrone = droneX != null && droneY != null && Number.isFinite(Number(droneX)) && Number.isFinite(Number(droneY));
  const dx = hasDrone ? Number(droneX) : px;
  const dy = hasDrone ? Number(droneY) : py;
  const nearDrone = hasDrone ? findNearestLandmark(C, world, dx, dy) : null;
  const near = nearDrone && (!nearPlayer || nearDrone.dist <= nearPlayer.dist) ? nearDrone : nearPlayer;
  const caption = near ? near.name : (cityName || cityId);
  const stampKey = near ? formatPhotoStampKey(cityId, near.name) : "";
  const mapPt = C?.map ? toMap(C, dx, dy) : [null, null];
  const wx = freshWeather(weather);

  const j = loadJ(storage);
  const saved = addLandmarkPhoto(j, {
    dataUrl,
    scene: cityId,
    lmId: stampKey || `city:${cityId}`,
    caption,
    fov,
    hour,
    x: mapPt[0],
    y: mapPt[1],
    wx: wx ? { t: wx.t, mm: wx.mm, cloud: wx.cloud } : undefined,
    at: now,
  });
  if (!saved) return { ok: false, reason: "invalid_image" };
  saveJ(storage, j);

  let isNewStamp = false;
  let bonusVnd = 0;
  if (gs && stampKey) {
    isNewStamp = gs.dispatch({ t: "stamp", k: stampKey }, now);
    if (isNewStamp) {
      earnVnd(gs, STAMP_BONUS_VND, `photo:${stampKey}`, now);
      gs.dispatch({ t: "questProgress", id: "photo_stamps", delta: 1 }, now);
      bonusVnd = STAMP_BONUS_VND;
    }
  }
  return {
    ok: true,
    photo: saved,
    landmark: near,
    stampKey,
    isNewStamp,
    bonusVnd,
    totalPhotos: j.photos.length,
  };
}

function fmtHour(h) {
  const hr = ((Number(h) || 0) % 24 + 24) % 24;
  const hh = Math.floor(hr);
  const mm = Math.floor((hr - hh) * 60);
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/** Open the Landmark Passport Photo Album inside `.gm-dialog`. */
export function openPhotoAlbumDialog(S, { storage = globalThis.localStorage } = {}) {
  if (!S?.dialog) return;
  const j = loadJ(storage);
  const stamps = landmarkStamps(S.save?.stamps || {});
  const photos = [...j.photos].reverse();

  const stampHtml = stamps.length
    ? `<div class="gm-phtags">${stamps.map((s) => `<span class="gm-phtag">🔖 ${esc(s.name)} <small>(${esc(s.city)})</small></span>`).join("")}</div>`
    : `<p class="gm-muted">${esc(t("No landmark stamps yet. Snap photos near city landmarks in Photo Mode!"))}</p>`;

  const gridHtml = photos.length
    ? `<div class="gm-phgrid">${photos.map((p) => `<figure class="gm-phcard">
        <img src="${esc(p.src)}" alt="${esc(p.caption || p.place)}" loading="lazy">
        <figcaption><b>${esc(p.caption || p.place || p.city)}</b><small>${p.fov ? `${fovToMm(p.fov)}mm` : ""}${p.hour != null ? ` · ${fmtHour(p.hour)}` : ""}</small></figcaption>
      </figure>`).join("")}</div>`
    : `<p class="gm-muted">${esc(t("Album is empty. Press {k} to enter Photo Mode and capture views.", { k: keyName(keyOf("photomode")) }))}</p>`;

  S.dialog(`<h2>📸 ${esc(t("Landmark Passport Album"))}</h2>
    <p class="gm-muted">${esc(t("{photos}/{max} photos · {stamps} landmark stamps", { photos: int(j.photos.length), max: MAX_PHOTOS, stamps: int(stamps.length) }))}</p>
    ${stampHtml}
    ${gridHtml}
    <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
}

/** Create Photo Mode controller for a Session (`S`). */
export function createPhotoMode(S, { storage = globalThis.localStorage } = {}) {
  let active = false;
  let bar = null;
  let savedFov = null;
  let savedHour = null;
  let curMm = DEFAULT_MM;
  let curHour = 12;
  let droneActive = false;
  let droneView = "chase";
  let droneState = null;
  let droneMesh = null;
  let savedCam = null;
  let lastStatTxt = "";

  function syncDroneUi() {
    if (!bar) return;
    const btn = bar.querySelector('[data-ph="drone"]');
    const vBtn = bar.querySelector('[data-ph="drone-view"]');
    const hud = bar.querySelector("[data-ph-drone-hud]");
    const stat = bar.querySelector('[data-ph-val="drone-stat"]');
    if (btn) btn.setAttribute("aria-pressed", String(droneActive));
    if (vBtn) {
      vBtn.hidden = !droneActive;
      vBtn.textContent = `🎥 ${t(droneView === "fpv" ? "View: FPV" : "View: Chase")}`;
      vBtn.setAttribute("aria-pressed", String(droneView === "fpv"));
    }
    if (hud) hud.hidden = !droneActive;
    if (stat) {
      const alt = Math.round(droneState?.alt ?? 0);
      const dist = Math.round(droneState?.dist ?? 0);
      const maxR = Math.round(droneState?.maxRadius ?? DRONE_MAX_RADIUS);
      const txt = `${t("ALT")} ${alt}m · ${dist}m / ${maxR}m`;
      if (txt !== lastStatTxt) {
        stat.textContent = txt;
        lastStatTxt = txt;
      }
    }
  }

  function ensureBar() {
    if (bar || typeof document === "undefined") return bar;
    bar = document.createElement("div");
    bar.className = "gm-photobar";
    bar.hidden = true;
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", t("Photo Mode controls"));
    bar.innerHTML = `
      <div class="gm-phctrl">
        <label><span>${esc(t("Focal length"))}</span><input type="range" data-ph="lens" min="${MIN_MM}" max="${MAX_MM}" step="1" value="${curMm}"><b data-ph-val="lens">${curMm}mm</b></label>
        <label><span>${esc(t("Time"))}</span><input type="range" data-ph="hour" min="0" max="23.75" step="0.25" value="${curHour}"><b data-ph-val="hour">${fmtHour(curHour)}</b></label>
      </div>
      <div class="gm-phdrone" data-ph-drone-hud hidden>
        <span class="gm-phstat" data-ph-val="drone-stat">${esc(t("ALT"))} 2m · 0m / ${DRONE_MAX_RADIUS}m</span>
        <span class="gm-phhint">${esc(t("WASD to fly · Space up, Shift down · Drag to look"))}</span>
      </div>
      <div class="gm-phacts">
        <button type="button" class="gm-btn" data-ph="drone" aria-pressed="false" title="${esc(t("Toggle aerial drone camera"))}">🛸 ${esc(t("Drone"))}</button>
        <button type="button" class="gm-btn" data-ph="drone-view" aria-pressed="false" title="${esc(t("Switch drone camera view"))}" hidden>🎥 ${esc(t("View: Chase"))}</button>
        <button type="button" class="gm-btn gm-primary" data-ph="shutter">📸 ${esc(t("Capture & Save Passport Stamp"))}</button>
        <button type="button" class="gm-btn" data-ph="album">🔖 ${esc(t("Passport Album"))}</button>
        <button type="button" class="gm-btn" data-ph="close">${esc(t("Close"))}</button>
      </div>`;
    S.el?.appendChild(bar);

    bar.querySelector('[data-ph="lens"]').addEventListener("input", (e) => setLensMm(+e.target.value));
    bar.querySelector('[data-ph="hour"]').addEventListener("input", (e) => setHour(+e.target.value));
    bar.querySelector('[data-ph="drone"]').addEventListener("click", () => {
      toggleDrone();
      S.canvas?.focus?.({ preventScroll: true });
    });
    bar.querySelector('[data-ph="drone-view"]').addEventListener("click", () => {
      setDroneView(droneView === "fpv" ? "chase" : "fpv");
      S.canvas?.focus?.({ preventScroll: true });
    });
    bar.querySelector('[data-ph="shutter"]').addEventListener("click", () => {
      capture();
      S.canvas?.focus?.({ preventScroll: true });
    });
    bar.querySelector('[data-ph="album"]').addEventListener("click", () => {
      toggle(false);
      openPhotoAlbumDialog(S, { storage });
    });
    bar.querySelector('[data-ph="close"]').addEventListener("click", () => toggle(false));
    syncDroneUi();
    return bar;
  }

  function setDroneView(view) {
    droneView = view === "fpv" ? "fpv" : "chase";
    if (droneMesh?.object) {
      droneMesh.object.visible = droneActive && droneView !== "fpv";
    }
    syncDroneUi();
    if (droneActive) {
      S?.kick?.();
      S?.render?.();
    }
    return droneView;
  }

  function toggleDrone(on = !droneActive) {
    if (!S?.world) return false;
    const next = !!on;
    if (next === droneActive) return droneActive;
    ensureBar();
    if (next) {
      if (!active) toggle(true);
      const cam = S.world.camera;
      savedCam = {
        yaw: S.yaw ?? 0,
        pitch: S.pitch ?? 0.18,
        dist: S.dist ?? 5,
        fp: !!S.fp,
        camD: S.camD,
        pos: cam?.position?.toArray ? cam.position.toArray() : null,
        quat: cam?.quaternion?.toArray ? cam.quaternion.toArray() : null,
      };
      S.pitch = Math.max(-1.1, Math.min(1.45, S.pitch ?? 0.18));
      if (S.vel) { S.vel[0] = 0; S.vel[1] = 0; }
      const ax = S.px || 0;
      const ay = S.py || 0;
      const groundAt = (x, y, fallback = 0) => {
        const g = S.world.ground?.(x, y);
        const wl = S.world.water?.(x, y);
        return Math.max(Number.isFinite(g) ? g : fallback, Number.isFinite(wl) ? wl : -Infinity);
      };
      const anchorZ = groundAt(ax, ay, 0);
      const startZ = anchorZ + (S.feetZ || 0) + 2.2;
      droneState = createDroneState({
        anchorX: ax,
        anchorY: ay,
        anchorZ,
        startZ,
        yaw: S.yaw ?? 0,
        pitch: S.pitch,
        maxRadius: DRONE_MAX_RADIUS,
        minAlt: DRONE_MIN_ALT,
        maxAlt: DRONE_MAX_ALT,
      });
      droneState.step(0, {}, {
        ground: (x, y) => groundAt(x, y, anchorZ),
        top: (x, y, r) => S.world.block?.top?.(x, y, r) ?? 0,
      });
      if (S.world.scene?.add) {
        droneMesh = createDroneMesh(DRONE_THREE);
        droneMesh.update(0, droneState);
        droneMesh.object.visible = droneView !== "fpv";
        S.world.scene.add(droneMesh.object);
      }
      droneActive = true;
      lastStatTxt = "";
      syncDroneUi();
      S.kick?.();
      S.canvas?.focus?.({ preventScroll: true });
    } else {
      droneActive = false;
      S.keys?.delete?.("du");
      S.keys?.delete?.("dd");
      droneMesh?.dispose?.();
      droneMesh = null;
      droneState = null;
      if (savedCam) {
        S.yaw = savedCam.yaw;
        S.pitch = savedCam.pitch;
        S.dist = savedCam.dist;
        S.fp = savedCam.fp;
        S.camD = savedCam.camD;
        S.camT = null;
        S.camArm = undefined;
        S.camF = undefined;
        const cam = S.world.camera;
        if (savedCam.pos && cam?.position?.fromArray) cam.position.fromArray(savedCam.pos);
        if (savedCam.quat && cam?.quaternion?.fromArray) cam.quaternion.fromArray(savedCam.quat);
        cam?.updateMatrixWorld?.();
        savedCam = null;
      }
      const px = S.px || 0, py = S.py || 0;
      const pg = S.world.ground?.(px, py) ?? 0;
      const hs = S.C?.half_m ?? Infinity;
      if (Math.abs(px) < hs && Math.abs(py) < hs) S.world.view?.(px, py, pg);
      else S.world.follow?.(px, py, pg);
      lastStatTxt = "";
      syncDroneUi();
      S.render?.();
      S.canvas?.focus?.({ preventScroll: true });
    }
    return droneActive;
  }

  function stepDrone(dt, input = {}, env = {}) {
    if (!droneActive || !droneState) return null;
    const st = droneState.step(dt, input, env);
    if (droneMesh) {
      droneMesh.update(dt, st);
      droneMesh.object.visible = droneView !== "fpv";
    }
    syncDroneUi();
    return st;
  }

  function setLensMm(mm) {
    curMm = Math.max(MIN_MM, Math.min(MAX_MM, Math.round(Number(mm) || DEFAULT_MM)));
    const fov = mmToFov(curMm);
    if (active && S) {
      S.fov = fov;
      if (S.world?.camera) {
        S.world.camera.fov = fov;
        S.world.camera.updateProjectionMatrix?.();
      }
      S.render?.();
    }
    if (bar) {
      const inp = bar.querySelector('[data-ph="lens"]');
      const lbl = bar.querySelector('[data-ph-val="lens"]');
      if (inp) inp.value = String(curMm);
      if (lbl) lbl.textContent = `${curMm}mm`;
    }
    return fov;
  }

  function setHour(h) {
    curHour = Math.max(0, Math.min(23.75, Number(h) || 0));
    if (active && S?.setHour) {
      S.setHour(curHour);
    }
    if (bar) {
      const inp = bar.querySelector('[data-ph="hour"]');
      const lbl = bar.querySelector('[data-ph-val="hour"]');
      if (inp) inp.value = String(curHour);
      if (lbl) lbl.textContent = fmtHour(curHour);
    }
    return curHour;
  }

  function toggle(on = !active) {
    if (!S?.world) return false;
    const next = !!on;
    if (next === active) return active;
    if (!next && droneActive) toggleDrone(false);
    active = next;
    ensureBar();
    if (active) {
      savedFov = S.fov ?? 55;
      savedHour = S.fixedHour?.() ?? null;
      curMm = fovToMm(savedFov);
      curHour = savedHour ?? vnHour(clockNow());
      S.el?.classList?.add("gm-photomode");
      if (bar) bar.hidden = false;
      setLensMm(curMm);
      setHour(curHour);
      S.kick?.();
    } else {
      if (bar) bar.hidden = true;
      S.el?.classList?.remove("gm-photomode");
      if (savedFov != null) {
        S.fov = savedFov;
        if (S.world?.camera) {
          S.world.camera.fov = savedFov;
          S.world.camera.updateProjectionMatrix?.();
        }
      }
      if (S.setHour) S.setHour(savedHour);
      S.render?.();
      S.canvas?.focus?.({ preventScroll: true });
    }
    return active;
  }

  function capture() {
    if (!S?.world || !S.canvas) return null;
    if (droneActive && droneMesh?.object && droneView === "fpv") {
      droneMesh.object.visible = false;
    }
    S.render?.();
    const dataUrl = captureCanvasFrame(S.canvas);
    if (droneActive && droneMesh?.object) {
      droneMesh.object.visible = droneView !== "fpv";
    }
    if (!dataUrl) {
      S.toast?.(t("Could not capture photo."));
      return null;
    }
    const res = recordLandmarkCapture({
      storage,
      gs: S.gs,
      cityId: S.cityId || "",
      cityName: (S.away && S.provinceName?.(S.province)) || S.cityName?.() || "",
      C: S.C,
      world: S.world,
      px: S.px || 0,
      py: S.py || 0,
      droneX: droneActive ? droneState?.x : null,
      droneY: droneActive ? droneState?.y : null,
      fov: S.fov ?? mmToFov(curMm),
      hour: curHour,
      dataUrl,
      weather: S.clock?.weather,
    });
    if (!res.ok) {
      S.toast?.(t("Could not capture photo."));
      return null;
    }
    if (res.isNewStamp) {
      S.toast?.(t("Landmark stamp saved: {name} (+{bonus})", { name: res.landmark.name, bonus: formatVnd(res.bonusVnd) }));
    } else if (res.landmark) {
      S.toast?.(t("Saved photo at {name}!", { name: res.landmark.name }));
    } else {
      S.toast?.(t("Saved photo to Passport Album!"));
    }
    return res;
  }

  return {
    toggle,
    open: () => toggle(true),
    close: () => toggle(false),
    isActive: () => active,
    isDroneActive: () => droneActive,
    toggleDrone,
    stepDrone,
    getDroneState: () => droneState,
    getDroneView: () => droneView,
    setDroneView,
    setLensMm,
    setHour,
    capture,
    openAlbum: () => openPhotoAlbumDialog(S, { storage }),
    dispose() {
      if (droneActive) toggleDrone(false);
      if (active) toggle(false);
      bar?.remove();
      bar = null;
    },
  };
}

export const CSS = `
.gm.gm-photomode :is(.gm-top, .gm-hud, .gm-chatbtn, .gm-prompt, .gm-note, .gm-jobpill, .gm-drivehud, .gm-set) { display: none !important; }
.gm-photobar { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 8; width: min(640px, calc(100% - 24px)); padding: 12px 16px; border-radius: 16px; background: var(--glass, rgba(8,12,22,.62)); border: 1px solid var(--glass-line, rgba(246,238,242,.22)); color: var(--hud-ink, #f6eef2); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); display: flex; flex-direction: column; gap: 10px; }
.gm-photobar[hidden], .gm-photobar [hidden] { display: none; }
.gm-phctrl { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.gm-phctrl label { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.gm-phctrl input[type=range] { flex: 1; accent-color: #ecd08e; }
.gm-phctrl b { min-width: 44px; text-align: right; font-variant-numeric: tabular-nums; }
.gm-phdrone { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; padding: 6px 10px; border-radius: 10px; background: rgba(255,255,255,.06); border: 1px solid rgba(246,238,242,.12); font-size: 12px; }
.gm-phstat { font-variant-numeric: tabular-nums; font-weight: 600; color: #ecd08e; }
.gm-phhint { opacity: .78; font-size: 11px; }
.gm-phacts { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
.gm-photobar [data-ph="drone"][aria-pressed="true"] { background: #22543d; border-color: #7dff9a; color: #f6eef2; }
.gm-phtags { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 10px; }
.gm-phtag { padding: 3px 8px; border-radius: 999px; background: rgba(236,208,142,.14); border: 1px solid rgba(236,208,142,.35); font-size: 12px; }
.gm-phgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; max-height: 52vh; overflow: auto; margin: 8px 0; }
.gm-phcard { margin: 0; border: 1px solid rgba(255,255,255,.15); border-radius: 8px; overflow: hidden; background: rgba(0,0,0,.25); }
.gm-phcard img { width: 100%; height: 100px; object-fit: cover; display: block; }
.gm-phcard figcaption { padding: 5px 7px; font-size: 11px; display: flex; flex-direction: column; gap: 2px; }
.gm-phcard figcaption small { opacity: .72; }
`;
