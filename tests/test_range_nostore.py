"""Every range read of a tile archive (fetch with a Range: bytes= header) skips the browser's HTTP cache.

Chrome's HTTP cache locks a URL per request, so range reads of one archive through it are served one at a time: a view's
~100 street tiles took 109 × the per-read latency (33 s at 0.3 s a read) instead of a few reads' worth. The readers keep
what they read in memory (or Cache Storage, h3/worker.js), so `cache: "no-store"` costs nothing.
"""
import pathlib
import re
import unittest

WEB = pathlib.Path(__file__).resolve().parent.parent / "web" / "js"
RANGE = re.compile(r"fetch\([^;]*Range:\s*`bytes=")


class RangeNoStore(unittest.TestCase):
    def test_range_fetches_skip_http_cache(self):
        found, bad = 0, []
        for p in sorted(WEB.rglob("*.js")):
            if "/vendor/" in str(p) or p.name.endswith((".test.js", ".min.js")):
                continue
            for i, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
                if RANGE.search(line):
                    found += 1
                    if 'cache: "no-store"' not in line:
                        bad.append(f"{p.relative_to(WEB)}:{i}")
        self.assertGreaterEqual(found, 4, "the archive readers moved: update this check")
        self.assertEqual(bad, [], "range fetches through the HTTP cache (serialized per URL): add cache: \"no-store\"")


if __name__ == "__main__":
    unittest.main()
