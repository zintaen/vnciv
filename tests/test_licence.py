"""Data licences, provenance (nature) and conflicting sources: one convention each (pipeline/licences.py,
web/js/app/provenance.js, LICENSE-DATA.md)."""
import json
import pathlib
import re
import subprocess
import unittest

from pipeline import licences as L
from pipeline.build.pack import lens_nature

ROOT = pathlib.Path(__file__).resolve().parents[1]
WEB = ROOT / "web" / "data"
JS = ROOT / "web" / "js"
NATURES = {"measured", "modelled", "illustrative"}


class Licences(unittest.TestCase):
    def test_every_registry_licence_has_a_class(self):
        bad = {k: s.get("license") for k, s in L.registry().items() if L.classify(s.get("license", "")) is None}
        self.assertEqual(bad, {}, "add a rule to pipeline/licences.py RULES")

    def test_every_data_file_has_a_licence(self):
        missing = [f for f, e in L.build()["files"].items() if not e]
        self.assertEqual(missing, [], "name the file's registry ids under `sources` (or a `license`) in the file")

    def test_catalog_is_current(self):
        p = WEB / "data-licences.json"
        self.assertTrue(p.exists())
        self.assertEqual(json.loads(p.read_text()), json.loads(json.dumps(L.build())),
                         "stale: run `python -m pipeline.licences` (catalog writes it too)")

    def test_rule(self):
        self.assertEqual(L.combine(["pd", "by"]), ["by"])
        self.assertEqual(L.combine(["by", "odbl", "by-sa"]), ["by-sa", "odbl"])
        self.assertEqual(L.conflicts(L.combine(["odbl", "by-sa"])), ["odbl+by-sa"])
        self.assertEqual(L.conflicts(L.combine(["nc", "odbl"])), ["nc+share-alike"])
        self.assertEqual(L.classify("CC BY-NC 4.0 (non-commercial use only)"), "nc")
        self.assertEqual(L.classify("CC0 1.0 / CC BY 4.0 (per dataset; CC BY-NC records are excluded by the query)"), "by")
        self.assertEqual(L.classify("ODbL 1.0 (© OpenStreetMap contributors)"), "odbl")
        e = L.file_licence("x.json", {"sources": {"a": ["osm_poi"], "b": ["wikidata"]}}, L.registry())
        self.assertEqual((e["licence"], e["attribution"]), (["odbl"], "© OpenStreetMap contributors · Wikimedia Foundation"))

    def test_licence_doc(self):
        doc = (ROOT / "LICENSE-DATA.md").read_text()
        for c in L.CLASSES.values():
            self.assertIn(c["url"], doc)

    def test_js_rule_matches(self):
        out = subprocess.run(["node", str(JS / "app" / "provenance.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)


def calls(src):
    """The object literal of every app.ui.addMapToggle({...}) call in a JS source."""
    for m in re.finditer(r"(?<!\")addMapToggle(?:\?\.)?\(\s*\{", src):
        line = src[src.rfind("\n", 0, m.start()) + 1:m.start()].lstrip()
        if line.startswith(("*", "//")):  # (the API's own documentation)
            continue
        i, depth = m.end() - 1, 0
        for j in range(i, len(src)):
            depth += {"{": 1, "}": -1}.get(src[j], 0)
            if depth == 0:
                yield src[i:j + 1]
                break


class Nature(unittest.TestCase):
    def test_every_layer_declares_nature(self):
        bad, n = [], 0
        for p in sorted(JS.rglob("*.js")):
            for obj in calls(p.read_text()):
                n += 1
                setting = re.search(r'group: "display"|action: true|options:', obj)
                if not setting and not re.search(r"\bnature:", obj):
                    bad.append(f"{p.relative_to(ROOT)}: {obj[:80]}")
                for v in re.findall(r'\bnature: "(\w+)"', obj):
                    self.assertIn(v, NATURES, p)
        self.assertGreater(n, 30)
        self.assertEqual(bad, [], 'add nature: "measured" | "modelled" | "illustrative"')

    def test_every_lens_has_nature(self):
        lenses = json.loads((WEB / "lenses.json").read_text())["lenses"]
        got = {l["id"]: lens_nature(l)["nature"] for l in lenses}
        self.assertTrue(set(got.values()) <= NATURES, got)
        self.assertEqual(got["pm25"], "modelled")
        self.assertEqual(got["gdp_pc"], "measured")


class Conflicts(unittest.TestCase):
    def test_conflict_convention(self):
        """Any `conflict` in a data file is [{value, source, quote?}, ...] with at least two entries."""
        bad = []

        def walk(o, f):
            if isinstance(o, dict):
                for k, v in o.items():
                    if k == "conflict" and not (isinstance(v, list) and len(v) >= 2 and all(
                            isinstance(x, dict) and "value" in x and x.get("source") and set(x) <= {"value", "source", "quote"} for x in v)):
                        bad.append(f"{f}: {str(v)[:80]}")
                    walk(v, f)
            elif isinstance(o, list):
                for v in o:
                    walk(v, f)
        for f, p in L.data_files():
            walk(json.loads(p.read_text()), f)
        self.assertEqual(bad, [])



class Links(unittest.TestCase):
    def test_link_extraction(self):
        import sys
        import tempfile
        sys.path.insert(0, str(ROOT / "tools"))
        import check_links as C
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d)
            (p / "photos.json").write_text(json.dumps({"items": {"a": {"th": {"330": "https://upload.wikimedia.org/x.jpg"},
                                                                         "page": "https://commons.wikimedia.org/wiki/File:X.jpg"}}}))
            (p / "b.json").write_text(json.dumps({"cite": "https://vi.wikipedia.org/wiki/A_(b) (table p.3)",
                                                  "files": ["https://x.org/data.zip", "https://api.x.org/q?x=1"]}))
            u = C.urls_in_data(p)
        self.assertEqual(sorted(u), ["https://commons.wikimedia.org/wiki/File:X.jpg", "https://upload.wikimedia.org/x.jpg",
                                     "https://vi.wikipedia.org/wiki/A_(b)"])
        self.assertEqual(C.pick({f"https://h/{i}": ["b.json"] for i in range(9)} | {"https://h/p": ["photos.json"]}, 3, "2026-48")["h"][0],
                         "https://h/p")

if __name__ == "__main__":
    unittest.main()
