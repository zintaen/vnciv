// Numbers somebody tries in HQ (its part "Quy luật", pipeline/progress.html) before proposing them: kept in this browser alone, under
// the address HQ has on this computer. The public site never reads them.

/** data/game/physics.json with the tried numbers put in, each only within the range the file allows. → [spec, how many] */
export function tried(spec, host = globalThis.location?.hostname, stored = () => localStorage.getItem("vnciv-try")) {
  if (host !== "127.0.0.1" && host !== "localhost") return [spec, 0];
  let T, n = 0;
  try { T = JSON.parse(stored()) || {}; } catch { return [spec, 0]; }
  for (const [path, v] of Object.entries(T)) {
    const o = path.split(".").reduce((a, k) => (a && Object.hasOwn(a, k) ? a[k] : null), spec);
    if (o && typeof v === "number" && v >= o.min && v <= o.max) { o.v = v; n++; }
  }
  return [spec, n];
}
