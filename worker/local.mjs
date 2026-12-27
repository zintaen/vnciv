// The Worker on this machine without wrangler (tests and the cloud-save regress check): D1 as node:sqlite in memory with
// worker/migrations applied as written, web/ as the static assets, no Durable Objects (presence answers 400: the game
// plays solo). A throwaway pepper per run; nothing leaves the process.
// Run: node worker/local.mjs [port] [static base URL]   (then open http://127.0.0.1:<port>/?api=1#game=hn). With a base
// URL (the regress suite's server: byte ranges, dev/ tile archives relayed from the CDN) every non-/api path is fetched
// from it; without one, web/ is read from disk whole (no ranges: the detailed tiles then stay coarse).
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

/** A D1-shaped wrapper over node:sqlite with every migration applied. */
export function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync(new URL("./migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(`./migrations/${f}`, import.meta.url), "utf8"));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => db.prepare(sql).run(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return { db, prepare: (sql) => stmt(sql), batch: async (list) => { for (const s of list) await s.run(); } };
}

const WEB = fileURLToPath(new URL("../web/", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".glb": "model/gltf-binary", ".ktx2": "image/ktx2", ".bin": "application/octet-stream", ".woff2": "font/woff2", ".pbf": "application/x-protobuf" };
const ASSETS = {
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = normalize(join(WEB, p));
    if (!f.startsWith(WEB)) return new Response("", { status: 403 });
    try { return new Response(readFileSync(f), { headers: { "Content-Type": TYPES[extname(f)] || "application/octet-stream" } }); } catch { return new Response("", { status: 404 }); }
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { default: worker } = await import("./index.js");
  const up = process.argv[3];
  const relay = { fetch: (req) => { const u = new URL(req.url), r = req.headers.get("Range"); return fetch(new URL(u.pathname.slice(1) + u.search, up), { headers: r ? { Range: r } : {} }); } };
  const env = { ONLINE: "1", DB: d1(), PIN_PEPPER: randomBytes(32).toString("hex"), ASSETS: up ? relay : ASSETS };
  const port = +(process.argv[2] || 8781);
  createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const r = await worker.fetch(new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers, body: chunks.length && !["GET", "HEAD"].includes(req.method) ? Buffer.concat(chunks) : undefined }), env, { waitUntil: () => {} });
    const out = {};
    r.headers.forEach((v, k) => { out[k] = v; });
    res.writeHead(r.status, out);
    res.end(Buffer.from(await r.arrayBuffer()));
  }).listen(port, "127.0.0.1", () => console.log(`worker/local.mjs: http://127.0.0.1:${port}/`));
}
