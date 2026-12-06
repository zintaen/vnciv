// Fun mode (owner 2026-12-06): traversal toys under one master switch, each off by default with its own switch and a
// rebindable key. step() is pure physics over the world's queries (node-tested in fun.test.mjs); features/fun.js feeds it
// the keys and the walk, and owns the settings. Heights z are metres above the ground under the player; a roof
// (world.js block.top) is a floor, a wall above the feet is solid (world.js solidAt): never through a solid.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { BufferGeometry, BufferAttribute, Mesh, MeshLambertMaterial, DoubleSide, Line, LineBasicMaterial } from "../../vendor/three/three.module.js";

export const G = 22.2; // m/s²: a 1.0 m apex after 0.3 s, 0.6 s in the air
export const V_JUMP = Math.sqrt(2 * G * 1.0);
export const V_DOUBLE = Math.sqrt(2 * G * 1.2); // pressed at the first jump's apex: 2.2 m
export const CHARGE_S = 1, H_CHARGE = 12; // held this long: a 12 m launch (a tap: the plain 1 m)
export const V_GLIDE = 10, SINK = 2; // m/s: the glider's way forward and its sink
export const V_WALL = 8, WALL_S = 1.5; // m/s along a wall, for at most this long a flight
export const ROPE_M = 40, V_MAX = 30, REEL = 10, REEL_MIN = 5; // the longest rope; the fastest a swing goes; reeling in (m/s) to (m)
const HANDS = 1.8, REACH = 0.6; // m: a hanging body's feet under the edge, and how far its hands find one
const R = 0.4, SUB = 0.25; // the body's radius; the longest move between two collision tests (m)

// --- settings: this browser's choices. An adapter until the settings panel and key registry (keys.js, the "3D look"
// stream) reach main: the actions keep its names (jump, charge, glider, swing; the wall run holds the mode's run key),
// and the defaults avoid the keys in use (C photo, Q quests: play.js). ---------------------------------------------------------------
const KEY = "vnciv-game-fun";
/** The toys in the panel's order: id, its default key (null: none of its own), label, hint. */
export const TOYS = [
  { id: "swing", key: "r", label: "Web swing", hint: "Hold to swing from the building ahead" },
  { id: "wallrun", key: null, label: "Wall run", hint: "Hold the run key beside a wall in the air; jump to kick off" },
  { id: "double", key: null, label: "Double jump", hint: "Jump again in the air" },
  { id: "glider", key: "g", label: "Glider", hint: "Press in the air to open or stow it" },
  { id: "ledge", key: null, label: "Ledge grab", hint: "Catch edges on your own; jump climbs up, walking away lets go" },
  { id: "charge", key: "k", label: "Charge jump", hint: "Hold on the ground, release to launch (up to 12 m)" },
];
export const JUMP_KEY = " ";
export function load(st = globalThis.localStorage) {
  let o = null;
  try { o = JSON.parse(st?.getItem(KEY) || "null"); } catch { /* private mode: defaults */ }
  const keys = { jump: JUMP_KEY, ...Object.fromEntries(TOYS.filter((x) => x.key).map((x) => [x.id, x.key])), ...(o?.keys || {}) };
  return { on: !!o?.on, toys: Object.fromEntries(TOYS.map((x) => [x.id, !!o?.toys?.[x.id]])), keys };
}
export function save(s, st = globalThis.localStorage) { try { st?.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: this session only */ } }
const keyName = (k) => (k === " " ? t("Space") : k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1));

/** The panel's section (an adapter: today inside ⚙️ Settings, later the "Chế độ vui" tab): the master switch, each toy's
 *  switch and key (click, then press a key). onChange(s) after every change. */
export function panel(el, s, onChange) {
  const row = (id, label, hint, on, key) => `<div class="gm-fun-row" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><label class="gm-check" style="flex:1"><input type="checkbox" data-fun="${id}"${on ? " checked" : ""} style="padding:0"> <span>${esc(t(label))}<br><small class="gm-muted">${esc(t(hint))}</small></span></label>${key ? `<button type="button" class="gm-btn gm-fun-key" style="min-width:64px" data-key="${id}" aria-label="${esc(t("Key for {what}", { what: t(label) }))}">${esc(keyName(key))}</button>` : ""}</div>`;
  const draw = () => {
    el.innerHTML = `<fieldset class="gm-fs gm-fun" style="border:0;margin:0;padding:0;display:grid;grid-template-columns:1fr;gap:6px"><legend style="padding:0;margin-bottom:2px">${esc(t("Fun mode"))}</legend>
      ${row("on", "Fun mode", "Traversal toys, each with its own switch", s.on, s.keys.jump)}
      ${s.on ? `<div class="gm-fun-toys" style="display:grid;gap:6px;padding-left:22px">${TOYS.map((x) => row(x.id, x.label, x.hint, s.toys[x.id], x.key && s.keys[x.id])).join("")}</div>` : ""}</fieldset>`;
  };
  draw();
  el.addEventListener("change", (e) => {
    const id = e.target.dataset?.fun;
    if (!id) return;
    if (id === "on") s.on = e.target.checked; else s.toys[id] = e.target.checked;
    save(s); draw(); onChange(s);
  });
  el.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-key]");
    if (!b) return;
    b.textContent = t("Press a key…");
    const grab = (k) => {
      k.preventDefault(); k.stopImmediatePropagation();
      removeEventListener("keydown", grab, true);
      if (k.key !== "Escape") { s.keys[b.dataset.key === "on" ? "jump" : b.dataset.key] = k.key.toLowerCase(); save(s); onChange(s); }
      draw();
    };
    addEventListener("keydown", grab, true);
  });
}

/** The glider's wing (a 3.2 m delta of cloth over the head; the figure's own axes: +z ahead), hidden until opened. */
export function wing() {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([0, 0.25, 1.1, -1.6, 0, -0.6, 0, 0.1, -0.2, 0, 0.25, 1.1, 0, 0.1, -0.2, 1.6, 0, -0.6]), 3));
  g.computeVertexNormals();
  const m = new Mesh(g, new MeshLambertMaterial({ color: 0xc8553d, side: DoubleSide }));
  m.position.y = 2.2; m.visible = false;
  return m;
}

/** The swing's line: from the hand to the anchor, hidden until a rope holds. set(b, ground): follow the body. */
export function line() {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(6), 3));
  const l = new Line(g, new LineBasicMaterial({ color: 0xf2efe6 }));
  l.frustumCulled = false; l.visible = false;
  l.set = (b, ground) => {
    l.visible = !!b.rope;
    if (!b.rope) return;
    const p = g.attributes.position.array;
    p.set([b.x, ground + b.z + 1.7, -b.y, b.rope.x, ground + b.rope.z, -b.rope.y]);
    g.attributes.position.needsUpdate = true;
  };
  return l;
}
/** The swing's anchor: where a line from the head, ahead along yaw and 35–65° up, first meets a building (env.ray: the
 *  share of the segment before it enters one), at least 3 m above the head; else null. */
export function anchor(b, env, yaw) {
  const fx = Math.sin(yaw), fy = Math.cos(yaw), h = b.z + 1.7;
  for (const a of [0.87, 0.61, 1.13]) {
    const c = Math.cos(a) * ROPE_M, sz = Math.sin(a) * ROPE_M, f = env.ray(b.x, b.y, h, b.x + fx * c, b.y + fy * c, h + sz);
    if (f < 1 && f * sz > 3) return { x: b.x + fx * c * f, y: b.y + fy * c * f, z: h + sz * f, L: f * ROPE_M };
  }
  return null;
}

// --- physics ---------------------------------------------------------------------------------------------------------------
/** A body's fun state at (x, y) on the ground. */
export const body = (x, y) => ({ x, y, z: 0, vz: 0, vx: 0, vy: 0, h: 0, air: false, jumps: 0, glide: false, hang: null, grabT: 0, wallT: 0, wall: null, rope: null, fly: false });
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
 * velocity, m/s), heading, aim (the view's yaw), held,
 * pressed, released (Sets of actions: "jump", "charge", …), toys: {double, charge, …}, chargeS (s the charge key was held,
 * on its release: wall time, as slow frames are capped)}. Mutates b; → true when the body is
 * fun's to move (in the air, on a roof, or launching), false when the walk on the ground is the mode's own.
 */
export function step(b, env, inp, dt) {
  const { want = [0, 0], held, pressed, released, toys, chargeS = 0, heading = 0, aim = heading } = inp;
  if (toys.swing && pressed.has("swing") && !b.hang) b.rope = anchor(b, env, aim); // (R: a line to the building ahead)
  if (b.rope && !(toys.swing && held.has("swing"))) { b.rope = null; b.fly = true; } // (let go: the swing's speed flies on)
  if (!b.air) {
    let v0 = 0;
    if (pressed.has("jump")) v0 = V_JUMP;
    else if (b.rope) v0 = 4; // (a hop into the swing)
    else if (toys.charge && released.has("charge")) v0 = Math.sqrt(2 * G * (1 + (H_CHARGE - 1) * Math.min(1, chargeS / CHARGE_S)));
    if (v0) { b.air = true; b.vz = v0; b.jumps = 1; [b.vx, b.vy] = want; }
    else if (b.z < 0.05) { b.z = 0; return false; } // on the ground: the mode's own walk
    else { // on a roof: walk, step up ≤ 0.5 m, off the edge falls
      moveXY(b, want[0] * dt, want[1] * dt, env.solidAt);
      const f = env.top(b.x, b.y, R);
      if (f < b.z - 0.05) { b.air = true; b.vz = 0; b.jumps = 1; [b.vx, b.vy] = want; } else b.z = f;
      if (!b.air) return true;
    }
  } else if (b.hang) { // hanging under a roof's edge: jump climbs onto it, walking away from the wall lets go
    const w = b.hang, x = b.x - w.nx * (w.d + 0.6), y = b.y - w.ny * (w.d + 0.6);
    if (pressed.has("jump") && !env.solidAt(x, y, R, w.h)) { b.x = x; b.y = y; b.z = Math.max(w.h, env.top(x, y, R)); Object.assign(b, { hang: null, air: false, jumps: 0, vz: 0 }); }
    else if (want[0] * w.nx + want[1] * w.ny > 0.5 || !toys.ledge) { b.hang = null; b.grabT = 0.4; }
    if (b.hang || !b.air) return true;
  } else if (b.wall && pressed.has("jump")) { // kick off the wall: up, out and on along it
    const w = b.wall;
    Object.assign(b, { vx: w.tx * 6 + w.nx * 6, vy: w.ty * 6 + w.ny * 6, vz: V_JUMP, wall: null, wallT: WALL_S, fly: true });
  } else {
    if (pressed.has("jump") && toys.double && b.jumps < 2) { b.vz = Math.max(b.vz, V_DOUBLE); b.jumps = 2; b.glide = false; }
    if (pressed.has("glider") && toys.glider) { b.glide = !b.glide; b.h = Math.hypot(b.vx, b.vy) > 0.5 ? Math.atan2(b.vx, b.vy) : heading; }
  }
  // a wall run: in the air with its key held, beside a wall that rises above the feet: along it at 8 m/s, first rising
  // then sinking, for at most 1.5 s a flight
  const w = toys.wallrun && held.has("wallrun") && !b.rope && b.wallT < WALL_S && env.wall?.(b.x, b.y, R + 0.5);
  if (w && w.h > b.z + 1) {
    const tx = -w.ny, ty = w.nx, sgn = (b.vx * tx + b.vy * ty || Math.sin(heading) * tx + Math.cos(heading) * ty) < 0 ? -1 : 1;
    b.wall = { nx: w.nx, ny: w.ny, tx: tx * sgn, ty: ty * sgn };
    b.wallT += dt; b.glide = false;
    b.vx = b.wall.tx * V_WALL; b.vy = b.wall.ty * V_WALL; b.vz = 1.5 - 3 * b.wallT;
    moveXY(b, b.vx * dt, b.vy * dt, env.solidAt);
    b.z += b.vz * dt;
  } else if (b.rope) { // the swing: gravity and the walk's push, then held on the rope's sphere (velocity from the move)
    b.wall = null; b.glide = false;
    const r = b.rope, x0 = b.x, y0 = b.y, z0 = b.z;
    r.L = Math.max(REEL_MIN, r.L - REEL * dt); // (the line reels in: up off the ground, then a swing under the anchor)
    b.vz -= G * dt; b.vx += want[0] * dt; b.vy += want[1] * dt;
    let x = b.x + b.vx * dt, y = b.y + b.vy * dt, z = b.z + b.vz * dt;
    const dx = x - r.x, dy = y - r.y, dz = z + 1.7 - r.z, d = Math.hypot(dx, dy, dz);
    if (d > r.L) { x = r.x + dx * r.L / d; y = r.y + dy * r.L / d; z = r.z - 1.7 + dz * r.L / d; }
    moveXY(b, x - b.x, y - b.y, env.solidAt);
    b.z = z;
    const v = Math.hypot(b.x - x0, b.y - y0, b.z - z0) / dt, k = v > V_MAX ? V_MAX / v : 1;
    b.vx = (b.x - x0) / dt * k; b.vy = (b.y - y0) / dt * k; b.vz = (b.z - z0) / dt * k;
  } else if (b.glide && toys.glider) { // the glider: 10 m/s ahead, sinking 2 m/s; the walk's direction turns it (~0.7 s)
    if (Math.hypot(want[0], want[1]) > 0.1) b.h += wrapA(Math.atan2(want[0], want[1]) - b.h) * Math.min(1, dt * 1.5);
    b.vx = Math.sin(b.h) * V_GLIDE; b.vy = Math.cos(b.h) * V_GLIDE; b.vz = -SINK;
    moveXY(b, b.vx * dt, b.vy * dt, env.solidAt);
    b.z -= SINK * dt;
  } else { // ballistic, the walk steers (~0.3 s to its velocity; after a swing or a kick, 4 m/s² on the speed it has)
    b.glide = false; b.wall = null;
    if (b.fly) { const ex = want[0] - b.vx, ey = want[1] - b.vy, e = Math.hypot(ex, ey), a = Math.min(e, 4 * dt) / (e || 1); if (Math.hypot(want[0], want[1]) > 0.1) { b.vx += ex * a; b.vy += ey * a; } }
    else { const k = Math.min(1, dt * 3); b.vx += (want[0] - b.vx) * k; b.vy += (want[1] - b.vy) * k; }
    moveXY(b, b.vx * dt, b.vy * dt, env.solidAt);
    b.z += b.vz * dt - 0.5 * G * dt * dt; b.vz -= G * dt; // (exact under constant gravity: the apex at any frame rate)
  }
  const f = env.top(b.x, b.y, R);
  if (b.z <= f) { Object.assign(b, { z: f, vz: 0, air: false, jumps: 0, glide: false, wall: null, wallT: 0, rope: null, fly: false }); return true; }
  // a ledge within reach of the hands, the walk pushing toward its wall (not the edge just walked off): hang from it
  b.grabT -= dt;
  const e = toys.ledge && !b.rope && b.grabT <= 0 && b.vz < 3 && env.wall?.(b.x, b.y, R + 0.35);
  if (e && Math.abs(e.h - b.z - HANDS) <= REACH && -(want[0] * e.nx + want[1] * e.ny) > 0.5) Object.assign(b, { hang: e, z: e.h - HANDS, vx: 0, vy: 0, vz: 0, glide: false, wall: null });
  return true;
}
