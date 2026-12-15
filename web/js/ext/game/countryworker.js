// Dedicated module worker wrapping country.buildTile so terrain grids, skirts, vegetation instances, houses, and
// draped vectors run off the main thread and return zero-copy transferable typed arrays.
import { buildTile } from "./country.js";

export function collectTileTransferables(built) {
  const seen = new Set();
  const xfer = [];
  const push = (buf) => {
    if (buf && buf instanceof ArrayBuffer && !seen.has(buf)) {
      seen.add(buf);
      xfer.push(buf);
    }
  };
  if (built?.mesh) {
    push(built.mesh.positions?.buffer);
    push(built.mesh.normals?.buffer);
    push(built.mesh.colors?.buffer);
    push(built.mesh.indices?.buffer);
  }
  push(built?.trees?.buffer);
  push(built?.houses?.buffer);
  if (Array.isArray(built?.lines)) {
    for (const l of built.lines) push(l?.pts?.buffer);
  }
  return xfer;
}

export function handleWorkerMessage(msg) {
  const built = buildTile(msg.tile, msg.origin, msg.opts);
  return { built, transfer: collectTileTransferables(built) };
}

if (typeof self !== "undefined" && typeof self.postMessage === "function" && typeof self.addEventListener === "function") {
  self.onmessage = (e) => {
    const msg = e.data;
    if (!msg || msg.cmd !== "build") return;
    try {
      const { built, transfer } = handleWorkerMessage(msg);
      self.postMessage({ id: msg.id, ok: true, built }, transfer);
    } catch (err) {
      self.postMessage({ id: msg.id, ok: false, error: err?.message || String(err) });
    }
  };
}
