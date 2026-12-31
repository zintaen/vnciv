// POST /api/report: a player's fault report (web/js/app/reportpanel.js) becomes a public GitHub issue, at once.
// Order: the checks, then the picture, then the issue; a picture that fails never loses the words.
//   multipart/form-data: report = JSON {message, website (honeypot: empty), took (ms the window was open), meta (FACTS below)},
//   picture = a JPEG (optional)  →  {ok, issue, url, picture} or {ok: false, error: off|big|bad|words|fast|picture|slow|full|github}
// Keys, Worker secrets only: GITHUB_APP_ID and GITHUB_APP_KEY (the .pem as GitHub gives it) of a GitHub App with Issues write,
// installed on REPO alone, so a report is written by its bot and never in a person's name; GITHUB_PICTURE_TOKEN, a
// fine-grained token with Contents write on PICTURES alone. Without the first two the route says "off" and the page offers
// GitHub's own form. Without the third pictures are off and the words go on:
//   npx wrangler secret delete GITHUB_PICTURE_TOKEN     (that is the switch against abuse; no release needed)
// A picture is a release asset of PICTURES (one release a month, tag YYYY-MM): it can really be deleted, unlike a file in git.
// Nothing about the sender is kept: the counters are HMACs of the address (auth.js hit), gone with the daily purge.
import { hit, hmac, readBytes, LIMITS, randHex } from "./auth.js";

export const REPO = "zintaen/vnciv", PICTURES = "zintaen/vnciv-reports", LABEL = "from-player";
export const MAX_BODY = 600e3, MAX_PX = 2000, KEEP_MONTHS = 6;
const SITE = "https://atlasvn.online/", GH = "https://api.github.com";
/** meta key → its name in the issue. Anything else the page sends is dropped. */
const FACTS = { version: "Phiên bản", build: "Mã bản dựng", lang: "Ngôn ngữ", pos: "Vị trí", time: "Giờ lúc đó", weather: "Thời tiết", graphics: "Đồ họa", browser: "Trình duyệt", system: "Hệ điều hành", screen: "Màn hình" };

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const no = (error, status = 400) => json({ ok: false, error }, status);

/** The player's text: no control or invisible characters; lines and words stay as written. */
export const clean = (s) => (typeof s === "string" ? s.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[^\P{C}\n]/gu, "").replace(/\n{3,}/g, "\n\n").trim() : "");
/** One line of plain text for the page's own facts: nothing Markdown could read, and it stands in `…` besides. */
const plain = (s, n = 200) => clean(typeof s === "string" ? s : "").replace(/[`|<>\\\s]+/g, " ").trim().slice(0, n);
/** A text in a code block no line of it can end: there GitHub makes no link, picture, mention, issue number or HTML of it. */
export function fence(s) {
  const f = "`".repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${f}text\n${s}\n${f}`;
}
/** The link to the place: only ever this site, in characters that end neither a Markdown link nor an HTML comment. */
export function placeOf(s) {
  const m = typeof s === "string" && s.length <= 1000 && s.isWellFormed() && /^https:\/\/atlasvn\.online\/((?:travel)?(?:\?[^#\s]*)?(?:#\S*)?)$/.exec(s);
  const p = m ? SITE + m[1].replace(/[^\w.~%&=,:;+/@!*?#-]/gu, (c) => encodeURIComponent(c).replace(/[()']/g, (x) => `%${x.charCodeAt(0).toString(16)}`)).replace(/-(?=-)/g, "%2D") : SITE;
  return p.length <= 1000 ? p : SITE;
}

/** {title, body} of the issue. The first line is for HQ (pipeline/issues.py): one JSON, written here and never by the player. */
export function issueOf({ message, meta = {}, shot }) {
  const mode = meta.mode === "play" ? "play" : "2d", place = placeOf(meta.place), version = /^\d{4}\.\d{1,2}\.\d{1,3}$/.test(meta.version) ? meta.version : "?";
  const words = message.replace(/[^\p{L}\p{M}\p{N} .,!?:;%+/-]/gu, " ").replace(/\s+/g, " ").trim();
  const rows = Object.entries(FACTS).map(([k, name]) => [name, plain(meta[k])]).filter(([, v]) => v);
  const errors = (Array.isArray(meta.errors) ? meta.errors : []).slice(0, 5).map((e) => plain(e)).filter(Boolean);
  return {
    title: `[Người chơi] ${[...(words || "Báo lỗi")].slice(0, 100).join("")}`,
    body: [
      `<!-- hq ${JSON.stringify({ v: 1, mode, place, version, ...(shot && { shot }) })} -->`,
      fence(message),
      shot ? `![Ảnh lúc báo lỗi](https://github.com/${PICTURES}/releases/download/${shot.slice(0, 7)}/${shot}.jpg)` : "Không kèm ảnh.",
      `**${mode === "play" ? "Nhập vai" : "Bản đồ"}** · [Mở đúng chỗ này](${place})`,
      `| | |\n|---|---|\n${rows.map(([k, v]) => `| ${k} | \`${v}\` |`).join("\n")}`,
      ...(errors.length ? [`<details><summary>Lỗi gần nhất của trang</summary>\n\n${fence(errors.join("\n"))}\n\n</details>`] : []),
      "Người chơi gửi từ nút báo lỗi trong trang; không có tên hay địa chỉ của người gửi.",
    ].join("\n\n"),
  };
}

/** A JPEG by its bytes, walked marker by marker → {bytes, w, h} without its metadata, comments and anything after its end; else null. */
export function cleanJpeg(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const out = [b.subarray(0, 2)];
  for (let i = 2, w = 0, h = 0, scan = false; i + 1 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd9) { out.push(b.subarray(i, i + 2)); return scan && w && h ? { bytes: new Blob(out, { type: "image/jpeg" }), w, h } : null; }
    const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
    if (!(end >= i + 4 && end <= b.length)) return null;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { h = (b[i + 5] << 8) | b[i + 6]; w = (b[i + 7] << 8) | b[i + 8]; }
    let to = end;
    if (m === 0xda) { scan = true; while (to < b.length && !(b[to] === 0xff && b[to + 1] !== 0 && b[to + 1] !== 0xff && !(b[to + 1] >= 0xd0 && b[to + 1] <= 0xd7))) to++; }
    if (!(m > 0xe0 && m <= 0xef && m !== 0xee) && m !== 0xfe) out.push(b.subarray(i, to));
    i = to;
  }
  return null;
}

// --- GitHub ----------------------------------------------------------------------------------------------------------
async function gh(token, path, { method = "GET", body, type, base = GH } = {}) {
  const res = await fetch(base + path, { method, signal: AbortSignal.timeout(15000),
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "User-Agent": "atlasvn-report", "X-GitHub-Api-Version": "2022-11-28", ...(body && { "Content-Type": type || "application/json" }) },
    body: body && !type ? JSON.stringify(body) : body });
  if (!res.ok) throw Object.assign(new Error(`GitHub ${res.status} ${method} ${path.split("?")[0]}`), { status: res.status });
  return res.status === 204 ? null : res.json();
}
const b64 = (u) => btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const der = (tag, ...parts) => { const p = parts.flatMap((x) => [...x]), n = p.length; return [tag, ...(n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]), ...p]; };
/** The App's own ten-minute pass (RS256). GitHub hands the key out as PKCS#1, WebCrypto reads PKCS#8: it is wrapped here. */
export async function appJwt(id, pem, now) {
  const raw = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const key = /BEGIN RSA/.test(pem) ? Uint8Array.from(der(0x30, [2, 1, 0], [0x30, 13, 6, 9, 0x2a, 0x86, 0x48, 0x86, 0xf7, 13, 1, 1, 1, 5, 0], der(4, raw))) : raw;
  const k = await crypto.subtle.importKey("pkcs8", key, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const enc = new TextEncoder(), s = Math.floor(now / 1000), part = (o) => b64(enc.encode(JSON.stringify(o)));
  const head = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iat: s - 60, exp: s + 540, iss: id })}`;
  return `${head}.${b64(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", k, enc.encode(head)))}`;
}
async function botToken(env, now) {
  const jwt = await appJwt(env.GITHUB_APP_ID.trim(), env.GITHUB_APP_KEY, now), { id } = await gh(jwt, `/repos/${REPO}/installation`);
  return (await gh(jwt, `/app/installations/${id}/access_tokens`, { method: "POST", body: { repositories: [REPO.split("/")[1]], permissions: { issues: "write" } } })).token;
}
/** → the asset's id. */
async function putPicture(env, shot, bytes) {
  const tag = shot.slice(0, 7), T = env.GITHUB_PICTURE_TOKEN, byTag = () => gh(T, `/repos/${PICTURES}/releases/tags/${tag}`);
  const rel = await byTag().catch((e) => {
    if (e.status !== 404) throw e;
    return gh(T, `/repos/${PICTURES}/releases`, { method: "POST", body: { tag_name: tag, name: `Ảnh báo lỗi ${tag}`, body: `Ảnh người chơi gửi kèm báo lỗi của ${REPO}; tự xoá sau ${KEEP_MONTHS} tháng.` } })
      .catch((e2) => { if (e2.status !== 422) throw e2; return byTag(); }); // (another report of this moment made it)
  });
  return (await gh(T, `/repos/${PICTURES}/releases/${rel.id}/assets?name=${shot}.jpg`, { method: "POST", body: bytes, type: "image/jpeg", base: "https://uploads.github.com" })).id;
}

/** The daily clean-up (worker/index.js scheduled): a month's pictures go together once the month is KEEP_MONTHS old. */
export async function dropOldPictures(env, now) {
  if (!env.GITHUB_PICTURE_TOKEN) return 0;
  const d = new Date(now), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - KEEP_MONTHS)).toISOString().slice(0, 7);
  let n = 0;
  for (const r of await gh(env.GITHUB_PICTURE_TOKEN, `/repos/${PICTURES}/releases?per_page=100`)) {
    if (!/^\d{4}-\d{2}$/.test(r.tag_name) || r.tag_name >= last) continue;
    await gh(env.GITHUB_PICTURE_TOKEN, `/repos/${PICTURES}/releases/${r.id}`, { method: "DELETE" });
    await gh(env.GITHUB_PICTURE_TOKEN, `/repos/${PICTURES}/git/refs/tags/${r.tag_name}`, { method: "DELETE" }).catch(() => {});
    n++;
  }
  return n;
}

// --- the route -------------------------------------------------------------------------------------------------------
export async function handleReport(req, env, ctx, now = Date.now()) {
  if (req.method !== "POST") return no("bad", 405);
  if (!env.DB || !env.PIN_PEPPER || !env.GITHUB_APP_ID || !env.GITHUB_APP_KEY) return no("off", 503);
  const raw = await readBytes(req, MAX_BODY);
  if (!raw) return no("big", 413);
  let b, file;
  try {
    const f = await new Response(raw, { headers: { "Content-Type": req.headers.get("Content-Type") || "" } }).formData();
    b = JSON.parse(f.get("report")); file = f.get("picture");
  } catch { return no("bad"); }
  if (!b || typeof b !== "object") return no("bad");
  if (b.website) return json({ ok: true }); // (a robot fills every box: it is told that all went well)
  const message = clean(b.message), n = [...message].length, meta = b.meta && typeof b.meta === "object" ? b.meta : {};
  if (n < 10 || n > 2000) return no("words");
  if (!(b.took >= 3000)) return no("fast");
  let pic = null;
  if (file) {
    pic = typeof file === "string" ? null : cleanJpeg(new Uint8Array(await file.arrayBuffer()));
    if (!pic || Math.max(pic.w, pic.h) > MAX_PX || Math.min(pic.w, pic.h) < 50) return no("picture");
  }
  if (!(await hit(env, "report_ip", req.headers.get("CF-Connecting-IP") || "local", now))) return no("slow", 429);
  // the same fault sent twice (a second press, "Try again" after an answer that was lost) is one issue: its number is kept in the
  // counters' table for its window, under an HMAC of the words and the place
  const key = `report_same:${await hmac(env.PIN_PEPPER, `report|${meta.mode}|${placeOf(meta.place)}|${message.toLowerCase().replace(/\s+/g, " ")}`)}`, win = Math.floor(now / LIMITS.report_same[1]);
  const done = (issue, picture) => json({ ok: true, issue, url: `https://github.com/${REPO}/issues/${issue}`, picture });
  const same = await env.DB.prepare("SELECT n FROM vnciv_rate WHERE key = ?1 AND win = ?2").bind(key, win).first();
  if (same) return done(same.n);
  if (!(await hit(env, "report_all", "all", now))) return no("full", 429);
  const job = (async () => {
    let shot = null, asset = null;
    if (pic && env.GITHUB_PICTURE_TOKEN) {
      const id = `${new Date(now).toISOString().slice(0, 7)}-${randHex(16)}`;
      try { asset = await putPicture(env, id, pic.bytes); shot = id; } catch (e) { console.error("report picture", e?.message); }
    }
    try {
      const { number } = await gh(await botToken(env, now), `/repos/${REPO}/issues`, { method: "POST", body: { ...issueOf({ message, meta, shot }), labels: [LABEL] } });
      await env.DB.prepare("INSERT INTO vnciv_rate (key, win, n) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET win = ?2, n = ?3").bind(key, win, number).run().catch(() => {});
      return done(number, !!shot);
    } catch (e) {
      console.error("report issue", e?.message);
      if (asset) await gh(env.GITHUB_PICTURE_TOKEN, `/repos/${PICTURES}/releases/assets/${asset}`, { method: "DELETE" }).catch(() => {});
      return no("github", 502);
    }
  })();
  ctx?.waitUntil?.(job); // (a page that closes meanwhile does not cut it in half)
  return job;
}
