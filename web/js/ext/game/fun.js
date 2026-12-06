// Fun mode (owner 2026-12-06): traversal toys under one master switch, each off by default with its own switch and a
// rebindable key. step() is pure physics over the world's queries (node-tested in fun.test.mjs); features/fun.js feeds it
// the keys and the walk, and owns the settings. Heights z are metres above the ground under the player; a roof
// (world.js block.top) is a floor, a wall above the feet is solid (world.js solidAt): never through a solid.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { BufferGeometry, BufferAttribute, Mesh, MeshLambertMaterial, DoubleSide } from "../../vendor/three/three.module.js";

export const G = 22.2; // m/s²: a 1.0 m apex after 0.3 s, 0.6 s in the air
export const V_JUMP = Math.sqrt(2 * G * 1.0);
export const V_DOUBLE = Math.sqrt(2 * G * 1.2); // pressed at the first jump's apex: 2.2 m
export const CHARGE_S = 1, H_CHARGE = 12; // held this long: a 12 m launch (a tap: the plain 1 m)
export const V_GLIDE = 10, SINK = 2; // m/s: the glider's way forward and its sink
const HANDS = 1.8, REACH = 0.6; // m: a hanging body's feet under the edge, and how far its hands find one
const R = 0.4, SUB = 0.25; // the body's radius; the longest move between two collision tests (m)

// --- settings: this browser's choices. An adapter until the settings panel and key registry (keys.js, the "3D look"
// stream) reach main: the actions keep its names (jump, charge, glider, swing; the wall run holds the mode's run key),
// and the defaults avoid the keys in use (C photo, Q quests: play.js). ---------------------------------------------------------------
const KEY = "vnciv-game-fun";
/** The toys in the panel's order: id, its default key (null: none of its own), label, hint. */
export const TOYS = [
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

// --- physics ---------------------------------------------------------------------------------------------------------------
/** A body's fun state at (x, y) on the ground. */
export const body = (x, y) => ({ x, y, z: 0, vz: 0, vx: 0, vy: 0, h: 0, air: false, jumps: 0, glide: false, hang: null, grabT: 0 });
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
 * One frame. b: body(); env: {top(x, y, r), wall(x, y, r), solidAt(x, y, r, z)}; inp: {want: [vx, vy] (the walk's velocity, m/s), heading, held,
 * pressed, released (Sets of actions: "jump", "charge", …), toys: {double, charge, …}, chargeS (s the charge key was held,
 * on its release: wall time, as slow frames are capped)}. Mutates b; → true when the body is
 * fun's to move (in the air, on a roof, or launching), false when the walk on the ground is the mode's own.
 */
export function step(b, env, inp, dt) {
  const { want = [0, 0], pressed, released, toys, chargeS = 0, heading = 0 } = inp;
  if (!b.air) {
    let v0 = 0;
    if (pressed.has("jump")) v0 = V_JUMP;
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
  } else {
    if (pressed.has("jump") && toys.double && b.jumps < 2) { b.vz = Math.max(b.vz, V_DOUBLE); b.jumps = 2; b.glide = false; }
    if (pressed.has("glider") && toys.glider) { b.glide = !b.glide; b.h = Math.hypot(b.vx, b.vy) > 0.5 ? Math.atan2(b.vx, b.vy) : heading; }
  }
  if (b.glide && toys.glider) { // the glider: 10 m/s ahead, sinking 2 m/s; the walk's direction turns it (~0.7 s)
    if (Math.hypot(want[0], want[1]) > 0.1) b.h += wrapA(Math.atan2(want[0], want[1]) - b.h) * Math.min(1, dt * 1.5);
    b.vx = Math.sin(b.h) * V_GLIDE; b.vy = Math.cos(b.h) * V_GLIDE; b.vz = -SINK;
    moveXY(b, b.vx * dt, b.vy * dt, env.solidAt);
    b.z -= SINK * dt;
  } else { // ballistic, the walk steers (~0.3 s to its velocity)
    b.glide = false;
    const k = Math.min(1, dt * 3);
    b.vx += (want[0] - b.vx) * k; b.vy += (want[1] - b.vy) * k;
    moveXY(b, b.vx * dt, b.vy * dt, env.solidAt);
    b.z += b.vz * dt - 0.5 * G * dt * dt; b.vz -= G * dt; // (exact under constant gravity: the apex at any frame rate)
  }
  const f = env.top(b.x, b.y, R);
  if (b.z <= f) { Object.assign(b, { z: f, vz: 0, air: false, jumps: 0, glide: false }); return true; }
  // a ledge within reach of the hands, the walk pushing toward its wall (not the edge just walked off): hang from it
  b.grabT -= dt;
  const w = toys.ledge && b.grabT <= 0 && b.vz < 3 && env.wall?.(b.x, b.y, R + 0.35);
  if (w && Math.abs(w.h - b.z - HANDS) <= REACH && -(want[0] * w.nx + want[1] * w.ny) > 0.5) Object.assign(b, { hang: w, z: w.h - HANDS, vx: 0, vy: 0, vz: 0, glide: false });
  return true;
}
