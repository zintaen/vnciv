// The 3D's shader programs on Windows' Direct3D 11 (ANGLE → HLSL → D3DCompile), without a graphics card: WARP draws.
// 1. The game is entered at /travel as a player with a card of their own (the look "real") and as one with graphics in the
//    processor ("clean"): WARP names itself a software renderer, which the game treats apart, so the page is told another
//    name. Hours, rain and places are gone through; every program linked is noted, and what held the page.
// 2. In a new browser (no shader cache) each program is built alone: the time of its shaders, of its link, of its first
//    draws (into 8-bit and half-float pictures), its warnings, and its counts against the limits.
//    node tools/windows_probe.mjs     (needs: npm i playwright, tools/store.py pull --web and --dev)
import { createServer } from "node:http";
import { appendFileSync, createReadStream, statSync, writeFileSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const T0 = Date.now(), END = T0 + 6e4 * (+process.env.PROBE_MINUTES || 24), GAME_END = T0 + (END - T0) * 0.62;
const WEB = fileURLToPath(new URL("../web/", import.meta.url));
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const server = createServer((q, r) => {
  const path = decodeURIComponent(q.url.split("?")[0]);
  if (path === "/blank") return r.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>probe</title>");
  const f = normalize(join(WEB, path === "/travel" ? "travel.html" : path === "/" ? "index.html" : path));
  let size; try { const s = statSync(f); if (!s.isFile() || !f.startsWith(normalize(WEB + sep))) throw 0; size = s.size; } catch { return r.writeHead(404).end(); }
  const m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range || ""), a = m ? +m[1] : 0, b = m && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (a > b && size) return r.writeHead(416, { "content-range": `bytes */${size}` }).end();
  r.writeHead(m ? 206 : 200, { "content-type": MIME[extname(f)] || "application/octet-stream", "content-length": size ? b - a + 1 : 0, "accept-ranges": "bytes", etag: `"${size}"`, ...(m && { "content-range": `bytes ${a}-${b}/${size}` }) });
  if (q.method === "HEAD" || !size) return r.end();
  createReadStream(f, { start: a, end: b }).on("error", () => r.destroy()).pipe(r);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** p, or an error after ms (a page held by a compile answers nothing). */
const within = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(no, ms, new Error(`${what}: no answer in ${ms / 1000} s`)); })]).finally(() => clearTimeout(t)); };
const launch = () => chromium.launch({ channel: "chromium", headless: true, ignoreDefaultArgs: ["--enable-unsafe-swiftshader"],
  args: ["--use-gl=angle", `--use-angle=${process.env.PROBE_ANGLE || "d3d11-warp"}`, "--ignore-gpu-blocklist", "--enable-gpu", "--disable-software-rasterizer"] });
const shut = (b) => within(b.close(), 20000, "close").catch(() => {});

/** In the page, before its scripts: every link and every long wait for the graphics side, noted. */
function hook({ name, vendor }) {
  const P = WebGL2RenderingContext.prototype, N = (window.__probe = { programs: [], waits: [], tasks: [], lost: [], real: "", parallel: false });
  const seen = new Map(), names = new WeakMap(), attr = new WeakMap(), was = {};
  const own = (k, f) => { was[k] = P[k]; P[k] = f; };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) N.tasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: "longtask", buffered: true }); } catch { /* not there */ }
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (...a) {
    const c = get.apply(this, a);
    if (c instanceof WebGL2RenderingContext && !this.__probed) { this.__probed = true; this.addEventListener("webglcontextlost", (e) => N.lost.push([Math.round(performance.now()), e.statusMessage || ""])); }
    return c;
  };
  own("getParameter", function (k) {
    const v = was.getParameter.call(this, k);
    if (k === 37446) { N.real = v; return name; }
    return k === 37445 ? vendor : v;
  });
  own("bindAttribLocation", function (p, i, n) { if (!attr.has(p)) attr.set(p, []); attr.get(p).push([i, n]); return was.bindAttribLocation.call(this, p, i, n); });
  own("linkProgram", function (p) {
    const t = performance.now(), sh = this.getAttachedShaders(p) || [], src = (k) => { const s = sh.find((x) => this.getShaderParameter(x, this.SHADER_TYPE) === k); return s ? this.getShaderSource(s) : ""; };
    const vs = src(this.VERTEX_SHADER), fs = src(this.FRAGMENT_SHADER), at = attr.get(p) || [], key = `${at}|${vs}|${fs}`;
    was.linkProgram.call(this, p);
    let e = seen.get(key);
    if (!e) { e = { i: N.programs.length, name: (/#define SHADER_NAME (.*)/.exec(fs) || [])[1] || "", vs, fs, attribs: at, t: Math.round(t), ready: null }; seen.set(key, e); N.programs.push(e); }
    names.set(p, e.i);
    const ext = this.getExtension("KHR_parallel_shader_compile"); N.parallel ||= !!ext;
    if (ext && e.ready == null) { const look = () => { if (this.isContextLost()) return; if (was.getProgramParameter.call(this, p, ext.COMPLETION_STATUS_KHR)) e.ready = Math.round(performance.now() - t); else setTimeout(look, 20); }; setTimeout(look, 0); }
  });
  for (const k of ["getProgramParameter", "getProgramInfoLog", "getShaderParameter", "getShaderInfoLog", "getUniformLocation", "getActiveUniform", "readPixels", "getSyncParameter", "clientWaitSync", "finish", "getError", "checkFramebufferStatus", "getBufferSubData"]) own(k, function (...a) {
    const t = performance.now(), v = was[k].apply(this, a), d = performance.now() - t;
    if (d > 100 && N.waits.length < 500) N.waits.push([Math.round(t), Math.round(d), k, typeof a[0] === "object" && names.has(a[0]) ? names.get(a[0]) : null]);
    return v;
  });
}

/** In a blank page: one program, alone. */
function build({ vs, fs, attribs }) {
  let S = window.__s;
  if (!S || S.gl.isContextLost()) {
    const gl = document.createElement("canvas").getContext("webgl2"); S = window.__s = { gl, dbg: gl.getExtension("WEBGL_debug_shaders") }; gl.getExtension("EXT_color_buffer_float");
    S.rt = [gl.RGBA8, gl.RGBA16F].map((f) => { const t = gl.createTexture(), b = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, f, 4, 4); gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return b; });
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  const { gl, dbg, rt } = S, out = {}, ms = (f) => { const t = performance.now(); f(); return Math.round(performance.now() - t); };
  while (gl.getError()) { /* the last one's */ }
  const p = gl.createProgram(), sh = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([k, s]) => { const x = gl.createShader(k); gl.shaderSource(x, s); gl.attachShader(p, x); return x; });
  for (const [i, n] of attribs) gl.bindAttribLocation(p, i, n);
  out.shaders = ms(() => { for (const x of sh) gl.compileShader(x); out.compiled = sh.map((x) => gl.getShaderParameter(x, gl.COMPILE_STATUS)); });
  out.link = ms(() => { gl.linkProgram(p); out.linked = gl.getProgramParameter(p, gl.LINK_STATUS); });
  out.log = [gl.getProgramInfoLog(p), ...sh.map((x) => gl.getShaderInfoLog(x))].map((s) => (s || "").replace(/\0/g, "").trim()).filter(Boolean).join("\n").slice(0, 1500);
  if (out.linked) {
    const hlsl = sh.map((x) => (dbg && dbg.getTranslatedShaderSource(x)) || ""), size = (k) => ({ [gl.FLOAT_MAT4]: 4, [gl.FLOAT_MAT3]: 3, [gl.FLOAT_MAT2]: 2 })[k] || 1;
    const samplers = [gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_ARRAY_SHADOW, gl.SAMPLER_CUBE_SHADOW, gl.INT_SAMPLER_2D, gl.INT_SAMPLER_3D, gl.INT_SAMPLER_CUBE, gl.INT_SAMPLER_2D_ARRAY, gl.UNSIGNED_INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_3D, gl.UNSIGNED_INT_SAMPLER_CUBE, gl.UNSIGNED_INT_SAMPLER_2D_ARRAY];
    const n = { vsVec4: 0, fsVec4: 0, vsSamplers: 0, fsSamplers: 0, units: 0, attribs: gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES), blocks: gl.getProgramParameter(p, gl.ACTIVE_UNIFORM_BLOCKS), varyings: null }; let unit = 0; out.own = [];
    gl.useProgram(p);
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(p, i), at = gl.getUniformLocation(p, u.name); if (!at) continue; // (in a block)
      const word = new RegExp(`\\b_?${u.name.split(/[.[]/)[0]}\\b`), tex = samplers.includes(u.type);
      [["vs", 0], ["fs", 1]].forEach(([k, j]) => { if (!hlsl[j] || word.test(hlsl[j])) n[k + (tex ? "Samplers" : "Vec4")] += u.size * (tex ? 1 : size(u.type)); });
      if (tex) { gl.uniform1iv(at, Array.from({ length: u.size }, () => unit++)); n.units = unit; }
      if (out.own.length < 60) out.own.push(u.name);
    }
    const v = /\/\/ Varyings\s*\n([\s\S]*?)\n\s*\n/.exec(hlsl[1]); if (v) n.varyings = [...v[1].matchAll(/static\s+(?:nointerpolation\s+|centroid\s+)*\w+?(?:[1-4](?:x([1-4]))?)?\s+_?\w+(?:\[(\d+)\])?\s*=/g)].reduce((s, m) => s + (m[1] ? +m[1] : 1) * (m[2] ? +m[2] : 1), 0);
    out.n = n;
    for (let i = 0; i < n.blocks; i++) { const b = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, b); gl.bufferData(gl.UNIFORM_BUFFER, gl.getActiveUniformBlockParameter(p, i, gl.UNIFORM_BLOCK_DATA_SIZE), gl.STATIC_DRAW); gl.uniformBlockBinding(p, i, i); gl.bindBufferBase(gl.UNIFORM_BUFFER, i, b); }
    for (let i = 0; i < n.attribs; i++) { const a = gl.getActiveAttrib(p, i), at = gl.getAttribLocation(p, a.name); if (at < 0) continue; if ([gl.INT, gl.INT_VEC2, gl.INT_VEC3, gl.INT_VEC4].includes(a.type)) gl.vertexAttribI4i(at, 0, 0, 0, 1); else if ([gl.UNSIGNED_INT, gl.UNSIGNED_INT_VEC2, gl.UNSIGNED_INT_VEC3, gl.UNSIGNED_INT_VEC4].includes(a.type)) gl.vertexAttribI4ui(at, 0, 0, 0, 1); else gl.vertexAttrib4f(at, 0, 0, 0, 1); }
    gl.viewport(0, 0, 4, 4);
    out.draw = rt.map((b) => ms(() => { gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, b === rt[0] ? gl.UNSIGNED_BYTE : gl.FLOAT, b === rt[0] ? new Uint8Array(4) : new Float32Array(4)); }));
    out.error = gl.getError();
  }
  for (const x of sh) gl.deleteShader(x); gl.deleteProgram(p);
  out.lost = gl.isContextLost();
  return out;
}

const R = { real: null, limits: null, runs: [], programs: [], notes: [] }, all = new Map();
const save = () => writeFileSync("windows-probe.json", JSON.stringify(R, null, 1));
const say = (...a) => console.log(`${((Date.now() - T0) / 1000).toFixed(0).padStart(5)} s`, ...a);

const CARD = { name: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)", vendor: "Google Inc. (NVIDIA)" };
const CHIP = { name: "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)", vendor: "Google Inc. (Intel)" };
const NOON = ["noon", 12, 0, 20], DUSK = ["dusk", 17.7, 0, 30], NIGHT = ["night", 21, 0, 30], RAIN = ["rain", 15, 1, 100];
const RUNS = [["hn", "card", CARD, [NOON, DUSK, NIGHT, RAIN]], ["hn", "chip", CHIP, [NOON, NIGHT, RAIN]], ["hcm", "card", CARD, [NOON, NIGHT, RAIN]], ["dn", "card", CARD, [NOON, NIGHT]], ["hue", "card", CARD, [NOON, NIGHT]]];

// --- what card is it really ---
{
  const b = await launch(), pg = await b.newPage(); await pg.goto(BASE + "blank");
  const g = await within(pg.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2"); if (!gl) return null;
    const x = gl.getExtension("WEBGL_debug_renderer_info"), l = {};
    for (const k of ["MAX_VERTEX_UNIFORM_VECTORS", "MAX_FRAGMENT_UNIFORM_VECTORS", "MAX_VARYING_VECTORS", "MAX_TEXTURE_IMAGE_UNITS", "MAX_VERTEX_TEXTURE_IMAGE_UNITS", "MAX_COMBINED_TEXTURE_IMAGE_UNITS", "MAX_VERTEX_ATTRIBS", "MAX_TEXTURE_SIZE", "MAX_ARRAY_TEXTURE_LAYERS"]) l[k] = gl.getParameter(gl[k]);
    return { real: gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER), limits: l, parallel: !!gl.getExtension("KHR_parallel_shader_compile"), translated: !!gl.getExtension("WEBGL_debug_shaders") };
  }), 60000, "context");
  await shut(b);
  Object.assign(R, g, { browser: b.version() }); save();
  say("renderer:", g?.real, "| Chromium", b.version(), "| parallel compile:", g?.parallel, "| limits:", JSON.stringify(g?.limits));
  if (!/Direct3D11/.test(g?.real || "") || /swiftshader/i.test(g?.real || "")) { console.log("::error::not Direct3D 11: nothing here would mean anything"); await sleep(1000); process.exit(1); }
}

// --- 1. the game ---
for (const [city, who, gpu, states] of RUNS) {
  if (Date.now() > GAME_END - 6e4) { R.notes.push(`not run: ${city} ${who}`); continue; }
  const run = { city, who, enter: null, states: [], lost: [], errors: [] }, left = () => Math.max(1000, GAME_END - Date.now()); R.runs.push(run);
  const b = await launch();
  try {
    const ctx = await b.newContext({ viewport: { width: 640, height: 360 }, screen: { width: 1920, height: 1080 }, bypassCSP: true, /* (waitForFunction evaluates text) */ serviceWorkers: "block" }); await ctx.addInitScript(hook, gpu);
    await ctx.addInitScript((c) => localStorage.setItem("vnciv-game", JSON.stringify({ v: 1, char: { name: "Lan", home: "HN", look: "021050" }, stamps: {}, city: c })), city);
    await ctx.route((u) => u.origin !== new URL(BASE).origin, (r) => r.abort()); // (nothing leaves this machine)
    const pg = await ctx.newPage();
    pg.on("console", (m) => { const s = m.text(); if ((m.type() === "error" || m.type() === "warning") && !/ERR_FAILED|Failed to load/.test(s) && run.errors.length < 60) run.errors.push(s.slice(0, 600)); });
    pg.on("pageerror", (e) => run.errors.push(`pageerror: ${e}`.slice(0, 600))); pg.on("crash", () => run.errors.push("the page crashed"));
    const take = async (label) => { // the programs new since the last look, and the page's long tasks
      const d = await within(pg.evaluate((from) => { const N = window.__probe; return { programs: N.programs.slice(from), ready: N.programs.map((p) => p.ready), waits: N.waits, tasks: N.tasks, lost: N.lost, real: N.real, tier: window.__game?.look?.state?.() ?? null, now: Math.round(performance.now()) }; }, run.count || 0), 120000, label);
      for (const p of d.programs) { const key = `${p.attribs}|${p.vs}|${p.fs}`; if (!all.has(key)) all.set(key, { name: p.name, vs: p.vs, fs: p.fs, attribs: p.attribs, in: `${city} ${who} ${label}` }); (run.keys ||= []).push(key); }
      run.count = (run.count || 0) + d.programs.length; run.ready = d.ready; run.waits = d.waits; run.tasks = d.tasks; run.lost = d.lost; run.tier = d.tier;
      return d;
    };
    await pg.goto(`${BASE}travel#game=${city}`, { timeout: 60000 });
    const inGame = await pg.waitForFunction(() => window.__game?.world && document.querySelector(".gm-loading")?.hidden, null, { timeout: Math.min(420000, left()), polling: 500 }).then(() => true, () => false);
    const d = await take("entering"); run.enter = inGame ? d.now : null;
    say(`${city} ${who}: ${inGame ? `in after ${(d.now / 1000).toFixed(0)} s` : "NOT IN"}, ${d.programs.length} programs, longest task ${Math.max(0, ...d.tasks.map((x) => x[1]))} ms, look ${JSON.stringify(d.tier)}`);
    run.enterLongest = [...d.tasks].sort((x, y) => y[1] - x[1]).slice(0, 5); save();
    if (inGame) for (const [label, hour, rain, cloud] of states) {
      if (left() < 15000) { R.notes.push(`not run: ${city} ${who} ${label}`); continue; }
      const from = d.now, before = run.count;
      await within(pg.evaluate(([h, r, c]) => { const G = window.__game; G.applyClock = async () => {}; G.rainFix = r; G.setHour(h); G.world.setWeather({ rain: r, cloud: c }); }, [hour, rain, cloud]), 120000, label);
      for (const t = Date.now(), end = t + Math.min(80000, left()), q = { n: run.count, t: Date.now() }; Date.now() < end && (Date.now() - q.t < 20000 || Date.now() - t < 30000);) { // until nothing new came for 20 s, looking round
        await sleep(3000); await within(pg.evaluate(() => { window.__game.yaw += 0.8; }), 120000, label); await take(label); if (run.count !== q.n) { q.n = run.count; q.t = Date.now(); }
      }
      run.states.push({ label, programs: run.count - before, longest: Math.max(0, ...run.tasks.filter((x) => x[0] > from).map((x) => x[1])) });
      say(`  ${label}: ${run.count - before} new programs, lost ${run.lost.length}`); save();
    }
  } catch (e) { run.errors.push(`probe: ${e.message}`.slice(0, 600)); say(`${city} ${who}: ${e.message}`); }
  await shut(b); save();
}

// --- 2. each program alone: the clouds first, then the longest ---
const isCloud = (p) => p.fs.includes("uniform vec4 ball"), list = [...all].map(([key, p]) => ({ key, p })).sort((a, b) => isCloud(b.p) - isCloud(a.p) || b.p.fs.length - a.p.fs.length);
if (!list.some((x) => isCloud(x.p))) { R.notes.push("THE CLOUDS' PROGRAM WAS NOT SEEN IN THE GAME"); }
let b = null, pg = null; const index = new Map();
for (const { key, p } of list) {
  if (Date.now() > END - 5000) { R.notes.push("time is up: not every program was built alone"); break; }
  let r;
  try {
    if (!b) { b = await launch(); pg = await b.newPage(); await pg.goto(BASE + "blank"); }
    r = await within(pg.evaluate(build, p), Math.max(5000, Math.min(150000, END - Date.now())), "build");
  } catch (e) { r = { failed: e.message.slice(0, 300) }; if (b) await shut(b); b = null; }
  index.set(key, R.programs.length);
  R.programs.push({ id: R.programs.length, name: isCloud(p) ? "CLOUDS" : p.name, in: p.in, chars: p.fs.length, ...r, ...((r.failed || !r.linked || r.link > 1000 || Math.max(...(r.draw || [0])) > 1000 || r.lost) && { vs: p.vs, fs: p.fs }) });
  if (R.programs.length % 10 === 1) save();
}
if (b) await shut(b);
for (const run of R.runs) { run.programs = (run.keys || []).map((k) => index.get(k) ?? null); delete run.keys; for (const w of run.waits || []) if (w[3] != null) w[3] = R.programs[run.programs[w[3]]]?.name ?? w[3]; }
save();

// --- the table ---
const L = [], P = R.programs, lim = R.limits, max = (k) => Math.max(0, ...P.map((p) => p.n?.[k] ?? 0)), cost = (p) => (p.shaders || 0) + (p.link || 0) + Math.max(0, ...(p.draw || []));
L.push(`Renderer: ${R.real} (Chromium ${R.browser}); parallel compile ${R.parallel}`, "", `${P.length} of ${all.size} programs built alone; not linked: ${P.filter((p) => p.linked === false).length}, no answer: ${P.filter((p) => p.failed).length}, context lost: ${P.filter((p) => p.lost).length}, link over 1 s: ${P.filter((p) => p.link > 1000).length}`, "");
L.push("| most in one program | used | limit |", "|---|---|---|", ...[["vsVec4", "MAX_VERTEX_UNIFORM_VECTORS"], ["fsVec4", "MAX_FRAGMENT_UNIFORM_VECTORS"], ["varyings", "MAX_VARYING_VECTORS"], ["vsSamplers", "MAX_VERTEX_TEXTURE_IMAGE_UNITS"], ["fsSamplers", "MAX_TEXTURE_IMAGE_UNITS"], ["units", "MAX_COMBINED_TEXTURE_IMAGE_UNITS"], ["attribs", "MAX_VERTEX_ATTRIBS"]].map(([k, l]) => `| ${k} | ${max(k)} (counted in ${P.filter((p) => p.n?.[k] != null).length}) | ${lim[l]} |`), "");
L.push("| run | in after | longest tasks while entering (at, ms) | context lost |", "|---|---|---|---|", ...R.runs.map((r) => `| ${r.city} ${r.who} ${r.tier?.tier ?? ""} | ${r.enter == null ? "NOT IN" : `${Math.round(r.enter / 1000)} s`} | ${(r.enterLongest || []).map((x) => x.join(": ")).join(", ")} | ${r.lost.length} |`), "");
for (const r of R.runs) { L.push(`**${r.city} ${r.who}**, longest waits (at, ms, call, program): ${[...(r.waits || [])].sort((x, y) => y[1] - x[1]).slice(0, 8).map((x) => x.join(" ")).join("; ") || "none over 100 ms"}`, `states: ${r.states.map((s) => `${s.label} +${s.programs}, longest task ${s.longest} ms`).join("; ")}`, ...[...new Set(r.errors)].slice(0, 12).map((e) => `- ${e.replace(/\s+/g, " ").slice(0, 300)}`), ""); }
L.push("| program | first seen | shaders ms | link ms | first draws ms (8-bit, half-float) | vec4 v/f | varyings | samplers v/f | remarks |", "|---|---|---|---|---|---|---|---|---|");
for (const p of [...P].sort((x, y) => !!y.failed - !!x.failed || cost(y) - cost(x)).slice(0, 60)) L.push(`| ${p.id} ${p.name} (${p.chars}) | ${p.in} | ${p.shaders ?? ""} | ${p.link ?? ""} | ${(p.draw || []).join(", ")} | ${p.n ? `${p.n.vsVec4}/${p.n.fsVec4}` : ""} | ${p.n?.varyings ?? "?"} | ${p.n ? `${p.n.vsSamplers}/${p.n.fsSamplers}` : ""} | ${[p.failed, p.linked === false && "NOT LINKED", p.lost && "CONTEXT LOST", p.error && `GL error ${p.error}`].filter(Boolean).join(", ")} |`);
const logs = P.filter((p) => p.log); L.push("", `Compiler's remarks (${logs.length} programs):`, ...[...new Set(logs.flatMap((p) => p.log.split("\n").filter((s) => /warning|error/i.test(s)).map((s) => s.replace(/^.*?(warning|error)/i, "$1").trim())))].slice(0, 40).map((s) => `- ${s.slice(0, 240)}`), "", ...R.notes.map((s) => `Note: ${s}`));
console.log(L.join("\n")); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, L.join("\n"));
for (const s of R.notes) console.log(`::warning::${s}`);
await sleep(2000); process.exit(0); // (the log is out by then)
