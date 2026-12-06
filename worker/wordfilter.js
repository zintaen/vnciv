// The chat's word filter (owner 2026-12-06: free-text chat, Vietnamese and English). A small list on purpose: crude
// sexual words, the strongest swearing and slurs, not every rude word. Matches are masked with ••• (the line is still
// delivered). Matching folds case, leetspeak (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a, $→s) and spaced-out letters
// ("f u c k", "đ.m"). Entries:
// - plain ASCII: matched with Vietnamese diacritics stripped (so "dit me" also catches "địt mẹ", "đit me");
// - with diacritics: matched only with them, because stripping makes them everyday words ("lồn" → "lon" a can,
//   "cặc" → "cac" the plural marker, "đĩ" → "di" to go, "buồi" → "buoi" a session);
// - several words: those words in a row; a trailing * matches any ending ("fuck*" → "fucking").
export const WORDS = [
  // Vietnamese, toned (a single syllable that is a common word without its marks)
  "lồn", "cặc", "buồi", "đĩ", "đéo", "địt", "đụ",
  // Vietnamese, any marks
  "dit me", "dit con me", "dit cu", "du ma", "du me", "dcm", "dcmm", "dm", "dmm", "dkm", "dmcs", "vcl", "vkl", "vl", "clm", "cmm",
  "vai lon", "con cac", "oc cho", "cho de",
  // English
  "fuck*", "motherfuck*", "shit*", "bitch*", "cunt*", "whore*", "slut*", "nigg*", "faggot*", "fag", "retard*", "dick", "dickhead*",
  "cock", "cocksuck*", "pussy", "pussies", "asshole*", "bastard*", "rape", "rapist*", "wanker*", "twat*",
];
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" };
const strip = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
const LIST = WORDS.map((w) => {
  const pre = w.endsWith("*"), ws = (pre ? w.slice(0, -1) : w).split(" ");
  return { ws, pre, plain: !/[^\x20-\x7e]/.test(w) };
});

/** The text's words: [{toned, plain, s, e}] (s, e: the span in the text), plus each run of 2+ single letters joined. */
export function words(text) {
  const out = [], re = /[\p{L}\p{M}0-9@$]+/gu;
  for (let m; (m = re.exec(text));) {
    const toned = [...m[0].toLowerCase()].map((c) => LEET[c] || c).join("").normalize("NFC");
    if (/^[0-9]+$/.test(m[0])) continue; // a number is not a word ("1 3 5" is not "ies")
    out.push({ toned, plain: strip(toned), s: m.index, e: m.index + m[0].length });
  }
  const runs = [];
  for (let i = 0; i < out.length;) {
    let j = i;
    while (j < out.length && [...out[j].plain].length === 1) j++;
    if (j - i >= 2) { const r = out.slice(i, j); runs.push({ toned: r.map((w) => w.toned).join(""), plain: r.map((w) => w.plain).join(""), s: r[0].s, e: r.at(-1).e }); }
    i = Math.max(j, i + 1);
  }
  return out.concat(runs.map((r) => ({ ...r, run: true })));
}

/** → {text, hit}: the text with every listed word masked as •••. */
export function mask(text) {
  const ws = words(text), base = ws.filter((w) => !w.run), spans = [];
  const eq = (w, x, pre) => (pre ? w.startsWith(x) : w === x);
  for (const it of LIST) {
    const key = it.plain ? "plain" : "toned";
    if (it.ws.length === 1) { for (const w of ws) if (eq(w[key], it.ws[0], it.pre)) spans.push([w.s, w.e]); continue; }
    for (let i = 0; i + it.ws.length <= base.length; i++) {
      if (it.ws.every((x, k) => (k === it.ws.length - 1 ? eq(base[i + k][key], x, it.pre) : base[i + k][key] === x))) spans.push([base[i].s, base[i + it.ws.length - 1].e]);
    }
  }
  if (!spans.length) return { text, hit: false };
  spans.sort((a, b) => a[0] - b[0]);
  let out = "", at = 0;
  for (const [s, e] of spans) {
    if (s < at) { at = Math.max(at, e); continue; } // (overlaps the last mask: one •••)
    out += text.slice(at, s) + "•••"; at = e;
  }
  return { text: out + text.slice(at), hit: true };
}
