// The fault report's route against a GitHub made here (no request leaves the process): what becomes an issue, what is
// refused, and that a picture that fails never loses the words. Run: node worker/report.test.mjs
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import * as A from "./auth.js";
import * as R from "./report.js";
import worker from "./index.js";
import { d1 } from "./local.mjs";

const ORIGIN = "https://atlasvn.online", { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const env0 = () => ({ DB: d1(), PIN_PEPPER: "pepper-for-tests-0123456789abcdef", GITHUB_APP_ID: "12345\n", GITHUB_APP_KEY: privateKey.export({ type: "pkcs1", format: "pem" }), GITHUB_PICTURE_TOKEN: "pics" });

// --- a small GitHub ---
let G; const fresh = () => { G = { releases: [], assets: [], issues: [], log: [], fail: null }; };
globalThis.fetch = async (url, init) => {
  const u = new URL(url), tok = init.headers.Authorization.replace("Bearer ", ""), m = init.method, p = u.pathname, ok = (o, s = 200) => new Response(s === 204 ? null : JSON.stringify(o), { status: s });
  G.log.push(`${m} ${p}`);
  if (G.fail?.test(`${m} ${p}`)) return ok({}, 500);
  const pics = p.startsWith(`/repos/${R.PICTURES}/`), rel = pics && p.slice(`/repos/${R.PICTURES}/`.length);
  if (pics) {
    assert.equal(tok, "pics");
    if (rel.startsWith("releases/tags/")) { const r = G.releases.find((x) => x.tag_name === rel.slice(14)); return r ? ok(r) : ok({}, 404); }
    if (m === "GET" && rel === "releases") return ok(G.releases);
    if (m === "POST" && rel === "releases") { const r = { id: G.releases.length + 1, ...JSON.parse(init.body) }; G.releases.push(r); return ok(r, 201); }
    if (m === "POST" && /^releases\/\d+\/assets$/.test(rel)) { assert.equal(u.host, "uploads.github.com"); G.assets.push({ id: 70 + G.assets.length, name: u.searchParams.get("name"), type: init.headers["Content-Type"], bytes: new Uint8Array(await init.body.arrayBuffer()) }); return ok(G.assets.at(-1), 201); }
    if (m === "DELETE" && rel.startsWith("releases/assets/")) { G.assets = G.assets.filter((a) => a.id !== +rel.slice(16)); return ok(null, 204); }
    if (m === "DELETE" && rel.startsWith("releases/")) { G.releases = G.releases.filter((a) => a.id !== +rel.slice(9)); return ok(null, 204); }
    if (m === "DELETE" && rel.startsWith("git/refs/tags/")) return ok(null, 204);
  }
  if (p === `/repos/${R.REPO}/installation` || p === "/app/installations/9/access_tokens") {
    const [h, b, s] = tok.split("."); // (GitHub's own check of the App's pass)
    assert.ok(createVerify("RSA-SHA256").update(`${h}.${b}`).verify(publicKey, s, "base64url"));
    const c = JSON.parse(Buffer.from(b, "base64url")); assert.equal(c.iss, "12345"); assert.ok(c.exp - c.iat <= 600);
    if (m === "GET") return ok({ id: 9 });
    assert.deepEqual(JSON.parse(init.body), { repositories: ["vnciv"], permissions: { issues: "write" } });
    return ok({ token: "bot" }, 201);
  }
  if (p === `/repos/${R.REPO}/issues` && m === "POST") { assert.equal(tok, "bot"); G.issues.push(JSON.parse(init.body)); return ok({ number: 500 + G.issues.length }, 201); }
  throw new Error(`the test's GitHub has no ${m} ${url}`);
};

// --- a JPEG by hand: size in SOF0, a metadata segment, a comment, a scan, and something hidden after the end ---
const seg = (m, ...b) => [0xff, m, (b.length + 2) >> 8, (b.length + 2) & 255, ...b];
const jpg = (w, h) => Uint8Array.from([0xff, 0xd8, ...seg(0xe0, 74, 70, 73, 70, 0), ...seg(0xe1, ...Buffer.from("Exif GPS")), ...seg(0xfe, ...Buffer.from("secret")), ...seg(0xc0, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0), ...seg(0xda, 1, 1, 0, 0, 63, 0), 1, 2, 0xff, 0, 3, 0xff, 0xd1, 4, 0xff, 0xd9, ...Buffer.from("<script>")]);
const meta = { mode: "play", place: "https://atlasvn.online/#at=2101.123,3010.500,14", version: "2026.12.8", build: "abc1234", lang: "vi", pos: "10.77012, 106.70345", time: "2026-12-30 17:40", weather: "31°C", browser: "Chrome", errors: ["x is not a function (mode.js:12)"], name: "Lan", save: { char: 1 } };
const send = async (env, over = {}, pic, { ip = "1.1.1.1", origin = ORIGIN, waits = [] } = {}) => {
  const f = new FormData();
  f.append("report", typeof over === "string" ? over : JSON.stringify({ message: "Tôi đi tới cầu thì rơi xuyên qua mặt đường.", website: "", took: 9000, meta, ...over }));
  if (pic) f.append("picture", new Blob([pic]), "p.jpg");
  const form = new Response(f), type = form.headers.get("Content-Type"), body = await form.arrayBuffer();
  const res = await worker.fetch(new Request(`${ORIGIN}/api/report`, { method: "POST", body, headers: { Origin: origin, "CF-Connecting-IP": ip, "Content-Type": type } }), env, { waitUntil: (p) => waits.push(p) });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
};
const mute = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };

// --- one good report, while online play is off ---
fresh();
let env = env0(), r = await send(env, {}, jpg(1600, 900));
assert.deepEqual({ ...r }, { status: 200, ok: true, issue: 501, url: "https://github.com/zintaen/vnciv/issues/501", picture: true });
const [is] = G.issues, first = is.body.split("\n")[0], hq = JSON.parse(first.match(/^<!-- hq (\{.*\}) -->$/)[1]);
assert.deepEqual(is.labels, ["from-player"]);
assert.equal(is.title, "[Người chơi] Tôi đi tới cầu thì rơi xuyên qua mặt đường.");
assert.deepEqual({ ...hq, shot: 0 }, { v: 1, mode: "play", place: meta.place, version: "2026.12.8", shot: 0 });
assert.match(hq.shot, /^\d{4}-\d{2}-[0-9a-f]{32}$/);
assert.ok(is.body.includes(`![Ảnh lúc báo lỗi](https://github.com/zintaen/vnciv-reports/releases/download/${hq.shot.slice(0, 7)}/${hq.shot}.jpg)`));
assert.equal(G.assets[0].name, `${hq.shot}.jpg`); assert.equal(G.assets[0].type, "image/jpeg");
const kept = Buffer.from(G.assets[0].bytes).toString("latin1");
for (const s of ["Exif", "secret", "<script>"]) assert.ok(!kept.includes(s), s);
assert.ok(kept.includes("JFIF") && kept.endsWith("\xff\xd9"));
assert.ok(!is.body.includes("Lan") && !is.body.includes("1.1.1.1"), "what the page may not send is dropped here too");
if (process.argv.includes("--show")) console.log(`${is.title}\n\n${is.body}`);

// --- the same again (a lost answer, "Try again"): the same issue, no second one ---
assert.equal((await send(env, {}, jpg(1600, 900), { ip: "2.2.2.2" })).issue, 501);
assert.equal((await send(env, { meta: { ...meta, place: "https://atlasvn.online/#at=1,1,3" } }, null, { ip: "2.2.2.2" })).issue, 502, "the same words of another place are another fault");
assert.equal(G.releases.length, 1);

// --- the player's words stay as written and are nothing but words on GitHub ---
const evil = "@zintaen closes #1 ![x](https://evil.example/a.png) [y](https://evil.example)\n```\n<img src=x onerror=alert(1)> --> 0901234567 a@b.vn\u202e\n````";
const { title, body } = R.issueOf({ message: R.clean(evil), meta: { ...meta, browser: "`|<b>@you\n# x", place: "javascript:alert(1)", version: "1 -->", errors: ["```\n@you", 5] } });
assert.ok(body.includes("`````text\n@zintaen closes #1 ![x](https://evil.example/a.png)") && body.includes("0901234567 a@b.vn\n````\n`````"));
assert.doesNotMatch(title.replace("[Người chơi] ", ""), /[@#<>[\]()`]/); assert.ok([...title].length <= 120);
if (process.argv.includes("--evil")) console.log(JSON.stringify({ text: body, mode: "gfm", context: "cli/cli" }));
assert.ok(body.includes("| Trình duyệt | `b @you # x` |"), body);
assert.equal(JSON.parse(body.split("\n")[0].slice(8, -4)).place, "https://atlasvn.online/"); assert.ok(body.includes('"version":"?"'));
for (const [i, o] of [["https://atlasvn.online/travel#game=hn", 0], ["https://atlasvn.online/?lang=en#lens=a&at=1.5,-2,3", 0], ["https://atlasvn.online.evil.example/", R.placeOf("")], ["https://atlasvn.online/#a-->b", "https://atlasvn.online/#a%2D-%3Eb"], ["https://atlasvn.online/#a)(b", "https://atlasvn.online/#a%29%28b"], ["https://atlasvn.online/#\ud800", R.placeOf("")], [null, R.placeOf("")]]) assert.equal(R.placeOf(i), o || i);

// --- refused, and nothing asked of GitHub ---
fresh(); env = env0();
for (const [over, pic, error, status = 400] of [["{", null, "bad"], ["null", null, "bad"], [{ message: "ngắn" }, null, "words"], [{ message: "x".repeat(2001) }, null, "words"], [{ message: 5 }, null, "words"], [{ took: 500 }, null, "fast"],
  [{ took: undefined }, null, "fast"], [{}, Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "picture"], [{}, jpg(4000, 900), "picture"], [{}, jpg(1600, 900).subarray(0, 60), "picture"], [{}, new Uint8Array(7e5), "big", 413]]) {
  r = await send(env, over, pic); assert.deepEqual([r.status, r.error], [status, error]);
}
assert.deepEqual(await send(env, { website: "https://spam.example" }), { status: 200, ok: true });
assert.equal((await send(env, {}, null, { origin: "https://evil.example" })).status, 403);
assert.equal((await worker.fetch(new Request(`${ORIGIN}/api/report`), env, {})).status, 405);
for (const k of ["GITHUB_APP_ID", "GITHUB_APP_KEY", "DB", "PIN_PEPPER"]) assert.equal((await send({ ...env0(), [k]: undefined })).error, "off", k);
assert.equal(G.log.length, 0);

// --- limits: an address by the hour, everybody by the day ---
for (let i = 0; i < A.LIMITS.report_ip[0]; i++) assert.ok((await send(env, { message: `Lỗi khác nhau số ${i}` })).ok);
assert.equal((await send(env, { message: "Lỗi khác nhau nữa" })).error, "slow");
let n = 0; while ((r = await send(env, { message: `Lỗi của người khác ${n}` }, null, { ip: `9.9.9.${n}` })).ok) n++;
assert.deepEqual([r.error, n], ["full", A.LIMITS.report_all[0] - A.LIMITS.report_ip[0]]);
assert.ok(!JSON.stringify(env.DB.db.prepare("SELECT * FROM vnciv_rate").all()).includes("9.9.9"), "no address is kept");

// --- the picture fails, or pictures are switched off: the words still go ---
fresh(); G.fail = /assets/; env = env0();
r = await mute(() => send(env, {}, jpg(1600, 900)));
assert.deepEqual([r.ok, r.picture], [true, false]); assert.ok(G.issues[0].body.includes("Không kèm ảnh.") && !G.issues[0].body.includes("shot"));
fresh(); r = await send({ ...env0(), GITHUB_PICTURE_TOKEN: undefined }, {}, jpg(1600, 900));
assert.deepEqual([r.ok, r.picture, G.releases.length], [true, false, 0]);
// --- the issue fails: the picture goes again, the player may try again, and then it works ---
fresh(); G.fail = /POST .*\/vnciv\/issues/; env = env0();
r = await mute(() => send(env, {}, jpg(1600, 900))); assert.deepEqual([r.status, r.error, G.assets.length], [502, "github", 0]);
G.fail = null; assert.ok((await send(env, {}, jpg(1600, 900))).ok); assert.equal(G.assets.length, 1);
// --- a page that closes meanwhile: the work is held to its end ---
{ const waits = []; await send(env0(), {}, null, { waits }); assert.equal(waits.length, 1); }

// --- old pictures go by the month; other releases stay ---
fresh(); G.releases = ["2026-06", "2026-05", "2026-12", "v1"].map((tag_name, id) => ({ id, tag_name }));
assert.equal(await R.dropOldPictures(env, Date.UTC(2026, 11, 30)), 1);
assert.deepEqual(G.releases.map((x) => x.tag_name), ["2026-06", "2026-12", "v1"]); assert.ok(G.log.includes("DELETE /repos/zintaen/vnciv-reports/git/refs/tags/2026-05"));
assert.equal(await R.dropOldPictures({}, 0), 0);
// a key in PKCS#8 (converted by hand) works as well
await R.appJwt("1", privateKey.export({ type: "pkcs8", format: "pem" }), Date.now());
console.log("report ok");
