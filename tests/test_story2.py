"""The journeys' sourced facts (web/js/ext/story/sources.js): quotes verbatim in the cached Wikipedia revisions."""
import json
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
WEB = ROOT / "web" / "data"
RAW = ROOT / "data" / "raw" / "wikipedia_events"


class TestStorySources(unittest.TestCase):
    """Each ARTICLES entry in sources.js: its quotes are verbatim in the cached revision, its numbers are in its quotes."""

    def test_quotes(self):
        src = (ROOT / "web/js/ext/story/sources.js").read_text(encoding="utf-8")
        block = src[src.index("export const ARTICLES"):]
        entries = re.findall(r'raw: "([^"]+)", rev: (\d+),(.*?)quotes: \[(.*?)\] \}', block, re.S)
        self.assertGreaterEqual(len(entries), 3)
        for raw, rev, fields, quotes in entries:
            qs = [json.loads(q) for q in re.findall(r'"(?:[^"\\]|\\.)*"', quotes)]
            text = " ".join(qs)
            for k, v in re.findall(r'(\w+): (\d+)', fields):
                if k in ("rev",):
                    continue
                self.assertTrue(re.search(rf"(?<![\d,]){int(v):,}(?![\d,])|(?<!\d){v}(?!\d)", text), (raw, k, v))
            for d in re.findall(r'date: "(\d{4})-\d\d-\d\d"', fields):
                self.assertIn(d, text, raw)
            p = RAW / raw
            if not p.exists():
                continue
            page = json.loads(p.read_text(encoding="utf-8"))["query"]["pages"][0]
            self.assertEqual(int(rev), page["revisions"][0]["revid"], raw)
            for q in qs:
                self.assertIn(q, page["extract"], raw)


if __name__ == "__main__":
    unittest.main()
