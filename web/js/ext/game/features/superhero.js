// The superhero (owner 2026-12-25). G (or the pill) turns the mode on and off. Space tapped jumps, held takes off; in the air WASD glide at the
// present height by the view, Space up, C down, Shift boosts along the view, E lands; all keys let go, one hovers (hero/fly.js). Left mouse
// punches, right mouse kicks, held they charge; the right one in the air dives and stamps (hero/blow.js). Nothing harms the hero, nobody hit is hurt, heritage
// does not break and everything comes back (physics/rewind.js). The mouse looks without a button held (pointer lock) while the mode is on.
import { t } from "../../../i18n.js";
import { esc } from "../../../format.js";
import { Vector3 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { addKey, keyOf, keyName } from "../keys.js";
import { CAM } from "../logic.js";
import { peace } from "../social/combat.js";
import * as A from "../air.js";
import * as F from "../hero/fly.js";
import { blow, power } from "../hero/blow.js";
import { createPose, inAir, lying } from "../hero/pose.js";
import { createHeroFx } from "../hero/fx.js";
import { createCape } from "../hero/cape.js";

const group = () => t("Superhero"), HOLD = 0.25, FULL = 1.3, HITS = { punch: 0.11, kick: 0.15 }, LASTS = { punch: 0.42, kick: 0.5 }, WIND = { punch: [1.4, 2.8], kick: [1.4, 1.4] }; // s: Space held this long is a take-off, less a jump; a blow held this long is full; when it lands; how long it takes; m/s at most while he winds one up, walking and running
addKey({ action: "hero", default: "g", order: 80, group, label: () => t("Superhero on / off"), run: (S) => toggle(S) });
addKey({ action: "heroDown", default: "c", order: 81, group, label: () => t("Superhero: fly lower") });

const store = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
/** The strength level, 1 to 3: how one rises comes later. */
export const level = () => Math.max(1, Math.min(F.LEVELS.length, +store("vnciv-game-herolevel", 1) || 1));
const fresh = () => ({ held: new Set(), fly: null, up: 0, tilted: false, look: 0, charge: null, act: null, land: 0, pose: null, char: null, fx: null, cape: null, last: null });
/** He is seen as the hero: the flag and the bare head come and go with the costume, in the same picture (live.js costume). */
const dressed = (S) => { const ch = S.me?.userData?.char; return ch?.follow ? !!ch.worn : !!S.superhero; };
const able = (S) => S.superhero && !S.live?.car && !S.inside && !S.cafe && !S.dialogOpen() && !S.panelOpen();
const lock = (S) => { if (document.pointerLockElement !== S.canvas) S.canvas.requestPointerLock?.()?.catch?.(() => { if (S.hero) S.hero.free = true; }); }; // (free: no lock to be had: a drag looks round)

function toggle(S) {
  const H = S.hero ||= fresh();
  if (S.superhero && H.fly) { H.leaving = H.fly.landing = true; return; } // (down first)
  if (S.superhero) { const h = S.phys?.breach?.open(S.px, S.py, 0.3, S.feetZ || 0)?.H; if (h && !h.foot) { S.px = h.a[0] + h.t[0] * h.c + h.n[0]; S.py = h.a[1] + h.t[1] * h.c + h.n[1]; S.feetZ = 0; S.camT = null; } } // (in a room high up nobody but he gets out of: before the house)
  S.superhero = !S.superhero; H.leaving = false; H.held.clear(); H.charge = H.act = null; const V = S.livingData?.vitals; if (V) V.safeUntil = S.superhero ? Infinity : 0; // (social/combat.js applyDamage: no harm)
  S.el?.classList.toggle("gm-hero", S.superhero); pill(S); help(S, S.superhero);
  if (S.superhero) lock(S); else if (document.pointerLockElement === S.canvas) document.exitPointerLock();
  S.kick();
}
function pill(S) { const b = S.el?.querySelector(".gm-heropill"); if (b) { b.setAttribute("aria-pressed", String(!!S.superhero)); b.innerHTML = `<span>${esc(t("Superhero"))}</span><kbd>${esc(keyName(keyOf("hero")))}</kbd>`; } }
/** The keys, shown for a while on coming in. */
function help(S, on) {
  clearTimeout(S.hero.helpT); S.el?.querySelector(".gm-herohelp")?.remove(); if (!on || !S.el) return; const k = (a) => keyName(keyOf(a)), d = document.createElement("div"); d.className = "gm-herohelp"; d.setAttribute("role", "status");
  d.innerHTML = `<b>${esc(t("Superhero"))}</b><dl>${[[k("jump"), t("Hold to take off, then to climb")], [["forward", "left", "back", "right"].map(k).join(" "), t("Glide; the mouse steers")], [k("run"), t("Boost where you look")], [k("heroDown"), t("Go lower")], [k("use"), t("Touch down")], [t("Left mouse"), t("Punch; hold for more power")], [t("Right mouse"), t("Kick; hold for more power. In the air: dive and stamp")], [k("hero"), t("Leave superhero mode")]].map(([a, b]) => `<dt><kbd>${esc(a)}</kbd></dt><dd>${esc(b)}</dd>`).join("")}</dl>`;
  S.el.append(d); S.hero.helpT = setTimeout(() => d.remove(), 14000);
}

const alt = (S) => S.world.surface(S.px, S.py) + (S.feetZ || 0), top = (W) => (x, y) => Math.max(W.surface(x, y), W.water?.(x, y) ?? -Infinity);
/** Off the ground or the roof one stands on. */
function takeOff(S) {
  const b = S.leap?.b; S.hero.fly = F.flyer(S.px, S.py, S.swim ? top(S.world)(S.px, S.py) : S.world.surface(S.px, S.py) + (b?.z ?? S.feetZ ?? 0), S.ph, b?.vx || 0, b?.vy || 0, 9); S.flying = true; if (S.swim) { S.swim = false; S.sink = 0; }
  S.hero.fx?.burst(S.px, S.py, 2.4, 0.18); S.vel[0] = S.vel[1] = 0;
}
function touchDown(S, z) {
  const H = S.hero, f = H.fly, wl = S.world.water?.(S.px, S.py) ?? null, wet = wl != null && f.alt - wl < 0.3; H.fly = null; S.flying = false; S.air = false; S.pose = null; S.feetZ = wet ? 0 : z;
  if (wet) { S.swim = true; S.sink = 1; S.wl = wl; } if (S.leap) S.leap.b = { ...A.body(S.px, S.py), z: S.feetZ }; S.vel[0] = f.vx; S.vel[1] = f.vy;
  if (f.dive) stamp(S, f); else H.fx?.burst(S.px, S.py, 2, Math.min(0.5, f.fell / 40)); H.land = f.dive ? 0.75 : f.fell > 5 ? 0.4 : 0; if (f.fell > 12 && !f.dive) S.shake?.(0.1, 200);
  if (H.leaving) toggle(S);
}

// --- the blows --------------------------------------------------------------------------------------------------------
/** The unit way the player looks [east, north, up]; on foot no lower than a little down. */
function aim(S) { const e = S.hero.fly ? S.hero.look : Math.max(-0.15, Math.min(0.7, S.hero.look)), c = Math.cos(e); return [Math.sin(S.yaw) * c, Math.cos(S.yaw) * c, Math.sin(e)]; }
/** How far the view is turned from the way he faces (rad). */
const off = (S) => { const d = S.yaw - (S.face ?? S.ph); return Math.atan2(Math.sin(d), Math.cos(d)); };
function press(S, kind) { const H = S.hero; if (!able(S) || H.charge || H.act || H.fly?.dive) return; H.charge = { kind: H.fly && kind === "kick" ? "stamp" : kind, t: 0 }; S.kick(); }
function let_(S, kind) {
  const H = S.hero, q = H?.charge; if (!q || (kind === "punch") !== (q.kind === "punch")) return; H.charge = null; if (!able(S)) return; const c = Math.min(1, Math.max(0, (q.t - 0.2) / (FULL - 0.2)));
  if (q.kind === "stamp") { if (H.fly) { H.fly.dive = 38 + 30 * c; H.fly.c = c; } return; }
  H.act = { kind: q.kind, c, t: 0, done: false, walks: q.kind === "punch" && Math.abs(off(S)) < 0.8 }; // (a punch the way he goes is dealt walking; for a kick or to the side he stands)
}
/** The fist or the foot lands. */
function land(S, a) {
  const H = S.hero, W = S.world, d = aim(S), P = power(a.kind, a.c), p = [S.px + d[0] * 0.5, S.py + d[1] * 0.5, S.me.position.y + (a.kind === "kick" ? 0.95 : 1.25) + d[2] * 0.5];
  const got = H.last = blow(S, { p, dir: d, ...P }), k = 0.12 + 0.88 * a.c; H.fx?.gust(p, d, P.r, k);
  let kept = got === null; const reach = P.r + 0.6, g0 = W.floor(S.px, S.py), at = W.block.ray(p[0], p[1], p[2] - g0, p[0] + d[0] * reach, p[1] + d[1] * reach, p[2] - g0 + d[2] * reach, 0.15);
  const hit = got?.find((q) => q.kind === "wall"); if (hit) dusty(H, hit, k); // (the ray goes through the hole that has just been made)
  else if (got?.some((q) => q.kind === "glass" || q.kind === "shutter")) { const q = got.at(-1); if (q.kind === "shutter") H.fx?.sparks(...q.p, d[0], d[1], k); } else if (at < 1) { const q = p.map((v, i) => v + d[i] * reach * at), w = W.block.wall(q[0], q[1], 1.2); if (W.kept?.(q[0] + d[0] * 0.5, q[1] + d[1] * 0.5)) kept = true; H.fx?.wall(q, w?.nx ?? -d[0], w?.ny ?? -d[1], kept ? k * 0.3 : k); }
  if (a.c > 0.15 && S.me.position.y - top(W)(S.px, S.py) < 2.5) H.fx?.burst(S.px + d[0] * 1.4, S.py + d[1] * 1.4, P.r, a.c * 0.8, d);
  strewn(S, got, d, k); if (holy(W, hit)) kept = true; if (got?.length || at < 1) { S.hitStop?.(30 + 40 * a.c); S.shake?.(0.08 + 0.2 * a.c, 180 + 160 * a.c); } if (kept) bounce(S, d); scare(S, a.c);
}
/** The wall as the blow left it (physics/breach.js) gives off its dust. */
const dusty = (H, q, k) => H.fx?.wall(q.p, q.n[0], q.n[1], q.state === "kept" ? k * 0.3 : k, q.state === "hole" || q.state === "larger" ? q.w : 0, q.h);
const holy = (W, q) => q?.state === "kept" && !!W.kept?.(q.p[0] - q.n[0] * 0.5, q.p[1] - q.n[1] * 0.5); // (a wall may also hold because no hole can be shown in it: a measured front)
/** Sparks where metal was struck. */
function strewn(S, got, d, k) { for (const q of (got || []).slice(0, 5)) { const b = S.phys?.bikes && [...S.phys.bikes.values()].find((b) => b.id === q.id); if (b && /vehicle|motorbike|post|board/.test(b.K.kind)) S.hero.fx?.sparks([b.h.p[0] - d[0] * 0.5, -b.h.p[2] - d[1] * 0.5, b.h.p[1] + 0.6], d[0], d[1], k); } }
/** What is kept does not give: the hero does. */
function bounce(S, d) { const f = S.hero.fly; if (f) { f.vx = -d[0] * 9; f.vy = -d[1] * 9; } else { S.hero.act = null; S.shake?.(0.16, 260); } if (!S.hero.told) { S.hero.told = true; S.toast(t("Heritage and state buildings are never damaged")); } }
const scare = (S, c) => S.livingData?.world?.bus?.emit({ type: "EXPLOSION", x: S.px, y: S.py, actorId: S.myId || "me", severity: 0.25 + 0.5 * c, radius: 10 + 22 * c }, Date.now()); // (who is near runs off)
function stamp(S, f) {
  const P = power("stamp", f.c || 0, f.fell), k = (P.J - 1e5) / 5e5, W = S.world; S.hero.last = blow(S, { p: [S.px, S.py, top(W)(S.px, S.py) + 0.4], dir: null, ...P });
  S.hero.fx?.burst(S.px, S.py, P.r, 0.45 + 0.55 * k, null, !S.feetZ && !W.kept?.(S.px, S.py)); strewn(S, S.hero.last, [0, 0], k); S.shake?.(0.2 + 0.2 * k, 380); S.hitStop?.(50); scare(S, 0.5 + k / 2);
}

const H1 = new Vector3(), H2 = new Vector3(), MID = new Vector3();
register("feature", {
  id: "superhero", order: 4,
  open: (S) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "gm-btn gm-heropill"; b.dataset.act = "hero"; S.el.append(b); pill(S);
    const H = S.hero = fresh(), o = { signal: S.gone.signal }, KIND = { 0: "punch", 2: "kick" };
    addEventListener("keyup", (e) => { const k = e.key.toLowerCase(); if (k === keyOf("jump")) { H.held.delete("up"); H.up = 0; } if (k === keyOf("heroDown")) H.held.delete("down"); }, { capture: true, ...o });
    addEventListener("blur", () => { H.held.clear(); H.up = 0; H.charge = null; }, o);
    document.addEventListener("mousemove", (e) => {
      if (!S.superhero || document.pointerLockElement !== S.canvas) return;
      S.yaw += e.movementX * 0.0025; S.pitch = Math.max(H.fly ? -1.1 : 0.02, Math.min(1.45, S.pitch + e.movementY * 0.002)); S.inputT = performance.now(); S.orbitT = S.inputT / 1000; S.kick();
    }, o);
    S.canvas.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse" || !KIND[e.button] || !S.superhero) return; if (document.pointerLockElement !== S.canvas && !H.free) return lock(S); press(S, KIND[e.button]); }, o); // (the first press only takes the mouse back)
    addEventListener("pointerup", (e) => { if (KIND[e.button]) let_(S, KIND[e.button]); }, { capture: true, ...o });
    addEventListener("pointermove", (e) => { if (H.charge && e.pointerType === "mouse") { if (!(e.buttons & 1)) let_(S, "punch"); if (!(e.buttons & 2)) let_(S, "kick"); } }, o); // (one button let go while the other is held sends no pointerup)
  },
  act: (S, a) => { if (a !== "hero") return; toggle(S); S.canvas.focus({ preventScroll: true }); return true; },
  key: (S, k) => {
    if (!S.superhero || S.live?.car || S.inside || S.cafe) return; const H = S.hero;
    if (k === keyOf("jump")) { H.held.add("up"); return H.fly ? true : undefined; } // (on the ground the jump goes on: features/jump.js)
    if (k === keyOf("heroDown")) { H.held.add("down"); return true; }
    if (H.fly && k === keyOf("use")) { H.fly.landing = true; return true; }
  },
  move: (S, dt) => {
    const H = S.hero; if (!S.superhero || !H) return;
    if (!H.fly && (H.act || (H.charge && (S.made || 0) < 0.3))) { S.face = (S.face ?? S.ph) + off(S) * (1 - Math.exp(-dt / 0.06)); S.ph = S.yaw; } // (round to where he aims: at once, but not in one picture)
    if (!H.fly) { H.up = H.held.has("up") ? H.up + dt : 0; if (H.up < HOLD) return; H.up = 0; takeOff(S); }
    const W = S.world, f = H.fly, ax = (a, b) => (S.keys.has(a) ? 1 : 0) - (S.keys.has(b) ? 1 : 0), [glide, fast] = F.LEVELS[level() - 1];
    if (Math.hypot(f.x - S.px, f.y - S.py) > 3) { f.x = S.px; f.y = S.py; } // (moved by the mode)
    const own = W.occupant?.(S.px, S.py, 0.4), x0 = S.px, y0 = S.py, floor = top(W), v0 = [f.vx, f.vy, f.vz];
    const end = F.step(f, { surface: floor, top: W.block.top, wall: W.block.wall, solidAt: (x, y, r, z) => W.solidAt(x, y, r, Math.max(z, 0.06), own, x0, y0) },
      { f: ax("f", "b"), r: ax("r", "l"), up: (H.held.has("up") ? 1 : 0) - (H.held.has("down") ? 1 : 0), boost: S.keys.has("run"), yaw: S.yaw, look: H.look || 0, glide, fast }, dt);
    let z = f.alt - W.surface(f.x, f.y); const to = W.shove?.({ x: f.x, y: f.y, r: 0.3, z0: z, z1: z + 1.7 }, (x, y) => !W.block.built(x, y, 0.3), null); if (to) { f.x += to[0]; f.y += to[1]; z = f.alt - W.surface(f.x, f.y); }
    S.px = f.x; S.py = f.y; S.ph = f.yaw; S.face = f.yaw; S.fresh = false; S.air = true; S.feetZ = z; S.pose = "fall"; S.inputT = performance.now();
    if (f.slam > F.SLAM) { // (into something at speed: a blow with the whole body, a wall gives off its dust)
      const n = Math.hypot(...v0) || 1, d = v0.map((v) => v / n), p = [f.x + d[0] * 0.6, f.y + d[1] * 0.6, f.alt + 0.9], w = W.block.wall(f.x, f.y, 1.4); H.last = blow(S, { p, dir: d, ...power("ram", 0, f.slam) });
      const hit = H.last?.find((q) => q.kind === "wall"); if (hit) dusty(H, hit, Math.min(1, f.slam / 40)); else if (w && w.h > z) H.fx?.wall([f.x - w.nx * w.d, f.y - w.ny * w.d, f.alt + 1], w.nx, w.ny, Math.min(1, f.slam / 40)); strewn(S, H.last, d, 0.5); S.shake?.(Math.min(0.25, f.slam / 160), 240); if (H.last === null || holy(W, hit)) bounce(S, d);
    }
    if (end === "landed") touchDown(S, z < 0.05 ? 0 : z);
    return W.surface(S.px, S.py) + (S.feetZ || 0);
  },
  /** After the figure is set down: its pose, and in the air it lies along its way and leans into the turn, about its hips. */
  frame: (S, dt) => {
    const H = S.hero, f = H?.fly, me = S.me; if (!me || !H) return; const V = S.livingData?.vitals; if (S.superhero && V) V.safeUntil = Infinity; peace.on = !!S.superhero;
    if (H.charge) { H.charge.t += dt; S.inputT = performance.now(); if (!able(S)) H.charge = null; }
    if (H.act) { const a = H.act; if (!a.walks && !f && !a.t && (S.made || 0) > 0.35 && (a.halt = (a.halt || 0) + dt) < 0.25) a.t = 0; else a.t += dt; /* (his feet come to stand first) */ if (!a.done && a.t >= HITS[a.kind]) { a.done = true; land(S, a); } if (a.t > LASTS[a.kind]) H.act = null; }
    if (H.land > 0) { H.land -= dt; if (!f && H.land < 0.35 && S.keys.size) H.land = 0; }
    const ch = me.userData?.char; if (ch && ch !== H.char) { H.char = ch; H.bare = false; H.pose = createPose(ch.object); H.play = (keep) => H.pose?.apply(keep); H.top = (L, I) => H.pose?.upper(L, I); }
    if (ch && !ch.wait && ch.follow && !!ch.hero !== !!S.superhero) { const want = (ch.hero = !!S.superhero); S.live?.costume(ch, S.lookCode(), want, () => S.superhero === want && S.me?.userData?.char === ch).catch((e) => { console.warn("hero's costume:", e.message); ch.worn = want; }); } // (the costume, with its own hat)
    if (H.pose) {
      const v = f ? Math.hypot(f.vx, f.vy, f.vz) : 0, base = f ? (f.dive ? "dive" : f.landing ? "sink" : inAir(f, F.LEVELS[level() - 1][0])) : null, on = S.superhero && !S.live?.car, bare = dressed(S) && !S.live?.car;
      const now = !on ? null : H.land > 0 ? "land" : H.act ? (H.act.t || H.act.walks ? H.act.kind : `${H.act.kind}Up`) : H.charge && H.charge.t > 0.08 && H.charge.kind !== "stamp" ? `${H.charge.kind}Up` : base; const goes = on && !f && !(H.land > 0) && (H.charge || H.act) && !(H.act && !H.act.walks && H.act.t) && (S.made || 0) > (H.goes ? 0.15 : 0.25); H.goes = goes; S.brace = !on || f ? null : H.land > 0.35 || (H.act && !H.act.walks) ? 0 : H.charge || H.act ? WIND[(H.charge || H.act).kind]?.[S.keys.has("run") ? 1 : 0] ?? null : null;
      if (on && !f && H.pose.shown && S.brace !== 0 && ch.follow?.g < 0.9 && S.keys.size) S.brace = 0.7; // (out of the stance into the gait: his feet are taken up first)
      H.pose.to(f && /^punch/.test(now) ? lying(now, f.lean) : now, H.act ? 0.045 : H.land > 0 ? 0.08 : 0.14, base, !f && !goes); ch.upper = f ? null : H.top; ch.steps = goes || (on && !f && !now && (ch.steps || S.made > 0.25)); H.pose.step(dt); ch.fist = !on ? null : now === "boost" ? [1, 1] : /^punch/.test(now || "") ? [0.8, 1] : null; if (H.bare !== bare) { H.bare = bare; ch.setHatVisible?.(!bare && !V?.hatOff); } // (fists: people/, a body with fingers; a hat does not fly)
      if (H.pose.shown) ch.doll ||= H.play; else if (ch.doll === H.play) { ch.doll = ch.upper = null; ch.steps = false; }
    }
    if (!f) { if (H.tilted) { me.rotation.x = me.rotation.z = 0; H.tilted = false; } return; }
    H.tilted = true; const hip = 0.95, y = me.rotation.y; me.rotation.set(f.lean, y, -f.bank, "YXZ"); const c = Math.cos(f.lean) * Math.cos(f.bank), l = Math.sin(f.lean) * hip;
    me.position.x -= Math.sin(f.yaw) * l; me.position.z += Math.cos(f.yaw) * l; me.position.y += hip * (1 - c) + F.bob(f);
  },
  camera: (S, dt) => {
    const H = S.hero, f = H?.fly, W = S.world, cam = W?.camera; if (!H || !cam) return;
    H.look = CAM.pitch - S.pitch; // (the view as it rests: level)
    if (f && !S.fp) {
      const low = -Math.asin(Math.max(0, Math.min(0.95, ((S.feetZ || 0) + 0.9) / Math.max(1, S.camD || 7)))); if (S.pitch < Math.max(-1.1, low)) S.pitch = Math.max(-1.1, low); // (the view from below, never from under the ground)
      cam.rotateX(0.12); /* (the figure stands below the middle) */ if (store("vnciv-game-heroroll", "1") !== "0" && !matchMedia("(prefers-reduced-motion: reduce)").matches) cam.rotateZ(-f.roll);
    } else if (!f && S.pitch < 0.02 && !S.fp) S.pitch = Math.min(0.02, S.pitch + dt * 1.5);
    const on = dressed(S) && !S.live?.car && !S.cafe && !S.inside && !S.swim; /* (the flag is not dragged through water) */ // (made and shown as nothing for a while after he comes in, so that the GPU has their programs when the mode is switched on: admit.js)
    if (H.W !== W) { H.fx?.dispose(); H.cape?.dispose(); H.fx = H.cape = null; H.W = W; H.warm = 8; }
    if (!H.fx && !W.gpu && (on || (H.wait = (H.wait || 0) + dt) > 3)) { H.fx = createHeroFx(W); H.cape = createCape(W); }
    if (!H.fx) return; if (!on && H.warm > 0) { H.warm -= dt; H.fx.warm(true); H.cape.warm(); return; } if (H.warm) { H.warm = 0; H.fx.warm(false); } if (!on && !H.busy) { H.cape.hide(); return; } H.busy = on || H.fx.busy(); cam.updateMatrixWorld();
    const v = f ? [f.vx, f.vy, f.vz] : [dt > 0 && H.at ? Math.max(-9, Math.min(9, (S.px - H.at[0]) / dt)) : 0, dt > 0 && H.at ? Math.max(-9, Math.min(9, (S.py - H.at[1]) / dt)) : 0, 0], sp = Math.hypot(...v); H.at = [S.px, S.py];
    if (H.char) H.char.fist = on && (H.charge || H.act || f && S.keys.has("run")) ? [1, 1] : null; if (on && H.char && !H.char.wait) H.cape.step(S, H.char, dt, v); else H.cape.hide();
    if (f && dt > 0) {
      const over = f.alt - top(W)(f.x, f.y); if (sp > 20) for (let i = sp * dt * 0.7 + Math.random(); i > 1; i--) H.fx.streak([f.x, f.y, f.alt + 1], v);
      if (over < 4 && sp > 10 && (H.dustT = (H.dustT || 0) + dt * sp) > 2) { H.dustT = 0; H.fx.burst(f.x - v[0] * 0.05, f.y - v[1] * 0.05, 1.6, 0.02, [-v[0] / sp, -v[1] / sp]); }
    }
    if (H.char) { const o = H.char.object, h = (n, q) => (o.getObjectByName(n)?.getWorldPosition(q) || q.copy(S.me.position)); H.fx.trail([h("foot_L", H1), h("foot_R", H2)], f && sp > 17 && S.keys.has("run") ? 1 : 0, dt, cam); }
    H.fx.step(dt, cam, MID.copy(S.me.position).setY(S.me.position.y + 1));
  },
  exited: (S) => { const H = S.hero; if (document.pointerLockElement === S.canvas) document.exitPointerLock(); S.superhero = S.flying = false; S.brace = null; peace.on = false; S.el?.classList.remove("gm-hero"); if (H) { if (H.char && H.char.doll === H.play) { H.char.doll = H.char.upper = null; H.char.steps = false; } H.fx?.dispose(); H.cape?.dispose(); Object.assign(H, { W: null, wait: 0, fly: null, fx: null, cape: null, char: null, pose: null, at: null, charge: null, act: null }); pill(S); help(S, false); } },
});
