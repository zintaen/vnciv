// Field performance counts (web/js/app/perf.js): at most one beacon per browser session, sent only without Do-Not-Track
// or Global Privacy Control. Each field is a coarse bucket from a fixed list (FIELDS); anything else is refused. Stored:
// per UTC day, per field, per bucket, a count (vnciv_perf). One row per field, never a combination of fields, so a row
// cannot single out a device. No IP (the rate limit keys are HMACs, auth.js hit), no user agent, no id, no time finer
// than the day. Rows older than KEEP_DAYS go in the daily purge (auth.js purge).
//   POST /api/perf                 the beacon (204; 400 off-list, 429 rate limit)
//   GET  /api/perf?days=30[&html=1] the owner's totals per field and bucket, needs "Authorization: Bearer <PERF_KEY>"
//                                  (the secret unset: 404); html=1 answers a small table to open in a browser
import { hit, readCapped, sameHex, sha256, PERF_KEEP_DAYS } from "./auth.js";

/** field → its allowed buckets (the client sends exactly these keys; web/js/app/perf.js makes them). */
export const FIELDS = {
  mem: ["le2", "4", "ge8", "?"], // navigator.deviceMemory, GB
  cpu: ["le2", "le4", "le8", "gt8", "?"], // navigator.hardwareConcurrency
  vp: ["phone", "tablet", "desktop"], // viewport width
  page: ["atlas", "game"], // where the frame-rate sample was taken
  fps: ["lt15", "15-30", "30-50", "ge50"], // animation frames a second over 10 s
  lt: ["0", "1-5", "6-20", "gt20", "?"], // long tasks (> 50 ms) in the visit; ? = the browser does not report them
  heap: ["lt100", "100-250", "250-500", "ge500", "?"], // JS heap MB (Chromium only)
  rp: ["lt3", "3-6", "6-12", "ge12", "-"], // role-play first scene, seconds; - = not opened
};
export const KEEP_DAYS = PERF_KEEP_DAYS;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const H = { "Cache-Control": "no-store" };

/** The beacon's fields if every one is on the list, else null. */
export function check(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const keys = Object.keys(b);
  if (keys.length !== Object.keys(FIELDS).length) return null;
  for (const k of keys) if (!FIELDS[k]?.includes(b[k])) return null;
  return b;
}

export async function handlePerf(req, env, now = Date.now()) {
  if (!env.DB || !env.PIN_PEPPER) return new Response(null, { status: 503, headers: H });
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  if (req.method === "POST") {
    const raw = await readCapped(req, 512);
    let b = null;
    try { b = check(JSON.parse(raw)); } catch { /* not JSON */ }
    if (!b) return new Response(null, { status: 400, headers: H });
    if (!(await hit(env, "perf_ip", ip, now))) return new Response(null, { status: 429, headers: H });
    const d = day(now), up = env.DB.prepare("INSERT INTO vnciv_perf (day, field, value, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT(day, field, value) DO UPDATE SET n = n + 1");
    await env.DB.batch(Object.entries(b).map(([k, v]) => up.bind(d, k, v)));
    return new Response(null, { status: 204, headers: H });
  }
  if (req.method !== "GET") return new Response(null, { status: 405, headers: H });
  if (!env.PERF_KEY) return new Response("not found", { status: 404, headers: H });
  if (!(await hit(env, "perf_read", ip, now))) return new Response(null, { status: 429, headers: H });
  const got = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (!sameHex(await sha256(got), await sha256(env.PERF_KEY))) return new Response("unauthorized", { status: 401, headers: H });
  const url = new URL(req.url), days = Math.min(KEEP_DAYS, Math.max(1, Math.floor(+url.searchParams.get("days") || 30)));
  const { results } = await env.DB.prepare("SELECT field, value, SUM(n) AS n FROM vnciv_perf WHERE day >= ?1 GROUP BY field, value")
    .bind(day(now - (days - 1) * 864e5)).all();
  const out = {};
  for (const r of results) (out[r.field] ??= {})[r.value] = r.n;
  if (url.searchParams.get("html") !== "1") return new Response(JSON.stringify({ days, counts: out }), { headers: { "Content-Type": "application/json", ...H } });
  // the owner's view: one table per field, in FIELDS order (values are from the list: no escaping needed)
  const rows = Object.entries(FIELDS).map(([k, vs]) => {
    const tot = vs.reduce((s, v) => s + (out[k]?.[v] || 0), 0) || 1;
    return `<tr><th>${k}</th>${vs.map((v) => `<td>${v}: <b>${out[k]?.[v] || 0}</b> (${Math.round(((out[k]?.[v] || 0) * 100) / tot)}%)</td>`).join("")}</tr>`;
  }).join("");
  return new Response(`<!doctype html><meta charset="utf-8"><title>AtlasVN performance</title><style>body{font:14px system-ui;margin:16px}td,th{padding:4px 10px;text-align:left;border-bottom:1px solid #ccc}</style><h1>Performance, last ${days} days</h1><table>${rows}</table>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", ...H } });
}
