// Adaptive Dynamic Resolution Scaling (DRS): adjusts the 3D render scale cleanly inside a hysteresis window when
// sustained rAF frame times exceed budget, leaving idle pauses, software GL renderers, and shader-compile hitches alone.

/**
 * Create an adaptive dynamic resolution scaler with hysteresis and outlier protection.
 * @param {object} [opts]
 * @param {number} [opts.initial=1] Initial scale multiplier in [min, max].
 * @param {number} [opts.min=0.72] Minimum scale multiplier (floor).
 * @param {number} [opts.max=1] Maximum scale multiplier (ceiling).
 * @param {number} [opts.stepDown=0.08] Amount to reduce scale on sustained slow frames.
 * @param {number} [opts.stepUp=0.04] Amount to restore scale on sustained fast frames.
 * @param {number} [opts.targetMs=17.5] Slow-frame threshold in ms (~57 FPS).
 * @param {number} [opts.recoverMs=13] Fast-frame recovery threshold in ms (~77 FPS).
 * @param {number} [opts.settleDown=8] Consecutive slow frames required before scaling down.
 * @param {number} [opts.settleUp=16] Consecutive fast frames required before scaling up.
 * @param {number} [opts.maxOutlierMs=120] Ignore frames slower than this (tab switch / compile hitch).
 * @param {boolean} [opts.disabled=false] Disable scaling (e.g. software GPU / explicit lock).
 * @param {(scale: number) => void} [opts.onScale] Callback invoked whenever scale changes.
 */
export function createDrs({
  initial = 1,
  min = 0.72,
  max = 1,
  stepDown = 0.08,
  stepUp = 0.04,
  targetMs = 17.5,
  recoverMs = 13,
  settleDown = 8,
  settleUp = 16,
  maxOutlierMs = 120,
  disabled = false,
  onScale = null,
} = {}) {
  const clamp = (v) => Math.max(min, Math.min(max, +v.toFixed(3)));
  let scale = clamp(initial);
  let off = !!disabled;
  let over = 0;
  let under = 0;

  function apply(next) {
    const c = clamp(next);
    if (c === scale) return false;
    scale = c;
    onScale?.(scale);
    return true;
  }

  return {
    get scale() { return scale; },
    get disabled() { return off; },
    setDisabled(v) {
      off = !!v;
      over = 0;
      under = 0;
      if (off) apply(max);
    },
    reset(v = max) {
      over = 0;
      under = 0;
      return apply(v);
    },
    /** Feed one real rAF frame duration in milliseconds; returns the current scale multiplier. */
    sample(frameMs) {
      if (off || !Number.isFinite(frameMs) || frameMs <= 0) return scale;
      if (frameMs > maxOutlierMs) {
        over = 0;
        under = 0;
        return scale;
      }
      if (frameMs > targetMs) {
        over++;
        under = 0;
        if (over >= settleDown) {
          over = 0;
          apply(scale - stepDown);
        }
      } else if (frameMs < recoverMs) {
        under++;
        over = 0;
        if (under >= settleUp) {
          under = 0;
          apply(scale + stepUp);
        }
      } else {
        if (over > 0) over--;
        if (under > 0) under--;
      }
      return scale;
    },
    state() {
      return { scale, min, max, disabled: off, overCount: over, underCount: under };
    },
  };
}
