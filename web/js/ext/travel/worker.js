// Module worker: the travel-time Dijkstra off the main thread. In: {id, ...travelTimes args}; out: {id, T}.
import { travelTimes } from "./iso.js";

let base = null; // {grid, owner, roads}: sent once
self.onmessage = (e) => {
  const m = e.data;
  if (m.base) { base = m.base; return; }
  const T = travelTimes({ ...base, ...m });
  self.postMessage({ id: m.id, T }, [T.buffer]);
};
