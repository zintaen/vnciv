// Street mini-jobs (Xe ôm công nghệ, Giao đồ ăn, Xích lô du lịch): ../jobs.js, loaded lazily on open / H.
// Keybind "h" opens the Street Mini-Jobs dispatcher modal (.gm-dialog).
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey } from "../keys.js";
import { current } from "../mode.js";

function spawnXichloNear(S) {
  if (!S.world || !S.live?.parked) return;
  if (S.live.car) {
    const out = S.live.getOff(S.me);
    if (!out) return;
    S.px = out.x; S.py = out.y; S.ph = S.face = out.yaw;
  }
  const hit = S.world.block?.hit;
  const yaw = S.ph || 0;
  const rx = Math.cos(yaw), ry = -Math.sin(yaw), fx = Math.sin(yaw), fy = Math.cos(yaw);
  let bx = S.px + rx * 1.4, by = S.py + ry * 1.4;
  for (const [a, b] of [[1.4, 0], [-1.4, 0], [0, 2.2], [1.4, 1.8], [-1.4, 1.8]]) {
    const px = S.px + rx * a + fx * b, py = S.py + ry * a + fy * b;
    if (!hit || !hit(px, py, 0.9)) { bx = px; by = py; break; }
  }
  const item = {
    id: `xichlo_job_${Date.now()}`,
    kind: "xichlo",
    x: bx,
    y: by,
    h: Math.PI / 2 - yaw,
    paint: "#2e86c1",
    rideable: true,
  };
  S.live.parked.push(item);
  if (S.live.getOn(item, S.me, { living: true })) {
    S.px = S.live.car.st.x; S.py = S.live.car.st.y;
    S.ph = S.face = Math.PI / 2 - S.live.car.st.h;
    S.near = null;
    S.checkNear?.(0);
  }
}

function load(S) {
  return (S.jobsP ||= import("../jobs.js").then((m) => {
    if (!current(S)) return null;
    if (!S._jobsCss && S.el) {
      const st = document.createElement("style");
      st.textContent = m.CSS;
      S.el.appendChild(st);
      S._jobsCss = st;
    }
    const mgr = m.createJobManager({
      gs: S.gs,
      onEvent: (ev) => {
        if (ev.type === "pickup_complete") S.sound?.cue?.("bell");
        else if (ev.type === "waypoint") {
          S.sound?.cue?.("bell");
          S.toast?.(`${t("Tour stops")}: ${ev.wpIdx}/${ev.total}`);
        } else if (ev.type === "quality_drop") {
          S.toast?.(`${t("Order quality")}: ${ev.quality}%`);
        } else if (ev.type === "job_done") {
          S.sound?.cue?.("landmark");
          S.toast?.(`${t(ev.job.titleKey)}: +${m.formatVnd(ev.rewardVnd)}`);
        } else if (ev.type === "job_fail") {
          S.toast?.(t("Mini-job cancelled."));
        }
      },
      onUiChange: () => S.jobHud?.update(Date.now()),
    });
    S.jobs = mgr;
    S.jobHud = m.attachJobHud(S, mgr);
    S._jobMod = m;
    return mgr;
  }).catch((err) => { console.warn("game: jobs.js", err); S.jobsP = null; return null; }));
}

function openJobs(S) {
  if (!S.world) return;
  if (S.jobs && S._jobMod) {
    S._jobMod.openJobDispatcher(S, S.jobs, { onSpawnXichlo: () => spawnXichloNear(S) });
    return;
  }
  load(S).then((mgr) => {
    if (mgr && current(S) && S._jobMod) {
      S._jobMod.openJobDispatcher(S, mgr, { onSpawnXichlo: () => spawnXichloNear(S) });
    }
  });
}

const COLLISION_PENALTY_COOLDOWN_MS = 1200;

function onDrive(S, driveEv) {
  const st = S.jobs?.getState?.();
  if (!st || st.phase !== "active" || !Array.isArray(driveEv)) return;
  const now = Date.now();
  if (now - (S._jobPenaltyAt || 0) < COLLISION_PENALTY_COOLDOWN_MS) return;
  const list = (S._jobDriveEv ||= []);
  for (const ev of driveEv) {
    if (ev?.type === "bump" || (ev?.type === "impact" && (ev.vehDmg || 0) > 2)) {
      S._jobPenaltyAt = now;
      list.push({ type: "bump", speed: ev.speed || 4 });
      break;
    }
  }
}

function onFrame(S, dt) {
  const mgr = S.jobs;
  if (!mgr) return;
  const cur = mgr.getState();
  if (!cur || cur.phase === "done" || cur.phase === "fail") {
    S._jobPrevV = null;
    if (S._jobDriveEv) S._jobDriveEv.length = 0;
    return;
  }
  const now = Date.now();
  const car = S.live?.car;
  const v = car ? Math.abs(car.st?.v || 0) : 0;
  const prevV = S._jobPrevCar === car ? S._jobPrevV ?? v : v; // (getting on or off is no hard braking)
  S._jobPrevCar = car;
  let decel = dt > 0 ? Math.max(0, (prevV - v) / dt, car?.st?.decel || 0) : 0;
  S._jobPrevV = v;
  const events = S._jobDriveEv?.length ? S._jobDriveEv.splice(0) : [];
  if (events.length) {
    S._jobPenaltyAt = now;
    decel = 0;
  } else if (now - (S._jobPenaltyAt || 0) < COLLISION_PENALTY_COOLDOWN_MS) {
    decel = 0;
  } else if (decel > 6.5) {
    S._jobPenaltyAt = now;
  }
  mgr.step({
    px: S.px || 0,
    py: S.py || 0,
    vehKind: car?.st?.kind || null,
    decel,
    events,
    now,
  });
  S.jobHud?.update(now);
}

function onExit(S) {
  S.jobs?.cancel?.("exit");
  S.jobHud?.dispose?.();
  S.jobHud = null;
  S.jobs = null;
  S.jobsP = null;
  S._jobMod = null;
  S._jobPrevV = S._jobPrevCar = null;
  S._jobPenaltyAt = 0;
  S._jobDriveEv = null;
  S.openJobs = null;
  S._jobsCss?.remove();
  S._jobsCss = null;
}

addKey({ action: "minijob", default: "h", order: 65, group: () => t("World"), label: () => t("Street Mini-Jobs"), run: openJobs });

register("feature", {
  id: "jobs",
  order: 55,
  open: (S) => { S.openJobs = () => openJobs(S); },
  drive: onDrive,
  frame: onFrame,
  exit: onExit,
});
