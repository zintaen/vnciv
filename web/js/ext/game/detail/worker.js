// C14: street tiles planned off the main thread (tiles.js planTile: the range read, the fit, the furniture; a dense
// tile is ~0.1 s on a throttled phone). Messages: {type: "config", base, search, host} once; {id, x, y, hole, cls,
// phone} → {id, plan (tiles.js packPlan) | null} or {id, error}.
import { configure, planTile } from "./tiles.js";

globalThis.onmessage = async (e) => {
  const m = e.data;
  if (m.type === "config") { configure({ fetch: (...a) => fetch(...a), base: m.base, search: m.search, host: m.host }); return; }
  try { globalThis.postMessage({ id: m.id, plan: await planTile(m) }); } catch (err) { globalThis.postMessage({ id: m.id, error: String(err?.message || err) }); }
};
