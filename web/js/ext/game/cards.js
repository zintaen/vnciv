// Shareable cards of the role-play mode (phase G3): a PNG drawn on a canvas in the browser (no external service, no
// upload). Sizes: SIZES.wide 1200 × 630 (the link-preview / feed size Facebook and Zalo show whole) and SIZES.square
// 1080 × 1080. The art is drawn in code: a paper card, a dot map of the game's 65 scenes from their atlas positions
// (visited provinces stamped red), the counts. Texts come translated from the caller (./play.js).
export const SIZES = { wide: [1200, 630], square: [1080, 1080] };
const INK = "#2a2216", RED = "#b8322a", GOLD = "#c9a45c", PAPER = "#f6ecd4";

/**
 * Draw the card into canvas (resized to the size). d = {title, lines: [text], badge, footer, dots: [{x, y, on}] (atlas
 * map units, y down)}. Returns the canvas.
 */
export function drawCard(canvas, d, size = "wide") {
  const [W, H] = SIZES[size] || SIZES.wide, sq = H > W * 0.8;
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext("2d");
  // paper with a soft vignette and a double gold frame
  const g = c.createRadialGradient(W * 0.45, H * 0.4, 50, W * 0.5, H * 0.5, Math.max(W, H) * 0.75);
  g.addColorStop(0, "#fbf4e2"); g.addColorStop(1, "#e3cfa2");
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.strokeStyle = GOLD; c.lineWidth = 6; c.strokeRect(18, 18, W - 36, H - 36);
  c.lineWidth = 1.5; c.strokeRect(30, 30, W - 60, H - 60);
  // the dot map: a box on the right (wide) or the lower half (square)
  const box = sq ? [W * 0.5 - H * 0.21, H * 0.44, H * 0.42, H * 0.5] : [W * 0.64, 54, W * 0.3, H - 108];
  const dots = d.dots || [];
  if (dots.length) {
    const xs = dots.map((p) => p.x), ys = dots.map((p) => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = Math.min(box[2] / Math.max(1, x1 - x0), box[3] / Math.max(1, y1 - y0));
    const ox = box[0] + (box[2] - (x1 - x0) * k) / 2, oy = box[1] + (box[3] - (y1 - y0) * k) / 2;
    const P = (p) => [ox + (p.x - x0) * k, oy + (p.y - y0) * k];
    for (const p of dots) {
      const [x, y] = P(p);
      c.beginPath(); c.arc(x, y, p.on ? 9 : 5, 0, Math.PI * 2);
      c.fillStyle = p.on ? RED : "#8a7a5866"; c.fill();
      if (p.on) { c.lineWidth = 2; c.strokeStyle = PAPER; c.stroke(); }
    }
  }
  // the stamp badge
  const bx = sq ? W - 150 : W * 0.64 - 70, by = sq ? 150 : H - 130;
  c.save(); c.translate(bx, by); c.rotate(-0.21);
  c.strokeStyle = RED; c.lineWidth = 5; c.beginPath(); c.arc(0, 0, 70, 0, Math.PI * 2); c.stroke();
  c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 60, 0, Math.PI * 2); c.stroke();
  c.fillStyle = RED; c.textAlign = "center"; c.textBaseline = "middle"; c.font = "700 34px Georgia, serif";
  c.fillText(d.badge || "", 0, 0, 110);
  c.restore();
  // texts
  c.fillStyle = INK; c.textAlign = "left"; c.textBaseline = "alphabetic";
  const left = 70, maxW = sq ? W - 140 - 170 : W * 0.56 - 40; // (square: clear of the badge, top right)
  let y = sq ? 130 : 140;
  c.font = `700 ${sq ? 56 : 50}px Georgia, serif`;
  for (const line of wrap(c, d.title || "", maxW)) { c.fillText(line, left, y); y += sq ? 66 : 60; }
  y += 14;
  c.font = `400 ${sq ? 32 : 28}px system-ui, sans-serif`;
  for (const l of d.lines || []) { c.fillText(l, left, y, maxW); y += sq ? 46 : 42; }
  c.fillStyle = "#6b5a3a"; c.font = "400 22px system-ui, sans-serif";
  c.fillText(d.footer || "", left, H - 52, W - 2 * left);
  return canvas;
}

/** Break text into lines that fit maxW (at spaces). */
export function wrap(c, text, maxW) {
  const out = [];
  let cur = "";
  for (const w of String(text).split(/\s+/)) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && c.measureText(next).width > maxW) { out.push(cur); cur = w; } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

/** The card as a PNG Blob. */
export function cardBlob(d, size) {
  const cv = drawCard(document.createElement("canvas"), d, size);
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("no PNG"))), "image/png"));
}
