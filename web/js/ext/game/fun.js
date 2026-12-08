// Fun mode (owner 2026-12-06): traversal toys under one master switch, off by default, each toy on under it (owner 2026-12-08) with its own switch and a
// rebindable key. step() is pure physics over the world's queries (node-tested in fun.test.mjs); features/fun.js feeds it
// the keys and the walk, and owns the settings. Heights z are metres above the ground under the player; a roof
// (world.js block.top) is a floor, a wall above the feet is solid (world.js solidAt): never through a solid.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { CylinderGeometry, Mesh, MeshBasicMaterial, Vector3 } from "../../vendor/three/three.module.js";

export const G = 22.2; // m/s²: a 1.0 m apex after 0.3 s, 0.6 s in the air
export const V_JUMP = Math.sqrt(2 * G * 1.0);
// The toys' numbers are the reference's (owner 2026-12-08: measured on its own player state, frame by frame):
export const V_DOUBLE = 8; // m/s, pressed in the air: +1.44 m (at the first jump's apex: 2.44 m)
export const CHARGE_S = 1.1, V_CHARGE = [8.6, 27.7]; // held this long to full; the launch from a tap to full (1.7 m to 17.3 m)
export const V_GLIDE = 12, SINK = 2.2, GLIDE_TAU = 0.8, GLIDE_TAU_Z = 1 / 3; // m/s ahead and down, eased to with these time constants (s): the reference's, measured
// (acceptance 2026-12-08): opened while rising, its climb dies in ~0.5 s (ours took 1.2 s and rose 1.8 m more)
export const CHARGE_PACE = [1.4, 2.1], V_CHARGE_FWD = [7.4, 9.1]; // m/s: the walk / run while the charge is held (a crouched creep), and a full charge's launch speed along the walk (the reference's; a part charge: that part of the way from the creep)
export const AIR_DRAG = 0.83; // s: in the air with no walk input the speed across the ground eases to 0 with this time constant (the reference's, after a glider stowed)
export const CARRY_HOLD = 4.1; // s: a landing faster than the walk keeps that speed this long while the walk is held (the reference's, after a charge or a glide), then eases to the walk:
/** The speed carried c = {v, t} s after a landing, against the walk's speed sp: v for CARRY_HOLD s, then down to sp over
 *  0.9 s + 0.1 s per m/s above it (smoothstep; ponytail: fitted to the reference's two measured cases, 7.4 → 4.8 in ~1.1 s
 *  and 11.7 → 4.8 in ~1.6 s). → ≤ sp once spent. */
export const carried = (c, sp) => {
  const x = (c.t - CARRY_HOLD) / (0.9 + 0.1 * Math.max(0, c.v - sp));
  return x <= 0 ? c.v : x >= 1 ? sp : sp + (c.v - sp) * (1 - x * x * (3 - 2 * x));
};
export const V_WALL = 9, WALL_S = 1, WALL_UP = 3.5, WALL_G = [1.7, 9.7], WALL_TIRE = 0.75; // m/s along a wall for at most 1 s a flight; up at first, then a light pull (m/s²) that turns full after 0.75 s
export const WEB_M = 60, V_ZIP = 40, ZIP_S = 0.17, WEB_S = 1, AIM_DOWN = 0.03, AIM_ZONE = 0.3; // the web's reach (m); the launch across the ground (m/s); the line's flight (s); from a shot to the next (s: the reference's cooldown, from the shot); the aim under the view's rest, and how far under it a hook is sought (rad)
const HANDS = 1.9, REACH = 0.6, CLIMB_S = 0.55; // m: a hanging body's feet under the edge, and how far its hands find one; the pull up (s)
const R = 0.4, SUB = 0.25; // the body's radius; the longest move between two collision tests (m)
export const ROLL_S = 0.6, V_ROLL = 3; // a web flight's landing: a forward roll this long (s), from this speed (m/s) to 0 (~0.9 m on)

// --- settings: this browser's switches (localStorage); the keys are keys.js bindings (features/fun.js addKey; the wall
// run holds the mode's run key, the ledge has none) -----------------------------------------------------------------------
const KEY = "vnciv-game-fun";
/** The toys in the panel's order: id, its default key (null: none of its own), label, hint. */
export const TOYS = [
  { id: "swing", key: "r", label: "Web swing", hint: "Hold to shoot a web where you aim and zip there" },
  { id: "wallrun", key: null, chip: "L Shift", label: "Wall run", hint: "Hold the run key beside a wall in the air; jump to kick off" },
  { id: "double", key: null, label: "Double jump", hint: "Jump again in the air" },
  { id: "glider", key: "x", label: "Glider", hint: "Press in the air to open or stow it" },
  { id: "ledge", key: null, label: "Ledge grab", hint: "Catch edges on your own; jump climbs up, the charge key lets go" },
  { id: "charge", key: "c", label: "Charge jump", hint: "Hold on the ground, release to launch (up to 17 m)" },
];
export const JUMP_KEY = " ";
// (owner 2026-12-08, as the reference: the master switch is off by default and every toy under it on. Settings saved before
// v 2 had each toy off by default: none on there is that old default, not a choice, and reads as all on.)
export function load(st = globalThis.localStorage) {
  let o = null;
  try { o = JSON.parse(st?.getItem(KEY) || "null"); } catch { /* private mode: defaults */ }
  const all = !o || o.v !== 2 && !TOYS.some((x) => o.toys?.[x.id]);
  return { v: 2, on: !!o?.on, toys: Object.fromEntries(TOYS.map((x) => [x.id, all || !!o.toys?.[x.id]])) };
}
export function save(s, st = globalThis.localStorage) { try { st?.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: this session only */ } }

/** The "Chế độ vui" tab: the master switch, each toy's switch and key (click, then press a key). onChange(s) after every
 *  change. K: the key bindings (features/fun.js: keys.js keyOf / rebind / keyName, and the mode's capture of the next key). */
export function panel(el, s, onChange, K) {
  const row = (id, label, hint, on, key, chip) => `<div class="gm-fun-row" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><label class="gm-check" style="flex:1"><input type="checkbox" data-fun="${id}"${on ? " checked" : ""} style="padding:0"> <span>${esc(t(label))}<br><small class="gm-muted">${esc(t(hint))}</small></span></label>${key ? `<button type="button" class="gm-btn gm-fun-key" style="min-width:64px" data-key="${id}" aria-label="${esc(t("Key for {what}", { what: t(label) }))}">${esc(K.name(key))}</button>` : chip ? `<span class="gm-btn gm-fun-key" style="min-width:64px;text-align:center;cursor:default">${esc(t(chip))}</span>` : ""}</div>`;
  const draw = () => {
    el.innerHTML = `<fieldset class="gm-fs gm-fun" style="border:0;margin:0;padding:0;display:grid;grid-template-columns:1fr;gap:6px">
      <div class="gm-fun-master">${row("on", "Fun mode", "Traversal toys, each with its own switch", s.on, null)}</div>
      <div class="gm-fun-toys${s.on ? "" : " gm-off"}" style="display:grid;gap:6px">${TOYS.map((x) => row(x.id, x.label, x.hint, s.toys[x.id], x.key && K.get(x.id), x.chip)).join("")}</div></fieldset>`;
    // (owner 2026-12-08, the reference's tab: the master switch in its own framed card, the toys always listed under it,
    // dimmed while it is off, still switchable)
  };
  draw();
  el.onchange = (e) => { // (properties, not listeners: the tab body is shared, mode/settings.js renderTab clears them)
    const id = e.target.dataset?.fun;
    if (!id) return;
    if (id === "on") s.on = e.target.checked; else s.toys[id] = e.target.checked;
    save(s); draw(); onChange(s);
  };
  el.onclick = (e) => {
    const b = e.target.closest?.("[data-key]");
    if (!b) return;
    b.textContent = t("Press a key…");
    K.grab((k) => { if (k.key !== "Escape") K.set(b.dataset.key === "on" ? "jump" : b.dataset.key, k.key.toLowerCase()); draw(); });
  };
}

/** The figure's clip for a body's state (tools/blender/chars.py's fun clips, people-fun), or null for the walk's gait:
 *  the pull up, the hang, the glider (arms up on its bar: the clip shows the glider prop), then rising or falling. A
 *  wall run keeps the gait (its legs run along the wall; live.js rolls the body to it). prev: the last frame's clip, a
 *  hysteresis: falling (or off the glider) it rises again only on a real launch (vz > V_RISE: a double jump, the web),
 *  so a vz near the threshold (the glider's sink, a web shot's small pull) never flips fall → jump → fall. A web flight's
 *  landing roll (b.roll, s left) plays chars.py's tucked "roll" clip. */
export const V_RISE = 4;
export const poseOf = (b, prev = null) => (b.roll > 0 ? "roll" : b.climb ? "climb" : b.hang ? "hang" : b.glide ? "glide" : b.wall || !(b.air || b.zip) ? null
  : b.vz > (prev === "fall" || prev === "glide" ? V_RISE : -2) ? "jump" : "fall");

/** The web's line, clearly seen (the reference's is a ribbon, not a hairline): a white cord WEB_R m thick from the hand
 *  (or the head) toward the hook, shooting out over the zip (ZIP_S), hidden otherwise. set(b, ground, hand): follow the
 *  body; hand a Vector3 in the world (the figure's right hand) or null. */
export const WEB_R = 0.05;
export function line() {
  const g = new CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0); // (a unit cord along +y, scaled to the segment)
  const l = new Mesh(g, new MeshBasicMaterial({ color: 0xf6f3ea }));
  const a = new Vector3(), d = new Vector3(), Y = new Vector3(0, 1, 0);
  l.frustumCulled = false; l.visible = false;
  l.set = (b, ground, hand = null) => {
    l.visible = !!b.rope;
    if (!b.rope) return;
    const k = Math.min(1, b.rope.t / ZIP_S + 0.15);
    if (hand) a.copy(hand); else a.set(b.x, ground + b.z + 1.7, -b.y);
    d.set(b.rope.x, ground + b.rope.z, -b.rope.y).sub(a).multiplyScalar(k);
    const n = d.length();
    l.position.copy(a); l.scale.set(WEB_R, Math.max(n, 1e-3), WEB_R);
    l.quaternion.setFromUnitVectors(Y, n > 1e-6 ? d.divideScalar(n) : Y);
  };
  return l;
}
/** Where the web hooks: the first building (env.ray: the share of the segment before it enters one) or the ground along a
 *  line from the head, along yaw at elevation e (rad, up +), within WEB_M; nothing there (high up, the ground out of
 *  reach, or the ground there is open water: env.water), the same lower down the aim frame (AIM_ZONE: the reference's
 *  brackets); else null. */
export function target(b, env, yaw, e) {
  const h = b.z + 1.7;
  for (let a = e; a >= e - AIM_ZONE; a -= 0.05) {
    const c = Math.cos(a) * WEB_M, dx = Math.sin(yaw) * c, dy = Math.cos(yaw) * c, dz = Math.sin(a) * WEB_M;
    const fb = env.ray(b.x, b.y, h, b.x + dx, b.y + dy, h + dz), fg = dz < 0 ? h / -dz : 1, f = Math.min(fb, fg);
    if (f < 1 && !(fg < fb && env.water?.(b.x + dx * f, b.y + dy * f))) return { x: b.x + dx * f, y: b.y + dy * f, z: h + dz * f }; // (no hook on open water: lower in the frame, else none)
  }
  return null;
}

// --- physics ---------------------------------------------------------------------------------------------------------------
/** A body's fun state at (x, y) on the ground. */
export const body = (x, y) => ({ x, y, z: 0, vz: 0, vx: 0, vy: 0, h: 0, gs: 0, air: false, jumps: 0, glide: false, hang: null, grabT: 0, wallT: 0, wall: null, rope: null, zip: null, webT: 0, launch: false, climb: null, fly: false, web: false, roll: 0 });
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Move (x, y) by (dx, dy) at height z in steps of ≤ SUB m, sliding along what is solid there; → whether it was stopped. */
function moveXY(b, dx, dy, solidAt) {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / SUB));
  let stopped = false;
  for (let i = 0; i < n; i++) {
    const x1 = b.x + dx / n, y1 = b.y + dy / n;
    if (!solidAt(x1, y1, R, b.z)) { b.x = x1; b.y = y1; continue; }
    stopped = true;
    if (!solidAt(x1, b.y, R, b.z)) { b.x = x1; b.vy = 0; } else if (!solidAt(b.x, y1, R, b.z)) { b.y = y1; b.vx = 0; } else { b.vx = b.vy = 0; break; }
  }
  return stopped;
}

/**
 * One frame. b: body(); env: {top(x, y, r), wall(x, y, r), ray(ax, ay, az, bx, by, bz), solidAt(x, y, r, z)}; inp: {want: [vx, vy] (the walk's
 * velocity, m/s), go (whether a walk key or the stick is held; default true), heading, aim and look (the web's yaw, and its elevation in rad: up +), held,
 * pressed, released (Sets of actions: "jump", "charge", …), toys: {double, charge, …}, chargeS (s the charge key was held,
 * on its release: wall time, as slow frames are capped)}. Mutates b; → true when the body is
 * fun's to move (in the air, on a roof, or launching), false when the walk on the ground is the mode's own.
 */
export function step(b, env, inp, dt) {
  const { want = [0, 0], held, pressed, released, toys, chargeS = 0, heading = 0, aim = heading, look = 0 } = inp;
  b.webT -= dt;
  if (b.climb) { // pulling up over a roof's edge (CLIMB_S): up first, then in over it
    const c = b.climb, k = Math.min(1, (c.t += dt) / CLIMB_S), fwd = Math.max(0, 2 * k - 1);
    b.z = c.z0 + (c.z1 - c.z0) * Math.min(1, 2 * k); b.x = c.x0 + (c.x1 - c.x0) * fwd; b.y = c.y0 + (c.y1 - c.y0) * fwd;
    if (k >= 1) Object.assign(b, { climb: null, air: false, jumps: 0, vz: 0 });
    return true;
  }
  if (b.roll > 0) { // a web flight's landing roll (the reference's): on along the landing's heading, slowing to a stop; no input meanwhile
    const v = V_ROLL * b.roll / ROLL_S;
    b.roll = Math.max(0, b.roll - dt);
    moveXY(b, Math.sin(b.h) * v * dt, Math.cos(b.h) * v * dt, env.solidAt);
    b.z = Math.max(b.z, env.top(b.x, b.y, R));
    return true;
  }
  // a jump while the web's line is still flying calls the shot off (the reference): an ordinary jump instead of the launch
  if (b.zip && pressed.has("jump")) b.zip = b.rope = null;
  // the web (held): a shot where the view aims (target), then another each WEB_S while held
  if (toys.swing && held.has("swing") && !b.hang && !b.zip && b.webT <= 0) {
    const p = target(b, env, aim, look);
    if (p) { b.zip = b.rope = { ...p, t: 0 }; b.webT = WEB_S; Object.assign(b, { glide: false, wall: null }); }
  }
  if (b.zip) { // the line flies out (ZIP_S): the body slows and hangs; then a launch on the arc that lands on the hook at V_ZIP across the ground
    const z = b.zip, k = Math.exp(-6 * dt);
    z.t += dt; b.vx *= k; b.vy *= k; b.vz *= k;
    if (b.air) { moveXY(b, b.vx * dt, b.vy * dt, env.solidAt); b.z = Math.max(env.top(b.x, b.y, R), b.z + b.vz * dt); }
    if (z.t < ZIP_S) return true;
    const dx = z.x - b.x, dy = z.y - b.y, T = Math.max(0.15, Math.hypot(dx, dy) / V_ZIP);
    Object.assign(b, { vx: dx / T, vy: dy / T, vz: (z.z - b.z + 0.5 * G * T * T) / T, air: true, jumps: 1, launch: true, fly: true, web: true, zip: null, rope: null });
    return true;
  }
  if (!b.air) {
    let v0 = 0;
    if (pressed.has("jump")) v0 = V_JUMP;
    else if (toys.charge && released.has("charge")) v0 = V_CHARGE[0] + (V_CHARGE[1] - V_CHARGE[0]) * Math.min(1, chargeS / CHARGE_S);
    if (v0) {
      b.air = true; b.vz = v0; b.jumps = 1; [b.vx, b.vy] = want;
      const m = Math.hypot(want[0], want[1]); // (a charge launch carries on along the walk at the reference's speed; the air steer takes it on toward the run's)
      if (v0 !== V_JUMP && m > 0.1) { const v = V_CHARGE_FWD[inp.run ? 1 : 0], k = Math.max(m, m + (v - m) * Math.min(1, chargeS / CHARGE_S)) / m; b.vx *= k; b.vy *= k; }
    }
    else if (b.z < 0.05) { b.z = 0; b.web = false; return false; } // on the ground: the mode's own walk
    else { // on a roof: walk, step up ≤ 0.5 m, off the edge falls
      moveXY(b, want[0] * dt, want[1] * dt, env.solidAt);
      const f = env.top(b.x, b.y, R);
      if (f < b.z - 0.05) { b.air = true; b.vz = 0; b.jumps = 1; [b.vx, b.vy] = want; } else b.z = f;
      if (!b.air) return true;
    }
  } else if (b.hang) { // hanging under a roof's edge: jump climbs onto it; the charge key, or walking away from the wall, lets go
    const w = b.hang, x = b.x - w.nx * (w.d + 0.6), y = b.y - w.ny * (w.d + 0.6);
    if (pressed.has("jump") && !env.solidAt(x, y, R, w.h)) { b.climb = { t: 0, x0: b.x, y0: b.y, z0: b.z, x1: x, y1: y, z1: Math.max(w.h, env.top(x, y, R)) }; b.hang = null; return true; }
    if (want[0] * w.nx + want[1] * w.ny > 0.5 || pressed.has("charge") || !toys.ledge) { b.hang = null; b.grabT = 0.4; }
    if (b.hang) return true;
  } else if (b.wall && pressed.has("jump")) { // kick off the wall: up, out and on along it
    const w = b.wall;
    Object.assign(b, { vx: w.tx * 6 + w.nx * 6, vy: w.ty * 6 + w.ny * 6, vz: V_JUMP, wall: null, wallT: WALL_S, fly: true, launch: false });
  } else {
    if (pressed.has("jump") && toys.double && b.jumps < 2) { b.vz = Math.max(b.vz, V_DOUBLE); b.jumps = 2; b.glide = false; }
    if (pressed.has("glider") && toys.glider) { b.glide = !b.glide; b.gs = Math.hypot(b.vx, b.vy); b.h = b.gs > 0.5 ? Math.atan2(b.vx, b.vy) : heading; }
  }
  const z0 = b.z;
  // a wall run: in the air with its key held, beside a wall that rises above the feet: along it at V_WALL, lifted to
  // WALL_UP at first, a light pull, then the full one after WALL_TIRE; at most WALL_S a flight
  const w = toys.wallrun && held.has("wallrun") && b.wallT < WALL_S && env.wall?.(b.x, b.y, R + 0.5);
  if (w && w.h > b.z + 1) {
    const tx = -w.ny, ty = w.nx, sgn = (b.vx * tx + b.vy * ty || Math.sin(heading) * tx + Math.cos(heading) * ty) < 0 ? -1 : 1;
    if (!b.wall) b.vz = Math.max(b.vz, WALL_UP);
    b.wall = { nx: w.nx, ny: w.ny, tx: tx * sgn, ty: ty * sgn };
    b.wallT += dt; Object.assign(b, { glide: false, launch: false });
    b.vx = b.wall.tx * V_WALL; b.vy = b.wall.ty * V_WALL; b.vz -= WALL_G[b.wallT < WALL_TIRE ? 0 : 1] * dt;
    moveXY(b, b.vx * dt, b.vy * dt, env.solidAt);
    b.z += b.vz * dt;
  } else if (b.glide && toys.glider) { // the glider: eases to V_GLIDE ahead and SINK down; the walk's direction turns it (~0.7 s)
    b.wall = null;
    if (Math.hypot(want[0], want[1]) > 0.1) b.h += wrapA(Math.atan2(want[0], want[1]) - b.h) * Math.min(1, dt * 1.5);
    const k = 1 - Math.exp(-dt / GLIDE_TAU);
    b.gs += (V_GLIDE - b.gs) * k; b.vz += (-SINK - b.vz) * (1 - Math.exp(-dt / GLIDE_TAU_Z));
    b.vx = Math.sin(b.h) * b.gs; b.vy = Math.cos(b.h) * b.gs;
    moveXY(b, b.vx * dt, b.vy * dt, env.solidAt);
    b.z += b.vz * dt;
  } else { // ballistic; the walk steers (~0.3 s to its velocity; after a kick, 4 m/s² on the speed it has; a web's launch holds its line)
    b.glide = false; b.wall = null;
    if (b.launch) { /* (the arc to the hook, as thrown) */ }
    else if (b.fly) { const ex = want[0] - b.vx, ey = want[1] - b.vy, e = Math.hypot(ex, ey), a = Math.min(e, 4 * dt) / (e || 1); if (Math.hypot(want[0], want[1]) > 0.1) { b.vx += ex * a; b.vy += ey * a; } }
    else { // (~0.3 s to the walk's velocity; faster than the walk along it, the speed is kept and only turned: the reference's charge launch)
      const m = Math.hypot(want[0], want[1]), go = (inp.go ?? true) && m > 0.1, k = go ? Math.min(1, dt * 3) : 1 - Math.exp(-dt / AIR_DRAG), v = Math.hypot(b.vx, b.vy), f = go && v > m ? v / m : 1; // (no walk input, inp.go false: a slow drag to a stop, AIR_DRAG; the walk's own velocity still easing down is no input)
      const tx = go ? want[0] * f : 0, ty = go ? want[1] * f : 0;
      b.vx += (tx - b.vx) * k; b.vy += (ty - b.vy) * k;
    }
    if (moveXY(b, b.vx * dt, b.vy * dt, env.solidAt)) b.launch = false; // (a wall stops the arc)
    b.z += b.vz * dt - 0.5 * G * dt * dt; b.vz -= G * dt; // (exact under constant gravity: the apex at any frame rate)
  }
  const f = env.top(b.x, b.y, R);
  if (b.z <= f && b.air && z0 > f && b.launch) { const o = (f - b.z) / (z0 - b.z); b.x -= b.vx * dt * o; b.y -= b.vy * dt * o; } // (a web's launch lands where its arc meets the ground, not a frame past it: 40 m/s is 1.3 m a frame at 30 fps)
  if (b.z <= f && b.web && b.vz < -6) { b.roll = ROLL_S; b.h = Math.hypot(b.vx, b.vy) > 0.5 ? Math.atan2(b.vx, b.vy) : heading; b.web = false; } // (a web flight lands rolling; one landing softly on a roof keeps it for the next drop)
  if (b.z <= f) { Object.assign(b, { z: f, vz: 0, air: false, jumps: 0, glide: false, wall: null, wallT: 0, rope: null, fly: false, launch: false }); return true; }
  // a ledge the hands reached or passed this frame (rising or falling), the walk pushing toward its wall (not the edge
  // just walked off): hang from it
  b.grabT -= dt;
  const e = toys.ledge && b.grabT <= 0 && env.wall?.(b.x, b.y, R + 0.35);
  if (e && e.h - HANDS >= Math.min(z0, b.z) - REACH && e.h - HANDS <= Math.max(z0, b.z) + REACH && -(want[0] * e.nx + want[1] * e.ny) > 0.5) Object.assign(b, { hang: e, z: e.h - HANDS, vx: 0, vy: 0, vz: 0, glide: false, wall: null, launch: false });
  return true;
}
