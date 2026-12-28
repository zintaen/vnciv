// How far the first view is: what is really done of what it needs, in parts of a fixed weight (about the share of the wait each took at
// Tôn Thất Thiệp), so the number never jumps back when a part learns how much it has to do.
export const PARTS = { data: 10, models: 30, build: 30, pictures: 20, round: 10 };
export function createProgress(parts = PARTS) {
  const done = new Map(Object.keys(parts).map((k) => [k, 0])), all = Object.values(parts).reduce((a, b) => a + b, 0), log = [], t0 = globalThis.performance?.now() ?? 0;
  const P = {
    /** Part k is u (0..1) done; it only grows. */
    set(k, u) { if (!(u > done.get(k))) return; done.set(k, Math.min(1, u)); if (u >= 1) log.push([k, Math.round(performance.now() - t0)]); P.movedAt = performance.now(); P.onStep?.(P.share); },
    get share() { let s = 0; for (const [k, u] of done) s += parts[k] * u; return s / all; },
    /** Counts a list of promises as part k. */
    each(k, list) { let n = 0; for (const p of list) Promise.resolve(p).then(() => P.set(k, ++n / list.length), () => {}); return list; },
    log, movedAt: t0, onStep: null,
  };
  return P;
}
/** r's body, telling on(bytes) as it comes. */
export async function readAll(r, on) {
  if (!r.body?.getReader) { const b = await r.arrayBuffer(); on(b.byteLength); return b; }
  const got = [], reader = r.body.getReader(); let n = 0;
  for (let q; !(q = await reader.read()).done;) { got.push(q.value); n += q.value.length; on(q.value.length); }
  const out = new Uint8Array(n); let i = 0; for (const b of got) { out.set(b, i); i += b.length; }
  return out.buffer;
}
