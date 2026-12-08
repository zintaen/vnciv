// Supabase Edge Function "vnciv-weather-upload": the only way the scheduled GitHub workflow (.github/workflows/weather.yml,
// pipeline/live/upload.py) writes to the public Storage bucket vnciv-weather. The workflow holds a single-purpose
// token, never the project's service-role key (the project is shared with other apps). Deploy steps: supabase/README.md.
//
// Env (supabase secrets set …): VNCIV_WEATHER_TOKEN (the same value as the GitHub secret). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
//
// Request (server to server, no CORS): POST ?name=<object> with `Authorization: Bearer <VNCIV_WEATHER_TOKEN>`,
// `Content-Type: application/json` and a JSON body of at most 1 MB. Allowed names (NAME): now.json, series.json, waves.json, aq.json,
// quakes.json, storms.json, fires.json and aq_months.json only (tools/live_nature.py makes the last two) (per-run copies are off since 2026-11-29: a leaked token can then replace seven
// small public files, never fill the shared project's storage with new ones). The object is replaced (upsert) and served with a 10-minute
// cache. Response: 200 {ok: true, name}, or {ok: false, error} with 401 / 400 / 405 / 413 / 415 / 500 / 502.

export const NAME = /^(?:now|series|aq|quakes|storms|waves|fires|aq_months)\.json$/;
export const MAX_BYTES = 1_000_000;
const BUCKET = "vnciv-weather";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Constant-time token check: both sides hashed to 32 bytes, then every byte compared. An empty secret never matches. */
export async function tokenOk(given: string, secret: string | undefined): Promise<boolean> {
  if (!secret) return false;
  const h = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([h(given), h(secret)]);
  let d = 0;
  for (let i = 0; i < 32; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export async function handle(req: Request, env: (k: string) => string | undefined = (k) => Deno.env.get(k)): Promise<Response> {
  if (req.method !== "POST") return json(405, { ok: false, error: "method" });
  const auth = req.headers.get("authorization") || "";
  const m = /^Bearer (\S+)$/.exec(auth);
  if (!m || !(await tokenOk(m[1], env("VNCIV_WEATHER_TOKEN")))) return json(401, { ok: false, error: "unauthorized" });
  const name = new URL(req.url).searchParams.get("name") || "";
  if (!NAME.test(name)) return json(400, { ok: false, error: "name" });
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get("content-type") || "")) {
    return json(415, { ok: false, error: "content_type" });
  }
  if (Number(req.headers.get("content-length") || 0) > MAX_BYTES) return json(413, { ok: false, error: "too_large" });
  const body = new Uint8Array(await req.arrayBuffer());
  if (body.byteLength > MAX_BYTES) return json(413, { ok: false, error: "too_large" });
  if (!body.byteLength) return json(400, { ok: false, error: "empty" });
  try {
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return json(400, { ok: false, error: "not_json" });
  }
  const url = env("SUPABASE_URL"), key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json(500, { ok: false, error: "config" });
  const r = await fetch(`${url.replace(/\/$/, "")}/storage/v1/object/${BUCKET}/${name}`, {
    method: "POST", body,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "x-upsert": "true", "Content-Type": "application/json", "Cache-Control": "max-age=600" },
  });
  if (!r.ok) {
    console.error(`storage ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return json(502, { ok: false, error: "storage" });
  }
  return json(200, { ok: true, name });
}

if (typeof Deno !== "undefined" && Deno.serve) Deno.serve((req) => handle(req));
