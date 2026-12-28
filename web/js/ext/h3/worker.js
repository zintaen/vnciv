// Module worker of the detailed grid: reads tiles from the PMTiles archive by HTTP range, unzips and decodes them off
// the main thread. Every range read goes through the Cache API ("atlas-h3", keyed by archive URL + range; the archive
// name carries its content hash, so an entry never goes stale): a place looked at once works offline.
// Messages in: {url} (once), then {id, z, x, y}; out: {id, tile | null, error?} (typed arrays transferred).
import { refetch } from "../../app/refetch.js";
import { openArchive } from "./pmtiles.js";
import { decodeTile } from "./decode.js";

const CACHE = "atlas-h3", MAX_ENTRIES = 3000;
let url = null, archive = null, puts = 0;

async function read(offset, length) {
  const key = `${url}?bytes=${offset}-${offset + length - 1}`;
  let c = null;
  try { c = await caches.open(CACHE); const hit = await c.match(key); if (hit) return hit.arrayBuffer(); } catch { c = null; }
  const r = await refetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, cache: "no-store" });
  if (r.status !== 206) { r.body?.cancel(); throw new Error(`range request: HTTP ${r.status}`); } // never the whole archive
  const buf = await r.arrayBuffer();
  if (c) {
    try {
      await c.put(key, new Response(buf.slice(0)));
      if (++puts % 100 === 0) { // keep the cache bounded: drop the oldest entries
        const keys = await c.keys();
        for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) await c.delete(k);
      }
    } catch { /* storage full or blocked: the tile is still used */ }
  }
  return buf;
}

function arch() {
  if (!archive) {
    archive = openArchive(read);
    archive.header().catch(() => { archive = null; }); // offline at the first read: open it again next time
  }
  return archive;
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.url) { if (m.url !== url) { url = m.url; archive = null; } return; }
  const { id, z, x, y, world } = m;
  try {
    const gz = await arch().tile(z, x, y);
    if (!gz) { self.postMessage({ id, tile: null }); return; }
    const raw = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const t = decodeTile(raw, z, x, y, world);
    self.postMessage({ id, tile: t }, [t.hi.buffer, t.lo.buffer, t.xy.buffer, t.verts.buffer, t.area.buffer, t.attrs.buffer]);
  } catch (err) {
    self.postMessage({ id, tile: null, error: String(err?.message || err) });
  }
};
