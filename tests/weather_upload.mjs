// The weather-upload Edge Function under Node (tests/test_live.py): token check, object-name allow-list, content
// checks, and the Storage request it makes (fetch stubbed). Run: node --experimental-strip-types tests/weather_upload.mjs
import assert from "node:assert/strict";
const { handle, NAME, tokenOk, MAX_BYTES } = await import("../supabase/functions/vnciv-weather-upload/index.ts");

const calls = [];
globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response("{}", { status: 200 }); };
const env = (k) => ({ VNCIV_WEATHER_TOKEN: "s3cret-token", SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "svc" })[k];
const req = (name, { token = "s3cret-token", type = "application/json", body = '{"schema":1}', method = "POST" } = {}) =>
  new Request(`https://f/vnciv-weather-upload?name=${encodeURIComponent(name)}`, {
    method, body: method === "POST" ? body : undefined,
    headers: { ...(token === null ? {} : { authorization: `Bearer ${token}` }), "content-type": type },
  });
const st = async (r, e = env) => (await handle(r, e)).status;

// token
assert.equal(await tokenOk("a", "a"), true);
assert.equal(await tokenOk("a", "b"), false);
assert.equal(await tokenOk("", ""), false); // an unset secret never matches
assert.equal(await tokenOk("x", undefined), false);
assert.equal(await st(req("now.json", { token: "wrong" })), 401);
assert.equal(await st(req("now.json", { token: "s3cret-tokenX" })), 401);
assert.equal(await st(req("now.json", { token: null })), 401);
assert.equal(await st(req("now.json"), (k) => (k === "VNCIV_WEATHER_TOKEN" ? "" : env(k))), 401);
// names
for (const ok of ["now.json", "series.json", "aq.json", "quakes.json", "storms.json", "waves.json", "fires.json", "aq_months.json"]) assert.ok(NAME.test(ok), ok);
for (const bad of ["", "x.json", "now.json.exe", "../now.json", "runs/../now.json", "runs/20261128T24Z.json", "runs/2026112T16Z.json",
  "Now.json", "now.json/", "/now.json", "other-bucket/now.json", "now.json\n", "runs/20261128T16Z.json", "runs/now.json", "now.json?x", "fires.json.bak", "aq_months2.json", "nature_fires.json"]) assert.ok(!NAME.test(bad), bad);
assert.equal(await st(req("../secrets.json")), 400);
assert.equal(await st(req("index.html")), 400);
// method, content type, size, JSON
assert.equal(await st(req("now.json", { method: "GET" })), 405);
assert.equal(await st(req("now.json", { type: "text/html" })), 415);
assert.equal(await st(req("now.json", { body: "not json" })), 400);
assert.equal(await st(req("now.json", { body: "" })), 400);
assert.equal(await st(req("now.json", { body: JSON.stringify({ a: "x".repeat(MAX_BYTES) }) })), 413);
assert.equal(calls.length, 0); // nothing reached Storage so far
// the good case: one upsert into vnciv-weather with the function's own key
assert.equal(await st(req("storms.json")), 200);
assert.equal(calls.length, 1);
assert.equal(calls[0].url, "https://x.supabase.co/storage/v1/object/vnciv-weather/storms.json");
assert.equal(calls[0].init.headers["x-upsert"], "true");
assert.equal(calls[0].init.headers.apikey, "svc");
// Storage failing → 502
globalThis.fetch = async () => new Response("no", { status: 500 });
const _err = console.error; console.error = () => {};
assert.equal(await st(req("now.json")), 502);
console.error = _err;
console.log("weather upload ok");
