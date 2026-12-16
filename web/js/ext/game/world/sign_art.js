// High-DPI QCVN 41:2019/BGTVT Vietnamese traffic sign & street-name plaque artwork renderer for `world/signs.js`.
// Supports street-name plates, R.122 STOP, P.127 speed limits, P.101/P.102/P.103a/P.104/P.106a/P.123/P.124/P.130/P.131,
// DP.* end-of-prohibition, W.* yellow warning triangles, R.* mandatory circles, and I.* guide signs.

const QCVN_RED = "#c8102e";
const QCVN_BLUE = "#0047ab";
const QCVN_SIGNAL_BLUE = "#0052a5";
const QCVN_YELLOW = "#ffd200";
const QCVN_INK = "#111111";

/** Pure metadata parser for any `face` string used by `world/signs.js` / `world/spots.js`. */
export function qcvnSignMeta(face) {
  const s = String(face ?? "").trim();
  if (!s.startsWith("#")) {
    return { kind: "plate", code: "I.4xx", value: s, shape: "rect", bg: QCVN_BLUE, fg: "#ffffff" };
  }
  const raw = s.slice(1);
  if (raw === "stop" || raw === "R.122") {
    return { kind: "stop", code: "R.122", value: "STOP", shape: "octagon", bg: QCVN_RED, fg: "#ffffff" };
  }
  if (/^v\d+$/.test(raw)) {
    return { kind: "speed", code: "P.127", value: raw.slice(1), shape: "circle", bg: "#ffffff", fg: QCVN_INK };
  }
  const [code, value = null] = raw.split(":");
  if (code === "P.127" && value) {
    return { kind: "speed", code, value, shape: "circle", bg: "#ffffff", fg: QCVN_INK };
  }
  if (code.startsWith("P.") || code.startsWith("DP.")) {
    return {
      kind: code.startsWith("DP.") ? "end_prohibit" : "prohibit",
      code,
      value,
      shape: "circle",
      bg: code === "P.102" ? QCVN_RED : code.startsWith("P.13") ? QCVN_SIGNAL_BLUE : "#ffffff",
      fg: QCVN_INK,
    };
  }
  if (code.startsWith("W.")) {
    return { kind: "warning", code, value, shape: "triangle", bg: QCVN_YELLOW, fg: QCVN_INK };
  }
  if (code.startsWith("R.")) {
    return { kind: "mandatory", code, value, shape: "circle", bg: QCVN_SIGNAL_BLUE, fg: "#ffffff" };
  }
  return { kind: "guide", code, value, shape: "rect", bg: QCVN_SIGNAL_BLUE, fg: "#ffffff" };
}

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

function fillCircleDisc(ctx, S, fill = "#ffffff", r = S * 0.39) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, r, 0, Math.PI * 2);
  ctx.fill();
}

function drawRedSlash(ctx, S, r = S * 0.365, reverse = false) {
  const c = S / 2, d = (r * 0.90) / Math.SQRT2;
  const x0 = reverse ? c + d : c - d, y0 = c - d;
  const x1 = reverse ? c - d : c + d, y1 = c + d;
  ctx.lineCap = "butt";
  // Thin white separation halo over black pictograms
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = S * 0.115;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.strokeStyle = QCVN_RED;
  ctx.lineWidth = S * 0.085;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function drawArrowHead(ctx, x, y, angle, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.65, -size * 0.72);
  ctx.lineTo(-size * 0.35, 0);
  ctx.lineTo(-size * 0.65, size * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCarSilhouette(ctx, cx, cy, sc) {
  ctx.fillStyle = QCVN_INK;
  ctx.beginPath();
  // Cabin
  ctx.moveTo(cx - 26 * sc, cy - 2 * sc);
  ctx.lineTo(cx - 18 * sc, cy - 22 * sc);
  ctx.lineTo(cx + 18 * sc, cy - 22 * sc);
  ctx.lineTo(cx + 26 * sc, cy - 2 * sc);
  // Lower body
  ctx.lineTo(cx + 34 * sc, cy);
  ctx.lineTo(cx + 34 * sc, cy + 16 * sc);
  ctx.lineTo(cx - 34 * sc, cy + 16 * sc);
  ctx.lineTo(cx - 34 * sc, cy);
  ctx.closePath();
  ctx.fill();
  // Wheels
  ctx.fillRect(cx - 28 * sc, cy + 16 * sc, 12 * sc, 9 * sc);
  ctx.fillRect(cx + 16 * sc, cy + 16 * sc, 12 * sc, 9 * sc);
  // Windshield & headlights cutout
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(cx - 16 * sc, cy - 17 * sc, 32 * sc, 12 * sc);
  ctx.beginPath();
  ctx.arc(cx - 22 * sc, cy + 7 * sc, 4.5 * sc, 0, Math.PI * 2);
  ctx.arc(cx + 22 * sc, cy + 7 * sc, 4.5 * sc, 0, Math.PI * 2);
  ctx.fill();
}

function drawMotoSilhouette(ctx, cx, cy, sc) {
  ctx.strokeStyle = QCVN_INK;
  ctx.fillStyle = QCVN_INK;
  ctx.lineWidth = 4.5 * sc;
  // Two wheels
  ctx.beginPath();
  ctx.arc(cx - 22 * sc, cy + 14 * sc, 11 * sc, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + 22 * sc, cy + 14 * sc, 11 * sc, 0, Math.PI * 2);
  ctx.stroke();
  // Frame & fork
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx - 22 * sc, cy + 14 * sc);
  ctx.lineTo(cx - 4 * sc, cy + 2 * sc);
  ctx.lineTo(cx + 14 * sc, cy - 12 * sc);
  ctx.lineTo(cx + 22 * sc, cy + 14 * sc);
  ctx.moveTo(cx - 12 * sc, cy - 2 * sc);
  ctx.lineTo(cx + 6 * sc, cy - 2 * sc);
  ctx.moveTo(cx + 14 * sc, cy - 12 * sc);
  ctx.lineTo(cx + 7 * sc, cy - 20 * sc);
  ctx.stroke();
  // Rider torso & helmet
  ctx.beginPath();
  ctx.arc(cx - 4 * sc, cy - 23 * sc, 6.5 * sc, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 6 * sc;
  ctx.beginPath();
  ctx.moveTo(cx - 6 * sc, cy - 15 * sc);
  ctx.lineTo(cx - 10 * sc, cy - 1 * sc);
  ctx.moveTo(cx - 5 * sc, cy - 13 * sc);
  ctx.lineTo(cx + 9 * sc, cy - 16 * sc);
  ctx.stroke();
}

function drawTruckSilhouette(ctx, cx, cy, sc) {
  ctx.fillStyle = QCVN_INK;
  // Cargo box + cab
  ctx.fillRect(cx - 34 * sc, cy - 20 * sc, 42 * sc, 28 * sc);
  ctx.beginPath();
  ctx.moveTo(cx + 10 * sc, cy - 14 * sc);
  ctx.lineTo(cx + 25 * sc, cy - 14 * sc);
  ctx.lineTo(cx + 33 * sc, cy - 2 * sc);
  ctx.lineTo(cx + 33 * sc, cy + 8 * sc);
  ctx.lineTo(cx + 10 * sc, cy + 8 * sc);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(cx + 14 * sc, cy - 10 * sc, 13 * sc, 9 * sc);
  ctx.fillStyle = QCVN_INK;
  ctx.beginPath();
  ctx.arc(cx - 18 * sc, cy + 13 * sc, 7 * sc, 0, Math.PI * 2);
  ctx.arc(cx + 20 * sc, cy + 13 * sc, 7 * sc, 0, Math.PI * 2);
  ctx.fill();
}

function drawStopSign(ctx, S) {
  const c = S / 2, rOut = S * 0.465, rIn = S * 0.425;
  const poly = (rad) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      const px = c + rad * Math.cos(a), py = c + rad * Math.sin(a);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  ctx.fillStyle = QCVN_RED;
  poly(rOut);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = S * 0.036;
  poly(rIn);
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${Math.round(S * 0.255)}px system-ui, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("STOP", c, c + S * 0.015);
}

function drawWarningTriangle(ctx, S, inverted = false) {
  const c = S / 2, r = S * 0.44;
  const pts = inverted
    ? [[c - r * 0.94, c - r * 0.56], [c + r * 0.94, c - r * 0.56], [c, c + r * 0.96]]
    : [[c, c - r * 0.96], [c + r * 0.94, c + r * 0.68], [c - r * 0.94, c + r * 0.68]];
  ctx.lineJoin = "round";
  ctx.fillStyle = QCVN_YELLOW;
  ctx.strokeStyle = QCVN_RED;
  ctx.lineWidth = S * 0.085;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  ctx.lineTo(pts[1][0], pts[1][1]);
  ctx.lineTo(pts[2][0], pts[2][1]);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawProhibitOrEnd(ctx, S, meta) {
  const c = S / 2;
  if (meta.kind === "speed") {
    fillCircleDisc(ctx, S, "#ffffff");
    ctx.fillStyle = QCVN_INK;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const digits = meta.value.length;
    const fsz = Math.round(S * (digits >= 3 ? 0.32 : 0.40));
    ctx.font = `800 ${fsz}px system-ui, "Segoe UI", Roboto, sans-serif`;
    ctx.fillText(meta.value, c, c + S * 0.025);
    return;
  }

  const code = meta.code;
  if (code === "P.101") {
    fillCircleDisc(ctx, S, "#ffffff");
    return;
  }
  if (code === "P.102") {
    fillCircleDisc(ctx, S, QCVN_RED, S * 0.45);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(c - S * 0.30, c - S * 0.068, S * 0.60, S * 0.136);
    return;
  }
  if (code === "P.130" || code.startsWith("P.131")) {
    fillCircleDisc(ctx, S, QCVN_SIGNAL_BLUE);
    // Crisp red border + diagonal slash(es)
    ctx.strokeStyle = QCVN_RED;
    ctx.lineWidth = S * 0.06;
    ctx.beginPath();
    ctx.arc(c, c, S * 0.37, 0, Math.PI * 2);
    ctx.stroke();
    drawRedSlash(ctx, S, S * 0.365, false);
    if (code === "P.130") drawRedSlash(ctx, S, S * 0.365, true);
    if (code === "P.131b" || code === "P.131c") {
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 ${Math.round(S * 0.17)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(code === "P.131b" ? "I" : "II", c - S * 0.14, c + S * 0.12);
    }
    return;
  }
  if (code.startsWith("DP.")) {
    fillCircleDisc(ctx, S, "#ffffff");
    if (code === "DP.127" && meta.value) {
      ctx.fillStyle = "#6e7278";
      ctx.font = `800 ${Math.round(S * 0.34)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(meta.value, c, c + S * 0.02);
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, S * 0.375, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = "#1b1d20";
    ctx.lineWidth = S * 0.022;
    for (let k = -2; k <= 2; k++) {
      const off = k * S * 0.038;
      ctx.beginPath();
      ctx.moveTo(c - S * 0.32 + off, c + S * 0.32 + off);
      ctx.lineTo(c + S * 0.32 + off, c - S * 0.32 + off);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  fillCircleDisc(ctx, S, "#ffffff");
  ctx.fillStyle = QCVN_INK;
  ctx.strokeStyle = QCVN_INK;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (code === "P.103a") {
    drawCarSilhouette(ctx, c, c, S / 256);
    drawRedSlash(ctx, S);
  } else if (code === "P.104") {
    drawMotoSilhouette(ctx, c, c + S * 0.02, S / 256);
    drawRedSlash(ctx, S);
  } else if (code.startsWith("P.106")) {
    drawTruckSilhouette(ctx, c, c, S / 256);
    drawRedSlash(ctx, S);
  } else if (code === "P.123a" || code === "P.123b") {
    const dir = code === "P.123a" ? -1 : 1;
    ctx.lineWidth = S * 0.072;
    ctx.beginPath();
    ctx.moveTo(c, c + S * 0.25);
    ctx.lineTo(c, c - S * 0.03);
    ctx.lineTo(c + dir * S * 0.17, c - S * 0.03);
    ctx.stroke();
    drawArrowHead(ctx, c + dir * S * 0.22, c - S * 0.03, dir < 0 ? Math.PI : 0, S * 0.09);
    drawRedSlash(ctx, S);
  } else if (code.startsWith("P.124")) {
    const isCar = code === "P.124b" || code === "P.124e" || code === "P.124f";
    const ox = isCar ? -S * 0.08 : 0;
    ctx.lineWidth = S * 0.064;
    ctx.beginPath();
    ctx.moveTo(c + S * 0.10 + ox, c + S * 0.24);
    ctx.lineTo(c + S * 0.10 + ox, c - S * 0.08);
    ctx.arc(c + ox, c - S * 0.08, S * 0.10, 0, Math.PI, true);
    ctx.lineTo(c - S * 0.10 + ox, c + S * 0.14);
    ctx.stroke();
    drawArrowHead(ctx, c - S * 0.10 + ox, c + S * 0.20, Math.PI / 2, S * 0.08);
    if (code === "P.124c" || code === "P.124d" || code === "P.124e" || code === "P.124f") {
      const dir = code === "P.124d" || code === "P.124f" ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(c + S * 0.10 + ox, c - S * 0.05);
      ctx.lineTo(c + dir * S * 0.19, c - S * 0.05);
      ctx.stroke();
      drawArrowHead(ctx, c + dir * S * 0.23, c - S * 0.05, dir < 0 ? Math.PI : 0, S * 0.075);
    }
    if (isCar) drawCarSilhouette(ctx, c + S * 0.16, c + S * 0.10, (S / 256) * 0.42);
    drawRedSlash(ctx, S);
  } else {
    // Generic prohibition fallback: bold code label + red diagonal bar
    ctx.font = `700 ${Math.round(S * 0.17)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(code, c, c);
    drawRedSlash(ctx, S);
  }
}

function drawWarning(ctx, S, meta) {
  const c = S / 2;
  const code = meta.code;
  if (code === "W.208") {
    drawWarningTriangle(ctx, S, true);
    return;
  }
  drawWarningTriangle(ctx, S, false);
  ctx.fillStyle = QCVN_INK;
  ctx.strokeStyle = QCVN_INK;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (code.startsWith("W.201")) {
    ctx.lineWidth = S * 0.065;
    ctx.beginPath();
    ctx.moveTo(c - S * 0.06, c + S * 0.18);
    ctx.lineTo(c - S * 0.06, c + S * 0.02);
    ctx.lineTo(c + S * 0.10, c - S * 0.10);
    ctx.stroke();
    drawArrowHead(ctx, c + S * 0.13, c - S * 0.13, -Math.PI / 4, S * 0.07);
  } else if (code.startsWith("W.205")) {
    ctx.lineWidth = S * 0.065;
    ctx.beginPath();
    ctx.moveTo(c, c - S * 0.16);
    ctx.lineTo(c, c + S * 0.18);
    ctx.moveTo(c - S * 0.15, c + S * 0.02);
    ctx.lineTo(c + S * 0.15, c + S * 0.02);
    ctx.stroke();
  } else if (code.startsWith("W.224")) {
    // Pedestrian figure + zebra dashes
    ctx.beginPath();
    ctx.arc(c, c - S * 0.13, S * 0.042, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = S * 0.042;
    ctx.beginPath();
    ctx.moveTo(c, c - S * 0.07);
    ctx.lineTo(c - S * 0.02, c + S * 0.07);
    ctx.lineTo(c - S * 0.09, c + S * 0.19);
    ctx.moveTo(c - S * 0.01, c + S * 0.06);
    ctx.lineTo(c + S * 0.08, c + S * 0.19);
    ctx.stroke();
  } else {
    ctx.font = `800 ${Math.round(S * 0.28)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("!", c, c + S * 0.04);
  }
}

function drawMandatoryOrGuide(ctx, S, meta) {
  const c = S / 2, code = meta.code;
  if (meta.kind === "mandatory") {
    fillCircleDisc(ctx, S, QCVN_SIGNAL_BLUE, S * 0.46);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = S * 0.028;
    ctx.beginPath();
    ctx.arc(c, c, S * 0.435, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#ffffff";
    ctx.lineCap = "round";
    if (code === "R.303") {
      ctx.lineWidth = S * 0.055;
      for (let i = 0; i < 3; i++) {
        const a0 = (i * Math.PI * 2) / 3 + 0.3, a1 = a0 + 1.35;
        ctx.beginPath();
        ctx.arc(c, c, S * 0.22, a0, a1);
        ctx.stroke();
        drawArrowHead(ctx, c + Math.cos(a1) * S * 0.22, c + Math.sin(a1) * S * 0.22, a1 + Math.PI / 2, S * 0.075);
      }
    } else {
      ctx.lineWidth = S * 0.072;
      ctx.beginPath();
      ctx.moveTo(c, c + S * 0.24);
      ctx.lineTo(c, c - S * 0.16);
      ctx.stroke();
      drawArrowHead(ctx, c, c - S * 0.22, -Math.PI / 2, S * 0.095);
    }
    return;
  }

  // Guide signs (I.401 priority diamond, I.407a one-way, I.423a pedestrian)
  if (code === "I.401") {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(c, S * 0.06);
    ctx.lineTo(S * 0.94, c);
    ctx.lineTo(c, S * 0.94);
    ctx.lineTo(S * 0.06, c);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = QCVN_YELLOW;
    ctx.beginPath();
    ctx.moveTo(c, S * 0.16);
    ctx.lineTo(S * 0.84, c);
    ctx.lineTo(c, S * 0.84);
    ctx.lineTo(S * 0.16, c);
    ctx.closePath();
    ctx.fill();
    return;
  }

  ctx.fillStyle = QCVN_SIGNAL_BLUE;
  drawRoundedRectPath(ctx, S * 0.06, S * 0.06, S * 0.88, S * 0.88, S * 0.07);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = S * 0.032;
  drawRoundedRectPath(ctx, S * 0.095, S * 0.095, S * 0.81, S * 0.81, S * 0.05);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#ffffff";
  ctx.lineCap = "round";
  if (code === "I.407a") {
    ctx.lineWidth = S * 0.08;
    ctx.beginPath();
    ctx.moveTo(c, S * 0.78);
    ctx.lineTo(c, S * 0.30);
    ctx.stroke();
    drawArrowHead(ctx, c, S * 0.24, -Math.PI / 2, S * 0.11);
  } else {
    // Pedestrian guide triangle inside blue square (I.423a)
    ctx.beginPath();
    ctx.moveTo(c, S * 0.18);
    ctx.lineTo(S * 0.82, S * 0.80);
    ctx.lineTo(S * 0.18, S * 0.80);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = QCVN_INK;
    ctx.beginPath();
    ctx.arc(c, S * 0.42, S * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(c - S * 0.03, S * 0.47, S * 0.06, S * 0.14);
    ctx.fillRect(c - S * 0.16, S * 0.70, S * 0.32, S * 0.045);
  }
}

/**
 * Render a crisp QCVN 41:2019 traffic sign or Vietnamese street-name plate to an HTMLCanvasElement.
 * Compatible with `world/signs.js` `texOf(s.face, w, h)`.
 * @param {string} face - Street name or `#`-prefixed QCVN sign face (`#stop`, `#v50`, `#P.123a`, `#P.130`, `#W.201`, etc.)
 * @param {number} [w=1] - Physical sign plate width (m)
 * @param {number} [h=1] - Physical sign plate height (m)
 * @param {HTMLCanvasElement|null} [targetCanvas=null] - Optional canvas instance (for tests)
 * @returns {HTMLCanvasElement}
 */
export function drawQcvnSignCanvas(face, w = 1, h = 1, targetCanvas = null, scale = 1) {
  const c = targetCanvas || document.createElement("canvas");
  const ctx = c.getContext("2d");
  const meta = qcvnSignMeta(face);
  const sc = Number.isFinite(scale) && scale > 0 ? scale : 1;

  if (meta.kind === "plate") {
    const W = 512;
    const H = Math.max(96, Math.round((W * (h || 0.28)) / (w || 0.9)));
    c.width = Math.max(1, Math.round(W * sc));
    c.height = Math.max(1, Math.round(H * sc));
    if (sc !== 1) { ctx.save(); ctx.scale(sc, sc); }
    drawStreetPlate(ctx, W, H, meta.value);
    if (sc !== 1) ctx.restore();
    return c;
  }

  const S = 256;
  c.width = Math.max(1, Math.round(S * sc));
  c.height = Math.max(1, Math.round(S * sc));
  ctx.clearRect(0, 0, c.width, c.height);
  if (sc !== 1) { ctx.save(); ctx.scale(sc, sc); }

  if (meta.kind === "stop") {
    drawStopSign(ctx, S);
  } else if (meta.kind === "speed" || meta.kind === "prohibit" || meta.kind === "end_prohibit") {
    drawProhibitOrEnd(ctx, S, meta);
  } else if (meta.kind === "warning") {
    drawWarning(ctx, S, meta);
  } else {
    drawMandatoryOrGuide(ctx, S, meta);
  }
  if (sc !== 1) ctx.restore();
  return c;
}
