// Contact-function rate limit under concurrency (tests/test_contact.py): load supabase/functions/vnciv-contact/index.ts under Node with Deno.serve, createClient
// and fetch stubbed (a DB with 20 ms latency), fire 12 concurrent valid requests from one IP, count stored rows / e-mails.
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const src = readFileSync(process.argv[2], "utf8").replace(/import \{ createClient \} from "jsr:[^"]+";/, "const createClient = globalThis.__createClient;");
const tmp = join(mkdtempSync(join(tmpdir(), "contact-")), "index.ts");
writeFileSync(tmp, src);
let handler;
const rows = [], rate = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.Deno = { serve: (h) => { handler = h; }, env: { get: (k) => ({ IP_HASH_SALT: "s", RESEND_API_KEY: "k", CONTACT_FROM: "a@b.cd" })[k] } };
globalThis.__createClient = () => ({
  from: () => ({
    select: () => { const q = { eq: (_c, v) => { q.v = v; return q; }, gte: async () => { await sleep(20); return { count: rows.filter((r) => r.ip_hash === q.v).length, error: null }; } }; return q; },
    insert: async (row) => { await sleep(20); rows.push(row); return { error: null }; },
  }),
  rpc: async (fn, { p_key, p_limit }) => { await sleep(20); const n = (rate.get(p_key) || 0) + 1; rate.set(p_key, n); return { data: n <= p_limit, error: null }; },
});
let mails = 0;
globalThis.fetch = async () => { mails++; return { ok: true, status: 200, text: async () => "" }; };
await import(pathToFileURL(tmp).href);
const body = JSON.stringify({ email: "x@example.com", message: "Hello there, a test message", website: "", lang: "en", opened_at: 0, sent_at: 5000 });
const req = () => new Request("https://f/vnciv-contact", { method: "POST", body, headers: { origin: "https://atlasvn.online", "content-type": "application/json", "x-forwarded-for": "1.2.3.4" } });
const res = await Promise.all(Array.from({ length: 12 }, () => handler(req())));
console.log(JSON.stringify({ statuses: res.map((r) => r.status), stored: rows.length, emailed: mails }));
