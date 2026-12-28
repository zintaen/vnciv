// Dynamic resolution (DRS): the scene's render scale follows the frame time. It judges whole windows of frames, not
// runs of them, so tiles arriving and shaders compiling do not cost sharpness, and it finds its way back: a display
// never hands out frames faster than its refresh (16.7 ms at 60 Hz), so "on time" is all the head-room there is to see.
// (The first version waited for frames under 13 ms to restore the scale: at 60 Hz it could only go down, to 0.72 of
// each side, half the pixels, stretched over the monitor.)

/** From this share of a late frame on it was the script's. */
const SCRIPT = 0.85;

/**
 * @param {object} [opts]
 * @param {number} [opts.initial=1] first scale, in [min, max]
 * @param {number} [opts.min=0.72] the floor (post.js keeps the picture itself above PR_FLOOR device pixels)
 * @param {number} [opts.max=1]
 * @param {number} [opts.stepDown=0.08]
 * @param {number} [opts.stepUp=0.08]
 * @param {number} [opts.targetMs=17.5] a frame longer than this is late (60 fps)
 * @param {number} [opts.window=40] frames judged together (0.7 s at 60 fps)
 * @param {number} [opts.lateDown=0.4] share of late frames that lowers the scale
 * @param {number} [opts.lateUp=0.08] share under which a window counts as on time
 * @param {number} [opts.settleUp=6] on-time windows before a step up (doubled after each step up that did not hold)
 * @param {number} [opts.maxOutlierMs=120] frames slower than this are not judged (tab switch, compile)
 * @param {boolean} [opts.disabled=false] e.g. a software GPU
 * @param {(scale: number) => void} [opts.onScale] called when the scale changes
 */
export function createDrs({
  initial = 1, min = 0.72, max = 1, stepDown = 0.08, stepUp = 0.08, targetMs = 17.5, window = 40,
  lateDown = 0.4, lateUp = 0.08, settleUp = 6, maxOutlierMs = 120, disabled = false, onScale = null,
} = {}) {
  const clamp = (v) => Math.max(min, Math.min(max, +v.toFixed(3)));
  let scale = clamp(initial);
  let off = !!disabled;
  let n = 0, late = 0, sum = 0; // this window
  let good = 0, wait = settleUp, climbed = 0; // on-time windows in a row; how many a step up needs; windows since one
  // when even the floor is late, resolution is not what the frames wait for: "try" the full scale, then "full" (it cost
  // nothing: stay sharp) or "floor" (it did: stay low)
  let futile = "", floorMs = 0;

  function apply(next) {
    const c = clamp(next);
    if (c === scale) return false;
    scale = c;
    onScale?.(scale);
    return true;
  }
  const clear = () => { n = late = sum = good = climbed = 0; wait = settleUp; futile = ""; };

  function judge(share, mean) {
    if (climbed && ++climbed > 8) { climbed = 0; wait = settleUp; } // (the step up held)
    if (share <= lateUp) {
      futile = "";
      if (++good >= wait && scale < max) { good = 0; climbed = 1; apply(scale + stepUp); }
      return;
    }
    good = 0;
    if (futile === "try") {
      futile = mean > floorMs * 1.1 ? "floor" : "full";
      if (futile === "floor") apply(min);
      return;
    }
    if (share < lateDown || futile) return;
    if (climbed) { climbed = 0; wait = Math.min(wait * 2, 96); }
    if (!apply(scale - stepDown)) { futile = "try"; floorMs = mean; apply(max); }
  }

  return {
    get scale() { return scale; },
    get disabled() { return off; },
    setDisabled(v) {
      off = !!v;
      clear();
      if (off) apply(max);
    },
    reset(v = max) {
      clear();
      return apply(v);
    },
    /** Feed one real rAF frame duration in milliseconds, and how much of it the game's own script took; returns the current scale
     *  multiplier. A frame the script alone filled waited for the processor: a smaller picture would not have been faster. */
    sample(frameMs, workMs = 0) {
      if (off || !Number.isFinite(frameMs) || frameMs <= 0 || frameMs > maxOutlierMs) return scale;
      n++; sum += frameMs;
      if (frameMs > targetMs && workMs < frameMs * SCRIPT) late++;
      if (n >= window) {
        const share = late / n, mean = sum / n;
        n = late = sum = 0;
        judge(share, mean);
      }
      return scale;
    },
    state() { return { scale, min, max, disabled: off, good, wait, futile }; },
  };
}
