// G5d: the living street around the player, wired from the finished streams.
//   * locals (G5a + G5b): the scene's walkers (world.js plans them as f(time, seed)) are drawn as rigged characters
//     (chars.js Crowd: the nearest few skinned and animated with planted feet, the rest baked poses, all scaled in at
//     the edge of the ring, and world.js's figures scaled out there: no pop). Each walker slot is a persona
//     (npc/persona.js makePersona(N, province, scene:slot)) whose job and age pick the figure (no talking since the cut
//     to the reference, owner 2026-12-08).
//   * traffic (world core): the scene's shared sim (core/sim.js on the core/roads OSM graph; the same agents as the 2D
//     map at this time) with the player's vehicle as an obstacle; world.js draws those within DRAW_R (alpha → scale
//     in/out) and keeps its own planned vehicles only beyond that ring.
//   * vehicles (G5c + G5a): parked motorbikes and cars at the kerb (drive/vehicle.js planParked), drawn near the player
//     as chars.js drivable models; E beside one gets on (the character mounts and plays ride / drive), E again (stopped)
//     gets off and leaves it parked.
// Nothing here owns the loop: mode.js calls frame() inside its 30 fps update.
import { loadChars, loadChar, character, vehicle, vehicleIds, mount, dismount, Crowd, hasClip, loadPart, DASH_LO, rig, charQuality } from "./chars.js";
import { lightAt } from "../../core/graph.js";
import { pedSignals } from "./world/place.js";
import * as heads from "./world/heads.js";
import { loadRoads, decodeRoads, DRIVEN } from "../../core/roads.js";
import { graphFor } from "../../core/simworker.js";
import { DT as SIM_DT } from "../../core/sim.js";
import { createSharedSim } from "../../core/simclient.js";
import { createVehicle, stepVehicle, stepLivingVehicle, attachLivingState, planParked, nearestParked, enter as enterParked, exit as exitParked, KINDS, toYaw } from "./drive/vehicle.js";
import { VEH } from "../street/mix.js";
import { VEHICLE_SPECS } from "./drive/specs.js";
import { makePersona } from "./npc/persona.js";
import { decodeLook, LOOK } from "./logic.js";
import { playerLayer } from "./pose.js";
import { hashStr as hash } from "../../core/util.js";
const LIFE3D = () => import("./life3d.js"); // (life at places: a lazy chunk with core/life and core/entities, fetched with the scene's data)

// m/s: a brisk city walk and a run (3D-4: 1.4 / 3.8, the clips' own speeds, felt slow at a block a minute); the figure
// keeps its feet planted at any speed (chars.js gaitClip: the clip and its timeScale follow the speed given)
export const WALK = 4.7, RUN = 9.3; // m/s, the player (owner 2026-12-06: the reference's pace); NPCs keep their own true speeds
/** m/s: the run key with fun mode on, and swimming [the walk key, the run key] (the reference's, measured on its own
 *  player state: 12.0 running in fun mode; 1.5 and 2.3 swimming). */
export const RUN_FUN = 12, SWIM = [1.5, 2.3];
/** The player's air clips' speed (people-fun's jump and fall: their loop at full speed read busier than the reference's). */
export const AIR_TS = { jump: 0.5, fall: 0.5 };
/** s: the player's cross-fade into, between and out of the air clips (most of a jump's frames are in a fade: at 0.15 s
 *  the arms swung 16° a frame from the jump's to the fall's; the reference's air moves 9–11° a frame at the 95th percentile). */
export const AIR_FADE = 0.3;
/** s: the cross-fade into the landing roll (chars.py "roll"): done before its spin starts (0.07 s in); a longer fade blended
 *  the upturned hips with the gait's and the head flipped 53° in a frame. */
export const ROLL_FADE = 0.06;
/** The player's stop (figure stopTau): the body comes to rest at the next of these phases of the shared gait cycle (every
 *  half cycle; measured per stride: a walk's [0] below `fast` m/s, a run's [1]), the deceleration's time constant range
 *  (s; logic.js TAU 0.083 the start's) and the share of the time to that phase. The stance foot's slide at a stop, the
 *  mean of six stops at different phases (regress 258): walk 31.8 → 21.9 cm, 9.3 m/s 31.8 → 27.8, 12 m/s 39.9 → 31.5.
 *  tau ≤ 0.09 s keeps the body's way (v × tau) at the reference's: from the key's release to rest it goes 0.36–0.60 m
 *  walking, 0.71 m at 9.5 m/s, 1.49 m at 12 (its recordings, desktop-ref-walk / walk_nofun / run9 / run); ours ≤ 0.42 /
 *  0.84 / 1.08 m (a 0.2 s cap went 1.4 m from 9.3 m/s: regress 250 holds it under 1 m). */
export const STOP = { phase: [0.125, 0], fast: 7, tau: [0.06, 0.09], k: 1 };
/** [walk, run] m/s for a character: the elder's stooped walk_old clip (0.7 m/s) reads plausibly only up to ~1.6 m/s and
 *  has no run, so an elder figure walks at most 1.6 and never runs; everyone else WALK / RUN (RUN_FUN with fun mode on). */
export const paceOf = (id, fun = false) => (id === "elder" ? [1.6, 1.6] : [WALK, fun ? RUN_FUN : RUN]);
const PAINTS = ["#c0392b", "#e6b422", "#2e86c1", "#1e8449", "#f5f0e6", "#7d3c98", "#e67e22", "#d9667a", "#6d8f6a", "#3f7cc0"];
const BODY_L = 1.7; // m: the ridden bicycle's length (the catalog's xe đạp), nose to tail
const TROU = ["#2f3a4f", "#3b4f74", "#24242a", "#f5f0e6", "#6b5a45", "#2a2622"];

/** The rigged figure for a persona (a stated drawing rule: age group, then job; the rest by its look seed). */
export function charFor(p) {
  if (!p) return "man";
  if (p.group === "child") return p.look % 3 === 0 ? "school_boy" : "child";
  if (p.group === "elderly") return p.look % 2 ? "elder_m" : "elder";
  const f = p.look % 2; // (the look seed, not a persona attribute)
  const j = {
    farmer: f ? "farmer_f" : "farmer",
    fisher: f ? "farmer_f" : "fisherman",
    trader: f ? "vendor_ganh" : "vendor",
    office: f ? "office_f" : "office",
    teacher: f ? "office_f" : "office",
    doctor: "office",
    factory: f ? "worker" : "guard",
    worker: p.look % 3 === 0 ? "porter" : "worker",
  }[p.job];
  return j || (p.look % 7 === 0 ? (f ? "student_aodai" : "aodai") : f ? "woman" : "man");
}
export const paintsFor = (p) => [PAINTS[(p?.look >>> 3) % PAINTS.length], TROU[(p?.look >>> 7) % TROU.length]];
const NPC_SKINS = [...LOOK.skin, "#ebc095", "#d5ab7c", "#c38e63", "#9b6746"]; // warm / olive / tan Vietnamese undertone variants
/** A local's skin tone: one of the warm/olive/tan tones by its look seed (no ethnic or regional rule). */
export const skinFor = (p) => (p ? NPC_SKINS[(p.look >>> 11) % NPC_SKINS.length] : null);
const HATS = [null, "hat_nonla", "hat_helmet", "hat_cap"]; // LOOK.hat → chars.js hat props
const HAIRS = [
  "short", "long", "bun", "curly", "shaved",
  "bob", "ponytail", "twin_braids", "topknot", "undercut",
  "side_part", "layered_long", "pixie", "slick_back", "bangs_long", "wavy_mid",
]; // LOOK.hair → chars.js hair styles
const FEM_HAIR = new Set([1, 2, 5, 6, 7, 11, 12, 14, 15]);
/** The player's figure from the look code: outfit (and hair for the plain ones) → character; colour → paint A; hair,
 * hat, skin tone and build → the character's options. */
export function lookChar(code) {
  const L = decodeLook(code);
  const f = FEM_HAIR.has(L.hair); // long / feminine styles: the f1 body
  const id = ["aodai", f ? "farmer_f" : "farmer", f ? "woman" : "man", f ? "office_f" : "office", f ? "woman" : "man"][L.outfit] || "man";
  return {
    id, paints: [LOOK.colour[L.colour], L.bottom ? LOOK.bottom[L.bottom] : id === "aodai" ? "#f7f3ea" : TROU[L.build % TROU.length]],
    hair: HAIRS[L.hair], hat: HATS[L.hat] ?? null, skin: LOOK.skin[L.skin], build: L.build, hairColor: L.hairc ? LOOK.hairc[L.hairc] : null,
  };
}

export function createLive(S) {
  let life = null, vehmix = null, schools = null, places = null;
  let ready = null, N = null, crowd = null, sim = null, graph = null, parked = [], docked = [], parkedAt = null, mine = null, members = new Map();
  const FAR = 150, DRAW_R = 450, nearAgents = [];
  const shown = new Map(); // parked id → {obj, kind}
  const pools = new Map(); // kind → [vehicle objects]
  let car = null, world = null, C = null, gen = 0, npcOverrides = null;
  const hiddenAgents = new Map(); // stolen AI traffic ids -> expiry timestamp ms

  /** The crowd library (chars.js loadChars) and npc.json; with a look code also that figure's LOD0 (loadChar), so
   * figure(code) can make it. → true when ready. */
  async function init(code, again = false) {
    const joined = !!ready;
    ready ??= Promise.all([loadChars(), fetch(new URL("data/game/npc.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null)])
      .then(([lib, n]) => { N = n; if (!lib) ready = null; return !!lib; }); // (a failed load is tried again on the next call)
    const ok = await ready;
    // a call that joined a load which then failed (asked while it was still pending, e.g. once the network is back)
    // tries once on its own instead of returning that load's false
    if (!ok && joined && !again) return init(code, true);
    return ok && (code == null || loadChar(lookChar(code).id));
  }
  /** A new scene: crowd, road graph (idle), traffic, parked vehicles. */
  async function onWorld(w, scene) {
    drop();
    const my = ++gen; // (after drop(): it bumps gen too)
    world = w; C = scene;
    if (C.occupier_built) return; // Hoàng Sa: no locals, traffic or parked vehicles among the structures built under the occupation
    docked = (w.space?.dockedBoats || []).map((b) => ({ ...b, rideable: true }));
    if (docked.length) parked = [...docked];
    if (!(await init()) || my !== gen) return;
    if (docked.length) drawParked();
    const isClean = charQuality() === "clean";
    crowd = new Crowd(w.scene, { near: isClean ? 10 : 28, nearR: isClean ? 30 : 45, farR: FAR, frames: 8, lod2R: 70, shadows: true,
      renderer: w.renderer?.isWebGLRenderer ? w.renderer : null, cell: [48, 96] }); // (impostors beyond lod2R; WebGPU: LOD2 meshes)
    w.cutCrowd(FAR);
    const get = (f) => fetch(new URL(`data/${f}`, document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    let L3;
    [vehmix, schools, places, L3] = await Promise.all([vehmix ?? get("vehmix.json"), schools ?? get("schools.json"), places ?? get("life_places.json"), LIFE3D().catch((e) => console.warn("life3d: not loaded", e))]);
    if (my !== gen) return;
    life = L3?.createLife({ world: w, C, crowd, vehmix, schools, places, ms: S.hourMs?.() ?? null }); // (core/life: groups at the parks, lakes, markets, pagodas and shop fronts)
    w.setPeopleSolid?.(life ? (x, y, r, fx, fy) => life.strollerAt(x, y, r, fx, fy) : null); // (the groups' strollers: solid to the player)
    const idle = globalThis.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 1500 }) : (f) => setTimeout(f, 50);
    // the world core's OSM road graph (one-way streets, turn restrictions, mapped lights, maxspeed) for the roads the
    // scene draws (classes 0–4); the scene's own rows when the file is missing
    const core = C.coreRoads ? decodeRoads(C.coreRoads.doc, DRIVEN) : await loadRoads(C.id, { base: new URL("data/core/roads/", document.baseURI).href, keep: DRIVEN }); // (the scene's file, fetched once by mode.js)
    if (my !== gen) return;
    idle(() => {
      if (my !== gen) return;
      const t0 = performance.now();
      graph = graphFor({ core, roads: C.roads || [], half: C.half_m }); // (the 2D map's sim builds the same: core/simworker.js)
      S.stats.graphMs = Math.round(performance.now() - t0);
      w.setSignals?.(pedSignals(graph, lightAt)); // (zebra crossers walk on the pedestrian phase: the same graph the sim drives, worker or not)
      w.setLightGraph?.(graph, heads); // (the traffic lights drawn on the same graph: systems/signals.js)
      // the world core's shared sim (core/sim.js): the scene's whole traffic, the same as the 2D map shows at this time;
      // drawn here within DRAW_R of the player (the old illustrative background vehicles beyond)
      sim = createSharedSim({ scene: C.id, tourist: C.id === "hn", doc: core?.doc, roads: C.roads || [], half: C.half_m, graph }); // (a Web Worker when it can: core/simclient.js)
      w.setTraffic(nearAgents, DRAW_R);
      const warm = () => { if (my === gen && sim && !sim.advance(Date.now() / 1000, 30)) idle(warm); }; // catch up in idle slices
      warm();
    });
  }
  function drop() {
    gen++;
    life?.dispose(); life = null;
    crowd?.dispose(); crowd = null; members.clear();
    for (const s of shown.values()) s.obj.dispose();
    for (const list of pools.values()) for (const o of list) o.dispose();
    shown.clear(); pools.clear();
    if (car) { car.v.dispose(); car = null; }
    sim?.close(); sim = null; graph = null; parked = []; docked = []; parkedAt = null; mine = null; hiddenAgents.clear();
    world?.setTraffic?.(null); world?.setRide?.(null);
    world = null; C = null; // (the released scene is not kept alive by these closures: mode.release)
  }

  // --- the player's figure --------------------------------------------------------------------------------------------
  /** A rigged figure with the avatar() interface (userData.anim(dt, 0..1, run), dispose), or null until init(code)
   * resolved. While its LOD0 streams in, the same character's LOD1 (the crowd's, already loaded): one person, one
   * design, never the procedural chibi among the rigged crowd (the mode swaps LOD0 in when it lands). own: the player's
   * figure (close-range face), else another player's (a local's). */
  function figure(code, own = true) {
    const { id, ...opt } = lookChar(code), c = character(id, opt) || character(id, { ...opt, lod: 1 });
    if (!c) return null;
    if (own) c.face(true); // (the player's own figure and the dialog preview: close-range face, real quality only; LOD1 has none)
    const o = c.object;
    o.userData.char = c; o.userData.top = c.top;
    const pace = paceOf(id);
    // f (the player's own figure, mode.js): {v: its true speed (m/s), pose: a clip in place of the gait (fun mode's air
    // poses, swimming: fun.js poseOf), rate: that clip's speed (m/s) to keep its stroke with the ground}; a pose clip
    // not yet loaded keeps the gait: people-fun (the poses, the glider, the dash) is fetched at the first pose or the first
    // run past the sprint (fun mode's). Others: k 0..1 of their walk or run pace.
    // f.crouch (0..1, a charge held), f.wall (-1..1, a wall run: the wall's side): the player's runtime layer (pose.js).
    // The air clips (jump, fall) play at AIR_TS: their arms' loop at full speed read busy, more than the reference's.
    let asked = false, lay = null;
    o.userData.anim = (dt, k, run, f = null) => {
      if (!asked && (f?.pose || f?.v > DASH_LO)) { asked = true; loadPart("people-fun"); }
      if (!o.userData.seated) {
        if (f?.pose && hasClip(f.pose)) { const a = c.play(f.pose, f.pose === "roll" ? ROLL_FADE : AIR_FADE); a.timeScale = f.rate ? Math.max(0.5, f.v / f.rate) : AIR_TS[f.pose] ?? 1; }
        else c.move(f ? f.v : k * pace[run ? 1 : 0], f ? AIR_FADE : 0.25);
      }
      if (f && own) { c.layer = lay ??= playerLayer(c, rig()); Object.assign(lay.st, { v: f.v || 0, pose: o.userData.seated ? "seat" : f.pose && hasClip(f.pose) ? f.pose : null, crouch: f.crouch || 0, wall: f.wall || 0, living: f.living || null, dt }); }
      c.update(dt);
    };
    // the stop's time constant (mode.js glide on release): the body's remaining way, v × tau, ends as the gait reaches its
    // next feet-under-the-body phase (STOP.phase, every half cycle), within STOP.tau; no gait playing: the default
    o.userData.stopTau = (v) => {
      const a = c.mix && [...c.mix].find((x) => x.isRunning() && x.timeScale > 0 && x.weight > 0.3 && x.getClip().duration > 0.3 && /walk|run|sprint|dash/.test(x.getClip().name));
      if (!a) return null;
      const d = a.getClip().duration, ph = (a.time / d) % 1, hz = a.timeScale / d, left = (((STOP.phase[v < STOP.fast ? 0 : 1] - ph) % 0.5) + 0.5) % 0.5;
      return Math.max(STOP.tau[0], Math.min(STOP.tau[1], (left / hz) * STOP.k));
    };
    o.userData.dispose = () => c.dispose();
    return o;
  }

  // --- each frame -------------------------------------------------------------------------------------------------------
  const ws = [];
  function frame(dt, clock, eye) {
    if (!world || !crowd) return;
    const c0 = performance.now();
    if (sim) {
      // (the ridden body grown by how far it moves in one of the sim's fixed steps: the sim sees it only at its steps, and a
      // bicycle backing off a bump drove into a motorbike's path between two of them)
      const obst = [car ? { x: car.st.x, y: car.st.y, v: car.st.v, r: Math.max(KINDS[car.st.kind].r, BODY_L / 2) + Math.abs(car.st.v) * SIM_DT } : { x: S.px, y: S.py, v: 0, r: 0.6 }, ...(world.crossers?.() || [])]; // (and the walkers on a zebra)
      sim.advance(Date.now() / 1000, 6, obst); // (a joining view catches up in slices of a few ms)
      nearAgents.length = 0;
      const nowMs = Date.now();
      for (const [aid, exp] of hiddenAgents) if (nowMs > exp) hiddenAgents.delete(aid);
      for (const a of sim.agents) if (!hiddenAgents.has(a.id) && Math.abs(a.x - S.px) < DRAW_R && Math.abs(a.y - S.py) < DRAW_R) nearAgents.push(a);
      S.stream?.detail?.agents(S.px, S.py, Date.now() / 1000, 4, obst, nearAgents, DRAW_R); // C14: the street tiles' own sims off the square
      S.stats.simMs = (S.stats.simMs || 0) * 0.95 + (performance.now() - c0) * 0.05; // (main-thread traffic ms per frame)
      if (!parkedAt || Math.hypot(S.px - parkedAt[0], S.py - parkedAt[1]) > 300) {
        parkedAt = [S.px, S.py];
        parked = planParked(graph, hash(C.id) + Math.round(S.px / 300) * 31 + Math.round(S.py / 300), { near: { x: S.px, y: S.py }, radius: 260, cap: 120, ok: (x, y) => !world.block.hit(x, y, 1.2), space: world.space, size: (k) => life?.trueSize?.(`vehicle.${KINDS[k].bike ? "motorbike" : "car"}.${k}`) });
        const trikes = parked.filter((p) => KINDS[p.kind]?.bike);
        if (trikes[0]) Object.assign(trikes[0], { kind: "xichlo", rideable: true });
        if (trikes[1]) Object.assign(trikes[1], { kind: "bagac", rideable: true });
        parked.push(...docked);
        if (mine) parked.push(mine);
      } // (the player's own bike stays where it was left) // (sized by the catalog, on the ground no trunk, post, shop row or life group holds)
      drawParked();
    }
    // locals: positions from world.js, figures by persona
    const list = world.walkers(clock);
    ws.length = 0;
    for (const w of list) {
      if (w.x > 9e4) continue;
      let m = members.get(w.i);
      if (!m) {
        const p = N && S.C?.state_abbr ? makePersona(N, S.C.state_abbr, `${C.id}:${w.i}`) : null;
        m = crowd.add({ char: charFor(p), paints: paintsFor(p), skin: skinFor(p) });
        m.persona = p; members.set(w.i, m);
      }
      const ov = npcOverrides?.get(`npc_${w.i}`) || npcOverrides?.get(w.i);
      if (ov) {
        m.x = ov.x; m.y = world.surface(ov.x, ov.y) + (ov.z || 0); m.z = -ov.y;
        m.yaw = ov.yaw ?? (w.h + Math.PI / 2); m.speed = ov.speed ?? 0; m.clip = ov.clip ?? null;
      } else {
        m.x = w.x; m.y = world.surface(w.x, w.y); m.z = -w.y; m.yaw = w.h + Math.PI / 2; m.speed = w.v; m.clip = w.clip || null;
      }
      ws.push(w);
    }
    life?.update(S.px, S.py, S);
    crowd.update(dt, eye);
    for (const [idx, m] of members) {
      if (!m.c?.object) continue;
      const ov = npcOverrides?.get(`npc_${idx}`) || npcOverrides?.get(idx);
      const tgt = ov?.down ? 1 : 0;
      m._downW = (m._downW || 0) + (tgt - (m._downW || 0)) * Math.min(1, dt * 12);
      const obj = m.c.object;
      if (m._downW > 1e-3) {
        obj.rotation.order = "YXZ";
        obj.rotation.set(-Math.PI * 0.45 * m._downW, m.ry ?? m.yaw, 0.14 * m._downW);
        obj.position.y += 0.14 * m._downW;
      } else if (ov?.attackT > 0) {
        obj.rotation.order = "YXZ";
        obj.rotation.set(0.22 * Math.sin(ov.attackT * Math.PI), m.ry ?? m.yaw, 0);
      } else if (obj.rotation.x || obj.rotation.z) {
        obj.rotation.set(0, m.ry ?? m.yaw, 0);
      }
    }
    S.costLive = (S.costLive || 0) * 0.95 + (performance.now() - c0) * 0.05;
  }
  function drawParked() {
    const cap = 14, near = parked.map((p) => [Math.hypot(p.x - S.px, p.y - S.py), p]).filter((a) => a[0] < 90).sort((a, b) => a[0] - b[0]).slice(0, cap);
    const keep = new Set(near.map((a) => a[1].id));
    for (const [id, s] of shown) if (!keep.has(id)) { s.obj.object.removeFromParent(); (pools.get(s.kind) || pools.set(s.kind, []).get(s.kind)).push(s.obj); shown.delete(id); }
    for (const [, p] of near) {
      let s = shown.get(p.id);
      if (!s) {
        const obj = pools.get(p.kind)?.pop() || vehicle(p.kind, { paint: PAINTS[hash(p.id) % PAINTS.length] });
        if (!obj) continue;
        s = { obj, kind: p.kind }; shown.set(p.id, s); world.scene.add(obj.object);
      }
      const y = KINDS[p.kind]?.watercraft ? (world.water?.(p.x, p.y) ?? world.surface(p.x, p.y)) : world.surface(p.x, p.y);
      s.obj.object.position.set(p.x, y, -p.y); s.obj.object.rotation.set(0, p.h + Math.PI / 2, 0);
    }
  }

  // --- vehicles ---------------------------------------------------------------------------------------------------------
  const rideables = () => parked.filter((p) => p.rideable || p === mine);
  const nearVehicle = (x, y) => (car ? null : nearestParked(rideables(), x, y, 4.5));
  // Find nearest parked vehicle (including own bike `mine`) or slow AI traffic agent for GTA-style mounting/hijacking
  const mapTrafficKind = (idx) => {
    const id = VEH[idx]?.id || "scooter";
    if (id === "bicycle" || id === "xichlo") return id;
    if (id === "underbone" || id === "sport" || id === "delivery" || id === "cargo") return "underbone";
    if (id === "scooter" || id === "escooter") return "scooter";
    if (id === "suv" || id === "mpv" || id === "pickup") return "suv";
    if (id === "bus" || id === "coach" || id === "boxtruck" || id === "container") return "bus";
    return "sedan";
  };
  function nearAnyVehicle(x, y, maxD = 4.5) {
    if (car) return null;
    if (mine && parked.includes(mine) && Math.hypot(mine.x - x, mine.y - y) <= Math.min(2.5, maxD)) {
      return { kind: "parked", item: mine, vehKind: mine.kind, x: mine.x, y: mine.y };
    }
    let best = null, bd = maxD;
    for (const p of parked) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = { kind: "parked", item: p, vehKind: p.kind, x: p.x, y: p.y }; }
    }
    for (const a of nearAgents) {
      if (Math.abs(a.v || 0) > 6.5) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bd) { bd = d; best = { kind: "traffic", item: a, vehKind: mapTrafficKind(a.kind), x: a.x, y: a.y }; }
    }
    return best;
  }
  /** Get on the parked vehicle / moored boat p (E beside it): → true. me = the player's rigged figure. */
  function getOn(p, me, opts = {}) {
    const c = me?.userData.char;
    if (!c || !p) return false;
    const st = enterParked(parked, p);
    if (!st) return false;
    if (p.health) st.health = p.health;
    attachLivingState(st);
    const wasMine = p === mine;
    if (wasMine) mine = null; // (ridden: it moves with the player)
    const di = docked.indexOf(p);
    if (di >= 0) docked.splice(di, 1);
    const s = shown.get(p.id);
    const hasModel = (k) => vehicleIds().includes(k);
    const isBoat = !!KINDS[p.kind]?.watercraft;
    const visualKind = hasModel(p.kind) ? p.kind : (isBoat ? null : (KINDS[p.kind]?.bike ? "bicycle" : "sedan"));
    const obj = s?.obj || (visualKind ? vehicle(visualKind, { paint: PAINTS[hash(p.id) % PAINTS.length] }) : null);
    if (!obj) {
      parked.push(p);
      if (di >= 0) docked.push(p);
      if (wasMine) mine = p;
      return false;
    }
    if (s) shown.delete(p.id);
    if (!s) world.scene.add(obj.object);
    obj.object.rotation.order = "YXZ";
    mount(c, obj); me.userData.seated = true;
    car = { st, v: obj, mine: p.mine, rideable: !!p.rideable, docked: di >= 0, living: !!opts.living, id: p.id || `p_${Date.now()}` };
    place();
    return true;
  }
  /** Hijack a nearby AI traffic agent's vehicle: hides the rail agent and spawns a drivable instance. */
  function hijackTraffic(agent, me) {
    const c = me?.userData.char;
    if (!c || !agent || car) return null;
    const kind = mapTrafficKind(agent.kind);
    const visualKind = vehicleIds().includes(kind) ? kind : (KINDS[kind]?.bike ? "bicycle" : "sedan");
    const obj = vehicle(visualKind, { paint: PAINTS[hash(String(agent.id)) % PAINTS.length] });
    if (!obj) return null;
    world.scene.add(obj.object);
    obj.object.rotation.order = "YXZ";
    const st = attachLivingState(createVehicle(kind, agent.x, agent.y, agent.h));
    st.v = Math.min(4, Math.abs(agent.v || 0));
    mount(c, obj); me.userData.seated = true;
    hiddenAgents.set(agent.id, Date.now() + 60000);
    car = { st, v: obj, mine: false, rideable: true, docked: false, living: true, id: `ai_${agent.id}` };
    place();
    return { car, kind, agent };
  }
  /** Eject or bail out from the current vehicle at ANY speed (keeps damaged vehicle parked on the street). */
  function eject(me) {
    if (!car) return null;
    const st = car.st, vid = car.id, wasMine = car.mine;
    const isBoat = !!KINDS[st.kind]?.watercraft;
    const w = (KINDS[st.kind]?.r || 1) * 0.6 + 0.9;
    const hitFn = isBoat ? ((x, y, r) => world.block.hit(x, y, r) || !!world.space?.wet?.(x, y)) : world.block.hit;
    let ex = st.x, ey = st.y;
    for (const [ox, oy] of [[0.5, w], [0.5, -w], [-w - 1, 0], [0, 0]]) {
      const cx = st.x + Math.cos(st.h) * ox - Math.sin(st.h) * oy;
      const cy = st.y + Math.sin(st.h) * ox + Math.cos(st.h) * oy;
      if (!hitFn || !hitFn(cx, cy, 0.4)) { ex = cx; ey = cy; break; }
    }
    const pk = { id: wasMine ? "mine" : vid, kind: st.kind, x: st.x, y: st.y, h: st.h, mine: wasMine, rideable: car.rideable, docked: car.docked, health: st.health };
    parked.push(pk);
    if (wasMine) mine = pk;
    if (car.docked) docked.push(pk);
    if (me?.userData.char) { dismount(me.userData.char, world.scene); me.userData.seated = false; }
    car.v.dispose();
    car = null;
    world.setRide?.(null);
    drawParked();
    return { x: ex, y: ey, yaw: toYaw(st.h), st, parkedEntry: pk };
  }
  /** B (owner 2026-12-06): the player's own bicycle, parked beside them at (x, y) facing yaw (the walking code's), on
   *  ground nothing holds (beside, else the other side, else ahead); a second call brings it again. → the parked
   *  entry, or null (on a vehicle, or no free ground near). */
  function callBike(x, y, yaw) {
    if (car) return null;
    if (mine) { parked.splice(parked.indexOf(mine), 1); const s = shown.get(mine.id); if (s) { s.obj.object.removeFromParent(); (pools.get(s.kind) || pools.set(s.kind, []).get(s.kind)).push(s.obj); shown.delete(mine.id); } mine = null; }
    const rx = Math.cos(yaw), ry = -Math.sin(yaw), fx = Math.sin(yaw), fy = Math.cos(yaw);
    for (const [a, b] of [[1.3, 0], [-1.3, 0], [0, 2], [1.3, 1.5], [-1.3, 1.5]]) {
      const px = x + rx * a + fx * b, py = y + ry * a + fy * b;
      if (world.block.hit(px, py, 0.7) || world.solid?.(px, py, 0.6)) continue;
      mine = { id: "mine", kind: "bicycle", x: px, y: py, h: Math.PI / 2 - yaw, mine: true };
      parked.push(mine);
      drawParked();
      return mine;
    }
    return null;
  }
  /** The player's own bicycle where it stands (null: none called, or being ridden). */
  const myBike = () => mine;
  /** Get off (E, only when nearly stopped): → {x, y, yaw} or null (still moving). */
  function getOff(me) {
    if (!car) return null;
    const st = car.st, isBoat = !!KINDS[st.kind].watercraft;
    const out = exitParked(parked, st, isBoat ? ((x, y, r) => world.block.hit(x, y, r) || !!world.space?.wet?.(x, y)) : world.block.hit);
    if (!out) return null;
    const parkedEntry = parked[parked.length - 1];
    if (car.mine) { mine = parkedEntry; Object.assign(mine, { id: "mine", mine: true }); } // (left where the player got off)
    else if (car.rideable) { parkedEntry.rideable = true; if (car.docked) docked.push(parkedEntry); }
    if (me?.userData.char) { dismount(me.userData.char, world.scene); me.userData.seated = false; }
    car.v.dispose();
    car = null;
    world.setRide?.(null);
    return { ...out, st, parkedEntry };
  }
  /** A new figure for the player while on the vehicle (a look change): it takes the seat. */
  function remount(me) {
    if (!car || !me?.userData.char) return false;
    mount(me.userData.char, car.v); me.userData.seated = true;
    return true;
  }
  const ride = { x: 0, y: 0, h: 0, len: BODY_L, w: 0.6, alpha: 1 }; // (the ridden body the walkers step out of: world.js setRide)
  function place(gy) {
    const st = car.st, o = car.v.object, K = KINDS[st.kind], dyn = st.dyn;
    ride.x = st.x; ride.y = st.y; ride.h = st.h; world.setRide?.(ride);
    const baseY = gy ?? (K.watercraft ? (world.water?.(st.x, st.y) ?? ground(st.x, st.y)) : ground(st.x, st.y));
    o.position.set(st.x, baseY + (st.bob || 0), -st.y);
    o.rotation.set(-(dyn?.pitch || 0), st.h + Math.PI / 2, (K.bike ? st.lean : 0) + (dyn?.tipRoll || 0) + (st.roll || 0));
  }
  let ground = (x, y) => world.surface(x, y); // (world.js surface: on the carriageway, the kerb or the sidewalk as drawn)
  /** One driving step (input from vehicle.keyInput / touchInput) → events. */
  function drive(dt, input, opts = {}) {
    if (!car) return [];
    if (opts.ground) ground = opts.ground;
    const isBoat = !!KINDS[car.st.kind].watercraft;
    const off = graph && S.stream?.detail && (Math.abs(car.st.x) > C.half_m || Math.abs(car.st.y) > C.half_m); // C14: off the square, the street tiles' roads too
    const own = world.occupant?.(car.st.x, car.st.y, KINDS[car.st.kind].r * 0.6); // (never into a thing; out of one it is in)
    const st0 = car.st, E = Math.max(0, BODY_L / 2 - KINDS[st0.kind].r * 0.6), c = Math.cos(st0.h) * E, s = Math.sin(st0.h) * E;
    const ends = (x, y, r) => !!world.bodyAt?.(x + c, y + s, r, st0.x + c, st0.y + s) || !!world.bodyAt?.(x - c, y - s, r, st0.x - c, st0.y - s);
    const others = isBoat
      ? parked.filter((p) => KINDS[p.kind]?.watercraft).slice(0, 60).map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, r: KINDS[p.kind]?.r || 1, mass: VEHICLE_SPECS[p.kind]?.mass || 350, v: 0 }))
      : [
          ...parked.filter((p) => !KINDS[p.kind]?.watercraft).slice(0, 120).map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, r: KINDS[p.kind]?.r || 1, mass: VEHICLE_SPECS[p.kind]?.mass || 500, v: 0 })),
          ...nearAgents.slice(0, 60).map((a) => {
            const k = mapTrafficKind(a.kind);
            return { id: `t_${a.id}`, kind: k, x: a.x, y: a.y, h: a.h, r: KINDS[k]?.r || 1, mass: VEHICLE_SPECS[k]?.mass || 1200, v: a.v || 0 };
          }),
        ];
    const water = opts.water ?? (isBoat ? ((x, y) => (world.space?.wet?.(x, y) ?? (world.water?.(x, y) != null))) : null);
    const stepFn = car.living ? stepLivingVehicle : stepVehicle;
    const ev = stepFn(car.st, input, dt, {
      graph: isBoat || opts.free ? null : off ? { near: (x, y, d) => graph.near(x, y, d) || S.stream.detail.nearRoad(x, y, d) } : graph,
      water,
      hit: opts.hit ?? ((x, y, r) => world.solid(x, y, r, own, (k) => k !== "parked", car.st.x, car.st.y, isBoat) || ends(x, y, r)),
      others,
      now: opts.now || Date.now(),
    });
    place();
    car.v.update(dt, car.st.v, car.st.steer);
    return ev;
  }
  function setQuality(q) {
    if (!crowd?.o) return;
    crowd.o.near = q === "clean" ? 10 : 28;
    crowd.o.nearR = q === "clean" ? 30 : 45;
  }
  return {
    init, onWorld, drop, figure, frame, nearVehicle, nearAnyVehicle, mapTrafficKind, getOn, hijackTraffic, eject, callBike, myBike, getOff, remount, drive, setQuality,
    setNpcOverrides(m) { npcOverrides = m; },
    get car() { return car; }, get parked() { return parked; }, get nearAgents() { return nearAgents; },
    get members() { return members; }, get sim() { return sim; }, get graph() { return graph; }, get crowd() { return crowd; },
    get life() { return life; }, stats: () => ({ agents: sim?.agents.length || 0, parked: parked.length, members: members.size, skinned: crowd?.live || 0 }),
  };
}

export { createVehicle };
