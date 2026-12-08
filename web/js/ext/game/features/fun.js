// Fun mode (owner 2026-12-06): jumps on the player's keys (../fun.js, fetched once the master switch is on, at the first plain jump, or for
// its "Chế độ vui" settings tab). The mode calls move() on foot each frame; it answers the feet's height when fun moves the
// body. Its keys are keys.js bindings (the Controls tab lists them too); the wall run holds the run key, the ledge none.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey, keyOf, rebind, keyName, MOVED } from "../keys.js";
import { current, ICON } from "../mode.js";
import { CAM } from "../logic.js";
import { Vector3 } from "../../../vendor/three/three.module.js";

const ACTS = [["jump", " ", () => t("Jump")], ["charge", "c", () => t("Charge jump")], ["glider", "x", () => t("Glider")], ["swing", "r", () => t("Web swing")]];
ACTS.forEach(([action, k, label], i) => addKey({ action, default: k, label, group: () => (action === "jump" ? t("Move") : t("Fun mode")), order: action === "jump" ? 6 : 50 + i })); // (held: features' key hook below; the jump is everyone's, fun mode or not)

const KEY = "vnciv-game-fun";
const NONE = {}; // (fun mode off: no toy, the plain jump)
// (keys chosen before the key registry, kept in this browser's fun settings: moved into keys.js once, then dropped there)
try {
  const o = JSON.parse(localStorage.getItem(KEY) || "null");
  if (o?.keys) {
    for (const [a, k] of Object.entries(o.keys)) if (ACTS.some(([x]) => x === a) && typeof k === "string" && k !== keyOf(a) && k !== MOVED[a]?.[0]) rebind(a, k); // (an old default: the new one)
    delete o.keys; localStorage.setItem(KEY, JSON.stringify(o));
  }
} catch { /* private mode or an old shape: the defaults */ }
const wanted = () => { try { return !!JSON.parse(localStorage.getItem(KEY) || "null")?.on; } catch { return false; } };
const mod = () => import("../fun.js");

/** A phone draws 60 fps while fun mode is on (owner 2026-12-08: the toys as smooth as the reference's), else its 30. */
const cap = (S) => { if (S.phone) S.fps = S.fun?.s.on ? 60 : 30; };
function attach(S, m) {
  const F = S.fun = { m, s: m.load(), b: null, at: {}, held: new Set(), pressed: new Set(), released: new Set() };
  cap(S);
  F.act = (k) => ACTS.map(([a]) => a).filter((a) => keyOf(a) === k && (a === "jump" || F.s.on && F.s.toys[a])); // (fun mode off: the plain jump only)
  F.up = (e) => { for (const a of F.act(e.key.toLowerCase())) lift(F, a); };
  F.blur = () => F.held.clear();
  addEventListener("keyup", F.up, true);
  addEventListener("blur", F.blur);
}
/** An action's key or button went down / up (a release without its press, e.g. the key just bound, is none). */
function press(F, a) { if (!F.held.has(a)) { F.pressed.add(a); F.at[a] = performance.now(); } F.held.add(a); }
function lift(F, a) { if (F.held.delete(a)) F.released.add(a); }
/** The web's aim (as the reference: a ring where the web would go, in a bracket frame), while fun mode and the web are on:
 *  the ring at the screen point 30 m along the aim from the head. */
const V = new Vector3(), H = new Vector3();
function aimAt(S, F, b, W) {
  const on = F.s.on && F.s.toys.swing && !S.live?.car;
  let A = S.el.querySelector(".gm-aim");
  if (!A && on) { A = document.createElement("div"); A.className = "gm-aim"; A.innerHTML = '<i class="gm-aimzone"></i><b class="gm-aimring"></b>'; A.ariaHidden = "true"; S.el.appendChild(A); }
  if (!A) return;
  A.hidden = !on;
  if (!on) return;
  const e = CAM.pitch - S.pitch - F.m.AIM_DOWN, c = Math.cos(e) * 30;
  V.set(b.x + Math.sin(S.yaw) * c, W.surface(b.x, b.y) + b.z + 1.7 + Math.sin(e) * 30, -(b.y + Math.cos(S.yaw) * c)).project(W.camera);
  const r = A.lastChild.style;
  r.visibility = V.z < 1 ? "" : "hidden"; r.left = `${(V.x + 1) * 50}%`; r.top = `${(1 - V.y) * 50}%`;
}
function detach(S) {
  if (!S.fun) return;
  S.air = false; S.pose = null; S.crouch = S.wallSide = 0;
  for (const o of [S.fun.line]) if (o) { o.removeFromParent(); o.geometry.dispose(); o.material.dispose(); }
  S.el.querySelector(".gm-aim")?.remove();
  removeEventListener("keyup", S.fun.up, true);
  removeEventListener("blur", S.fun.blur);
  S.fun = null; S.funZ = 0; S.carry = null; cap(S);
}

/** The plain jump (Space; a touch screen's ⤒ button), fun mode on or off (owner 2026-12-07): the first press fetches fun.js and
 *  jumps once it is in. On foot only; in the air E does nothing (mode.js: S.air). */
export function jump(S) {
  if (S.live?.car || S.cruise || S.inside) return;
  const go = () => { if (S.fun) { S.fun.pressed.add("jump"); S.fun.at.jump = performance.now(); S.kick(); } };
  if (S.fun) return go();
  mod().then((m) => { if (current(S) && !S.fun) attach(S, m); go(); }).catch((err) => console.warn("game: fun.js", err));
}

register("feature", {
  id: "fun", order: 5,
  open: (S) => {
    if (S.el.classList.contains("gm-touch")) { // a touch screen's jump: the ⤒ button (a keyboard's Space)
      const b = document.createElement("button");
      b.type = "button"; b.className = "gm-btn gm-jumpbtn"; b.innerHTML = ICON("M6 14.5l6-6 6 6M7 19h10"); b.title = b.ariaLabel = t("Jump");
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); jump(S); });
      S.el.appendChild(b);
      // the toys' own buttons (as the reference's touch screen: the web swing held, the glider tapped), shown while fun mode
      // and that toy are on (move() below); the charge jump and the wall run have none there either
      S.funBtns = [["swing", t("Web swing"), "M6 20 15.5 8.5M15 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M3 12a9 9 0 0 0 7 8.5"], ["glider", t("Glider"), "M3 13 12 7l9 6M7 11l5 6 5-6"]].map(([a, label, d]) => {
        const e = document.createElement("button");
        e.type = "button"; e.className = `gm-btn gm-funbtn gm-fun-${a}`; e.title = e.ariaLabel = label; e.hidden = true;
        e.innerHTML = ICON(d);
        e.addEventListener("pointerdown", (ev) => { ev.preventDefault(); try { e.setPointerCapture(ev.pointerId); } catch { /* a synthetic pointer */ } if (S.fun) press(S.fun, a); });
        for (const ty of ["pointerup", "pointercancel"]) e.addEventListener(ty, () => { if (S.fun) lift(S.fun, a); });
        S.el.appendChild(e);
        return [a, e];
      });
    }
    if (wanted()) mod().then((m) => { if (current(S) && !S.fun) attach(S, m); }).catch((err) => console.warn("game: fun.js", err)); },
  key: (S, k) => {
    if (S.live?.car || S.cruise) return;
    if (!S.fun) return k === keyOf("jump") ? (jump(S), true) : undefined; // (the plain jump, fun mode or not: fun.js fetched at the first)
    const F = S.fun, acts = F.act(k);
    for (const a of acts) press(F, a);
    return acts.length ? true : undefined;
  },
  /** On foot, after the walk's proposal s ([x, y, heading] or null): → the feet's height when fun moved the player. */
  /** After the figure is placed and posed this frame (mode.js): the web leaves its right hand as drawn now. */
  frame: (S) => {
    const F = S.fun, b = F?.b;
    if (!b || !F.line) return;
    const hand = b.rope && S.me?.getObjectByName("hand_R");
    if (hand) S.me.updateMatrixWorld(true);
    F.line.set(b, S.world.surface(b.x, b.y), hand ? hand.getWorldPosition(H) : null);
  },
  move: (S, dt, s) => {
    const F = S.fun;
    for (const [a, e] of S.funBtns || []) { const h = !(F?.s.on && F.s.toys[a]); if (e.hidden !== h) e.hidden = h; } // (the touch buttons: fun mode and the toy on)
    if (!F) { S.funZ = 0; S.air = false; return; }
    const W = S.world;
    let b = F.b ??= F.m.body(S.px, S.py);
    if (Math.hypot(b.x - S.px, b.y - S.py) > 3) b = F.b = F.m.body(S.px, S.py); // (moved by the mode: a travel leg, a car)
    else if (!b.air && b.z === 0) { b.x = S.px; b.y = S.py; } // (the mode walked it)
    F.t = (F.t || 0) + dt; F.peak = Math.max(F.peak || 0, b.z); // (game time and the highest feet so far: regress 251 reads them, as slow frames run the game slower than the clock)
    const want = s ? [(s[0] - S.px) / dt, (s[1] - S.py) / dt] : [0, 0];
    const own = W.occupant?.(S.px, S.py, 0.4);
    const env = { top: W.block.top, wall: W.block.wall, ray: W.block.ray, water: W.block.water, solidAt: (x, y, r, z) => W.solidAt(x, y, r, z, own, S.px, S.py) };
    if (S.keys.has("run")) F.held.add("wallrun"); else F.held.delete("wallrun"); // (the wall run holds the mode's run key)
    if (S.swim) for (const a of ["jump", "charge"]) { F.pressed.delete(a); F.released.delete(a); } // (in the water: no jump, as the reference's swim)
    const air0 = b.air && !b.fly; // (a landing from a jump, a charge or a glide carries its speed on; a web's or a kick's does not)
    const mine = F.m.step(b, env, { want, heading: S.ph, aim: S.yaw, look: CAM.pitch - S.pitch - F.m.AIM_DOWN, held: F.held, pressed: F.pressed, released: F.released, toys: F.s.on ? F.s.toys : NONE, run: S.keys.has("run") || Math.hypot(...S.stickIn) > 0.95, go: ["f", "b", "l", "r"].some((k) => S.keys.has(k)) || !!(S.stickIn[0] || S.stickIn[1]), chargeS: (performance.now() - (F.at.charge ?? 0)) / 1000 }, dt);
    F.pressed.clear(); F.released.clear();
    if (air0 && !b.air && !b.hang && !b.climb) { // landed (on the ground or a roof): the walk goes on from the body's velocity, a speed above the walk's carried on (mode.js, fun.js carried)
      S.vel[0] = b.vx; S.vel[1] = b.vy; const v = Math.hypot(b.vx, b.vy);
      S.carry = v > 0.5 ? { v, t: 0 } : null;
    }
    if (b.zip && b.zip !== F.hook) { F.hook = b.zip; F.shots = (F.shots || 0) + 1; } // (the web's shots and the last hook: regress 251, 254 read them)
    S.funZ = b.z; S.air = !!(b.air || b.zip || b.wall || b.hang || b.climb); // (mode.js: no interaction prompt while off the ground)
    S.pose = F.m.poseOf(b, S.pose); // (the figure's clip in the air: mode.js → live.js figure; the glide clip shows the glider)
    // the player's runtime layer (live.js, pose.js): a crouch while the charge is held on the ground, the wall run's side
    S.crouch = F.s.on && F.s.toys.charge && F.held.has("charge") && !b.air ? Math.min(1, (performance.now() - (F.at.charge ?? 0)) / 1000 / F.m.CHARGE_S) : 0;
    S.wallSide = b.wall ? Math.sign(b.wall.nx * Math.cos(S.ph) - b.wall.ny * Math.sin(S.ph)) : 0;
    if (F.line?.parent !== W.scene) W.scene.add(F.line ??= F.m.line());
    aimAt(S, F, b, W);
    if (!mine) return;
    S.px = b.x; S.py = b.y;
    if (b.roll > 0) S.ph = b.h; // (rolling on along the landing's heading)
    else if (b.hang) S.ph = Math.atan2(-b.hang.nx, -b.hang.ny); // (facing the wall it hangs from)
    else if (b.air && Math.hypot(b.vx, b.vy) > 0.5) S.ph = Math.atan2(b.vx, b.vy);
    else if (s) S.ph = s[2];
    S.fresh = false;
    return W.surface(S.px, S.py) + b.z;
  },
  exited: detach,
});

register("tab", { id: "fun", order: 20, label: () => t("Fun mode"), render(S, el) {
  mod().then((m) => {
    if (!current(S)) return;
    const K = { get: keyOf, set: rebind, name: keyName, grab: (cb) => { S.capture = (e) => { e.preventDefault(); S.capture = null; cb(e); }; } }; // (mode.js onKey: the next key)
    m.panel(el, S.fun?.s || m.load(), (n) => { if (n.on && !S.fun) attach(S, m); if (S.fun) S.fun.s = n; cap(S); if (!n.on && S.fun?.b) { S.fun.b = null; S.funZ = 0; } }, K);
  }).catch((err) => console.warn("game: fun.js", err));
} });
