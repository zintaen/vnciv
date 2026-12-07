// Role-play look: one material system, two modes, switched at runtime without reloading any asset.
//   "real"  (Gần chân thực, the default): standard PBR materials (roughness/metalness from material.userData.pbr),
//           the hour's sky as image-based light and reflections (PMREM of the sky dome, desktop), soft shadows from a
//           2k map, the post chain (depth AO, gentle depth of field, bloom, grading), ACES tone mapping.
//   "clean" (Nhẹ, weak devices): the same meshes, textures and vertex colours (with their baked AO) on Lambert
//           materials, the sun and the sky's hemisphere light only, a smaller shadow map, no screen-space effects,
//           neutral tone mapping (albedo-forward), a lower resolution cap.
// Each Lambert material gets a standard twin (and each standard one a Lambert twin) made once, sharing its maps,
// shader patches (onBeforeCompile) and userData; meshes are swapped to the twin of the active mode. New meshes are
// picked up by a sweep every 15 draws. A material opts out with userData.look = false.
//
//   const look = attachLook(world, {phone, pref: "auto" | "real" | "clean", store: localStorage});
//   look.set("clean")        // the ⚙️ choice; look.state() → {pref, tier, why, probe, scale, ao, level, twins}
import { ACESFilmicToneMapping, MeshLambertMaterial, MeshStandardMaterial, NeutralToneMapping, Vector2 } from "../../../vendor/three/three.module.js";
import { Adapt, classify, fromProbe, median, PROBE_KEY, readPref } from "./tier.js";

// the properties both kinds share; DYN = those the world changes while playing (copied to the twin every draw)
const SHARED = ["name", "color", "map", "vertexColors", "emissive", "emissiveMap", "emissiveIntensity", "normalMap", "normalScale", "side", "transparent",
  "opacity", "depthWrite", "depthTest", "polygonOffset", "polygonOffsetFactor", "polygonOffsetUnits", "flatShading", "alphaTest", "fog", "visible", "blending", "alphaMap", "aoMap", "lightMap"];
const DYN_V = ["emissiveIntensity", "opacity", "visible", "depthWrite"], DYN_C = ["color", "emissive"], DYN_T = ["map", "normalMap", "emissiveMap", "alphaMap", "transparent"];

/** Per mode: renderer, light and post settings (multipliers over what world.setDay sets for the hour). */
export const MODES = {
  // (real: the sky light at 0.3: at full strength its blue fills every shadow and the city looks washed out)
  real: { tone: ACESFilmicToneMapping, exp: 1.0, hemi: 0.6, sun: 1.2, env: true, envI: 0.3, shadow: [2048, 1024], radius: [4, 2.5], prCap: [1.75, 1.25], post: true, fx: { dof: 0.3, tilt: 0, bloom: 1, vignette: 0.12 } },
  clean: { tone: NeutralToneMapping, exp: 1.0, hemi: 1.25, sun: 0.85, env: false, shadow: [1024, 512], radius: [2, 1.5], prCap: [1.25, 1], post: false, fx: null },
};

const twins = new Map(); // original material → its twin (the other kind)
const origin = new WeakMap(); // twin → original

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
  if (m.defines) { // the patches' own defines; never the kind's (STANDARD on a Lambert program breaks its shader)
    const { STANDARD, PHYSICAL, ...own } = m.defines;
    t.defines = { ...t.defines, ...own };
  }
  if (std) { const p = m.userData.pbr || {}; t.roughness = p.roughness ?? 0.88; t.metalness = p.metalness ?? 0; t.envMapIntensity = p.env ?? 0.75; }
  twins.set(m, t); origin.set(t, m);
  m.addEventListener("dispose", function gone() { m.removeEventListener("dispose", gone); twins.delete(m); t.dispose(); });
  return t;
}

/** The material a mesh should wear in a mode (its original, or the twin of the other kind). */
export function wear(m, real) {
  const o = origin.get(m) || m;
  if (o.userData?.look === false || !(o.isMeshLambertMaterial || (o.isMeshStandardMaterial && !o.isMeshPhysicalMaterial))) return o;
  if (real) return o.isMeshStandardMaterial ? o : twin(o, true);
  return o.isMeshLambertMaterial ? o : twin(o, false);
}

/** Swap every mesh of `root` to the mode's materials; returns the number of meshes visited. */
export function sweep(root, real) {
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    n++;
    if (Array.isArray(o.material)) { for (let i = 0; i < o.material.length; i++) o.material[i] = wear(o.material[i], real); }
    else o.material = wear(o.material, real);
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
    if (m.normalMap && t.normalScale && !t.normalScale.equals(m.normalScale)) t.normalScale.copy(m.normalScale);
    if (up) t.needsUpdate = true;
  }
}

const gpuName = (r) => { try { const gl = r.getContext(), x = gl.getExtension("WEBGL_debug_renderer_info"); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ""); } catch { return ""; } };
const nav = globalThis.navigator || {};

/**
 * Attach the look to a world (world.js buildWorld's result; the WebGPU path is left as it is). opts: {phone, pref,
 * store (localStorage-like or null), prev (the last scene's look: its tier and probe carry over), onTier(tier) (called
 * when the tier changes: the people's quality, chars.js setCharQuality)}.
 */
export function attachLook(world, { phone = false, pref = "auto", store = null, prev = null, onTier = null } = {}) {
  const L = world.look, R = world.renderer, scene = world.scene;
  if (!L || world.gpu) return null;
  const sig = `${gpuName(R)}|${globalThis.devicePixelRatio || 1}`;
  let saved = null;
  try { saved = JSON.parse(store?.getItem(PROBE_KEY) || "null"); } catch { /* none */ }
  const guess = classify({ gpu: gpuName(R), memory: nav.deviceMemory, cores: nav.hardwareConcurrency, phone });
  const st = { pref: readPref(pref), why: guess.why, probe: prev?.state().probe ?? (saved?.sig === sig ? saved.ms : null), auto: prev?.state().auto ?? (saved?.sig === sig ? saved.tier : guess.tier) };
  let mode = null, adapt = null, scale = 1, ao = true, n = 0, base = null, probing = null, last = 0;
  const tierOf = () => (st.pref === "auto" ? st.auto : st.pref);
  const P = phone ? 1 : 0;

  function lights() { // the hour's values (world.setDay) × the mode's multipliers
    if (!base) return;
    const M = MODES[mode];
    const env = M.env ? L.env() : null; // (none on phones: no PMREM there)
    scene.environment = env; scene.environmentIntensity = env ? M.envI : 1;
    L.hemi.intensity = base.hemi * (env || !M.env ? M.hemi : 1); L.sun.intensity = base.sun * M.sun; R.toneMappingExposure = base.exp * M.exp;
  }
  // the pixel ratio: the device's, under the mode's cap, and under the pixel budget (a 2.3 M px scene on a desktop,
  // a Retina 1440×900 view at 1.75 was 4 M px through the post chain; none on phones:
  // they keep every pixel they had, the look never blurrier there), times the adaptive ladder's scale
  function resolution() {
    const v = R.getSize(new Vector2()), M = MODES[mode];
    const pr = Math.min(globalThis.devicePixelRatio || 1, M.prCap[P], P ? 9 : Math.max(1, Math.sqrt(2.3e6 / Math.max(1, v.x * v.y)))) * scale; // (never under 1 CSS px)
    if (Math.abs(R.getPixelRatio() - pr) > 0.01) { R.setPixelRatio(pr); world.resize(v.x, v.y); }
  }
  function apply(next) {
    const M = MODES[next], changed = next !== mode;
    mode = next;
    if (changed) {
      R.toneMapping = M.tone;
      const sh = L.sun.shadow, size = M.shadow[P];
      if (sh.mapSize.x !== size) { sh.mapSize.set(size, size); sh.map?.dispose(); sh.map = null; }
      sh.radius = M.radius[P];
      world.setPost(M.post);
      sweep(scene, next === "real");
      world.setLodTier?.(next); // (LOD levels one coarser and the kit's shorter ranges in clean; new meshes: the next sweep)
      onTier?.(next);
    }
    world.look.chain()?.setFx({ ...M.fx, ao });
    lights(); resolution();
  }
  // the hour sets the lights and rebuilds the sky's environment: apply the mode over it
  const setDay = world.setDay;
  world.setDay = (h) => { const r = setDay(h); base = { hemi: L.hemi.intensity, sun: L.sun.intensity, exp: R.toneMappingExposure }; lights(); return r; };
  // every draw: twins in sync, new meshes swapped (every 15 draws), the probe or the adaptive ladder fed
  const draw = world.draw, resize = world.resize;
  world.resize = (w, h) => { resize(w, h); if (mode) resolution(); }; // (a new size: the pixel budget again; resolution() resizes once more when the ratio moves)
  world.draw = (focus) => {
    const t0 = performance.now();
    if (++n % 15 === 0) sweep(scene, mode === "real");
    sync();
    draw(focus);
    if (probing) {
      R.getContext().readPixels(0, 0, 1, 1, 0x1908, 0x1401, probing.px); // (waits for the GPU: the frame's true cost)
      if (n > 20) probing.ms.push(performance.now() - t0); // (the first draws compile shaders)
      if (probing.ms.length >= 45) {
        const ms = median(probing.ms);
        probing = null; st.probe = Math.round(ms * 10) / 10; st.auto = fromProbe(ms, phone);
        try { store?.setItem(PROBE_KEY, JSON.stringify({ sig, tier: st.auto, ms: st.probe })); } catch { /* private mode */ }
        start();
      }
    } else if (adapt) {
      const r = adapt.frame(last ? t0 - last : 0, performance.now() - t0);
      if (r) { scale = r.scale; ao = r.ao !== false; if (st.pref === "auto") st.auto = r.tier; apply(r.tier); } // (the session keeps a tier it fell to)
    }
    last = t0;
  };
  function start() { // (re)start the adaptive ladder on the chosen tier
    scale = 1; ao = true;
    adapt = new Adapt({ tier: tierOf(), locked: st.pref !== "auto" });
    apply(tierOf());
  }
  // first entry on this device (no stored verdict): probe ~45 frames of the real look once the scene is in
  const probe = st.pref === "auto" && st.probe == null && guess.probe;
  if (probe) { st.auto = "real"; apply("real"); world.ready.then(() => { probing = { px: new Uint8Array(4), ms: [] }; n = 0; }); }
  else start();
  return {
    /** The ⚙️ choice: "auto" | "real" | "clean". */
    set(p) { st.pref = readPref(p); probing = null; start(); },
    state: () => ({ ...st, tier: mode, scale, ao, level: adapt?.state.level ?? 0, probing: !!probing, twins: twins.size }),
    /** For measuring: force a tier and scale without the ladder (null = back to the ladder). */
    force(tier, s = 1) { if (!tier) return start(); adapt = null; probing = null; scale = s; ao = true; apply(tier); },
    /** Before the world's dispose: its meshes back on their originals, so disposing them frees the twins too. */
    dispose() { scene.traverse((o) => { if (o.isMesh && o.material) o.material = Array.isArray(o.material) ? o.material.map((m) => origin.get(m) || m) : origin.get(o.material) || o.material; }); world.setDay = setDay; world.draw = draw; world.resize = resize; },
  };
}
