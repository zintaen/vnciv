// One deliberate step past the end of a zoom (pure, no DOM): the map's last level → the flight down to the street, the
// street camera's farthest → back up. Reaching the end starts nothing: the zoom must rest there first, so a wheel's or a
// pinch's run-on never counts, however long it runs (nor does the fading tail of two fingers' swipe; a new swipe into that
// tail does: its deltas rise again). Then one mouse wheel notch, one press of + or a short pinch is enough. Someone who keeps
// turning a mouse wheel at the end for STEADY ms, as strongly as before, means it too: only a swipe's tail fades.

/** gain: the zoom asked for (a factor) within `within` ms of the step's start, after `rest` ms without any zoom.
 *  → {feed(t, f, atEnd): f the factor asked for at time t (over 1 goes on past the end, under 1 comes back), atEnd: the zoom is
 *  at its end already → true when the step is taken, armed(t): it has rested and the next zoom counts} */
const STEADY = 800, STRONG = 0.02; // ms; the least one event asks for
export function createStep({ rest = 300, within = 600, gain = 1.15 } = {}) {
  const need = Math.log(gain) - 1e-9;
  let last = -Infinity, from = 0, sum = 0, live = false, end = false, on = [], since = null, top = 0, low = Infinity; // (top: the stream's strongest event, low: the weakest since)
  return {
    feed(t, f, atEnd) {
      const fresh = t - last >= rest;
      if (fresh || !atEnd || f <= 1) { on = []; since = null; }
      last = t; end = atEnd;
      const g = Math.log(f), again = !live && low < Infinity && atEnd && g > Math.max(3 * low, low + 0.02);
      if (atEnd && g >= STRONG) { // (by what comes in a time, not by the single event: a busy page gets several notches as one)
        on.push([t, g]); since ??= t; while (t - on[0][0] > STEADY) on.shift();
        const late = on.reduce((s, q) => s + (t - q[0] < STEADY / 2 ? q[1] : 0), 0), all = on.reduce((s, q) => s + q[1], 0);
        if (on.length > 3 && t - since >= STEADY && late >= 0.6 * (all - late)) { since = Infinity; live = false; return true; }
      }
      if (fresh || again) top = 0;
      if (g <= 0) top = low = Infinity; else if (g >= top) top = low = g; else low = Math.min(low, g);
      if (fresh || again) { live = true; from = t; sum = 0; }
      if (!atEnd || f < 1 || t - from > within) live = false;
      if (!live) return false;
      sum += g;
      if (sum < need) return false;
      live = false; since = Infinity;
      return true;
    },
    armed: (t) => end && t - last >= rest,
  };
}
