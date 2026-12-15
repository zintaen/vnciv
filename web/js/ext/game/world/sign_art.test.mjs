// Unit tests for world/sign_art.js (high-DPI QCVN 41:2019 traffic signs & Vietnamese street-name plates).
import assert from "node:assert/strict";
import { drawQcvnSignCanvas, qcvnSignMeta } from "./sign_art.js";

// 1. Metadata parsing across all QCVN 41:2019 groups
assert.deepEqual(qcvnSignMeta("Tràng Tiền"), { kind: "plate", code: "I.4xx", value: "Tràng Tiền", shape: "rect", bg: "#0047ab", fg: "#ffffff" });
assert.equal(qcvnSignMeta("#stop").code, "R.122");
assert.deepEqual(qcvnSignMeta("#v50"), { kind: "speed", code: "P.127", value: "50", shape: "circle", bg: "#ffffff", fg: "#111111" });
assert.equal(qcvnSignMeta("#P.123a").kind, "prohibit");
assert.equal(qcvnSignMeta("#P.130").bg, "#0052a5");
assert.equal(qcvnSignMeta("#DP.135").kind, "end_prohibit");
assert.equal(qcvnSignMeta("#W.208").kind, "warning");
assert.equal(qcvnSignMeta("#R.303").kind, "mandatory");
assert.equal(qcvnSignMeta("#I.407a").kind, "guide");

// 2. Canvas drawing verification via mock 2D context
function makeMockCanvas() {
  const calls = [];
  const noop = (name) => (...args) => calls.push([name, ...args]);
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    lineCap: "",
    lineJoin: "",
    font: "",
    textAlign: "",
    textBaseline: "",
    createLinearGradient: () => ({ addColorStop: noop("addColorStop") }),
    clearRect: noop("clearRect"),
    fillRect: noop("fillRect"),
    strokeRect: noop("strokeRect"),
    beginPath: noop("beginPath"),
    closePath: noop("closePath"),
    moveTo: noop("moveTo"),
    lineTo: noop("lineTo"),
    quadraticCurveTo: noop("quadraticCurveTo"),
    arc: noop("arc"),
    fill: () => calls.push(["fill", ctx.fillStyle]),
    stroke: () => calls.push(["stroke", ctx.strokeStyle]),
    fillText: (t, x, y) => calls.push(["fillText", t, x, y, ctx.fillStyle]),
    measureText: (t) => ({ width: t.length * 10 }),
    save: noop("save"),
    restore: noop("restore"),
    translate: noop("translate"),
    rotate: noop("rotate"),
    clip: noop("clip"),
  };
  return {
    canvas: { width: 0, height: 0, getContext: () => ctx },
    calls,
  };
}

// Street plaque
{
  const { canvas, calls } = makeMockCanvas();
  const out = drawQcvnSignCanvas("Đinh Tiên Hoàng", 0.84, 0.24, canvas);
  assert.equal(out.width, 512);
  assert.ok(out.height >= 96 && out.height <= 200);
  assert.ok(calls.some((c) => c[0] === "fillText" && c[1] === "ĐINH TIÊN HOÀNG"), "uppercase Vietnamese plate text rendered");
  assert.ok(calls.some((c) => c[0] === "stroke" && c[1] === "#ffffff"), "white inner QCVN border stroked");
}

// R.122 STOP octagon
{
  const { canvas, calls } = makeMockCanvas();
  const out = drawQcvnSignCanvas("#stop", 0.54, 0.54, canvas);
  assert.equal(out.width, 256);
  assert.equal(out.height, 256);
  assert.ok(calls.some((c) => c[0] === "fill" && c[1] === "#c8102e"), "R.122 crimson octagon fill");
  assert.ok(calls.some((c) => c[0] === "stroke" && c[1] === "#ffffff"), "R.122 white inner octagonal rim");
  assert.ok(calls.some((c) => c[0] === "fillText" && c[1] === "STOP"), "R.122 STOP label");
}

// P.127 speed limit
{
  const { canvas, calls } = makeMockCanvas();
  drawQcvnSignCanvas("#v50", 0.54, 0.54, canvas);
  assert.ok(calls.some((c) => c[0] === "fillText" && c[1] === "50"), "P.127 draws speed numeral");
}

// Additional QCVN 41 signs: P.102, P.103a, P.104, P.123a, P.124a, P.130, P.131a, DP.135, W.201, W.208, R.303, I.401, I.407a
for (const face of ["#P.101", "#P.102", "#P.103a", "#P.104", "#P.106a", "#P.123a", "#P.123b", "#P.124a", "#P.124b", "#P.124c", "#P.130", "#P.131a", "#DP.135", "#W.201", "#W.208", "#W.224", "#R.301", "#R.303", "#I.401", "#I.407a", "#I.423a"]) {
  const { canvas, calls } = makeMockCanvas();
  const out = drawQcvnSignCanvas(face, 0.54, 0.54, canvas);
  assert.equal(out.width, 256, `${face}: 256px width`);
  assert.equal(out.height, 256, `${face}: 256px height`);
  assert.ok(calls.length >= 4, `${face}: emits draw commands`);
}

console.log("sign_art tests passed");
