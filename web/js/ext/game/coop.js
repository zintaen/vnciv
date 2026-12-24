// Multiplayer co-op client manager (M4-Net):
// 1. Pillion visual attachment on driver's vehicle `seat2` (motorbike/xích lô/car/boat) with `pillion`/`passenger`/`sit` pose.
// 2. Short 3–5 checkpoint races around nearby landmarks with 3D checkpoint rings, split tracking, and winner announcements.
// 3. 8-emote wheel / `.gm-dialog` selector ("g" keybind) + group-photo `snap` pose, flash, and toast.
import {
  CylinderGeometry, DoubleSide, Euler, Group, Mesh, MeshBasicMaterial, Quaternion, RingGeometry, Vector3,
} from "../../vendor/three/three.module.js";
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { mount, dismount, hasClip } from "./chars.js";
import * as net from "./net.js";

export const N_EMOTES = 8;
export const RACE_ASK_MS = 20e3;
export const RACE_CP_RADIUS = 6.5;
export const SNAP_M = 30;
export const SNAP_COOLDOWN_MS = 1500;

export const EMOTES = [
  { id: 0, key: "wave", label: () => t("Wave"), icon: "👋", durMs: 2200 },
  { id: 1, key: "clink", label: () => t("Clink glasses"), icon: "🍻", durMs: 2200 },
  { id: 2, key: "thumbs_up", label: () => t("Thumbs up"), icon: "👍", durMs: 2000 },
  { id: 3, key: "laugh", label: () => t("Laugh"), icon: "😄", durMs: 2200 },
  { id: 4, key: "bow", label: () => t("Bow"), icon: "🙇", durMs: 2000 },
  { id: 5, key: "sit_sip", label: () => t("Sip tea"), icon: "🍵", durMs: 2400 },
  { id: 6, key: "photo_pose", label: () => t("Group photo"), icon: "📸", durMs: 2600 },
  { id: 7, key: "celebrate", label: () => t("Celebrate"), icon: "🎉", durMs: 2400 },
];

/** Mirrors chars.json vehicle `anchors.seat2` and `seats.seat2` clip names. */
export const VEHICLE_SEAT2 = {
  scooter: { pos: [0, 0.779, -0.673], clip: "pillion" },
  underbone: { pos: [0, 0.779, -0.673], clip: "pillion" },
  xichlo: { pos: [0, 0.64, 0.48], clip: "passenger" },
  sedan: { pos: [-0.387, 0.58, 0.12], clip: "passenger" },
  suv: { pos: [-0.409, 0.72, 0.15], clip: "passenger" },
  ambulance: { pos: [-0.42, 0.84, 0.755], clip: "passenger" },
  xuong: { pos: [0, 0.32, 0.35], clip: "passenger" },
  boat_motor: { pos: [0, 0.37, 1.15], clip: "passenger" },
  bicycle: { pos: [0, 0.76, -0.58], clip: "sit" },
  bagac: { pos: [0, 0.76, -0.62], clip: "sit" },
  bus: { pos: [-0.70, 1.05, 3.60], clip: "passenger" },
};

/** Pure: compute world-space (x, y, z, yaw, clip) for a pillion/passenger at `seat2` on `driver` `{x, y, z, r}`. */
export function computeSeat2World(driver, vehKind = "scooter") {
  const entry = VEHICLE_SEAT2[vehKind] || VEHICLE_SEAT2.scooter;
  const [ax, ay, az] = entry.pos;
  const r = Number.isFinite(driver?.r) ? driver.r : 0;
  const c = Math.cos(r), s = Math.sin(r);
  return {
    x: (driver?.x || 0) - ax * c + az * s,
    y: (driver?.y || 0) + ax * s + az * c,
    z: (driver?.z || 0) + ay,
    yaw: r,
    clip: entry.clip,
    anchor: entry.pos,
  };
}

function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t0 = Math.imul(a ^ (a >>> 15), 1 | a);
    t0 = (t0 + Math.imul(t0 ^ (t0 >>> 7), 61 | t0)) ^ t0;
    return ((t0 ^ (t0 >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pure: encode a deterministic <= 32-char race ID matching /^[a-zA-Z0-9_-]{1,32}$/. */
export function makeRaceId(seed = 1, count = 4, ox = 0, oy = 0) {
  const c = Math.max(3, Math.min(5, Math.round(count || 4)));
  const s36 = (Math.abs(seed | 0) >>> 0).toString(36).slice(0, 6) || "1";
  const rx = Math.max(-16000, Math.min(16000, Math.round(ox || 0)));
  const ry = Math.max(-16000, Math.min(16000, Math.round(oy || 0)));
  return `r${s36}_${c}_${rx}_${ry}`.slice(0, 32);
}

/** Pure: decode a race ID made by makeRaceId (or fallback for arbitrary alphanumeric race IDs). */
export function parseRaceId(id) {
  const str = String(id || "");
  const m = str.match(/^r([0-9a-z]+)_(\d+)_(-?\d+)_(-?\d+)$/i);
  if (m) {
    return {
      seed: parseInt(m[1], 36) || 1,
      count: Math.max(3, Math.min(5, parseInt(m[2], 10) || 4)),
      ox: parseInt(m[3], 10),
      oy: parseInt(m[4], 10),
    };
  }
  return { seed: hashSeed(str) || 1, count: 4, ox: null, oy: null };
}

/** Pure: format elapsed milliseconds as `m:ss.d`. */
export function formatSplitMs(ms) {
  const safe = Math.max(0, Math.round(ms || 0));
  const tenths = Math.floor(safe / 100) % 10;
  const totalS = Math.floor(safe / 1000);
  const mins = Math.floor(totalS / 60);
  const secs = String(totalS % 60).padStart(2, "0");
  return `${mins}:${secs}.${tenths}`;
}

/**
 * Pure: generate a deterministic 3–5 checkpoint loop around nearby landmarks (falling back to open ring points).
 */
export function buildRaceRoute({ origin = { x: 0, y: 0 }, landmarks = [], halfM = 220, count = 4, seed = 1 } = {}) {
  const n = Math.max(3, Math.min(5, Math.round(count || 4)));
  const ox = Number.isFinite(origin?.x) ? origin.x : 0;
  const oy = Number.isFinite(origin?.y) ? origin.y : 0;
  const lim = Number.isFinite(halfM) && halfM > 30 ? halfM - 15 : Infinity;
  const rng = mulberry32(seed || 1);

  const cands = [];
  for (const lm of landmarks || []) {
    if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) continue;
    if (Math.abs(lm.x) > lim || Math.abs(lm.y) > lim) continue;
    const d = Math.hypot(lm.x - ox, lm.y - oy);
    if (d < 25 || d > 320) continue;
    const label = String(lm.name || lm.label || "").trim();
    cands.push({ x: Math.round(lm.x * 10) / 10, y: Math.round(lm.y * 10) / 10, label, d, jitter: rng() * 18 });
  }
  cands.sort((a, b) => (a.d + a.jitter) - (b.d + b.jitter));

  const picked = [];
  for (const c of cands) {
    if (picked.length >= n) break;
    if (picked.every((p) => Math.hypot(c.x - p.x, c.y - p.y) >= 35)) picked.push(c);
  }

  // Order picked checkpoints into a smooth angular sweep around origin
  picked.sort((a, b) => Math.atan2(a.y - oy, a.x - ox) - Math.atan2(b.y - oy, b.x - ox));

  const baseAng = rng() * Math.PI * 2;
  let guard = 0;
  while (picked.length < n && guard < n * 4) {
    const k = picked.length;
    const ang = baseAng + ((k + guard * 0.25) * Math.PI * 2) / n;
    const rad = 52 + ((Math.floor(rng() * 40)) % 38);
    let x = ox + Math.cos(ang) * rad;
    let y = oy + Math.sin(ang) * rad;
    if (Number.isFinite(lim)) {
      x = Math.max(-lim, Math.min(lim, x));
      y = Math.max(-lim, Math.min(lim, y));
    }
    x = Math.round(x * 10) / 10;
    y = Math.round(y * 10) / 10;
    if (picked.every((p) => Math.hypot(x - p.x, y - p.y) >= 24)) {
      picked.push({ x, y, label: "" });
    }
    guard++;
  }

  return picked.map((p, index) => ({
    index,
    x: p.x,
    y: p.y,
    label: p.label || t("Checkpoint {n}", { n: index + 1 }),
    radius: RACE_CP_RADIUS,
    isFinish: index === picked.length - 1,
  }));
}

/** Pure: create a mutable race progress state. */
export function createRaceState({ id, hostId, opponentId, opponentName = "", checkpoints = [], startAt = 0 }) {
  return {
    id,
    hostId,
    opponentId,
    opponentName,
    checkpoints,
    nextIdx: 0,
    startAt,
    splits: [],
    myFinishMs: null,
    peerNextIdx: 0,
    peerSplits: [],
    peerFinishMs: null,
    winner: null,
    finishedAt: null,
  };
}

/** Pure: advance local player progress through active race checkpoints. */
export function stepRaceProgress(race, pos, now) {
  if (!race || !race.checkpoints?.length || race.myFinishMs != null) {
    return { hit: false, cpIndex: -1, splitMs: 0, finished: false, winnerChanged: false, winner: race?.winner || null };
  }
  const cp = race.checkpoints[race.nextIdx];
  if (!cp) return { hit: false, cpIndex: -1, splitMs: 0, finished: false, winnerChanged: false, winner: race.winner };
  const dist = Math.hypot((pos?.x || 0) - cp.x, (pos?.y || 0) - cp.y);
  if (dist > (cp.radius || RACE_CP_RADIUS)) {
    return { hit: false, cpIndex: race.nextIdx, splitMs: 0, finished: false, winnerChanged: false, winner: race.winner };
  }
  const splitMs = Math.max(0, Math.round(now - race.startAt));
  const hitIndex = race.nextIdx;
  race.splits.push(splitMs);
  race.nextIdx += 1;
  const finished = race.nextIdx >= race.checkpoints.length;
  let winnerChanged = false;
  if (finished) {
    race.myFinishMs = splitMs;
    race.finishedAt = now;
    if (!race.winner) {
      race.winner = race.peerFinishMs != null && race.peerFinishMs < splitMs ? race.opponentId : "me";
      winnerChanged = true;
    }
  }
  return { hit: true, cpIndex: hitIndex, splitMs, finished, winnerChanged, winner: race.winner };
}

// --- Skeletal emote overlay ---------------------------------------------------------------------------------------
const _e = new Euler(0, 0, 0, "YXZ");
const _qt = new Quaternion();

function slerpYXZ(b, rx, ry, rz, w) {
  if (!b || w <= 1e-4) return;
  _qt.setFromEuler(_e.set(rx, ry, rz, "YXZ"));
  b.quaternion.slerp(_qt, Math.min(1, w));
}

function slerpMulYXZ(b, rx, ry, rz, w) {
  if (!b || w <= 1e-4) return;
  _qt.setFromEuler(_e.set(rx, ry, rz, "YXZ"));
  const tgt = b.quaternion.clone().multiply(_qt);
  b.quaternion.slerp(tgt, Math.min(1, w));
}

function keepUndo(char, obj, names) {
  if (!char) return;
  const undo = (char.undo ||= []);
  for (const n of names) {
    const b = obj.getObjectByName(n);
    if (!b) continue;
    if (!undo.some((row) => row[0] === b)) undo.push([b, b.quaternion.clone(), n === "hips" ? b.position.y : null]);
  }
}

/**
 * Apply an expressive procedural emote overlay onto a Character or Object3D (`undo`-safe when `char` is passed).
 */
export function applyEmotePose(charOrObj, emoteKey, elapsedS = 0, weight = 1) {
  const char = charOrObj?.object ? charOrObj : charOrObj?.userData?.char || null;
  const obj = char?.object || charOrObj;
  if (!obj?.getObjectByName) return false;
  const w = Math.max(0, Math.min(1, weight));
  if (w <= 1e-3) return false;

  const bones = ["hips", "spine", "head", "upperarm_L", "forearm_L", "upperarm_R", "forearm_R", "thigh_L", "shin_L", "thigh_R", "shin_R"];
  keepUndo(char, obj, bones);

  const b = (n) => obj.getObjectByName(n);
  const hips = b("hips"), spine = b("spine"), head = b("head");
  const uaL = b("upperarm_L"), faL = b("forearm_L"), uaR = b("upperarm_R"), faR = b("forearm_R");
  const thL = b("thigh_L"), shL = b("shin_L"), thR = b("thigh_R"), shR = b("shin_R");
  const t0 = Math.max(0, elapsedS);

  switch (emoteKey) {
    case "wave": {
      const wag = Math.sin(t0 * 10);
      slerpYXZ(uaR, -2.35, 0.12, -0.35 + wag * 0.22, w);
      slerpYXZ(faR, -0.45 + wag * 0.35, 0, 0, w);
      if (head) slerpMulYXZ(head, -0.06, 0.12, 0.08 * wag, w);
      break;
    }
    case "clink": {
      const clink = Math.max(0, Math.sin(t0 * 5.2));
      slerpMulYXZ(spine, 0.08 * clink, -0.1, 0, w);
      slerpYXZ(uaR, -1.05 - 0.35 * clink, -0.22, -0.18, w);
      slerpYXZ(faR, -1.25 + 0.32 * clink, 0, 0, w);
      slerpYXZ(uaL, -0.35, 0.1, 0.2, w * 0.7);
      slerpYXZ(faL, -0.9, 0, 0, w * 0.7);
      break;
    }
    case "thumbs_up": {
      slerpYXZ(uaR, -1.02, 0.14, -0.26, w);
      slerpYXZ(faR, -1.18, 0, 0, w);
      if (head) slerpMulYXZ(head, 0.06 * Math.sin(t0 * 4), 0, 0, w);
      break;
    }
    case "laugh": {
      const bob = Math.sin(t0 * 14);
      slerpMulYXZ(spine, -0.14 + 0.07 * bob, 0, 0, w);
      if (head) slerpMulYXZ(head, -0.22 + 0.06 * bob, 0, 0, w);
      slerpYXZ(uaL, -0.48, 0.14, 0.24, w * 0.85);
      slerpYXZ(faL, -1.42 + 0.15 * bob, 0, 0, w * 0.85);
      slerpYXZ(uaR, -0.48, -0.14, -0.24, w * 0.85);
      slerpYXZ(faR, -1.42 - 0.15 * bob, 0, 0, w * 0.85);
      break;
    }
    case "bow": {
      const env = Math.sin(Math.min(1, t0 / 1.8) * Math.PI);
      slerpMulYXZ(spine, 0.46 * env, 0, 0, w);
      if (head) slerpMulYXZ(head, 0.22 * env, 0, 0, w);
      slerpYXZ(uaL, -0.52, 0.22, 0.16, w * env);
      slerpYXZ(faL, -1.25, 0, 0, w * env);
      slerpYXZ(uaR, -0.52, -0.22, -0.16, w * env);
      slerpYXZ(faR, -1.25, 0, 0, w * env);
      break;
    }
    case "sit_sip": {
      const sip = 0.5 - 0.5 * Math.cos(t0 * 3.2);
      if (hips) hips.position.y -= 0.18 * w;
      slerpMulYXZ(spine, 0.14, 0, 0, w);
      slerpYXZ(thL, -0.78, 0, 0.08, w * 0.85);
      slerpYXZ(shL, 1.02, 0, 0, w * 0.85);
      slerpYXZ(thR, -0.78, 0, -0.08, w * 0.85);
      slerpYXZ(shR, 1.02, 0, 0, w * 0.85);
      slerpYXZ(uaR, -0.88 - 0.22 * sip, -0.18, -0.16, w);
      slerpYXZ(faR, -1.55 - 0.35 * sip, 0, 0, w);
      break;
    }
    case "photo_pose": {
      slerpMulYXZ(spine, -0.05, -0.08, 0.05, w);
      if (head) slerpMulYXZ(head, 0.04, 0.12, -0.1, w);
      slerpYXZ(uaR, -2.05, 0.12, -0.48, w);
      slerpYXZ(faR, -0.68, 0, 0, w);
      slerpYXZ(uaL, -0.35, 0.08, 0.42, w);
      slerpYXZ(faL, -1.22, 0, 0, w);
      break;
    }
    case "celebrate": {
      const jump = Math.abs(Math.sin(t0 * 7));
      if (hips) hips.position.y += 0.08 * jump * w;
      slerpYXZ(uaL, -2.55, 0.1, 0.45, w);
      slerpYXZ(faL, -0.35 + 0.25 * Math.sin(t0 * 10), 0, 0, w);
      slerpYXZ(uaR, -2.55, -0.1, -0.45, w);
      slerpYXZ(faR, -0.35 - 0.25 * Math.sin(t0 * 10), 0, 0, w);
      break;
    }
    default:
      return false;
  }
  obj.updateMatrixWorld?.(true);
  return true;
}

// --- 3D Checkpoint Ring Visuals ------------------------------------------------------------------------------------
function createRaceMarkers(scene, checkpoints, surfaceFn) {
  const root = new Group();
  root.name = "coop_race_markers";
  const ringGeo = new RingGeometry(2.6, 3.4, 32);
  ringGeo.rotateX(-Math.PI / 2);
  const beamGeo = new CylinderGeometry(2.7, 2.7, 5.5, 24, 1, true);

  const activeMat = new MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.82, side: DoubleSide, depthWrite: false });
  const finishMat = new MeshBasicMaterial({ color: 0x4de8a8, transparent: true, opacity: 0.85, side: DoubleSide, depthWrite: false });
  const nextMat = new MeshBasicMaterial({ color: 0x8cc8ff, transparent: true, opacity: 0.34, side: DoubleSide, depthWrite: false });
  const beamMat = new MeshBasicMaterial({ color: 0xffd54f, transparent: true, opacity: 0.16, side: DoubleSide, depthWrite: false });

  const items = checkpoints.map((cp) => {
    const g = new Group();
    const gy = surfaceFn ? surfaceFn(cp.x, cp.y) : 0;
    g.position.set(cp.x, gy + 0.08, -cp.y);
    const ring = new Mesh(ringGeo, cp.isFinish ? finishMat : activeMat);
    const beam = new Mesh(beamGeo, beamMat);
    beam.position.y = 2.75;
    g.add(ring, beam);
    g.visible = false;
    root.add(g);
    return { g, ring, beam, isFinish: cp.isFinish };
  });

  scene.add(root);

  return {
    update(nextIdx, elapsedS) {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const isCurrent = i === nextIdx;
        const isPreview = i === nextIdx + 1;
        it.g.visible = isCurrent || isPreview;
        if (!it.g.visible) continue;
        if (isCurrent) {
          it.ring.material = it.isFinish ? finishMat : activeMat;
          it.beam.visible = true;
          const pulse = 1 + 0.08 * Math.sin(elapsedS * 5);
          it.ring.scale.setScalar(pulse);
        } else {
          it.ring.material = nextMat;
          it.beam.visible = false;
          it.ring.scale.setScalar(0.72);
        }
      }
    },
    dispose() {
      root.removeFromParent();
      ringGeo.dispose();
      beamGeo.dispose();
      activeMat.dispose();
      finishMat.dispose();
      nextMat.dispose();
      beamMat.dispose();
    },
  };
}

// --- Runtime Co-op Controller -------------------------------------------------------------------------------------
export function createCoopManager(S) {
  let activeEmote = null; // { idx, key, startedAt, until }
  let pendingInvite = null; // { from, name, id, count, timer }
  let activeRace = null;
  let markers = null;
  let lastSnapAt = -Infinity;
  let flashEl = null;

  const raceBox = (cls, html) => {
    if (!S?.el) return null;
    let el = S.el.querySelector(`.${cls}`);
    if (!el) {
      el = document.createElement("div");
      el.className = cls;
      el.setAttribute("role", "status");
      el.style.cssText = "position:absolute;left:50%;top:max(64px, calc(var(--gm-top, 60px) + 4px));transform:translateX(-50%);z-index:5;padding:8px 12px;border-radius:10px;background:var(--glass,rgba(8,12,22,.62));border:1px solid var(--glass-line,rgba(246,238,242,.22));color:var(--hud-ink,#f6eef2);backdrop-filter:blur(16px);font-size:13px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:calc(100% - 16px)";
      S.el.appendChild(el);
    }
    el.innerHTML = html;
    el.hidden = !html;
    return el;
  };

  const triggerFlash = () => {
    if (!S?.el || typeof document === "undefined") return;
    if (!flashEl) {
      flashEl = document.createElement("div");
      flashEl.className = "gm-flash";
      flashEl.setAttribute("aria-hidden", "true");
      flashEl.style.cssText = "position:absolute;inset:0;z-index:20;pointer-events:none;background:#fff;opacity:0;transition:opacity 0.28s ease-out;";
      S.el.appendChild(flashEl);
    }
    flashEl.style.transition = "none";
    flashEl.style.opacity = "0.78";
    requestAnimationFrame(() => {
      if (!flashEl) return;
      flashEl.style.transition = "opacity 0.32s ease-out";
      flashEl.style.opacity = "0";
    });
  };

  const landmarksOf = () => {
    const out = [];
    for (const src of [S?.C?.landmarks, S?.C?.lmRows, S?.world?.items]) {
      for (const it of src || []) {
        if (it && Number.isFinite(it.x) && Number.isFinite(it.y)) out.push(it);
      }
    }
    return out;
  };

  const nearbyPeers = (maxM = 400) => {
    const out = [];
    for (const p of S?.peers?.values?.() || []) {
      const d = Math.hypot((p.x || 0) - (S.px || 0), (p.y || 0) - (S.py || 0));
      if (d <= maxM) out.push({ p, d });
    }
    out.sort((a, b) => a.d - b.d);
    return out.map((x) => x.p);
  };

  const clearMarkers = () => {
    markers?.dispose();
    markers = null;
  };

  const clearRaceHud = () => {
    raceBox("gm-racehud", "");
  };

  const endRace = (msg = null) => {
    clearMarkers();
    clearRaceHud();
    if (activeRace && msg) S.toast?.(msg);
    activeRace = null;
  };

  const updateRaceHud = (now) => {
    if (!activeRace) return clearRaceHud();
    const total = activeRace.checkpoints.length;
    const shownIdx = Math.min(total, activeRace.nextIdx + 1);
    const cp = activeRace.checkpoints[activeRace.nextIdx];
    const elapsed = formatSplitMs((activeRace.myFinishMs != null ? activeRace.myFinishMs : now - activeRace.startAt));
    const cpTitle = cp ? (cp.isFinish ? t("Finish") : cp.label) : t("Finish");
    const box = raceBox("gm-racehud", `🏁 <span>${esc(t("Checkpoint {n}/{total}", { n: shownIdx, total }))}</span> · <b>${esc(cpTitle)}</b> · <span>${esc(elapsed)}</span> <button type="button" class="gm-btn" data-coop-quit="1">${esc(t("Quit race"))}</button>`);
    if (box) {
      box.onclick = (e) => {
        if (e.target.closest("[data-coop-quit]")) quitRace();
      };
    }
  };

  const startRaceSession = ({ id, hostId, opponentId, opponentName, checkpoints, startAt }) => {
    endRace();
    activeRace = createRaceState({ id, hostId, opponentId, opponentName, checkpoints, startAt });
    if (S?.world?.scene) {
      markers = createRaceMarkers(S.world.scene, checkpoints, (x, y) => S.world.surface?.(x, y) ?? 0);
      markers.update(0, 0);
    }
    updateRaceHud(startAt);
    S.kick?.();
  };

  // --- Pillion attachment ---
  function detachPillion(peerId) {
    const p = S?.peers?.get?.(peerId);
    if (!p) return false;
    const g = p.g;
    p.ridingTo = null;
    p.rideSeat = null;
    if (g) {
      g.userData.seated = false;
      g.userData.coopMountedTo = null;
      const ch = g.userData.char;
      if (ch && S?.world?.scene && g.parent !== S.world.scene) {
        try {
          dismount(ch, S.world.scene);
        } catch {
          S.world.scene.attach(g);
        }
      } else if (S?.world?.scene && g.parent && g.parent !== S.world.scene) {
        S.world.scene.attach(g);
        g.rotation.set(0, Math.PI - (p.r || 0), 0);
      }
      if (ch && !ch.name) ch.play?.("idle", 0);
    }
    return true;
  }

  function attachPillion(peerId, driverId, seat = 1) {
    const p = S?.peers?.get?.(peerId);
    if (!p) return false;
    p.ridingTo = driverId;
    p.rideSeat = seat;
    if (!p.g) return true;

    const g = p.g;
    if (S.myId && driverId === S.myId) {
      const v = S.live?.car?.v;
      if (!v) return false;
      const ch = g.userData?.char;
      if (v.seats?.seat2 && ch) {
        if (g.parent !== v.seats.seat2) mount(ch, v, "seat2");
        g.position.set(0, 0, 0);
        g.quaternion.identity();
      } else if (v.seats?.seat2) {
        if (g.parent !== v.seats.seat2) v.seats.seat2.add(g);
        g.position.set(0, 0, 0);
        g.quaternion.identity();
      } else {
        if (g.parent !== v.object) v.object.add(g);
        g.position.set(0, 0.76, -0.58);
        g.quaternion.identity();
        if (ch && hasClip("sit")) ch.play("sit", 0.2);
      }
      g.userData.seated = true;
      g.userData.coopMountedTo = v;
      return true;
    }

    const drv = S?.peers?.get?.(driverId);
    if (!drv) return false;
    if (S?.world?.scene && g.parent !== S.world.scene) S.world.scene.attach(g);
    const pg = S?.world?.surface?.(drv.cx ?? drv.x ?? 0, drv.cy ?? drv.y ?? 0) ?? 0;
    const s2 = computeSeat2World({ x: drv.cx ?? drv.x ?? 0, y: drv.cy ?? drv.y ?? 0, z: pg, r: drv.r || 0 }, drv.veh || "scooter");
    g.position.set(s2.x, s2.z, -s2.y);
    g.rotation.set(0, Math.PI - s2.yaw, 0);
    g.userData.seated = true;
    g.userData.coopMountedTo = drv.id;
    const ch = g.userData?.char;
    if (ch) {
      const clip = hasClip(s2.clip) ? s2.clip : hasClip("sit") ? "sit" : hasClip("ride") ? "ride" : null;
      if (clip && ch.name !== clip) ch.play(clip, 0.2);
    }
    return true;
  }

  function syncPillions(dt) {
    if (!S?.peers) return;
    const tmpPos = new Vector3();
    for (const p of S.peers.values()) {
      if (!p.ridingTo) continue;
      if (S.myId && p.ridingTo === S.myId) {
        if (!S.live?.car?.v) {
          detachPillion(p.id);
          continue;
        }
        attachPillion(p.id, S.myId, p.rideSeat || 1);
        if (p.g) {
          p.g.userData?.char?.update?.(dt);
          if (p.lab && p.g.getWorldPosition) {
            p.g.getWorldPosition(tmpPos);
            p.lab.position.set(tmpPos.x, tmpPos.y + (p.g.userData.top ?? 1.55) + 0.2, tmpPos.z);
          }
          p.g.visible = !S.hidePeers;
          if (p.lab) p.lab.visible = !S.hidePeers;
        }
      } else {
        const drv = S.peers.get(p.ridingTo);
        if (!drv) {
          detachPillion(p.id);
          continue;
        }
        attachPillion(p.id, p.ridingTo, p.rideSeat || 1);
        if (p.g && p.lab) {
          p.g.userData?.char?.update?.(dt);
          p.lab.position.set(p.g.position.x, p.g.position.y + (p.g.userData.top ?? 1.55) + 0.2, p.g.position.z);
        }
      }
    }
  }

  // --- Emotes & Group Photo ---
  function playEmote(idx, { broadcast = true } = {}) {
    const e = EMOTES[idx | 0];
    if (!e) return false;
    const now = Date.now();
    activeEmote = { idx: e.id, key: e.key, startedAt: now, until: now + e.durMs };
    if (broadcast && S?.room) S.room.send(net.sendEmote(e.id));
    S?.kick?.();
    return true;
  }

  function triggerSnap() {
    const now = Date.now();
    if (now - lastSnapAt < SNAP_COOLDOWN_MS) {
      S?.toast?.(t("Wait a moment before taking another photo."));
      return false;
    }
    lastSnapAt = now;
    playEmote(6, { broadcast: true });
    const sx = (S?.px || 0) + (S?.cellOff?.[0] || 0);
    const sy = (S?.py || 0) + (S?.cellOff?.[1] || 0);
    S?.room?.send?.(net.sendSnap(sx, sy));
    triggerFlash();
    S?.sound?.cue?.("camera");
    S?.toast?.(t("Group photo snapped!"));
    return true;
  }

  function inviteRace(peerId, count = 4) {
    if (!S?.room || S.netState !== "on") {
      S?.toast?.(t("Connect online to race or snap with friends."));
      return false;
    }
    const p = S.peers?.get?.(peerId);
    if (!p) return false;
    const ox = S.px || 0, oy = S.py || 0;
    const raceId = makeRaceId(Date.now(), count, ox, oy);
    S.room.send(net.sendRace("ask", { to: peerId, id: raceId, n: Math.max(3, Math.min(5, count | 0)) }));
    S.toast?.(t("You challenged {name} to a checkpoint race.", { name: p.name }));
    return true;
  }

  function answerRace(yes) {
    const q = pendingInvite;
    if (!q) return false;
    pendingInvite = null;
    clearTimeout(q.timer);
    raceBox("gm-raceask", "");
    if (!yes) {
      S?.room?.send?.(net.sendRace("no", { to: q.from, id: q.id }));
      return true;
    }
    const parsed = parseRaceId(q.id);
    const ox = parsed.ox != null ? parsed.ox : (S?.px || 0);
    const oy = parsed.oy != null ? parsed.oy : (S?.py || 0);
    const cps = buildRaceRoute({
      origin: { x: ox, y: oy },
      landmarks: landmarksOf(),
      halfM: S?.C?.half_m,
      count: q.count || parsed.count,
      seed: parsed.seed,
    });
    S?.room?.send?.(net.sendRace("yes", { to: q.from, id: q.id, n: cps.length }));
    startRaceSession({
      id: q.id,
      hostId: q.from,
      opponentId: q.from,
      opponentName: q.name,
      checkpoints: cps,
      startAt: Date.now(),
    });
    return true;
  }

  function quitRace() {
    if (!activeRace) return false;
    S?.room?.send?.(net.sendRace("quit", { to: activeRace.opponentId, id: activeRace.id }));
    endRace(t("You left the checkpoint race."));
    return true;
  }

  function openDialog() {
    if (!S?.dialog) return false;
    const peers = S.netState === "on" ? nearbyPeers(400) : [];
    const emoteBtns = EMOTES.map((e) => (
      `<button type="button" class="gm-btn" data-coop-emote="${e.id}"><span>${e.icon}</span> ${esc(e.label())}</button>`
    )).join("");
    let raceHtml = "";
    if (activeRace) {
      raceHtml = `<p class="gm-muted">${esc(t("Checkpoint {n}/{total}", { n: Math.min(activeRace.checkpoints.length, activeRace.nextIdx + 1), total: activeRace.checkpoints.length }))}</p>
        <div class="gm-row"><button type="button" class="gm-btn gm-warn" data-coop-quit="1">${esc(t("Quit race"))}</button></div>`;
    } else if (S.netState !== "on" || !S.room) {
      raceHtml = `<p class="gm-muted">${esc(t("Connect online to race or snap with friends."))}</p>`;
    } else if (!peers.length) {
      raceHtml = `<p class="gm-muted">${esc(t("No online players nearby."))}</p>`;
    } else {
      raceHtml = peers.slice(0, 6).map((p) => (
        `<div class="gm-krow"><span>${esc(p.name)}</span><button type="button" class="gm-btn" data-coop-race="${esc(p.id)}">${esc(t("Challenge to race"))}</button></div>`
      )).join("");
    }
    const d = S.dialog(`<h2>${esc(t("Co-op & Emotes"))}</h2>
      <h4>${esc(t("Quick emotes"))}</h4>
      <div class="gm-row" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px">${emoteBtns}</div>
      <div class="gm-row" style="margin-top:10px">
        <button type="button" class="gm-btn gm-primary" data-coop-snap="1">📸 ${esc(t("Take group photo"))}</button>
      </div>
      <h4 style="margin-top:12px">${esc(t("Checkpoint race"))}</h4>
      ${raceHtml}
      <div class="gm-row" style="margin-top:12px"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
    d.querySelectorAll("[data-coop-emote]").forEach((btn) => {
      btn.addEventListener("click", () => {
        playEmote(+btn.dataset.coopEmote, { broadcast: true });
        S.closeDialog?.();
      });
    });
    d.querySelector("[data-coop-snap]")?.addEventListener("click", () => {
      S.closeDialog?.();
      triggerSnap();
    });
    d.querySelectorAll("[data-coop-race]").forEach((btn) => {
      btn.addEventListener("click", () => {
        inviteRace(btn.dataset.coopRace, 4);
        S.closeDialog?.();
      });
    });
    d.querySelector("[data-coop-quit]")?.addEventListener("click", () => {
      quitRace();
      S.closeDialog?.();
    });
    return true;
  }

  // --- Incoming Network Packet Handlers ---
  function onRide(m) {
    if (!m) return;
    if (m.a === "join" && m.id && m.to) {
      if (m.id !== S?.myId) attachPillion(m.id, m.to, m.seat || 1);
    } else if (m.a === "leave" && m.id) {
      if (m.id !== S?.myId) detachPillion(m.id);
    }
  }

  function onEmote(m) {
    if (!m || m.id === S?.myId) return;
    const e = EMOTES[m.e | 0];
    const p = S?.peers?.get?.(m.id);
    if (!e || !p) return;
    const now = Date.now();
    p.emote = { idx: e.id, key: e.key, startedAt: now, until: now + e.durMs };
    S?.kick?.();
  }

  function onSnap(m) {
    if (!m || m.id === S?.myId) return;
    const now = Date.now();
    const x = Number.isFinite(m.x) ? m.x - (S?.cellOff?.[0] || 0) : S?.px || 0;
    const y = Number.isFinite(m.y) ? m.y - (S?.cellOff?.[1] || 0) : S?.py || 0;
    const myDist = Math.hypot((S?.px || 0) - x, (S?.py || 0) - y);
    if (myDist <= SNAP_M + 2) {
      playEmote(6, { broadcast: false });
      triggerFlash();
      S?.sound?.cue?.("camera");
      S?.toast?.(t("{name} took a group photo!", { name: m.name || "" }));
    }
    for (const p of S?.peers?.values?.() || []) {
      if (Math.hypot((p.cx ?? p.x ?? 0) - x, (p.cy ?? p.y ?? 0) - y) <= SNAP_M + 2) {
        p.emote = { idx: 6, key: "photo_pose", startedAt: now, until: now + EMOTES[6].durMs };
      }
    }
    S?.kick?.();
  }

  function onRace(m) {
    if (!m || m.from === S?.myId) return;
    const now = Date.now();
    if (m.a === "ask") {
      if (pendingInvite || activeRace) {
        S?.room?.send?.(net.sendRace("no", { to: m.from, id: m.id }));
        return;
      }
      const parsed = parseRaceId(m.id);
      const count = m.n ? Math.max(3, Math.min(5, m.n)) : parsed.count;
      pendingInvite = {
        from: m.from,
        name: m.name || m.from,
        id: m.id || makeRaceId(now, count, S?.px || 0, S?.py || 0),
        count,
        timer: setTimeout(() => answerRace(false), RACE_ASK_MS),
      };
      const el = raceBox("gm-raceask", `🏁 ${esc(t("{name} challenges you to a checkpoint race ({n} checkpoints).", { name: pendingInvite.name, n: count }))}
        <button type="button" class="gm-btn gm-primary" data-race="yes">${esc(t("Play (Y)"))}</button>
        <button type="button" class="gm-btn" data-race="no">${esc(t("No thanks (N)"))}</button>`);
      if (el) el.onclick = (e) => { const b = e.target.closest("[data-race]"); if (b) answerRace(b.dataset.race === "yes"); };
      S?.kick?.();
    } else if (m.a === "no") {
      S?.toast?.(t("{name} declined.", { name: m.name || m.from }));
    } else if (m.a === "yes") {
      const parsed = parseRaceId(m.id);
      const ox = parsed.ox != null ? parsed.ox : (S?.px || 0);
      const oy = parsed.oy != null ? parsed.oy : (S?.py || 0);
      const cps = buildRaceRoute({
        origin: { x: ox, y: oy },
        landmarks: landmarksOf(),
        halfM: S?.C?.half_m,
        count: m.n ? Math.max(3, Math.min(5, m.n)) : parsed.count,
        seed: parsed.seed,
      });
      startRaceSession({
        id: m.id,
        hostId: S?.myId,
        opponentId: m.from,
        opponentName: m.name || m.from,
        checkpoints: cps,
        startAt: now,
      });
    } else if (m.a === "cp" && activeRace && (!m.id || m.id === activeRace.id)) {
      const peerIdx = Math.max(activeRace.peerNextIdx, m.n | 0);
      activeRace.peerNextIdx = peerIdx;
      if (Number.isFinite(m.ms)) activeRace.peerSplits.push(m.ms);
      if (peerIdx >= activeRace.checkpoints.length && activeRace.peerFinishMs == null) {
        activeRace.peerFinishMs = Number.isFinite(m.ms) ? m.ms : Math.round(now - activeRace.startAt);
        if (!activeRace.winner) {
          activeRace.winner = m.from;
          S?.toast?.(t("{name} won the race in {time}!", { name: activeRace.opponentName || m.name || m.from, time: formatSplitMs(activeRace.peerFinishMs) }));
        }
        if (activeRace.myFinishMs != null) endRace();
      }
    } else if (m.a === "quit" && activeRace && (!m.id || m.id === activeRace.id)) {
      endRace(t("{name} left the race.", { name: activeRace.opponentName || m.name || m.from }));
    }
  }

  function onPeerDrop(peerId) {
    detachPillion(peerId);
    for (const p of S?.peers?.values?.() || []) {
      if (p.ridingTo === peerId) detachPillion(p.id);
    }
    if (activeRace && activeRace.opponentId === peerId) {
      endRace(t("{name} left the race.", { name: activeRace.opponentName || peerId }));
    }
    if (pendingInvite && pendingInvite.from === peerId) {
      clearTimeout(pendingInvite.timer);
      pendingInvite = null;
      raceBox("gm-raceask", "");
    }
  }

  function onKey(k) {
    if (pendingInvite && (k === "y" || k === "n")) {
      return answerRace(k === "y");
    }
    return undefined;
  }

  function frame(dt) {
    const now = Date.now();
    syncPillions(dt);

    // Local player emote overlay
    if (activeEmote) {
      if (now >= activeEmote.until) {
        activeEmote = null;
      } else if (S?.me && !S.live?.car) {
        applyEmotePose(S.me, activeEmote.key, (now - activeEmote.startedAt) / 1000, 1);
      }
    }

    // Remote peers' emote overlays (use ch.layer so mode.js's subsequent c.update(dt) preserves pose through render,
    // and also apply immediately so direct coop.frame() callers/tests observe the posed bones)
    for (const p of S?.peers?.values?.() || []) {
      const ch = p.g?.userData?.char;
      if (!p.emote) {
        if (ch && ch._coopLayer && ch.layer === ch._coopLayer) {
          ch.layer = null;
          delete ch._coopLayer;
        }
        continue;
      }
      if (now >= p.emote.until) {
        p.emote = null;
        if (ch && ch._coopLayer && ch.layer === ch._coopLayer) {
          ch.layer = null;
          delete ch._coopLayer;
        }
      } else if (p.g) {
        if (ch && (!ch.layer || ch.layer === ch._coopLayer)) {
          ch._coopLayer = (c) => {
            if (p.emote && Date.now() < p.emote.until) {
              applyEmotePose(c, p.emote.key, (Date.now() - p.emote.startedAt) / 1000, 1);
            }
          };
          ch.layer = ch._coopLayer;
        }
        applyEmotePose(p.g, p.emote.key, (now - p.emote.startedAt) / 1000, 1);
      }
    }

    // Active checkpoint race
    if (activeRace) {
      const res = stepRaceProgress(activeRace, { x: S?.px || 0, y: S?.py || 0 }, now);
      if (res.hit) {
        S?.sound?.cue?.("bell");
        S?.room?.send?.(net.sendRace("cp", { to: activeRace.opponentId, id: activeRace.id, n: activeRace.nextIdx, ms: res.splitMs }));
        if (res.finished) {
          if (res.winner === "me") {
            S?.toast?.(t("You won the checkpoint race in {time}!", { time: formatSplitMs(res.splitMs) }));
          } else {
            S?.toast?.(t("Checkpoint race finished in {time}.", { time: formatSplitMs(res.splitMs) }));
          }
          if (activeRace.peerFinishMs != null) {
            endRace();
            return;
          }
        }
      }
      if (activeRace) {
        markers?.update(activeRace.nextIdx, (now - activeRace.startAt) / 1000);
        updateRaceHud(now);
        if (activeRace.finishedAt && now - activeRace.finishedAt > 5000) endRace();
      }
    }
  }

  function dispose() {
    if (pendingInvite) {
      clearTimeout(pendingInvite.timer);
      pendingInvite = null;
    }
    raceBox("gm-raceask", "");
    endRace();
    activeEmote = null;
    flashEl?.remove();
    flashEl = null;
    for (const p of S?.peers?.values?.() || []) {
      if (p.ridingTo) detachPillion(p.id);
      p.emote = null;
      const ch = p.g?.userData?.char;
      if (ch && ch._coopLayer && ch.layer === ch._coopLayer) {
        ch.layer = null;
        delete ch._coopLayer;
      }
    }
  }

  function getState() {
    const attachedPillions = [];
    for (const p of S?.peers?.values?.() || []) {
      if (p.ridingTo) attachedPillions.push({ id: p.id, to: p.ridingTo, seat: p.rideSeat || 1 });
    }
    return {
      activeEmote,
      pendingInvite: pendingInvite ? { from: pendingInvite.from, id: pendingInvite.id, count: pendingInvite.count } : null,
      activeRace,
      attachedPillions,
    };
  }

  return {
    openDialog,
    playEmote,
    triggerSnap,
    inviteRace,
    answerRace,
    quitRace,
    attachPillion,
    detachPillion,
    onRide,
    onEmote,
    onSnap,
    onRace,
    onPeerDrop,
    onKey,
    frame,
    dispose,
    getState,
  };
}
