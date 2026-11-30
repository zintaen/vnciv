// Every English string the N1–N4 layers show (t("…") literals, switch labels / titles / natureNotes) has a Vietnamese
// translation in the merged dictionary. Run by tests/test_n_layers.py.
import { readFileSync, readdirSync } from "node:fs";
import { VI } from "../web/js/i18n/vi.js";

const STR = String.raw`"((?:[^"\\]|\\.)*)"`;
const PATS = [new RegExp(String.raw`\bt\(\s*` + STR, "g"), new RegExp(String.raw`\b(?:label|title|natureNote):\s*` + STR, "g")];
const missing = [];
for (const m of ["flora", "sacred", "livelihood", "nature"]) {
  const dir = new URL(`../web/js/ext/${m}/`, import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "plan.js")) {
    const src = readFileSync(new URL(f, dir), "utf8");
    for (const re of PATS) for (const x of src.matchAll(re)) {
      const k = JSON.parse(`"${x[1]}"`);
      if (/[A-Za-z]{2}/.test(k) && !/^\.\.?\//.test(k) && !VI[k]) missing.push(`${m}/${f}: ${k}`);
    }
  }
}
if (missing.length) { console.error(missing.join("\n")); process.exit(1); }
console.log("n strings ok");
