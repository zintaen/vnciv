// Role-play look: device tiers and adaptive quality (pure: no DOM, no three.js, node-tested in tier.test.mjs).
// Two looks from one asset set: "real" (near-photoreal: PBR, soft shadows, sky light, reflections, post) is the
// default; "clean" (albedo-forward, baked AO, sun + sky light, no screen-space effects) is what weak devices get.
//
//   classify({gpu, memory, cores})   → {tier, why, probe, sure}   (probe: true = confirm with a timed probe; sure: never leaves "real")
//   fromProbe(ms)                    → "real" | "clean"     (median draw + GPU sync of ~45 frames)
//   const a = new Adapt({tier, locked}); a.frame(intervalMs, workMs) → null | {scale, ao, tier} (a change)

export const TIERS = ["real", "clean"];
export const PREFS = ["auto", "real", "clean"]; // ⚙️ "Tự động / Chân thực / Nhẹ"
export const PREF_KEY = "vnciv-game-gfx", PROBE_KEY = "vnciv-game-tier";

/** The stored choice ("auto" | "real" | "clean"); default is "auto", and old values ("fx" = effects on, "plain" = off) map onto it. */
export function readPref(v) {
  if (v === "plain") return "clean";
  if (v === "fx") return "real";
  return PREFS.includes(v) ? v : "auto";
}

// software rasterisers and GPUs too slow for the real look at a city's scale (renderer strings, case-insensitive)
const SOFT = /swiftshader|llvmpipe|lavapipe|softpipe|swrast|warp|microsoft basic|software|mesa offscreen/i;
const WEAK = /mali-[24t]|mali-g(31|51|52|57|68)\b|adreno \(tm\) ?[2-5]\d\d|adreno [2-5]\d\d|powervr|sgx|videocore|gma/i;
// graphics inside the processor, sharing its memory: they start on the light level (30 fps on an Iris Xe, 8 GB, 1080p, is
// the target), without a first minute at full weight to find it out. (Firefox names every newer Intel "HD Graphics 400")
const SHARED_GPU = /intel(?!.*\barc\b).*graphics|radeon(\(tm\))?( vega \d+| rx vega \d+)? graphics/i;
// cards of their own and Apple's M chips: always the realistic level, as before "auto" was the default: no probe, no fall to the light one
const STRONG = /apple m\d|geforce|\brtx\b|quadro|radeon(\(tm\))? (rx|pro)(?! vega \d+ graphics)|\barc\b.* [ab]\d{3}/i;

export const isSoftwareGpu = (gpu = "") => SOFT.test(gpu);

/** Read the active WebGL/WebGPU renderer name string safely. */
const names = new WeakMap(); // (the driver answers only once all it was given is done: asked again for every program built, it cost the loading 1 s)
export function rendererName(r) {
  try {
    const gl = r?.getContext?.();
    if (!gl) return "";
    const known = names.get(gl); if (known) return known;
    const ext = gl.getExtension?.("WEBGL_debug_renderer_info");
    const name = String(gl.getParameter?.(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || "");
    const said = name === "Apple GPU" && gl.getExtension?.("WEBGL_compressed_texture_astc") ? "Apple M1 or later (Safari)" : name; names.set(gl, said); return said; // (Safari hides the name on every Mac; only the M chips read ASTC)
  } catch {
    return "";
  }
}

/**
 * A first guess before any frame: gpu = the WebGL renderer string (WEBGL_debug_renderer_info, may be ""), memory =
 * navigator.deviceMemory (GB, may be undefined), cores = navigator.hardwareConcurrency, phone = the mode's phone flag.
 */
export function classify({ gpu = "", memory, cores } = {}) {
  if (SOFT.test(gpu)) return { tier: "clean", why: "software renderer", probe: false };
  if (STRONG.test(gpu)) return { tier: "real", why: "strong graphics chip", probe: false, sure: true };
  if (memory != null && memory <= 2) return { tier: "clean", why: "≤ 2 GB memory", probe: false };
  if (WEAK.test(gpu)) return { tier: "clean", why: "entry-level GPU", probe: false };
  if (SHARED_GPU.test(gpu)) return { tier: "clean", why: "graphics in the processor", probe: false };
  if (cores != null && cores <= 2) return { tier: "clean", why: "≤ 2 cores", probe: false };
  return { tier: "real", why: "capable device", probe: true };
}

/** The probe's verdict: the median frame (draw + GPU sync, in the real look) within this budget keeps "real". */
export const PROBE_MS = { desktop: 12 };
export const fromProbe = (ms) => (ms <= PROBE_MS.desktop ? "real" : "clean");

/** The median of an array of numbers (NaN when empty). */
export function median(a) {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** A frame may be drawn this long (ms) after the last. At 30 a second up to 7 ms early: a 75 or 100 Hz screen has no picture nearer 33 ms than
 *  27 and 30, and waiting for the next made it 40, which the picture's quality (Adapt below) took for a slow computer: standing still, it
 *  fell a level every 5 s and climbed back on the move. */
export const due = (frameMs) => frameMs - (frameMs > 30 ? 7 : 2);

// the quality ladder, best first: resolution goes first, then the ambient occlusion, then the tier
const LADDER = {
  real: [{ scale: 1, ao: true }, { scale: 0.85, ao: true }, { scale: 0.72, ao: true }, { scale: 0.72, ao: false }],
  clean: [{ scale: 1 }, { scale: 0.85 }, { scale: 0.72 }, { scale: 0.6 }],
};

/**
 * Adaptive quality while playing. Fed once per drawn frame with the time since the previous drawn frame (interval,
 * ms; the loop is capped at 30 fps = 33.3 ms) and the main-thread work of that frame (ms). Over budget = the mean
 * interval of the last DOWN_S above SLOW ms: one step down the ladder (then from the real ladder's end to the clean
 * tier, unless the tier is locked by the player's choice). Head-room = the mean interval within FAST ms and the work
 * under 40 % of the frame for UP_S: one step up, never back to the real tier (that switch is felt; the next visit starts
 * on it again); each step down doubles the hold before the next step up (hysteresis, no flip-flop). Intervals over
 * 250 ms (a hidden tab, a scene load) are skipped. Returns the new state on a change.
 */
export class Adapt {
  constructor({ tier = "real", locked = false, frame = 1000 / 30 } = {}) {
    this.tier = tier; this.locked = locked; this.ms = frame;
    this.i = 0; this.hold = Adapt.UP_S; this.t = this.sumI = this.sumW = this.n = this.good = 0; this.cool = 0; this.drops = 0;
  }
  get state() { return { tier: this.tier, ...LADDER[this.tier][this.i], level: this.i }; }
  frame(interval, work = 0) {
    if (!(interval > 0) || interval > 250) { this.reset(); return null; }
    if (this.cool > 0) { this.cool -= interval / 1000; return null; } // (the change settles first)
    this.t += interval / 1000; this.sumI += interval; this.sumW += work; this.n++;
    if (this.t < Adapt.DOWN_S) return null; // (judged in windows of DOWN_S: a minute that went well never hides the slow seconds after it)
    const mi = this.sumI / this.n, mw = this.sumW / this.n, good = this.good + this.t;
    this.t = this.sumI = this.sumW = this.n = 0;
    if (mi > this.ms * Adapt.SLOW) return this.step(-1);
    this.good = mi <= this.ms * Adapt.FAST && mw < this.ms * 0.4 ? good : 0;
    return this.good >= this.hold ? this.step(1) : null;
  }
  step(d) {
    this.reset(); this.cool = Adapt.COOL_S;
    const L = LADDER[this.tier];
    if (d < 0) {
      this.drops++; this.hold = Math.min(Adapt.UP_S * 2 ** this.drops, 120);
      if (this.i < L.length - 1) this.i++;
      else if (this.tier === "real" && !this.locked) { this.tier = "clean"; this.i = 1; }
      else return null;
    } else {
      if (this.i > 0) this.i--;
      else return null;
    }
    return this.state;
  }
  reset() { this.t = this.sumI = this.sumW = this.n = this.good = 0; }
}
Adapt.DOWN_S = 2; Adapt.UP_S = 6; Adapt.COOL_S = 3; Adapt.SLOW = 1.12; Adapt.FAST = 1.06;
