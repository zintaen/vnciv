// KTX2 (Basis) textures for the role-play: one transcoder for the game (three's KTX2Loader: a blob: worker running
// our own assets/game/basis/basis_transcoder.wasm, never wasm from elsewhere), kept only while loads are pending.
// The textures go to the GPU compressed (ASTC / BC7 / ETC2 / BC1: 0.5-1 byte a texel in place of 4). Where the page's
// CSP or the browser forbids the transcoder (no 'wasm-unsafe-eval' or no blob: workers, an old browser, the WebGPU
// path), ktxOK() is false and every caller loads its WebP twin as before; a KTX2 load that fails falls back the same way.
import { free } from "../../../core/util.js";

const MAX_INFLIGHT = 2;
let R = null, ok = null, ld = null, ldR = null, busy = 0, idle = 0, works = false, dead = null, rendererKnown = false, epoch = 0;
let inflight = 0;
const queue = [];
const waiters = [], onReset = new Set();

function acquireSlot(priority = 0) {
  if (inflight < MAX_INFLIGHT) { inflight++; return Promise.resolve(); }
  return new Promise((resolve) => {
    const idx = queue.findIndex((q) => q.priority < priority);
    const entry = { priority, resolve };
    if (idx === -1) queue.push(entry);
    else queue.splice(idx, 0, entry);
  });
}

function releaseSlot() {
  if (queue.length) {
    const next = queue.shift();
    next.resolve();
  } else if (inflight > 0) {
    inflight--;
  }
}

/** Register a cache reset callback invoked when the active WebGLRenderer instance changes. */
export const onKtxRendererChange = (fn) => { onReset.add(fn); };
/** Current renderer generation counter, incremented whenever the active WebGLRenderer is replaced. */
export const ktxEpoch = () => epoch;

/** The WebGL or WebGPU renderer the transcoder picks its GPU formats for (world.js, once initialized). */
export function setKtxRenderer(r) {
  const next = r?.isWebGLRenderer || r?.isWebGPURenderer ? r : null;
  const changed = !!R && R !== next;
  R = next; ok = null; rendererKnown = !!next;
  while (waiters.length) waiters.shift()();
  if (changed) { if (!busy) forget(); epoch++; for (const fn of onReset) fn(); }
}

/** Resolves with ktxOK() once setKtxRenderer() has run (or after timeoutMs for standalone callers). */
export function ktxWait(timeoutMs = 1500) {
  if (rendererKnown || !globalThis.document) return Promise.resolve(ktxOK());
  return new Promise((res) => {
    let done = false;
    const fin = () => { if (!done) { done = true; clearTimeout(id); res(ktxOK()); } };
    const id = setTimeout(fin, timeoutMs);
    waiters.push(fin);
  });
}

/** May this page load KTX2 now? */
export function ktxOK() {
  if (ok !== null) return ok;
  if (!R || !globalThis.document) return false;
  const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || "";
  ok = !csp || (/script-src[^;]*'wasm-unsafe-eval'/.test(csp) && /worker-src[^;]*blob:/.test(csp));
  // the browser's say: a CSP it does not understand blocks WebAssembly here (and in the worker, which inherits it)
  try { if (ok) new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); } catch { ok = false; }
  return ok;
}

function freeTexCpuData(t) {
  if (Array.isArray(t.mipmaps) && t.mipmaps.length) {
    for (const m of t.mipmaps) if (m?.data) { free(m.data); m.data = null; }
    t.mipmaps = [];
  }
  if (t.image?.data) {
    free(t.image.data);
    t.image.data = null;
  } else if (!t.isCompressedTexture && !t.isCompressedArrayTexture && t.image && typeof t.image.close === "function") {
    const { width, height } = t.image;
    t.image.close();
    t.image = { width, height };
  }
}

/** Release CPU backing ArrayBuffers or ImageBitmap once a texture uploads to the GPU. */
export function releaseTexCpu(t, eager = false) {
  if (!t) return t;
  const gen = epoch;
  if (!t.onUpdate) {
    t.onUpdate = () => {
      t.onUpdate = null;
      if (gen !== epoch) return;
      freeTexCpuData(t);
      // (emptied: nothing may upload it again. After a lost context a new renderer met one that was still held, and three read mipmaps[0].width of none)
      if ((t.isCompressedTexture || t.isCompressedArrayTexture) && R?.isWebGLRenderer) t.version = 0;
      if ((t.isCompressedTexture || t.isCompressedArrayTexture) && typeof t.addEventListener === "function") {
        const onDisp = () => {
          t.removeEventListener("dispose", onDisp);
          if ((t.isCompressedTexture || t.isCompressedArrayTexture) && (!t.mipmaps || !t.mipmaps.length)) t.version = 0;
        };
        t.addEventListener("dispose", onDisp);
      }
    };
  }
  if (eager && R?.isWebGLRenderer && !R.getContext?.()?.isContextLost?.()) {
    try { R.initTexture(t); } catch { /* uploaded on first draw instead */ }
  }
  return t;
}

/** One picture to the GPU, a large one a band of 256 rows every 12 ms (1536² px at once held the page up for 80 ms). It must not be drawn before this is through. */
export async function uploadInBands(t) {
  const im = t.image, ready = () => R?.isWebGLRenderer && !R.getContext?.()?.isContextLost?.(), P = ready() && R.properties;
  const whole = typeof ImageBitmap === "undefined" || !(im instanceof ImageBitmap) || im.width * im.height < 4e5 || Math.max(im.width, im.height) > (R?.capabilities?.maxTextureSize || 0) || t.flipY || t.format !== 1023 || t.type !== 1009 || (P && P.get(t).__version === t.version); // (RGBA, bytes)
  try {
    if (!ready()) return;
    if (whole) { R.initTexture(t); return; }
    const gl = R.getContext(), S = R.state, G = gl.TEXTURE_2D, h = im.height, done = t.onUpdate, auto = t.mipmapsAutoUpdate, version = t.version;
    t.onUpdate = null; t.source.dataReady = false; t.mipmapsAutoUpdate = false;
    try { R.initTexture(t); } finally { t.source.dataReady = true; t.mipmapsAutoUpdate = auto; }
    for (let y = 0; y < h; y += 256) {
      await new Promise((r) => setTimeout(r, 12));
      const tex = ready() && P.get(t).__webglTexture;
      if (!tex || t.version !== version || !im.width) return; // (let go, or its context lost, meanwhile)
      S.activeTexture(); S.bindTexture(G, tex);
      for (const [k, v] of [[gl.UNPACK_FLIP_Y_WEBGL, t.flipY], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, t.premultiplyAlpha], [gl.UNPACK_ALIGNMENT, t.unpackAlignment], [gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE]]) S.pixelStorei(k, v);
      S.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
      gl.texSubImage2D(G, 0, 0, y, im.width, Math.min(256, h - y), gl.RGBA, gl.UNSIGNED_BYTE, im);
      S.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    }
    if (t.generateMipmaps) gl.generateMipmap(G);
    done?.(t);
  } catch { /* uploaded on first draw instead */ }
}

/** A loaded model's pictures to the GPU, one every 30 ms (all of a figure's at its first draw: a pause of 100 ms and more). */
export async function uploadSlowly(root) {
  const pics = new Set();
  root.traverse((o) => { for (const m of [o.material].flat()) for (const k in m || {}) if (m[k]?.isTexture && m[k].image) pics.add(m[k]); });
  for (const t of pics) {
    if (!R?.isWebGLRenderer || R.getContext?.()?.isContextLost?.()) return;
    await uploadInBands(t);
    await new Promise((r) => setTimeout(r, 30));
  }
}

/** Release GPU handle plus any un-uploaded CPU mipmaps or ImageBitmap on a discarded texture. */
export function disposeTexCpu(t) {
  if (!t) return;
  t.onUpdate = null;
  freeTexCpuData(t);
  t.dispose?.();
}

/** A loaded model's three sheets in their compressed twins (tools/ktx2_twins.py; its manifest's "ktx"): a quarter of the GPU memory. url(name) → where one is. → worn? (one that does not come: none is). */
async function wearTwins(scene, url) {
  const T = await Promise.all(["albedo", "orm", "normal"].map((n) => loadKTX2(url(n)).catch(() => null)));
  if (!T.every(Boolean)) { T.forEach(disposeTexCpu); return false; }
  const [a, o, n] = T, of = { map: a, normalMap: n, roughnessMap: o, metalnessMap: o, aoMap: o }, old = new Set();
  scene.traverse((q) => { for (const m of [q.material].flat()) for (const k in of) { const w = m?.[k], t = of[k]; if (!w?.isTexture || w === t) continue; Object.assign(t, { name: w.name, wrapS: w.wrapS, wrapT: w.wrapT, channel: w.channel, anisotropy: w.anisotropy, colorSpace: w.colorSpace }); m[k] = t; old.add(w); } });
  old.forEach(disposeTexCpu); return true;
}
/** A model whose sheets have twins ("ktx"): its light file (the shapes, specks for pictures) and the twins; without them, or where no twin can be read, the whole file.
 *  get(light) → its glTF; bare: no pictures are wanted. */
export async function twinned(ktx, bare, get, url) {
  if (ktx && (bare || ktxOK())) try { const g = await get(true); if (bare || await wearTwins(g.scene, url)) return g; } catch { /* the whole file */ }
  return get(false);
}

function ensureLoader() {
  if (!ld) ldR = R;
  return (ld ??= import("../../../vendor/three/addons/loaders/KTX2Loader.js").then(({ KTX2Loader }) =>
    new KTX2Loader().setTranscoderPath(new URL("assets/game/basis/", document.baseURI).href).setWorkerLimit(2).detectSupport(R)));
}

function forget(p = ld) {
  p?.then((l) => l.dispose(), () => {}); // (the game closed while it loaded: there was no renderer to ask)
  if (ld === p) ld = null;
}

// Idle: the worker goes with its wasm memory. The transcoder's two files stay (0.6 MB): fetched anew for every burst of
// pictures they were 6 MB of one visit. A loader whose files did not come, or that was made for another renderer, is let go whole, so that the next burst asks again.
function scheduleIdleDispose() {
  if (!--busy) idle = setTimeout(() => { const p = ld; if (!busy) p?.then((l) => { if (l.transcoderBinary && ldR === R) l.workerPool.dispose(); else forget(p); }, () => forget(p)); }, 3000);
}

/** Pre-initialize KTX2 transcoder WASM in parallel during city load so first compressed texture arrives without startup stall. */
export async function prewarmKtx2() {
  if (!ktxOK() || ld) return false;
  busy++; clearTimeout(idle);
  try {
    const L = await ensureLoader();
    await L.init?.();
    return true;
  } catch {
    return false;
  } finally {
    scheduleIdleDispose();
  }
}

/** The texture at url (CompressedTexture, or CompressedArrayTexture for a layered file); rejects on any failure. */
export async function loadKTX2(url, opts = {}) {
  busy++; clearTimeout(idle);
  try {
    // a transcoder that never starts (its worker failing under the CSP: three's KTX2Loader then never settles): when no
    // load has finished 60 s after the transcoder's files arrived (init: its worker can start), the pending loads take
    // their WebP twins and later ones skip KTX2. The clock starts there, not at the first ask: a slow download is no dead
    // worker (a failed one rejects), and CI's busy software-GL runner spent most of 60 s from the ask on the download and
    // the scene build (regress 130: the wasm held 25 s, the ground arrays came as WebP). Once one load has finished the
    // transcoder works, and slow loads are waited for: one worker, its replies queued behind the scene build's long tasks
    const L = await ensureLoader();
    const clock = works ? null : dead ??= L.init().then(() => new Promise((_, no) => setTimeout(() => { if (!works) { ok = false; no(new Error("KTX2: the transcoder did not start")); } }, 60000)),
      () => { dead = null; return new Promise(() => {}); }); // (a failed download: its loads reject on their own; a later loader's clock starts afresh)
    clock?.catch(() => {}); // (handled here too: it may fire with nothing pending)
    await acquireSlot(opts?.priority ?? 0);
    try {
      const t = await (clock ? Promise.race([L.loadAsync(url), clock]) : L.loadAsync(url)); // (clock, not dead: a failed download empties that while this load waits for its place, and a race with null is won by null: the asphalt lost its colour)
      works = true;
      return t;
    } finally {
      releaseSlot();
    }
  } finally {
    // the worker and its wasm memory go once nothing is pending (the textures arrive in a few bursts after the first frame)
    scheduleIdleDispose();
  }
}
