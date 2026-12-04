// Every English key the app passes to t() as a literal (t("…"), and both arms of t(c ? "…" : "…")) has a Vietnamese
// translation in the merged dictionary, across web/js (tooltips included: a hover tip read "Canal / Canal" in vi
// because t(cls === "canal" ? "Canal" : "Stream") was missed by the per-module scan). Run by tests/test_t_strings.py.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { VI } from "../web/js/i18n/vi.js";

const root = new URL("../web/js/", import.meta.url);
const SKIP = new Set(["i18n", "vendor"]);
const S = String.raw`"((?:[^"\\]|\\.)*)"`;
const PATS = [new RegExp(String.raw`(?<![\w.$])t\(\s*` + S + String.raw`\s*[,)]`, "g"),
  new RegExp(String.raw`(?<![\w.$])t\([^()"\n]*\?\s*` + S + String.raw`\s*:\s*` + S + String.raw`\s*\)`, "g")];
const missing = new Set();
function walk(dir) {
  for (const f of readdirSync(dir)) {
    const u = new URL(f, dir);
    if (statSync(u).isDirectory()) { if (!SKIP.has(f)) walk(new URL(f + "/", dir)); continue; }
    if (!f.endsWith(".js") || f.endsWith(".test.mjs")) continue;
    const src = readFileSync(u, "utf8").replace(/^\s*\/\/.*$/gm, ""); // (comment lines: usage examples)
    if (!/\bt\b/.test(src)) continue;
    for (const re of PATS) for (const x of src.matchAll(re)) for (const g of x.slice(1)) {
      if (g == null) continue;
      const k = JSON.parse(`"${g}"`);
      if (/[A-Za-z]{2}/.test(k) && !VI[k]) missing.add(`${u.pathname.split("/web/js/")[1]}: ${k}`);
    }
  }
}
walk(root);
if (missing.size) { console.error([...missing].join("\n")); console.error(`${missing.size} untranslated t() keys`); process.exit(1); }
console.log("t strings ok");
