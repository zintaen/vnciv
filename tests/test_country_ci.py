"""tools/country_ci.py: every square is in one part and no part is too long; a part reads the outlines' files under it; the workflow starts on its own branch only."""
import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
import country_ci as C  # noqa: E402


class CountryCI(unittest.TestCase):
    def test_table(self):
        for p, (h, n, url) in json.loads(C.TABLE.read_text()).items():
            self.assertTrue(re.fullmatch("[0-9a-f]{64}", h) and n > 0 and url.startswith("https://"), p)
            self.assertTrue(p.startswith(C.MS) or url == C.CDN + h, p)

    def test_workflow(self):
        wf = (ROOT / ".github/workflows/country.yml").read_text()
        self.assertIn("branches: [ci/country-build]", wf)
        self.assertNotIn("secrets.", wf)
        self.assertNotIn("pull_request", wf.split("\npermissions:")[0])
        self.assertNotIn(": write", wf)

    @unittest.skipUnless((ROOT / C.ADM).exists(), "the provinces' borders are not here")
    def test_parts(self):
        from pipeline.build.street_order import jobs
        P = C.parts()
        every = [k for sq in P.values() for k in sq]
        self.assertEqual(len(every), len(set(every)))
        self.assertEqual(set(every), {k for sq in jobs().values() for k in sq})
        self.assertLessEqual(max(map(len, P.values())), C.MOST)
        self.assertIn(C.GOB + "vn_317.csv.gz", C.files(P["VN79-1"]))


if __name__ == "__main__":
    unittest.main()
