// The national flag, defined once (owner 2026-12-29): length to height 3 : 2, red #DA251D, a yellow #FFFF00 five-pointed star in the
// middle, upright, its outer points a fifth of the length from the centre. Everything that draws a flag takes it from here;
// the marks written into index.html, travel.html and app/welcome.js cannot, so flag.test.mjs compares them.
export const RED = "#DA251D", YELLOW = "#FFFF00", RATIO = 1.5, INNER = 0.381966;
/** The star's ten corners, its middle at (0, 0), y down, for a flag `w` long. */
export const star = (w) => Array.from({ length: 10 }, (_, i) => { const r = (w / 5) * (i % 2 ? INNER : 1), a = -Math.PI / 2 + (i * Math.PI) / 5; return [Math.cos(a) * r, Math.sin(a) * r]; });
/** Fill the star on a canvas, its middle at (x, y). */
export function paintStar(g, w, x = 0, y = 0) { g.beginPath(); for (const [u, v] of star(w)) g.lineTo(x + u, y + v); g.closePath(); g.fillStyle = YELLOW; g.fill(); }
