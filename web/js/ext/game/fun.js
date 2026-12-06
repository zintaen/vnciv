// Fun mode (owner 2026-12-06): traversal toys under one master switch, each off by default with its own switch and a
// rebindable key. step() is pure physics over the world's queries (node-tested in fun.test.mjs); features/fun.js feeds it
// the keys and the walk, and owns the settings. Heights z are metres above the ground under the player; a roof
// (world.js block.top) is a floor, a wall above the feet is solid (world.js solidAt): never through a solid.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";

export const G = 22.2; // m/s²: a 1.0 m apex after 0.3 s, 0.6 s in the air
export const V_JUMP = Math.sqrt(2 * G * 1.0);
export const V_DOUBLE = Math.sqrt(2 * G * 1.2); // pressed at the first jump's apex: 2.2 m
export const CHARGE_S = 1, H_CHARGE = 12; // held this long: a 12 m launch (a tap: the plain 1 m)
const R = 0.4, SUB = 0.25; // the body's radius; the longest move between two collision tests (m)

// --- settings: this browser's choices. An adapter until the settings panel and key registry (keys.js, the "3D look"
// stream) reach main: the actions keep its names (jump, charge, glider, swing; the wall run holds the mode's run key),
// and the defaults avoid the keys in use (C photo, Q quests: play.js). ---------------------------------------------------------------
const KEY = "vnciv-game-fun";
/** The toys in the panel's order: id, its default key (null: none of its own), label, hint. */
export const TOYS = [
  { id: "double", key: null, label: "Double jump", hint: "Jump again in the air" },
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

// --- physics ---------------------------------------------------------------------------------------------------------------
/** A body's fun state at (x, y) on the ground. */
export const body = (x, y) => ({ x, y, z: 0, vz: 0, vx: 0, vy: 0, air: false, jumps: 0 });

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
 * One frame. b: body(); env: {top(x, y, r), solidAt(x, y, r, z)}; inp: {want: [vx, vy] (the walk's velocity, m/s), held,
 * pressed, released (Sets of actions: "jump", "charge", …), toys: {double, charge, …}, chargeS (s the charge key was held,
 * on its release: wall time, as slow frames are capped)}. Mutates b; → true when the body is
 * fun's to move (in the air, on a roof, or launching), false when the walk on the ground is the mode's own.
 */
export function step(b, env, inp, dt) {
  const { want = [0, 0], pressed, released, toys, chargeS = 0 } = inp;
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
  } else if (pressed.has("jump") && toys.double && b.jumps < 2) { b.vz = Math.max(b.vz, V_DOUBLE); b.jumps = 2; }
  // in the air: ballistic, the walk steers (~0.3 s to its velocity)
  const k = Math.min(1, dt * 3);
  b.vx += (want[0] - b.vx) * k; b.vy += (want[1] - b.vy) * k;
  moveXY(b, b.vx * dt, b.vy * dt, env.solidAt);
  b.z += b.vz * dt - 0.5 * G * dt * dt; b.vz -= G * dt; // (exact under constant gravity: the apex at any frame rate)
  const f = env.top(b.x, b.y, R);
  if (b.z <= f) { b.z = f; b.vz = 0; b.air = false; b.jumps = 0; }
  return true;
}
