// Unit tests for world/sign_art.js (Vietnamese street-name plates).
import assert from "node:assert/strict";
import { drawStreetName } from "./sign_art.js";

// Canvas drawing verification via mock 2D context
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
  const out = drawStreetName("Đinh Tiên Hoàng", 0.84, 0.24, canvas);
  assert.equal(out.width, 512);
  assert.ok(out.height >= 96 && out.height <= 200);
  assert.ok(calls.some((c) => c[0] === "fillText" && c[1] === "ĐINH TIÊN HOÀNG"), "uppercase Vietnamese plate text rendered");
  assert.ok(calls.some((c) => c[0] === "stroke" && c[1] === "#ffffff"), "white inner QCVN border stroked");
}

console.log("sign_art tests passed");
