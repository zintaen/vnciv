// Dedicated module worker: the far city's area laid out off the main thread (fararea.js).
import { areaIn } from "./fararea.js";

self.onmessage = async ({ data }) => {
  try {
    const area = await areaIn(data), [doc, bin, ways, leaf, pic, lots] = area;
    self.postMessage({ area }, [doc.high.buffer, bin, ways, leaf, pic, ...lots.flatMap((l) => [l.xy, l.b, l.txy, l.tb].map((a) => a.buffer))]);
  } catch (e) { self.postMessage({ error: e?.message || String(e) }); }
};
