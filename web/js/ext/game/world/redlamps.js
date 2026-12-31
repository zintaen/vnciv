// The red lamps on tall buildings, for aircraft: by rule on every building of TALL m and more, at two far corners of its
// roof (illustrative: no list of the real ones). They swell and fade together, 30 times a minute, and never go out quite.
import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Points, PointsMaterial } from "../../../vendor/three/three.module.js";

export const TALL = 45, PERIOD = 2; // m; s
/** How bright at t s: 0.3 … 1, soft. */
export const pulse = (t) => 0.3 + 0.7 * (0.5 - 0.5 * Math.cos((2 * Math.PI * (t % PERIOD)) / PERIOD)) ** 2;
/** Two far corners of a footprint row's ring ([.., .., x, y, x, y …]) → [[x, y], [x, y]]. */
export function corners(row) {
  const P = []; for (let i = 2; i + 1 < row.length; i += 2) P.push([row[i], row[i + 1]]);
  const far = ([x, y]) => P.reduce((a, b) => (Math.hypot(b[0] - x, b[1] - y) > Math.hypot(a[0] - x, a[1] - y) ? b : a));
  const a = far(P[0]); return [a, far(a)];
}
let mat = null; const dots = {};
/** A soft round light (shared): a lamp's halo, bright in its middle; wide: what a lamp throws on the ground. */
export function softDot(wide = false) {
  if (dots[wide]) return dots[wide];
  const c = document.createElement("canvas"); c.width = c.height = 32;
  const x = c.getContext("2d"), g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  for (const [k, a] of wide ? [[0, 1], [0.35, 0.72], [0.7, 0.2], [1, 0]] : [[0, 1], [0.18, 0.9], [0.35, 0.22], [0.7, 0.04], [1, 0]]) g.addColorStop(k, `rgba(255,255,255,${a})`);
  x.fillStyle = g; x.fillRect(0, 0, 32, 32); const dot = (dots[wide] = new CanvasTexture(c)); dot.userData.shared = true; return dot;
}
/** at: [[x, height, z]] (the scene's metres) → Points, or null without any. */
export function redLamps(at) {
  if (!at.length || !globalThis.document) return null;
  if (!mat) {
    mat = new PointsMaterial({ size: 4.5, map: softDot(), transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, visible: false }); mat.color.setRGB(3.2, 0.16, 0.1); // (a lamp, not a painted dot: the bloom takes it up)
    mat.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <logdepthbuf_vertex>", "gl_PointSize = max(min(gl_PointSize, 14.0), 9.0 * exp(mvPosition.z / 1500.0));\n#include <logdepthbuf_vertex>"); }; // (seen well past the tower's own windows, gone with it in the haze)
    mat.userData.shared = true;
  }
  const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(Float32Array.from(at.flat()), 3));
  const p = new Points(g, mat); p.name = "redLamps"; return p;
}
/** Each step: lit 0 … 1 (the lamps of the hour). */
export function blink(t, lit) { if (mat) { mat.visible = lit > 0.05; mat.opacity = lit * pulse(t); } }
