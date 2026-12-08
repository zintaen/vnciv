// Fun mode (owner 2026-12-06): jumps on the player's keys (../fun.js, fetched once the master switch is on, at the first plain jump, or for
// its "Chế độ vui" settings tab). The mode calls move() on foot each frame; it answers the feet's height when fun moves the
// body. Its keys are keys.js bindings (the Controls tab lists them too); the wall run holds the run key, the ledge none.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey, keyOf, rebind, keyName } from "../keys.js";
import { current, ICON } from "../mode.js";

const ACTS = [["jump", " ", () => t("Jump")], ["charge", "k", () => t("Charge jump")], ["glider", "g", () => t("Glider")], ["swing", "r", () => t("Web swing")]];
ACTS.forEach(([action, k, label], i) => addKey({ action, default: k, label, group: () => (action === "jump" ? t("Move") : t("Fun mode")), order: action === "jump" ? 6 : 50 + i })); // (held: features' key hook below; the jump is everyone's, fun mode or not)

const KEY = "vnciv-game-fun";
const NONE = {}; // (fun mode off: no toy, the plain jump)
// (keys chosen before the key registry, kept in this browser's fun settings: moved into keys.js once, then dropped there)
try {
  const o = JSON.parse(localStorage.getItem(KEY) || "null");
  if (o?.keys) {
    for (const [a, k] of Object.entries(o.keys)) if (ACTS.some(([x]) => x === a) && typeof k === "string" && k !== keyOf(a)) rebind(a, k);
    delete o.keys; localStorage.setItem(KEY, JSON.stringify(o));
  }
} catch { /* private mode or an old shape: the defaults */ }
const wanted = () => { try { return !!JSON.parse(localStorage.getItem(KEY) || "null")?.on; } catch { return false; } };
const mod = () => import("../fun.js");

function attach(S, m) {
  const F = S.fun = { m, s: m.load(), b: null, at: {}, held: new Set(), pressed: new Set(), released: new Set() };
  F.act = (k) => ACTS.map(([a]) => a).filter((a) => keyOf(a) === k && (a === "jump" || F.s.on && F.s.toys[a])); // (fun mode off: the plain jump only)
  F.up = (e) => { for (const a of F.act(e.key.toLowerCase())) if (F.held.delete(a)) F.released.add(a); }; // (a release without its press, e.g. the key just bound, is none)
  F.blur = () => F.held.clear();
  addEventListener("keyup", F.up, true);
  addEventListener("blur", F.blur);
}
function detach(S) {
  if (!S.fun) return;
  S.air = false;
  for (const o of [S.fun.wing, S.fun.line]) if (o) { o.removeFromParent(); o.geometry.dispose(); o.material.dispose(); }
  removeEventListener("keyup", S.fun.up, true);
  removeEventListener("blur", S.fun.blur);
  S.fun = null; S.funZ = 0;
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
    }
    if (wanted()) mod().then((m) => { if (current(S) && !S.fun) attach(S, m); }).catch((err) => console.warn("game: fun.js", err)); },
  key: (S, k) => {
    if (S.live?.car || S.cruise) return;
    if (!S.fun) return k === keyOf("jump") ? (jump(S), true) : undefined; // (the plain jump, fun mode or not: fun.js fetched at the first)
    const F = S.fun, acts = F.act(k);
    for (const a of acts) { if (!F.held.has(a)) { F.pressed.add(a); F.at[a] = performance.now(); } F.held.add(a); }
    return acts.length ? true : undefined;
  },
  /** On foot, after the walk's proposal s ([x, y, heading] or null): → the feet's height when fun moved the player. */
  move: (S, dt, s) => {
    const F = S.fun;
    if (!F) { S.funZ = 0; S.air = false; return; }
    const W = S.world;
    let b = F.b ??= F.m.body(S.px, S.py);
    if (Math.hypot(b.x - S.px, b.y - S.py) > 3) b = F.b = F.m.body(S.px, S.py); // (moved by the mode: a travel leg, a car)
    else if (!b.air && b.z === 0) { b.x = S.px; b.y = S.py; } // (the mode walked it)
    F.t = (F.t || 0) + dt; F.peak = Math.max(F.peak || 0, b.z); // (game time and the highest feet so far: regress 251 reads them, as slow frames run the game slower than the clock)
    const want = s ? [(s[0] - S.px) / dt, (s[1] - S.py) / dt] : [0, 0];
    const own = W.occupant?.(S.px, S.py, 0.4);
    const env = { top: W.block.top, wall: W.block.wall, ray: W.block.ray, solidAt: (x, y, r, z) => W.solidAt(x, y, r, z, own, S.px, S.py) };
    if (S.keys.has("run")) F.held.add("wallrun"); else F.held.delete("wallrun"); // (the wall run holds the mode's run key)
    const mine = F.m.step(b, env, { want, heading: S.ph, aim: S.yaw, held: F.held, pressed: F.pressed, released: F.released, toys: F.s.on ? F.s.toys : NONE, chargeS: (performance.now() - (F.at.charge ?? 0)) / 1000 }, dt);
    F.pressed.clear(); F.released.clear();
    S.funZ = b.z; S.air = !!(b.air || b.rope || b.wall || b.hang); // (mode.js: no interaction prompt while off the ground)
    if (F.wing?.parent !== S.me) S.me?.add(F.wing ??= F.m.wing()); // (the figure is rebuilt with a new look)
    F.wing.visible = b.glide;
    if (F.line?.parent !== W.scene) W.scene.add(F.line ??= F.m.line());
    F.line.set(b, W.surface(b.x, b.y));
    if (!mine) return;
    S.px = b.x; S.py = b.y;
    if (b.hang) S.ph = Math.atan2(-b.hang.nx, -b.hang.ny); // (facing the wall it hangs from)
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
    m.panel(el, S.fun?.s || m.load(), (n) => { if (n.on && !S.fun) attach(S, m); if (S.fun) S.fun.s = n; if (!n.on && S.fun?.b) { S.fun.b = null; S.funZ = 0; } }, K);
  }).catch((err) => console.warn("game: fun.js", err));
} });
