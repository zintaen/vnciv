// Role-play look: one material system, two modes, switched at runtime without reloading any asset.
//   "real"  (Gần chân thực; what "auto", the default, takes on a machine that can, look/tier.js): standard PBR materials (roughness/metalness from material.userData.pbr),
//           the hour's sky as image-based light and reflections (PMREM of the sky dome, desktop), soft shadows from a
//           2k map, the post chain (depth AO, bloom, grading; no depth of field: it only softened the skyline), AgX tone mapping.
//   "clean" (Nhẹ, weak devices): the same meshes, textures and vertex colours on Lambert materials under the same light,
//           tone curve and grading (one light and colour for the whole game, owner 2026-12-25): no reflections, no AO,
//           half the edge samples, a smaller shadow map, coarser levels nearer. A software renderer draws it without the
//           post chain, the sky's reflected light and the small things' shadows ("soft").
// Each Lambert material gets a standard twin (and each standard one a Lambert twin) made once, sharing its maps,
// shader patches (onBeforeCompile) and userData; meshes are swapped to the twin of the active mode. Materials are
// tracked via an explicit registry (track() / twin()). A material opts out with userData.look = false.
//
//   const look = attachLook(world, {phone, pref: "auto" | "real" | "clean", store: localStorage});
//   look.set("clean")        // the ⚙️ choice; look.state() → {pref, tier, why, probe, scale, ao, level, twins}
import { AgXToneMapping, MeshLambertMaterial, MeshStandardMaterial, NeutralToneMapping, ShaderChunk, Vector2 } from "../../../vendor/three/three.module.js";
import { Adapt, classify, fromProbe, isSoftwareGpu, median, PROBE_KEY, readPref, rendererName } from "./tier.js";

// the properties both kinds share; DYN = those the world changes while playing (copied to the twin every draw)
const SHARED = ["name", "color", "map", "vertexColors", "emissive", "emissiveMap", "emissiveIntensity", "normalMap", "normalScale", "side", "shadowSide", "transparent",
  "alphaHash", "opacity", "depthWrite", "depthTest", "polygonOffset", "polygonOffsetFactor", "polygonOffsetUnits", "flatShading", "alphaTest", "fog", "visible", "blending", "alphaMap", "aoMap", "aoMapIntensity", "lightMap", "roughnessMap", "metalnessMap"];
const DYN_V = ["emissiveIntensity", "opacity", "visible", "depthWrite"], DYN_C = ["color", "emissive"], DYN_T = ["map", "normalMap", "emissiveMap", "alphaMap", "roughnessMap", "metalnessMap", "aoMap", "transparent", "alphaTest", "side"];

/** Per mode: renderer, light and post settings (multipliers over what world.setDay sets for the hour). */
export const MODES = {
  // (real: one light for the whole country. Sun : sky on open level ground, linear, before exposure and tone curve: 4.9 at a sun 55° high and
  // 3.1 at 30°; the clear-sky formulas of the IES give 5.5 and 3.6, humid air less. A street that looks too dark has wrong surface colours.)
  real: { tone: AgXToneMapping, exp: 1.0, hemi: 0.45, sun: 1.3, env: true, envI: 0.5, shadow: [2048, 1024], radius: [1.5, 1.5], prCap: [1.75, 1.25], post: true, fx: { dof: 0, tilt: 0, bloom: 1, vignette: 0.12 } },
  clean: { tone: AgXToneMapping, exp: 1.0, hemi: 0.45, sun: 1.3, env: true, envI: 0.5, shadow: [1024, 512], radius: [1.5, 1.5], prCap: [1.5, 1], post: true, fx: { dof: 0, tilt: 0, bloom: 1, vignette: 0.12, ao: false, samples: 2 } },
  soft: { tone: NeutralToneMapping, exp: 1.0, hemi: 1.0, sun: 0.85, env: false, shadow: [512, 512], radius: [2, 1.5], prCap: [1.5, 1], post: false, fx: null },
};

// What a Lambert material lacks beside its standard twin: the faint sheen of a rough surface (0.04 at right angles, about 0.045 of the sky
// and a hundredth of the sun and the lamps at roughness 0.88). On asphalt, which throws back 0.12, that is a third of its light from the sky:
// without it the light level's roads were 10 darker. Only what wear() gives out has it (SHEEN): the realistic level is as it was.
ShaderChunk.lights_fragment_end += `
#if defined( LAMBERT ) && defined( SHEEN )
  reflectedLight.directDiffuse *= 1.0 + 0.01 / max( diffuseColor.rgb, vec3( 0.02 ) );
  #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
  reflectedLight.indirectDiffuse += iblIrradiance * RECIPROCAL_PI * 0.045 * ( 1.0 - diffuseColor.rgb );
  #endif
#endif
#if defined( STANDARD ) && defined( MATTE )
  { float dull = MATTE;
  #ifdef MATTE_DRY
  dull = mix( 1.0, dull, smoothstep( 0.45, 0.75, material.roughness ) );
  #endif
  reflectedLight.directSpecular *= dull; reflectedLight.indirectSpecular *= dull; }
#endif`;
/** For the materials of leaves, grass and the open land (`defines`): leaves lie every way and shade one another, so a crown or a meadow mirrors next to
 * nothing of the sky; without it they are pale and grey in the realistic level. Ground (MATTE_DRY) that is wet or smooth keeps its shine. (checks/282_dressed, the picture pairs) */
export const MATTE = { MATTE: "0.1" }, MATTE_DRY = { ...MATTE, MATTE_DRY: "" };
/** What the AO pass takes from grass and flowers, which shade one another and the lawn they stand on: the light level has no such pass, so its plants
 * near the ground (cover.js) and the lawns (lmdraw.js) take it as a share of their light. (tools/regress/checks/298, the picture pairs) */
export const SHADE = { uBlades: { value: 0.5 }, uLawn: { value: 0.76 }, tuft: 0.5 };
const sheen = (m) => { if (m.defines?.SHEEN === undefined) { (m.defines ||= {}).SHEEN = ""; m.needsUpdate = true; } return m; };
const KIND = new Set(["STANDARD", "PHYSICAL", "SHEEN"]); // (defines of one kind only: never its twin's)

const twins = new Map(); // original material → its twin (the other kind)
const origin = new WeakMap(); // twin → original
const tracked = new WeakSet(); // the originals seen; weak: the crowd goes before the look does, and in the light look it disposes its twins (one face mask left here kept its whole city)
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

/** The material a twin was made from (sync copies its colours over the twin's), else m itself. */
export const original = (m) => origin.get(m) || m;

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
    const { STANDARD, PHYSICAL, SHEEN, ...own } = m.defines;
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
  return sheen(o.isMeshLambertMaterial ? o : twin(o, false));
}

/** Swap every mesh of `root` to the mode's materials; returns the number of meshes visited. */
export function sweep(root, real) {
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    n++;
    if (Array.isArray(o.material)) { const L = o.material.map((m) => { track(m); return wear(m, real); }); if (L.some((m, i) => m !== o.material[i])) o.material = L; } // (a new list, not the old one changed: admit.js knows by it that the mesh wears something new, and keeps the old till that is ready)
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
        if (KIND.has(dk)) continue;
        if (t.defines?.[dk] !== m.defines[dk]) { (t.defines ||= {})[dk] = m.defines[dk]; up = true; }
      }
    }
    if (m.normalMap && t.normalScale && !t.normalScale.equals(m.normalScale)) t.normalScale.copy(m.normalScale);
    if (up) t.needsUpdate = true;
  }
}

const nav = globalThis.navigator || {};

/** Resolve the starting look tier ('real' | 'clean') before loading assets or building the world. */
export function initialTier(renderer, { phone = false, pref = "auto", explicit = true, store = null, prev = null } = {}) {
  const p = readPref(pref), gpu = rendererName(renderer);
  if (p !== "auto") return !explicit && p === "real" && isSoftwareGpu(gpu) ? "clean" : p;
  const guess = classify({ gpu, memory: nav.deviceMemory, cores: nav.hardwareConcurrency, phone });
  if (guess.sure) return guess.tier;
  if (prev?.state?.().auto) return prev.state().auto;
  const sig = `${gpu}|${globalThis.devicePixelRatio || 1}`;
  let saved = null;
  try { saved = JSON.parse(store?.getItem(PROBE_KEY) || "null"); } catch { /* none */ }
  if (saved?.sig === sig && saved.tier) return saved.tier;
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
  const gpu = rendererName(R), sig = `${gpu}|${globalThis.devicePixelRatio || 1}`;
  let explicitPref = explicit;
  let saved = null;
  try { saved = JSON.parse(store?.getItem(PROBE_KEY) || "null"); } catch { /* none */ }
  const guess = classify({ gpu, memory: nav.deviceMemory, cores: nav.hardwareConcurrency, phone });
  const st = { pref: readPref(pref), why: guess.why, probe: prev?.state().probe ?? (saved?.sig === sig ? saved.ms : null), auto: guess.sure ? guess.tier : prev?.state().auto ?? (saved?.sig === sig ? saved.tier : guess.tier) };
  let mode = null, adapt = null, scale = 1, ao = true, n = 0, base = null, probing = null, last = 0, dead = false, due = null, dpr = globalThis.devicePixelRatio || 1;
  const tierOf = () => (st.pref === "auto" ? st.auto : (!explicitPref && st.pref === "real" && isSoftwareGpu(gpu) ? "clean" : st.pref));
  const P = phone ? 1 : 0, soft = isSoftwareGpu(gpu), modeOf = (t) => MODES[t === "clean" && soft ? "soft" : t];
  const gl = (() => { try { return R.getContext?.() || null; } catch { return null; } })();
  let tq = (() => { try { return gl?.getExtension?.("EXT_disjoint_timer_query_webgl2") || null; } catch { return null; } })();
  const freeQueries = () => { if (!probing?.q?.length || !gl) return; for (const x of probing.q) gl.deleteQuery?.(x.q); probing.q.length = 0; };

  function lights() { // the hour's values (world.setDay) × the mode's multipliers
    if (!base) return;
    const M = modeOf(mode);
    const env = M.env ? L.env() : null; // (none on phones: no PMREM there)
    scene.environment = env; scene.environmentIntensity = env ? M.envI : 1;
    L.hemi.intensity = base.hemi * (env || !M.env ? M.hemi : 1); L.sun.intensity = base.sun * M.sun; R.toneMappingExposure = base.exp * M.exp;
  }
  function resolution() {
    const pr = Math.min(globalThis.devicePixelRatio || 1, modeOf(mode).prCap[P]) * scale, v = R.getSize(new Vector2());
    if (Math.abs(R.getPixelRatio() - pr) > 0.01) { R.setPixelRatio(pr); world.resize(v.x, v.y); }
  }
  function apply(next) {
    const M = modeOf(next), changed = next !== mode;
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
    world.look.chain()?.setFx({ samples: 4, ...M.fx, ao: ao && M.fx?.ao !== false });
    lights(); resolution();
  }
  // the hour sets the lights and rebuilds the sky's environment: apply the mode over it
  const setDay = world.setDay;
  world.setDay = (h, now) => { const r = setDay(h, now); base = { hemi: L.hemi.intensity, sun: L.sun.intensity, exp: R.toneMappingExposure }; lights(); return r; };
  // late kit packs swap in once when loaded (no periodic scene.traverse per frame)
  const kitLife = world.kitLife;
  if (kitLife) world.kitLife = (...a) => { const r = kitLife(...a); if (mode) sweep(scene, mode === "real"); return r; };
  // every draw: twins in sync, non-blocking GPU timer query (or RAF work timing) for probing and adaptive ladder
  const draw = world.draw;
  // a new tier or size waits for the next draw and is set before it: sizing the canvas empties it, so set after a draw
  // it put one black frame on the screen (tools/regress/checks/279_resize3d.py)
  world.draw = (focus) => {
    if (world.warming) { sync(); draw(focus); return; } // (behind the loading screen: no frame to judge)
    if (dpr !== (globalThis.devicePixelRatio || 1)) { dpr = globalThis.devicePixelRatio || 1; due ??= resolution; } // (the window went to a screen of another density, or the page was zoomed)
    if (!scene.userData.flying) { const next = due; due = null; next?.(); } // (a new size is a pause of 80 ms: not in the middle of a flight)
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
    adapt = new Adapt({ tier: tierOf(), locked: st.pref !== "auto" || guess.sure });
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
      for (const t of twins.values()) t.dispose(); // (a shared kit material is never disposed: its twin would keep this world through its shader hook)
      twins.clear();
      world.setDay = setDay; world.draw = draw; if (kitLife) world.kitLife = kitLife;
    },
  };
}
