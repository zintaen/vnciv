// Vietnamese street mini-jobs (Xe ôm công nghệ, Giao đồ ăn, Đạp Xích lô du lịch).
// Pure state machine + dispatcher `.gm-dialog` & transient `.gm-jobpill` UI (hidden when idle).
import { t } from "../../i18n.js";
import { esc, int } from "../../format.js";
import { rngStr } from "../../core/util.js";
import { earnVnd, formatVnd } from "./economy.js";
export { formatVnd };

export const JOB_KINDS = Object.freeze(["xe_om", "food_delivery", "xichlo_tour"]);
export const DROPOFF_RADIUS_M = 4.5;
export const WAYPOINT_RADIUS_M = 6.0;
export const HARD_BRAKE_DECEL = 6.5;
export const BRAKE_PENALTY_COOLDOWN_MS = 1200;

export const TWO_WHEELERS = new Set(["scooter", "underbone"]);
export const isTwoWheeler = (kind) => TWO_WHEELERS.has(kind);

const PASSENGERS = [
  { char: "office_f", paints: ["#d9667a", "#2f3a4f"], hat: "hat_helmet" },
  { char: "student_aodai", paints: ["#f5f0e6", "#f5f0e6"], hat: "hat_nonla" },
  { char: "office", paints: ["#2e86c1", "#24242a"], hat: "hat_helmet" },
  { char: "woman", paints: ["#e6b422", "#2f3a4f"], hat: "hat_nonla" },
  { char: "man", paints: ["#1e8449", "#2f3a4f"], hat: "hat_cap" },
];

const FOOD_ITEMS = [
  { key: "Hot Beef Phở", base: 36000 },
  { key: "Broken Rice (Cơm tấm)", base: 34000 },
  { key: "Boba Milk Tea", base: 30000 },
];

const FALLBACK_TOUR_LABELS = {
  hn: ["Hồ Gươm", "Phố cổ Hà Nội", "Chợ Đồng Xuân", "Nhà hát Lớn"],
  hcm: ["Chợ Bến Thành", "Phố đi bộ Nguyễn Huệ", "Nhà thờ Đức Bà", "Bến Bạch Đằng"],
  hue: ["Bờ sông Hương", "Cầu Trường Tiền", "Chợ Đông Ba", "Kinh thành Huế"],
};

function roadPoints(C) {
  const pts = [];
  for (const r of C?.roads || []) {
    if (r[0] > 4) continue;
    for (let i = 1; i + 1 < r.length; i += 2) pts.push({ x: r[i], y: r[i + 1] });
  }
  return pts;
}

/** Pick nearest road vertex to `(x, y)` within scene bounds. */
export function pickNearestRoadPoint(C, x = 0, y = 0, minD = 0, maxD = 260) {
  const pts = roadPoints(C);
  let best = null, bd = Infinity;
  for (const p of pts) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d >= minD && d <= maxD && d < bd) { bd = d; best = p; }
  }
  if (best) return best;
  const q = atRoad(C, x, y); // (no road point near: the nearest road, however far)
  return q.x !== x || q.y !== y ? q : { x: x + Math.max(8, minD), y };
}

/** The spot on the nearest road to (x, y): a landmark's own point is inside its building or out in its lake, where no
 *  vehicle (nor a person) can come within the arrival radius. */
export function atRoad(C, x, y) {
  let best = null, bd = Infinity;
  for (const r of C?.roads || []) {
    if (r[0] > 4) continue;
    for (let i = 1; i + 3 < r.length; i += 2) {
      const ax = r[i], ay = r[i + 1], dx = r[i + 2] - ax, dy = r[i + 3] - ay;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + dx * u - x, ay + dy * u - y);
      if (d < bd) { bd = d; best = { x: ax + dx * u, y: ay + dy * u }; }
    }
  }
  return best || { x, y };
}

function sceneTargets(C, px = 0, py = 0) {
  const out = [];
  for (const it of C?.landmarks || C?.lmRows || []) {
    if (Number.isFinite(it?.x) && Number.isFinite(it?.y) && it.name) {
      out.push({ ...atRoad(C, it.x, it.y), label: String(it.name) });
    }
  }
  return out.sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py));
}

function pickDropoff(C, px, py, seed, minD = 55, maxD = 210) {
  const targets = sceneTargets(C, px, py);
  const inBand = targets.filter((p) => {
    const d = Math.hypot(p.x - px, p.y - py);
    return d >= minD && d <= maxD;
  });
  if (inBand.length) {
    const r = rngStr(seed);
    return inBand[Math.floor(r() * inBand.length)];
  }
  const r = rngStr(seed);
  const pts = roadPoints(C).filter((p) => {
    const d = Math.hypot(p.x - px, p.y - py);
    return d >= minD && d <= maxD;
  });
  if (pts.length) {
    const p = pts[Math.floor(r() * pts.length)];
    return { x: p.x, y: p.y, label: t("City Market") };
  }
  const ang = r() * Math.PI * 2;
  const dist = minD + r() * (maxD - minD) * 0.5;
  return { ...atRoad(C, px + Math.cos(ang) * dist, py + Math.sin(ang) * dist), label: t("City Market") };
}

/** Build a deterministic mini-job offer for `kind` around `(px, py)` in scene `C`. */
export function buildJobOffer(kind, { C = null, cityId = "hn", px = 0, py = 0, now = 0, seed = "" } = {}) {
  if (!JOB_KINDS.includes(kind)) throw new Error(`unknown job kind: ${kind}`);
  const sKey = seed || `${cityId}:${kind}:${Math.floor(now / 30000)}`;
  const r = rngStr(sKey);
  const pickupPt = pickNearestRoadPoint(C, px, py, 3, 90);

  if (kind === "xe_om") {
    const pickup = { x: pickupPt.x, y: pickupPt.y, label: t("Roadside Pickup") };
    const dropoff = pickDropoff(C, pickup.x, pickup.y, `${sKey}:drop`, 65, 220);
    const passenger = PASSENGERS[Math.floor(r() * PASSENGERS.length)];
    const dist = Math.hypot(dropoff.x - pickup.x, dropoff.y - pickup.y);
    const rewardVnd = Math.round((25000 + Math.min(20000, Math.round(dist * 95 / 1000) * 1000)) / 1000) * 1000;
    return {
      id: `job:${sKey}`,
      kind: "xe_om",
      titleKey: "Tech Xe Ôm Ride",
      startAt: now,
      deadlineMs: now + 150000,
      pickup,
      dropoff,
      wpIdx: 0,
      quality: 100,
      baseRewardVnd: Math.max(25000, Math.min(45000, rewardVnd)),
      rewardVnd: Math.max(25000, Math.min(45000, rewardVnd)),
      phase: "pickup",
      passenger,
      requireVehicle: ["scooter", "underbone"],
    };
  }

  if (kind === "food_delivery") {
    const food = FOOD_ITEMS[Math.floor(r() * FOOD_ITEMS.length)];
    const pickup = { x: pickupPt.x, y: pickupPt.y, label: t("Street Food Stall") };
    const dropoff = pickDropoff(C, pickup.x, pickup.y, `${sKey}:food`, 60, 190);
    const durationMs = (75 + Math.floor(r() * 36)) * 1000; // 75..110 s
    return {
      id: `job:${sKey}`,
      kind: "food_delivery",
      titleKey: "Express Food Delivery",
      itemKey: food.key,
      startAt: now,
      durationMs,
      deadlineMs: now + durationMs,
      pickup,
      dropoff,
      wpIdx: 0,
      quality: 100,
      baseRewardVnd: food.base,
      rewardVnd: food.base,
      phase: "pickup",
      requireVehicle: null,
    };
  }

  // xichlo_tour
  const names = FALLBACK_TOUR_LABELS[cityId] || FALLBACK_TOUR_LABELS.hn;
  const targets = sceneTargets(C, px, py).filter((p) => Math.hypot(p.x - px, p.y - py) <= 240);
  const waypoints = [];
  for (let i = 0; i < 3; i++) {
    if (targets[i]) {
      waypoints.push({ x: targets[i].x, y: targets[i].y, label: targets[i].label });
    } else {
      const a = (i * Math.PI * 2) / 3 + r() * 0.4;
      waypoints.push({
        ...atRoad(C, pickupPt.x + Math.cos(a) * (48 + i * 14), pickupPt.y + Math.sin(a) * (48 + i * 14)),
        label: names[i % names.length],
      });
    }
  }
  const pickup = { x: pickupPt.x, y: pickupPt.y, label: t("Cyclo Stand") };
  const dropoff = { ...pickup, label: t("Tour Return") };
  const passenger = PASSENGERS[Math.floor(r() * PASSENGERS.length)];
  const rewardVnd = 40000 + Math.floor(r() * 7) * 5000; // 40,000..70,000 VNĐ
  return {
    id: `job:${sKey}`,
    kind: "xichlo_tour",
    titleKey: "Sightseeing Cyclo Tour",
    startAt: now,
    deadlineMs: now + 240000,
    pickup,
    dropoff,
    waypoints,
    wpIdx: 0,
    quality: 100,
    baseRewardVnd: rewardVnd,
    rewardVnd,
    phase: "pickup",
    passenger: { ...passenger, hat: "hat_nonla" },
    requireVehicle: ["xichlo"],
    spawnVehicle: "xichlo",
  };
}

/** Final payout for `food_delivery` from base reward and delivery quality `0..100`. */
export function computeFoodPayout(baseRewardVnd, quality) {
  const q = Math.max(0, Math.min(100, Number(quality) || 0));
  return Math.round(baseRewardVnd * (0.4 + 0.6 * (q / 100)));
}

/** Check whether `vehKind` satisfies `job.requireVehicle`. */
export function vehicleAllowedForJob(job, vehKind) {
  if (!job?.requireVehicle?.length) return true;
  return !!vehKind && job.requireVehicle.includes(vehKind);
}

/** Current navigation target `{ x, y, label }` for an active job. */
export function currentJobTarget(job) {
  if (!job) return null;
  if (job.phase === "pickup") return job.pickup;
  if (job.phase === "active") {
    if (job.waypoints?.length && job.wpIdx < job.waypoints.length) return job.waypoints[job.wpIdx];
    return job.dropoff;
  }
  return null;
}

/** Create pure stateful mini-job manager (`createJobManager`). */
export function createJobManager({ gs = null, onEvent = null, onUiChange = null } = {}) {
  let job = null;
  let lastBrakePenaltyAt = -Infinity;

  const emit = (ev) => { onEvent?.(ev); return ev; };
  const notifyUi = () => { onUiChange?.(job); };

  function listOffers(ctx = {}, now = Date.now()) {
    return JOB_KINDS.map((kind) => buildJobOffer(kind, { ...ctx, now }));
  }

  function accept(offer, { px = 0, py = 0, vehKind = null, now = Date.now() } = {}) {
    if (!offer || !JOB_KINDS.includes(offer.kind)) return null;
    const durationMs = offer.durationMs || Math.max(60000, (offer.deadlineMs || now + 120000) - (offer.startAt || now));
    job = {
      ...offer,
      pickup: { ...offer.pickup },
      dropoff: { ...offer.dropoff },
      waypoints: offer.waypoints ? offer.waypoints.map((w) => ({ ...w })) : undefined,
      startAt: now,
      deadlineMs: now + durationMs,
      wpIdx: 0,
      quality: 100,
      phase: "pickup",
      passengerMounted: false,
    };
    lastBrakePenaltyAt = -Infinity;
    const distPickup = Math.hypot(job.pickup.x - px, job.pickup.y - py);
    if (distPickup <= DROPOFF_RADIUS_M && vehicleAllowedForJob(job, vehKind)) {
      job.phase = "active";
      if (job.passenger) {
        job.passengerMounted = true;
        emit({ type: "mount_passenger", job, passenger: job.passenger, seat: "seat2" });
      }
    }
    emit({ type: "job_started", job });
    notifyUi();
    return job;
  }

  function cancel(reason = "cancelled") {
    if (!job) return false;
    const prev = job;
    if (prev.passengerMounted) {
      prev.passengerMounted = false;
      emit({ type: "dismount_passenger", job: prev });
    }
    job = null;
    emit({ type: "job_cancelled", job: prev, reason });
    notifyUi();
    return true;
  }

  function completeJob(now) {
    if (!job) return [];
    const out = [];
    if (job.kind === "food_delivery") {
      job.rewardVnd = computeFoodPayout(job.baseRewardVnd, job.quality);
    }
    job.phase = "done";
    if (job.passengerMounted) {
      job.passengerMounted = false;
      out.push(emit({ type: "dismount_passenger", job }));
    }
    if (gs) {
      earnVnd(gs, job.rewardVnd, `job:${job.kind}`, now);
      gs.dispatch({ t: "questProgress", id: `job:${job.kind}`, delta: 1 }, now);
      gs.dispatch({ t: "questProgress", id: "jobs_done", delta: 1 }, now);
    }
    out.push(emit({ type: "job_done", job, rewardVnd: job.rewardVnd, quality: job.quality }));
    notifyUi();
    return out;
  }

  function failJob(reason, now) {
    if (!job) return [];
    const out = [];
    job.phase = "fail";
    job.failReason = reason;
    job.rewardVnd = 0;
    if (job.passengerMounted) {
      job.passengerMounted = false;
      out.push(emit({ type: "dismount_passenger", job }));
    }
    out.push(emit({ type: "job_fail", job, reason, at: now }));
    notifyUi();
    return out;
  }

  /** Step active job against player position, vehicle kind, deceleration, and drive bump events. */
  function step({ px = 0, py = 0, vehKind = null, decel = 0, events = [], now = Date.now() } = {}) {
    if (!job || job.phase === "done" || job.phase === "fail") return [];
    const out = [];

    if (job.kind === "food_delivery" && now >= job.deadlineMs) {
      return failJob("timeout", now);
    }

    // Food quality penalties on hard braking or bumps while actively carrying order
    if (job.kind === "food_delivery" && job.phase === "active") {
      let drop = 0;
      if (decel > HARD_BRAKE_DECEL && now - lastBrakePenaltyAt >= BRAKE_PENALTY_COOLDOWN_MS) {
        lastBrakePenaltyAt = now;
        drop += 8;
      }
      for (const ev of events || []) {
        if (ev?.type === "bump") {
          const pen = Math.min(18, Math.max(5, Math.round(5 + (ev.speed || 0) * 1.1)));
          drop += pen;
        }
      }
      if (drop > 0) {
        const prevQ = job.quality;
        job.quality = Math.max(0, job.quality - drop);
        job.rewardVnd = computeFoodPayout(job.baseRewardVnd, job.quality);
        if (job.quality !== prevQ) {
          out.push(emit({ type: "quality_drop", job, quality: job.quality, delta: job.quality - prevQ }));
        }
      }
    }

    const okVeh = vehicleAllowedForJob(job, vehKind);

    if (job.phase === "pickup") {
      const d = Math.hypot(job.pickup.x - px, job.pickup.y - py);
      if (d <= DROPOFF_RADIUS_M && okVeh) {
        job.phase = "active";
        if (job.passenger && !job.passengerMounted) {
          job.passengerMounted = true;
          out.push(emit({ type: "mount_passenger", job, passenger: job.passenger, seat: "seat2" }));
        }
        out.push(emit({ type: "pickup_complete", job }));
        notifyUi();
      }
      return out;
    }

    if (job.phase === "active") {
      if (!okVeh) return out;
      if (job.waypoints?.length && job.wpIdx < job.waypoints.length) {
        const wp = job.waypoints[job.wpIdx];
        const d = Math.hypot(wp.x - px, wp.y - py);
        if (d <= WAYPOINT_RADIUS_M) {
          job.wpIdx += 1;
          out.push(emit({ type: "waypoint", job, wpIdx: job.wpIdx, total: job.waypoints.length, waypoint: wp }));
          notifyUi();
        }
        return out;
      }

      const dDrop = Math.hypot(job.dropoff.x - px, job.dropoff.y - py);
      if (dDrop <= DROPOFF_RADIUS_M) {
        out.push(...completeJob(now));
      }
    }

    return out;
  }

  return {
    listOffers,
    accept,
    cancel,
    step,
    getState: () => job,
    clearFinished() {
      if (job && (job.phase === "done" || job.phase === "fail")) {
        job = null;
        notifyUi();
      }
    },
  };
}

/** Build formatted status snapshot for HUD pill / UI. */
export function formatJobStatus(job, px = 0, py = 0, now = Date.now()) {
  if (!job || job.phase === "done" || job.phase === "fail") return null;
  const target = currentJobTarget(job);
  const distM = target ? Math.round(Math.hypot(target.x - px, target.y - py)) : 0;
  const remainingS = Math.max(0, Math.ceil((job.deadlineMs - now) / 1000));
  return {
    kind: job.kind,
    titleKey: job.titleKey,
    phase: job.phase,
    targetLabel: target?.label || "",
    distM,
    remainingS,
    quality: job.quality,
    wpIdx: job.wpIdx,
    wpTotal: job.waypoints?.length || 0,
    rewardVnd: job.rewardVnd,
  };
}

/** Open the Mini-Job Dispatcher `.gm-dialog` modal (called via `"h"` keybind in M6). */
export function openJobDispatcher(S, manager, { onSpawnXichlo } = {}) {
  if (!S?.dialog || !manager) return;
  const cur = manager.getState();
  if (cur && (cur.phase === "pickup" || cur.phase === "active")) {
    const st = formatJobStatus(cur, S.px || 0, S.py || 0, Date.now());
    const d = S.dialog(`<h2>🛵 ${esc(t(cur.titleKey))}</h2>
      <p>${esc(t("Target"))}: <b>${esc(st.targetLabel)}</b> (${int(st.distM)} m)</p>
      ${cur.kind === "food_delivery" ? `<p>${esc(t("Order quality"))}: <b>${st.quality}%</b> · ${esc(t("Time left"))}: <b>${st.remainingS}s</b></p>` : ""}
      ${cur.waypoints?.length ? `<p>${esc(t("Tour stops"))}: <b>${cur.wpIdx} / ${cur.waypoints.length}</b></p>` : ""}
      <p class="gm-muted">${esc(t("Estimated reward"))}: <b>${esc(formatVnd(cur.rewardVnd))}</b></p>
      <div class="gm-row">
        <button type="button" class="gm-btn gm-warn" data-job-cancel="1">${esc(t("Cancel job"))}</button>
        <button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button>
      </div>`);
    d.querySelector("[data-job-cancel]")?.addEventListener("click", () => {
      manager.cancel("player_cancelled");
      S.toast?.(t("Mini-job cancelled."));
      S.closeDialog?.();
    });
    return;
  }

  const offers = manager.listOffers({ C: S.C, cityId: S.cityId || "hn", px: S.px || 0, py: S.py || 0 }, Date.now());
  const rows = offers.map((o) => {
    const note = o.kind === "xe_om"
      ? t("Requires scooter or underbone · {d}", { d: o.dropoff.label })
      : o.kind === "food_delivery"
        ? t("{item} · Timed {s}s", { item: t(o.itemKey), s: Math.round(o.durationMs / 1000) })
        : t("{n} sightseeing stops by cyclo", { n: o.waypoints?.length || 3 });
    return `<div class="gm-srow" style="align-items:flex-start;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.1)">
      <div>
        <div><b>${esc(t(o.titleKey))}</b> · <span class="gm-qpts">${esc(formatVnd(o.rewardVnd))}</span></div>
        <small class="gm-muted">${esc(note)}</small>
      </div>
      <button type="button" class="gm-btn gm-primary" data-accept-job="${esc(o.kind)}">${esc(t("Accept"))}</button>
    </div>`;
  }).join("");

  const d = S.dialog(`<h2>🛵 ${esc(t("Street Mini-Jobs"))}</h2>
    <p class="gm-muted">${esc(t("Earn VNĐ around the city. Your active route appears in a compact pill while working."))}</p>
    ${rows}
    <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);

  d.querySelectorAll("[data-accept-job]").forEach((b) => {
    b.addEventListener("click", () => {
      const offer = offers.find((x) => x.kind === b.dataset.acceptJob);
      if (!offer) return;
      if (offer.spawnVehicle === "xichlo" && S.live?.car?.st?.kind !== "xichlo") {
        onSpawnXichlo?.(offer);
      }
      const vehKind = S.live?.car?.st?.kind || null;
      manager.accept(offer, { px: S.px || 0, py: S.py || 0, vehKind, now: Date.now() });
      S.toast?.(t("Started: {job}", { job: t(offer.titleKey) }));
      S.closeDialog?.();
    });
  });
}

/** Attach transient `.gm-jobpill` overlay (stays `hidden` when idle so default HUD stays untouched). */
export function attachJobHud(S, manager) {
  const pill = document.createElement("div");
  pill.className = "gm-jobpill";
  pill.hidden = true;
  pill.setAttribute("aria-live", "polite");
  S.el?.appendChild(pill);

  function render(now = Date.now()) {
    const job = manager.getState();
    const st = formatJobStatus(job, S.px || 0, S.py || 0, now);
    if (!st) {
      pill.hidden = true;
      return;
    }
    pill.hidden = false;
    const phaseLabel = st.phase === "pickup" ? t("Pickup") : t("Dropoff");
    const extra = st.kind === "food_delivery"
      ? ` · ${st.remainingS}s · ${st.quality}%`
      : st.wpTotal > 0 && st.phase === "active"
        ? ` · ${Math.min(st.wpIdx + 1, st.wpTotal)}/${st.wpTotal}`
        : "";
    pill.innerHTML = `<b>${esc(t(st.titleKey))}</b><span>${esc(phaseLabel)}: ${esc(st.targetLabel)} · ${int(st.distM)} m${esc(extra)}</span>`;
  }

  return {
    el: pill,
    update: render,
    dispose() { pill.remove(); },
  };
}

export const CSS = `
.gm-jobpill { position: absolute; left: 50%; top: 58px; transform: translateX(-50%); z-index: 3; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 14px; border-radius: 999px; background: var(--glass, rgba(8,12,22,.42)); border: 1px solid var(--glass-line, rgba(246,238,242,.18)); color: var(--hud-ink, #f6eef2); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); font-size: 12px; pointer-events: none; }
.gm-jobpill[hidden] { display: none; }
.gm-jobpill b { font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: #ecd08e; }
`;
