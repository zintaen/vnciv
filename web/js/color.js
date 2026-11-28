export function parseHex(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// k > 0 lightens toward white, k < 0 darkens toward black.
export function shade(c, k) {
  return k >= 0 ? mix(c, [255, 255, 255], k) : mix(c, [0, 0, 0], -k);
}

export function desaturate(c, t) {
  const g = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  return mix(c, [g, g, g], t);
}

export const css = (c, a = 1) =>
  a >= 1 ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

export function rampColor(stops, t) {
  t = Math.min(1, Math.max(0, t));
  const f = t * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(f));
  return mix(stops[k], stops[k + 1], f - k);
}

// Civ-style "player colours" for states; neighbouring states get different ones.
export const STATE_PALETTE = [
  "#d8483f", "#3b7dd8", "#e2b23a", "#3aa865", "#9a58d0", "#e57c32",
  "#2fb3b0", "#d9549b", "#8cb83a", "#5b6fd8", "#b8653a", "#56c1e6",
].map(parseHex);

// Relative luminance (0..1) of an [r, g, b] colour, for picking readable text on top of it.
export function luminance(c) {
  const f = (v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}

export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// --- colour-blind-safe palettes (ext/tableview: the "Bản đồ" panel's palette switches) ----------------------------
// Mode "default" keeps each lens's own ramp; "cvd" and "hc" (high contrast, which also thickens borders) swap in ramps
// that stay ordered and distinct under deuteranopia, protanopia and tritanopia (matplotlib's viridis / cividis /
// inferno and ColorBrewer PuOr, 6 samples; Okabe–Ito for categories). Measured in tests/test_a11y.py (ΔE2000 between
// neighbouring stops after a Machado 2009 simulation).
export const CVD_RAMPS = {
  good: ["#440154", "#414487", "#2a788e", "#22a884", "#7ad151", "#fde725"], // viridis
  neutral: ["#00224e", "#35456c", "#666970", "#948e77", "#c8b866", "#fee838"], // cividis
  bad: ["#1e0c45", "#67166e", "#ad305d", "#e65d2f", "#fca80d", "#f5f992"], // inferno 0.12–0.98
};
// PuOr reversed, 11 samples: a diverging scale centred on zero (purple below, orange above)
const DIVERGING = ["#2d004b", "#532687", "#8073ac", "#b1aad1", "#d8daeb", "#f7f7f6", "#fee0b6", "#fcb761", "#e08214", "#b25706", "#7f3b08"].map(parseHex);
export const CVD_CATEGORIES = ["#f0e442", "#009e73", "#56b4e9", "#d55e00", "#cc79a7", "#0072b2", "#e69f00", "#000000"]; // Okabe–Ito

const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** The 6-stop ramp (hex) a lens gets in a palette mode; categories get their own colours (paletteCategories). */
export function paletteRamp(lens, mode) {
  if (mode !== "cvd" && mode !== "hc") return null;
  const [d0, d1] = lens.domain || [0, 1];
  if (lens.scale !== "log" && d0 < 0 && d1 > 0) {
    // a scale through zero: diverging, zero at the centre colour; each stop at its own value along the domain
    const m = Math.max(-d0, d1);
    return Array.from({ length: 6 }, (_, k) => hex(rampColor(DIVERGING, 0.5 + (d0 + (k / 5) * (d1 - d0)) / (2 * m))));
  }
  return [...(CVD_RAMPS[lens.higher_is] || CVD_RAMPS.neutral)];
}

const originals = new WeakMap(); // lens → {ramp: [...], cats: [...]} as loaded
/**
 * Recolour lenses in place for a palette mode ("default" restores them). The ramp ARRAY is edited, not replaced, so
 * every lens view spread from a lens ({...lens, values}: the timeline's years, the split view) shares the change.
 */
export function applyPalette(lenses, mode) {
  for (const l of lenses) {
    if (!Array.isArray(l?.ramp)) continue;
    if (!originals.has(l)) originals.set(l, { ramp: [...l.ramp], cats: (l.categories || []).map((c) => c.color) });
    const o = originals.get(l);
    const cat = l.format === "category" && Array.isArray(l.categories);
    const safe = mode === "cvd" || mode === "hc";
    const next = !safe ? o.ramp : cat ? o.ramp.map((c, k) => CVD_CATEGORIES[k] || c) : paletteRamp(l, mode);
    l.ramp.length = next.length;
    next.forEach((c, k) => (l.ramp[k] = c));
    if (cat) l.categories.forEach((c, k) => { if (o.cats[k] != null) c.color = safe ? CVD_CATEGORIES[k] || o.cats[k] : o.cats[k]; });
  }
}
