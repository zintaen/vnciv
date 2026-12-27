// The face of a Vietnamese street-name plate for world/signs.js (the plates are the cities' own: QCVN 41 leaves their look to
// them). The signs of QCVN 41 are drawn by core/signs.js alone.
const QCVN_BLUE = "#0047ab";

function splitStreetLines(t) {
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [t];
  let best = 1, bestDiff = Infinity;
  for (let k = 1; k < words.length; k++) {
    const a = words.slice(0, k).join(" ").length;
    const b = words.slice(k).join(" ").length;
    const diff = Math.abs(a - b);
    if (diff < bestDiff) { bestDiff = diff; best = k; }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawStreetPlate(ctx, W, H, name) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#004cb5");
  grad.addColorStop(1, "#003c8f");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Outer galvanized plate rim + crisp white inner QCVN border
  ctx.strokeStyle = "#d8dde4";
  ctx.lineWidth = Math.max(2, H * 0.032);
  ctx.strokeRect(1, 1, W - 2, H - 2);

  const pad = Math.round(H * 0.085);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(3, H * 0.052);
  drawRoundedRectPath(ctx, pad, pad, W - pad * 2, H - pad * 2, Math.max(4, H * 0.06));
  ctx.stroke();

  // Subtle corner mounting rivets
  ctx.fillStyle = "rgba(255,255,255,0.62)";
  const rOff = pad + Math.max(5, H * 0.075);
  for (const [rx, ry] of [[rOff, H / 2], [W - rOff, H / 2]]) {
    ctx.beginPath();
    ctx.arc(rx, ry, Math.max(2, H * 0.022), 0, Math.PI * 2);
    ctx.fill();
  }

  const txt = name.toLocaleUpperCase("vi");
  const lines = (H > 128 && txt.length > 16) || txt.length > 22 ? splitStreetLines(txt) : [txt];
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let size = Math.min(H * (lines.length > 1 ? 0.30 : 0.48), 78);
  const maxW = W * 0.80, maxH = H * 0.68;
  const fits = () => {
    ctx.font = `700 ${size}px "Be Vietnam Pro", "Noto Sans", system-ui, "Segoe UI", Roboto, sans-serif`;
    const mw = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const mh = lines.length * size * 1.12;
    return mw <= maxW && mh <= maxH;
  };
  while (!fits() && size > 10) size -= 2;
  const lineH = size * 1.12;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], W / 2, H / 2 + (i - (lines.length - 1) / 2) * lineH);
  }
}

/** A street-name plate's face as a canvas (world/signs.js, measured/art.js): w × h m, `scale` of its pixels. */
export function drawStreetName(name, w = 0.9, h = 0.28, targetCanvas = null, scale = 1) {
  const c = targetCanvas || document.createElement("canvas"), ctx = c.getContext("2d"), sc = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const W = 512, H = Math.max(96, Math.round((W * (h || 0.28)) / (w || 0.9)));
  c.width = Math.max(1, Math.round(W * sc)); c.height = Math.max(1, Math.round(H * sc));
  if (sc !== 1) { ctx.save(); ctx.scale(sc, sc); }
  drawStreetPlate(ctx, W, H, name);
  if (sc !== 1) ctx.restore();
  return c;
}
