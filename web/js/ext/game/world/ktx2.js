// KTX2 (Basis) textures for the role-play: one transcoder for the game (three's KTX2Loader: a blob: worker running
// our own assets/game/basis/basis_transcoder.wasm, never wasm from elsewhere), kept only while loads are pending.
// The textures go to the GPU compressed (ASTC / BC7 / ETC2 / BC1: 0.5-1 byte a texel in place of 4). Where the page's
// CSP or the browser forbids the transcoder (no 'wasm-unsafe-eval' or no blob: workers, an old browser, the WebGPU
// path), ktxOK() is false and every caller loads its WebP twin as before; a KTX2 load that fails falls back the same way.
let R = null, ok = null, ld = null, busy = 0, idle = 0, works = false, dead = null, rendererKnown = false;
const waiters = [];

/** The WebGL renderer the transcoder picks its GPU formats for (world.js, once it is made). */
export function setKtxRenderer(r) {
  R = r?.isWebGLRenderer ? r : null; ok = null; rendererKnown = true;
  while (waiters.length) waiters.shift()();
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

/** The texture at url (CompressedTexture, or CompressedArrayTexture for a layered file); rejects on any failure. */
export async function loadKTX2(url) {
  busy++; clearTimeout(idle);
  try {
    ld ??= import("../../../vendor/three/addons/loaders/KTX2Loader.js").then(({ KTX2Loader }) =>
      new KTX2Loader().setTranscoderPath(new URL("assets/game/basis/", document.baseURI).href).setWorkerLimit(1).detectSupport(R));
    // a transcoder that never starts (its worker failing under the CSP: three's KTX2Loader then never settles): when no
    // load has finished 60 s after the transcoder's files arrived (init: its worker can start), the pending loads take
    // their WebP twins and later ones skip KTX2. The clock starts there, not at the first ask: a slow download is no dead
    // worker (a failed one rejects), and CI's busy software-GL runner spent most of 60 s from the ask on the download and
    // the scene build (regress 130: the wasm held 25 s, the ground arrays came as WebP). Once one load has finished the
    // transcoder works, and slow loads are waited for: one worker, its replies queued behind the scene build's long tasks
    const L = await ld;
    if (!works) dead ??= L.init().then(() => new Promise((_, no) => setTimeout(() => { if (!works) { ok = false; no(new Error("KTX2: the transcoder did not start")); } }, 60000)),
      () => { dead = null; return new Promise(() => {}); }); // (a failed download: its loads reject on their own; a later loader's clock starts afresh)
    dead?.catch(() => {}); // (handled here too: it may fire with nothing pending)
    const t = await (works ? L.loadAsync(url) : Promise.race([L.loadAsync(url), dead]));
    works = true;
    return t;
  } finally {
    // the worker and its wasm memory go once nothing is pending (the textures arrive in a few bursts after the first frame)
    if (!--busy) idle = setTimeout(() => { if (!busy && ld) { ld.then((l) => l.dispose()); ld = null; } }, 3000);
  }
}
