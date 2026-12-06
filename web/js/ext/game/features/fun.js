// Fun mode (owner 2026-12-06): jumps on the player's keys (../fun.js, fetched only once the master switch is on, or for
// the settings' section). The mode calls move() on foot each frame; it answers the feet's height when fun moves the body.
import { register } from "../registry.js";
import { current } from "../mode.js";

const KEY = "vnciv-game-fun";
const wanted = () => { try { return !!JSON.parse(localStorage.getItem(KEY) || "null")?.on; } catch { return false; } };
const mod = () => import("../fun.js");

function attach(S, m) {
  const F = S.fun = { m, s: m.load(), b: null, at: {}, held: new Set(), pressed: new Set(), released: new Set() };
  F.act = (k) => Object.entries(F.s.keys).filter(([id, key]) => key === k && (id === "jump" || F.s.toys[id])).map(([id]) => id);
  F.up = (e) => { for (const a of F.act(e.key.toLowerCase())) if (F.held.delete(a)) F.released.add(a); }; // (a release without its press, e.g. the key just bound, is none)
  F.blur = () => F.held.clear();
  addEventListener("keyup", F.up, true);
  addEventListener("blur", F.blur);
}
function detach(S) {
  if (!S.fun) return;
  for (const o of [S.fun.wing, S.fun.line]) if (o) { o.removeFromParent(); o.geometry.dispose(); o.material.dispose(); }
  removeEventListener("keyup", S.fun.up, true);
  removeEventListener("blur", S.fun.blur);
  S.fun = null; S.funZ = 0;
}

register("feature", {
  id: "fun", order: 5,
  open: (S) => { if (wanted()) mod().then((m) => { if (current(S) && !S.fun) attach(S, m); }).catch((err) => console.warn("game: fun.js", err)); },
  key: (S, k) => {
    const F = S.fun;
    if (!F?.s.on || S.live?.car || S.cruise) return;
    const acts = F.act(k);
    for (const a of acts) { if (!F.held.has(a)) { F.pressed.add(a); F.at[a] = performance.now(); } F.held.add(a); }
    return acts.length ? true : undefined;
  },
  /** On foot, after the walk's proposal s ([x, y, heading] or null): → the feet's height when fun moved the player. */
  move: (S, dt, s) => {
    const F = S.fun;
    if (!F?.s.on) { S.funZ = 0; for (const o of [F?.wing, F?.line]) if (o) o.visible = false; return; }
    const W = S.world;
    let b = F.b ??= F.m.body(S.px, S.py);
    if (Math.hypot(b.x - S.px, b.y - S.py) > 3) b = F.b = F.m.body(S.px, S.py); // (moved by the mode: a travel leg, a car)
    else if (!b.air && b.z === 0) { b.x = S.px; b.y = S.py; } // (the mode walked it)
    F.t = (F.t || 0) + dt; F.peak = Math.max(F.peak || 0, b.z); // (game time and the highest feet so far: regress 251 reads them, as slow frames run the game slower than the clock)
    const want = s ? [(s[0] - S.px) / dt, (s[1] - S.py) / dt] : [0, 0];
    const own = W.occupant?.(S.px, S.py, 0.4);
    const env = { top: W.block.top, wall: W.block.wall, ray: W.block.ray, solidAt: (x, y, r, z) => W.solidAt(x, y, r, z, own, S.px, S.py) };
    if (S.keys.has("run")) F.held.add("wallrun"); else F.held.delete("wallrun"); // (the wall run holds the mode's run key)
    const mine = F.m.step(b, env, { want, heading: S.ph, aim: S.yaw, held: F.held, pressed: F.pressed, released: F.released, toys: F.s.toys, chargeS: (performance.now() - (F.at.charge ?? 0)) / 1000 }, dt);
    F.pressed.clear(); F.released.clear();
    S.funZ = b.z;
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
  /** ⚙️ Settings: the fun mode section (an adapter until the settings panel's "Chế độ vui" tab). */
  settings: (S, d) => {
    const el = document.createElement("div");
    d.querySelector(".gm-row")?.before(el);
    mod().then((m) => {
      if (!current(S)) return;
      const s = S.fun?.s || m.load();
      m.panel(el, s, (n) => { if (n.on && !S.fun) attach(S, m); if (S.fun) S.fun.s = n; if (!n.on && S.fun?.b) { S.fun.b = null; S.funZ = 0; } });
    }).catch((err) => console.warn("game: fun.js", err));
  },
  exited: detach,
});
