"""ext/analysis: the downloaded CSVs hold exactly indicators.json's values (BOM, attribution, sources and licence in the
header), Pearson r equals Python's statistics.correlation on the same pairs, and every UI string is translated."""
import csv
import io
import json
import pathlib
import re
import shutil
import statistics
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
EXT = ROOT / "web/js/ext/analysis"
T = json.loads((ROOT / "web/data/indicators.json").read_text(encoding="utf-8"))["indicators"]
LICENCES = {s["id"]: s.get("license", "") for s in json.loads((ROOT / "web/data/sources.json").read_text(encoding="utf-8"))}


def parse(text):
    assert text.startswith("﻿"), "no BOM"
    lines = text[1:].splitlines()
    head = [ln for ln in lines if ln.startswith("# ")]
    rows = list(csv.reader(io.StringIO("\n".join(ln for ln in lines if not ln.startswith("# ")))))
    return head, rows[0], rows[1:]


@unittest.skipUnless(shutil.which("node"), "node not installed")
class AnalysisTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from pipeline.build.pack import ensure
        ensure()  # the per-lens files are build artefacts (gitignored); a fresh clone makes them here
        out = subprocess.run(["node", str(EXT / "analysis.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        if out.returncode:
            raise AssertionError(out.stderr or out.stdout)
        cls.out = json.loads(out.stdout)

    def check_head(self, head):
        self.assertIn("atlasvn.online / CyberSkill", head[0])
        srcs = [h for h in head if h.startswith("# Source: ") or h.startswith("# Nguồn: ")]
        self.assertTrue(srcs, head)
        for h in srcs:
            sid = h.split(": ", 1)[1].split(" · ")[0]
            self.assertIn(sid, LICENCES)
            self.assertTrue(LICENCES[sid])
            self.assertRegex(h, r"· (Licence|Giấy phép): \S")  # the licence (translated in vi; JSON keeps the original)

    def test_rank_csv_equals_indicators(self):
        for c in [c for c in self.out["csv"] if c["kind"] == "rank"]:
            head, cols, rows = parse(c["text"])
            self.check_head(head)
            e = T[c["id"]]
            self.assertTrue(any(e["year"] in h for h in head))
            want = {code: v for code, v in e["values"].items() if v is not None}
            got = {r[1]: float(r[3]) for r in rows}
            self.assertEqual(got, want, c["id"])
            self.assertEqual([float(r[3]) for r in rows], sorted(got.values(), reverse=True))  # ranked
            self.assertRegex(cols[3], r"\(.+\)$")  # the (translated) unit in the column name

    def test_profile_csv_equals_indicators(self):
        head, cols, rows = parse(self.out["profile"]["text"])
        self.assertIn("atlasvn.online / CyberSkill", head[0])
        ix = {k: i for i, k in enumerate(["series", "label", "unit", "year", "status", "frame", "aggregated", "code", "province",
                                          "value", "rank", "of", "region", "region_mean", "vietnam", "vietnam_is"])}
        self.assertEqual(len(cols), len(ix))
        seen = set()
        for r in rows:
            e = T[r[ix["series"]]]
            v = e["values"].get(r[ix["code"]])
            self.assertEqual(float(r[ix["value"]]) if r[ix["value"]] else None, v, r)
            self.assertEqual(r[ix["year"]], e["year"])
            seen.add(r[ix["series"]])
        self.assertIn("population", seen)

    def test_pearson_matches_reference(self):
        for s in self.out["scatter"]:
            lx, ly = T[s["x"]]["values"], T[s["y"]]["values"]
            codes = [k for k in lx if lx[k] is not None and ly.get(k) is not None]
            self.assertEqual(s["n"], len(codes))
            ref = statistics.correlation([lx[k] for k in codes], [ly[k] for k in codes])
            self.assertAlmostEqual(s["r"], ref, places=12)
            head, cols, rows = parse(s["csv"])
            self.assertTrue(any(f"Pearson r = {s['r']}" in h for h in head))
            self.assertEqual({r[0]: (float(r[2]), float(r[3])) for r in rows}, {k: (lx[k], ly[k]) for k in codes})

    def test_every_string_translated(self):
        keys = set()
        for f in EXT.glob("*.js"):
            for m in re.finditer(r'\bt\(\s*("(?:[^"\\]|\\.)*")', f.read_text(encoding="utf-8")):
                keys.add(json.loads(m.group(1)))
        core = (EXT / "core.js").read_text(encoding="utf-8")
        keys |= set(re.findall(r'\[\s*"([^"]+)", "(?:people|labour|economy|business|farm|living|trade|lens)"\]', core))
        keys |= {s["unit"] for s in T.values() if s["kind"] == "series"} | {s["note"] for s in T.values() if s.get("note")}
        keys = {k for k in keys if re.search(r"[A-Za-z]{2}", k)}
        js = "import { VI } from './web/js/i18n/vi.js'; const k = JSON.parse(process.argv[1]); console.log(JSON.stringify(k.filter((x) => VI[x] == null)));"
        out = subprocess.run(["node", "--input-type=module", "-e", js, json.dumps(sorted(keys))], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(json.loads(out.stdout), [])


if __name__ == "__main__":
    unittest.main()
