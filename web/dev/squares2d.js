// Dev probe (regress "squares2d"): how much of a scene square's built area the 2D map covers with its real building
// footprints (ext/world: the street tiles' own rows, drawn with the veil). For each square: the camera over its centre
// at zoom s; once its tiles are derived, the map is read twice, footprints on and off; the built area = the 100 m cells
// of the square's core (where the edge fade is whole) on land with at least one footprint's vertex mean; a cell is
// covered when the footprints change the drawn pixel (Σ|Δrgb| > DIFF) at one of its footprints' means.
import { landAt } from "../js/render/art/water.js";

const DIFF = 40, CELL = 0.5; // (map units: 100 m)
const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let rb = null;
function pixels() {
  const main = document.getElementById("map");
  rb ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  rb.canvas.width = main.width; rb.canvas.height = main.height;
  rb.drawImage(main, 0, 0);
  return { d: rb.getImageData(0, 0, main.width, main.height).data, W: main.width, H: main.height, dpr: main.width / window.__app.cam.w };
}
async function redraw(A, ms = 1200) { A.requestDraw(); for (let k = 0; k < 6; k++) await raf(); await sleep(ms); }
// (a grab once the cached map is the one for this view and its layers, not after a fixed time: CI once read Điện Biên
// Phủ's footprints on and off from the same picture, built 194 covered 0), and once ext/world's all-or-nothing gate has
// every street tile of the view (not only the square's: till then the map holds the picture without the street layers,
// so the "on" grab had no veil, streets or footprints; CI on a cold CDN, #107: lao-cai 0.57 with 108 view tiles)
async function current(A, max = 60000) {
  for (const t0 = performance.now(); performance.now() - t0 < max && !(A.streets.gate.ok && A.mapCurrent()); ) { A.requestDraw(); await sleep(50); }
  A.requestDraw(); for (let k = 0; k < 2; k++) await raf();
}

/** → {id, built, covered, cover, tiles} for scene id at zoom s (built 0: no footprint in the square's core). */
export async function cover(id, { s = 40, ms = 1200, max = 60000 } = {}) {
  const A = window.__app, S = A.streets, cam = A.cam;
  await S.ready;
  const sc = S.scenes.get(id);
  if (!sc) return { id, error: "no scene" };
  const [cx, cy, r0] = sc.disc;
  cam.stop?.(); cam.scale = Math.min(s, cam.maxScale); cam.x = cx; cam.y = cy; cam.clamp?.();
  S.bld = true;
  A.requestDraw();
  await raf();
  // the square's roads and every tile over its box derived (a tile that failed is dropped from the map and asked again)
  const U = 4, b = sc.box, keys = [];
  for (let x = Math.floor(b[0] / U); x <= Math.floor(b[2] / U); x++) for (let y = Math.floor(b[1] / U); y <= Math.floor(b[3] / U); y++) keys.push(`${x}/${y}`);
  for (const t0 = performance.now(); performance.now() - t0 < max; await sleep(100)) {
    S.bldOf(sc.box); A.requestDraw();
    if (sc.state === 2 && keys.every((k) => S.bldTiles.get(k) != null || !S.bldTiles.has(k)) && keys.some((k) => S.bldTiles.get(k))) break;
  }
  A.invalidate();
  await raf();
  await current(A, max);
  const on = pixels();
  S.bld = false;
  A.invalidate();
  await raf();
  await current(A, max);
  const off = pixels();
  S.bld = true;
  const cells = new Map();
  for (const k of keys) {
    const e = S.bldTiles.get(k);
    if (e) for (let i = 0; i < e.c.length; i += 2) {
      const x = e.c[i], y = e.c[i + 1];
      if (Math.hypot(x - cx, y - cy) > r0 || !landAt(A.w, x, y)) continue;
      const q = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
      if (cells.get(q)) continue;
      const [sx, sy] = cam.toScreen(x, y), px = Math.round(sx * on.dpr), py = Math.round(sy * on.dpr);
      if (px < 0 || py < 0 || px >= on.W || py >= on.H) continue;
      const j = (py * on.W + px) * 4, d = Math.abs(on.d[j] - off.d[j]) + Math.abs(on.d[j + 1] - off.d[j + 1]) + Math.abs(on.d[j + 2] - off.d[j + 2]);
      cells.set(q, d > DIFF);
    }
  }
  const built = cells.size, covered = [...cells.values()].filter(Boolean).length;
  return { id, built, covered, cover: built ? covered / built : null, tiles: keys.filter((k) => S.bldTiles.get(k)).length };
}

/** Every scene square (app.streets.scenes) → [cover(id)]. */
export async function all(o = {}) {
  const S = window.__app.streets;
  await S.ready;
  const out = [];
  for (const id of S.scenes.keys()) out.push(await cover(id, o));
  return out;
}
