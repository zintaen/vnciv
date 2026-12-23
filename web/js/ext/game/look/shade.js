// Role-play look: one material system, two modes, switched at runtime without reloading any asset.
//   "real"  (Gần chân thực, the default): standard PBR materials (roughness/metalness from material.userData.pbr),
//           the hour's sky as image-based light and reflections (PMREM of the sky dome, desktop), soft shadows from a
//           2k map, the post chain (depth AO, bloom, grading; no depth of field: it only softened the skyline), AgX tone mapping.
//   "clean" (Nhẹ, weak devices): the same meshes, textures and vertex colours (with their baked AO) on Lambert
//           materials, the sun and the sky's hemisphere light only, a smaller shadow map, no screen-space effects,
//           neutral tone mapping (albedo-forward), a lower resolution cap.
// Each Lambert material gets a standard twin (and each standard one a Lambert twin) made once, sharing its maps,
// shader patches (onBeforeCompile) and userData; meshes are swapped to the twin of the active mode. Materials are
// tracked via an explicit registry (track() / twin()). A material opts out with userData.look = false.
//
//   const look = attachLook(world, {phone, pref: "auto" | "real" | "clean", store: localStorage});
//   look.set("clean")        // the ⚙️ choice; look.state() → {pref, tier, why, probe, scale, ao, level, twins}
import { AgXToneMapping, MeshLambertMaterial, MeshStandardMaterial, NeutralToneMapping, Vector2 } from "../../../vendor/three/three.module.js";
import { Adapt, classify, fromProbe, isSoftwareGpu, median, PROBE_KEY, readPref } from "./tier.js";

// the properties both kinds share; DYN = those the world changes while playing (copied to the twin every draw)
const SHARED = ["name", "color", "map", "vertexColors", "emissive", "emissiveMap", "emissiveIntensity", "normalMap", "normalScale", "side", "transparent",
  "opacity", "depthWrite", "depthTest", "polygonOffset", "polygonOffsetFactor", "polygonOffsetUnits", "flatShading", "alphaTest", "fog", "visible", "blending", "alphaMap", "aoMap", "aoMapIntensity", "lightMap", "roughnessMap", "metalnessMap"];
const DYN_V = ["emissiveIntensity", "opacity", "visible", "depthWrite"], DYN_C = ["color", "emissive"], DYN_T = ["map", "normalMap", "emissiveMap", "alphaMap", "roughnessMap", "metalnessMap", "aoMap", "transparent", "alphaTest", "side"];

/** Per mode: renderer, light and post settings (multipliers over what world.setDay sets for the hour). */
export const MODES = {
  // (real: the sky light at 0.3: at full strength its blue fills every shadow and the city looks washed out)
  real: { tone: AgXToneMapping, exp: 1.0, hemi: 0.45, sun: 1.3, env: true, envI: 0.5, shadow: [2048, 1024], radius: [1.5, 1.5], prCap: [1.75, 1.25], post: true, fx: { dof: 0, tilt: 0, bloom: 1, vignette: 0.12 } },
  clean: { tone: NeutralToneMapping, exp: 1.0, hemi: 1.0, sun: 0.85, env: false, shadow: [512, 512], radius: [2, 1.5], prCap: [1.5, 1], post: false, fx: null },
};

const twins = new Map(); // original material → its twin (the other kind)
const origin = new WeakMap(); // twin → original
const tracked = new Set(); // explicit registry of original materials (populated by twin(), track(), sweep())
let activeReal = null; // current tier when attachLook is active (null when idle/disposed)

function ensureTracked(o) {
  if (!tracked.has(o)) {
    tracked.add(o);
    o.addEventListener("dispose", function untrack() { o.removeEventListener("dispose", untrack); tracked.delete(o); });
  }
}

/** Register a material (or Object3D subtree) with the shade registry without scene.traverse. Returns its argument. */
export function track(x) {
  if (!x) return x;
  if (x.isObject3D) {
    if (activeReal !== null) sweep(x, activeReal);
    return x;
  }
  if (!x.isMaterial) return x;
  const o = origin.get(x) || x;
  if (o.userData?.look === false || !(o.isMeshLambertMaterial || (o.isMeshStandardMaterial && !o.isMeshPhysicalMaterial))) return x;
  ensureTracked(o);
  if (activeReal !== null) wear(o, activeReal);
  return x;
}

/** The twin of a material: a standard one for a Lambert material (std) or a Lambert one for a standard material. */
export function twin(m, std) {
  let t = twins.get(m);
  if (t) return t;
  t = std ? new MeshStandardMaterial() : new MeshLambertMaterial();
  for (const k of SHARED) {
    const v = m[k];
    if (v === undefined || t[k] === undefined) continue;
    if (v?.isColor || v?.isVector2) t[k].copy(v); else t[k] = v;
  }
  t.onBeforeCompile = m.onBeforeCompile; t.customProgramCacheKey = m.customProgramCacheKey; t.userData = m.userData;
  if (m.onBeforeRender) t.onBeforeRender = m.onBeforeRender;
  if (m.defines) { // the patches' own defines; never the kind's (STANDARD on a Lambert program breaks its shader)
    const { STANDARD, PHYSICAL, ...own } = m.defines;
    t.defines = { ...t.defines, ...own };
  }
  if (std) {
    const p = m.userData.pbr || {};
    t.roughness = m.isMeshStandardMaterial ? m.roughness : (p.roughness ?? 0.88);
    t.metalness = m.isMeshStandardMaterial ? m.metalness : (p.metalness ?? 0);
    t.envMapIntensity = m.isMeshStandardMaterial ? m.envMapIntensity : (p.env ?? 0.75);
  }
  twins.set(m, t); origin.set(t, m);
  if (!tracked.has(m)) {
    tracked.add(m);
    m.addEventListener("dispose", function untrack() { m.removeEventListener("dispose", untrack); tracked.delete(m); });
  }
  m.addEventListener("dispose", function gone() { m.removeEventListener("dispose", gone); twins.delete(m); tracked.delete(m); t.dispose(); });
  return t;
}

/** The material a mesh should wear in a mode (its original, or the twin of the other kind); tracks m and defaults to the active tier. */
export function wear(m, real = activeReal) {
  if (!m || !m.isMaterial) return m;
  const o = origin.get(m) || m;
  if (o.userData?.look === false || !(o.isMeshLambertMaterial || (o.isMeshStandardMaterial && !o.isMeshPhysicalMaterial))) return o;
  ensureTracked(o);
  if (real == null) return m;
  if (real) return o.isMeshStandardMaterial ? o : twin(o, true);
  return o.isMeshLambertMaterial ? o : twin(o, false);
}

/** Swap every mesh of `root` to the mode's materials; returns the number of meshes visited. */
export function sweep(root, real) {
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    n++;
    if (Array.isArray(o.material)) { for (let i = 0; i < o.material.length; i++) { track(o.material[i]); o.material[i] = wear(o.material[i], real); } }
    else { track(o.material); o.material = wear(o.material, real); }
  });
  return n;
}

/** Copy what the world changed on the originals (night windows, fades, textures that arrived) to their twins. */
export function sync() {
  for (const [m, t] of twins) {
    for (const k of DYN_V) if (t[k] !== m[k]) t[k] = m[k];
    for (const k of DYN_C) if (m[k] && !t[k].equals(m[k])) t[k].copy(m[k]);
    let up = false;
    for (const k of DYN_T) if (m[k] !== undefined && t[k] !== undefined && t[k] !== m[k]) { t[k] = m[k]; up = true; }
    if (m.defines) {
      for (const dk in m.defines) {
        if (dk === "STANDARD" || dk === "PHYSICAL") continue;
        if (t.defines?.[dk] !== m.defines[dk]) { (t.defines ||= {})[dk] = m.defines[dk]; up = true; }
      }
    }
    if (m.normalMap && t.normalScale && !t.normalScale.equals(m.normalScale)) t.normalScale.copy(m.normalScale);
    if (up) t.needsUpdate = true;
  }
}

const gpuName = (r) => { try { const gl = r.getContext(), x = gl.getExtension("WEBGL_debug_renderer_info"); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ""); } catch { return ""; } };
const nav = globalThis.navigator || {};

/** Resolve the starting look tier ('real' | 'clean') before loading assets or building the world. */
export function initialTier(renderer, { phone = false, pref = "auto", explicit = true, store = null, prev = null } = {}) {
  const p = readPref(pref), gpu = gpuName(renderer);
  if (p !== "auto") return !explicit && p === "real" && isSoftwareGpu(gpu) ? "clean" : p;
  if (prev?.state?.().auto) return prev.state().auto;
  const sig = `${gpu}|${globalThis.devicePixelRatio || 1}`;
  let saved = null;
  try { saved = JSON.parse(store?.getItem(PROBE_KEY) || "null"); } catch { /* none */ }
  if (saved?.sig === sig && saved.tier) return saved.tier;
  const guess = classify({ gpu, memory: nav.deviceMemory, cores: nav.hardwareConcurrency, phone });
  return guess.probe ? "real" : guess.tier;
}

/**
 * Attach the look to a world (world.js buildWorld's result; the WebGPU path is left as it is). opts: {phone, pref,
 * explicit, store (localStorage-like or null), prev (the last scene's look: its tier and probe carry over), onTier(tier)
 * (called when the tier changes: the people's quality, chars.js setCharQuality)}.
 */
export function attachLook(world, { phone = false, pref = "auto", explicit = true, store = null, prev = null, onTier = null } = {}) {
  const L = world.look, R = world.renderer, scene = world.scene;
  if (!L || world.gpu) return null;
  const gpu = gpuName(R), sig = `${gpu}|${globalThis.devicePixelRatio || 1}`;
  let explicitPref = explicit;
  let saved = null;
  try { saved = JSON.parse(store?.getItem(PROBE_KEY) || "null"); } catch { /* none */ }
  const guess = classify({ gpu, memory: nav.deviceMemory, cores: nav.hardwareConcurrency, phone });
  const st = { pref: readPref(pref), why: guess.why, probe: prev?.state().probe ?? (saved?.sig === sig ? saved.ms : null), auto: prev?.state().auto ?? (saved?.sig === sig ? saved.tier : guess.tier) };
  let mode = null, adapt = null, scale = 1, ao = true, n = 0, base = null, probing = null, last = 0, dead = false, due = null;
  const tierOf = () => (st.pref === "auto" ? st.auto : (!explicitPref && st.pref === "real" && isSoftwareGpu(gpu) ? "clean" : st.pref));
  const P = phone ? 1 : 0;
  const gl = (() => { try { return R.getContext?.() || null; } catch { return null; } })();
  let tq = (() => { try { return gl?.getExtension?.("EXT_disjoint_timer_query_webgl2") || null; } catch { return null; } })();
  const freeQueries = () => { if (!probing?.q?.length || !gl) return; for (const x of probing.q) gl.deleteQuery?.(x.q); probing.q.length = 0; };

  function lights() { // the hour's values (world.setDay) × the mode's multipliers
    if (!base) return;
    const M = MODES[mode];
    const env = M.env ? L.env() : null; // (none on phones: no PMREM there)
    scene.environment = env; scene.environmentIntensity = env ? M.envI : 1;
    L.hemi.intensity = base.hemi * (env || !M.env ? M.hemi : 1); L.sun.intensity = base.sun * M.sun; R.toneMappingExposure = base.exp * M.exp;
  }
  function resolution() {
    const pr = Math.min(globalThis.devicePixelRatio || 1, MODES[mode].prCap[P]) * scale, v = R.getSize(new Vector2());
    if (Math.abs(R.getPixelRatio() - pr) > 0.01) { R.setPixelRatio(pr); world.resize(v.x, v.y); }
  }
  function apply(next) {
    const M = MODES[next], changed = next !== mode;
    mode = next;
    activeReal = next === "real";
    if (changed) {
      R.toneMapping = M.tone;
      const sh = L.sun.shadow, size = M.shadow[P];
      if (sh.mapSize.x !== size) { sh.mapSize.set(size, size); sh.map?.dispose(); sh.map = null; }
      sh.radius = M.radius[P];
      const spotSize = next === "clean" ? 512 : 1024;
      for (const s of world.nightLights?.spots || []) {
        if (s.castShadow && s.shadow.mapSize.x !== spotSize) {
          s.shadow.mapSize.set(spotSize, spotSize);
          s.shadow.map?.dispose();
          s.shadow.map = null;
        }
      }
      world.setPost(M.post);
      sweep(scene, next === "real");
      world.setLodTier?.(next); // (LOD levels one coarser and the kit's shorter ranges in clean)
      onTier?.(next);
    }
    world.look.chain()?.setFx({ ...M.fx, ao });
    lights(); resolution();
  }
  // the hour sets the lights and rebuilds the sky's environment: apply the mode over it
  const setDay = world.setDay;
  world.setDay = (h) => { const r = setDay(h); base = { hemi: L.hemi.intensity, sun: L.sun.intensity, exp: R.toneMappingExposure }; lights(); return r; };
  // late kit packs swap in once when loaded (no periodic scene.traverse per frame)
  const kitLife = world.kitLife;
  if (kitLife) world.kitLife = (...a) => { const r = kitLife(...a); if (mode) sweep(scene, mode === "real"); return r; };
  // every draw: twins in sync, non-blocking GPU timer query (or RAF work timing) for probing and adaptive ladder
  const draw = world.draw;
  // a new tier or size waits for the next draw and is set before it: sizing the canvas empties it, so set after a draw
  // it put one black frame on the screen (tools/regress/checks/279_resize3d.py)
  world.draw = (focus) => {
    if (world.warming) { sync(); draw(focus); return; } // (behind the loading screen: no frame to judge)
    const next = due; due = null; next?.();
    const t0 = performance.now();
    ++n;
    if (probing && tq && probing.q.length) {
      const disjoint = gl.getParameter(tq.GPU_DISJOINT_EXT);
      while (probing.q.length && gl.getQueryParameter(probing.q[0].q, gl.QUERY_RESULT_AVAILABLE)) {
        const item = probing.q.shift();
        const ns = gl.getQueryParameter(item.q, gl.QUERY_RESULT);
        gl.deleteQuery(item.q);
        if (!disjoint && !item.skip) probing.ms.push(Math.max(item.cpu, ns / 1e6));
      }
      if (n > 90 && !probing.ms.length) { freeQueries(); tq = null; } // driver timer-query stall safeguard
    }
    sync();
    const q = probing && tq && probing.q.length < 4 ? gl.createQuery() : null;
    if (q) gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
    try { draw(focus); } finally { if (q) gl.endQuery(tq.TIME_ELAPSED_EXT); }
    if (probing) {
      const work = performance.now() - t0;
      if (q) probing.q.push({ q, cpu: work, skip: n <= 20 });
      else if (!tq && n > 20) {
        const dt = last ? t0 - last : 0;
        probing.ms.push(dt > 40 && dt < 250 ? Math.max(work, dt - 25) : work);
      }
      if (probing.ms.length >= 45) {
        const ms = median(probing.ms);
        freeQueries();
        probing = null; st.probe = Math.round(ms * 10) / 10; st.auto = fromProbe(ms, phone);
        try { store?.setItem(PROBE_KEY, JSON.stringify({ sig, tier: st.auto, ms: st.probe })); } catch { /* private mode */ }
        due = start;
      }
    } else if (adapt) {
      const r = adapt.frame(last ? t0 - last : 0, performance.now() - t0);
      if (r) due = () => { scale = r.scale; ao = r.ao !== false; if (st.pref === "auto") st.auto = r.tier; apply(r.tier); }; // (the session keeps a tier it fell to)
    }
    last = t0;
  };
  function start() { // (re)start the adaptive ladder on the chosen tier
    scale = 1; ao = true; due = null;
    adapt = new Adapt({ tier: tierOf(), locked: st.pref !== "auto" });
    apply(tierOf());
  }
  // first entry on this device (no stored verdict): probe ~45 frames of the real look once the scene is in
  const probe = st.pref === "auto" && st.probe == null && guess.probe;
  let probeArmed = probe;
  if (probe) { st.auto = "real"; apply("real"); world.ready.then(() => { if (dead) return; sweep(scene, mode === "real"); if (probeArmed) { probing = { q: [], ms: [] }; n = 0; } }); }
  else { start(); world.ready.then(() => { if (!dead && mode) sweep(scene, mode === "real"); }); }
  return {
    /** The ⚙️ choice: "auto" | "real" | "clean". */
    set(p) { explicitPref = true; st.pref = readPref(p); probeArmed = false; freeQueries(); probing = null; start(); },
    state: () => ({ ...st, tier: mode, scale, ao, level: adapt?.state.level ?? 0, probing: !!probing, twins: twins.size }),
    /** For measuring: force a tier and scale without the ladder (null = back to the ladder). */
    force(tier, s = 1) { probeArmed = false; freeQueries(); if (!tier) return start(); adapt = null; probing = null; due = null; scale = s; ao = true; apply(tier); },
    /** Before the world's dispose: its meshes back on their originals, so disposing them frees the twins too. */
    dispose() {
      dead = true; probeArmed = false; activeReal = null; freeQueries(); probing = null;
      scene.traverse((o) => { if (o.isMesh && o.material) o.material = Array.isArray(o.material) ? o.material.map((m) => origin.get(m) || m) : origin.get(o.material) || o.material; });
      world.setDay = setDay; world.draw = draw; if (kitLife) world.kitLife = kitLife;
    },
  };
}
