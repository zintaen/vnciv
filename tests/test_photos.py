"""web/data/photos.json: every photo has a free licence, an author, Commons links and Wikimedia thumbnails."""
import json
import re
import unittest
from pathlib import Path

D = json.loads((Path(__file__).resolve().parents[1] / "web" / "data" / "photos.json").read_text())
FREE = re.compile(r"^(CC0|Public domain|PD.*|CC BY(-SA)? \d\.\d( \w+)?)$")


class Photos(unittest.TestCase):
    def test_entries(self):
        self.assertGreater(len(D["items"]), 300)
        for k, v in D["items"].items():
            self.assertRegex(v["lic"], FREE, k)
            self.assertNotRegex(v["lic"], r"NC|ND", k)
            self.assertTrue(v["author"].strip() and len(v["author"]) <= 160 and "<" not in v["author"], k)
            self.assertTrue(v["lic_url"].startswith("https://"), k)
            self.assertTrue(v["page"].startswith("https://commons.wikimedia.org/wiki/File:"), k)
            self.assertGreaterEqual(len(v["th"]), 1, k)
            for w, u in v["th"].items():
                self.assertRegex(u, rf"^https://upload\.wikimedia\.org/wikipedia/commons/thumb/\w/\w\w/.+/{w}px-[^/]+$", k)
            self.assertRegex(v["got"], r"^\d{4}-\d\d-\d\d$")

    def test_keys_known(self):
        sets = {d.split(":")[0] for d in D["items"]}
        self.assertLessEqual(sets, set(D["coverage"]))


if __name__ == "__main__":
    unittest.main()
