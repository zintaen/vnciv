// Role-play look: device tiers and adaptive quality (pure: no DOM, no three.js, node-tested in tier.test.mjs).
// Two looks from one asset set: "real" (near-photoreal: PBR, soft shadows, sky light, reflections, post) is the
// default; "clean" (albedo-forward, baked AO, sun + sky light, no screen-space effects) is what weak devices get.
//
//   classify({gpu, memory, cores})   → {tier, why, probe}   (probe: true = confirm with a timed probe)
//   fromProbe(ms)                    → "real" | "clean"     (median draw + GPU sync of ~45 frames)
//   const a = new Adapt({tier, locked}); a.frame(intervalMs, workMs) → null | {scale, ao, tier} (a change)

export const TIERS = ["real", "clean"];
export const PREFS = ["auto", "real", "clean"]; // ⚙️ "Tự động / Chân thực / Nhẹ"
export const PREF_KEY = "vnciv-game-gfx", PROBE_KEY = "vnciv-game-tier";

/** The stored choice ("auto" | "real" | "clean"); default is "real", and old values ("fx" = effects on, "plain" = off) map onto it. */
export function readPref(v) {
  if (v === "plain") return "clean";
  return PREFS.includes(v) ? v : "real";
}

// software rasterisers and GPUs too slow for the real look at a city's scale (renderer strings, case-insensitive)
const SOFT = /swiftshader|llvmpipe|lavapipe|softpipe|swrast|warp|microsoft basic|software|mesa offscreen/i;
const WEAK = /mali-[24t]|mali-g(31|51|52|57|68)\b|adreno \(tm\) ?[2-5]\d\d|adreno [2-5]\d\d|powervr|sgx|videocore|intel\(r\) (hd|uhd) graphics( [1-6]\d\d)?\b|gma/i;

export const isSoftwareGpu = (gpu = "") => SOFT.test(gpu);

/** Read the active WebGL/WebGPU renderer name string safely. */
export function rendererName(r) {
  try {
    const gl = r?.getContext?.();
    if (!gl) return "";
    const ext = gl.getExtension?.("WEBGL_debug_renderer_info");
    return String(gl.getParameter?.(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || "");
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
  if (memory != null && memory <= 2) return { tier: "clean", why: "≤ 2 GB memory", probe: false };
  if (WEAK.test(gpu)) return { tier: "clean", why: "entry-level GPU", probe: false };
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
 * under 40 % of the frame for UP_S: one step up; each step down doubles the hold before the next step up (hysteresis,
 * no flip-flop). Intervals over 250 ms (a hidden tab, a scene load) are skipped. Returns the new state on a change.
 */
export class Adapt {
  constructor({ tier = "real", locked = false, frame = 1000 / 30 } = {}) {
    this.tier = tier; this.locked = locked; this.ms = frame;
    this.i = 0; this.hold = Adapt.UP_S; this.t = 0; this.sumI = 0; this.sumW = 0; this.n = 0; this.cool = 0; this.drops = 0;
    this.base = tier; // the tier it started on: it may come back to it, never above it
  }
  get state() { return { tier: this.tier, ...LADDER[this.tier][this.i], level: this.i }; }
  frame(interval, work = 0) {
    if (!(interval > 0) || interval > 250) { this.reset(); return null; }
    if (this.cool > 0) { this.cool -= interval / 1000; return null; } // (the change settles first)
    this.t += interval / 1000; this.sumI += interval; this.sumW += work; this.n++;
    const mi = this.sumI / this.n, mw = this.sumW / this.n;
    if (this.t >= Adapt.DOWN_S && mi > this.ms * Adapt.SLOW) return this.step(-1);
    if (this.t >= this.hold) {
      if (mi <= this.ms * Adapt.FAST && mw < this.ms * 0.4) return this.step(1);
      this.reset();
    } else if (this.t >= Adapt.DOWN_S && mi <= this.ms * Adapt.SLOW && mi > this.ms * Adapt.FAST) this.reset(); // ok, no head-room
    return null;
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
      else if (this.tier === "clean" && this.base === "real" && !this.locked) { this.tier = "real"; this.i = LADDER.real.length - 1; }
      else return null;
    }
    return this.state;
  }
  reset() { this.t = 0; this.sumI = 0; this.sumW = 0; this.n = 0; }
}
Adapt.DOWN_S = 2; Adapt.UP_S = 6; Adapt.COOL_S = 3; Adapt.SLOW = 1.25; Adapt.FAST = 1.06;
