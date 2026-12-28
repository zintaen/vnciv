"""An archive on the store in slices: Python's cut (upload, pull, relay, the list of live files) and the game's reader agree."""
import json
import subprocess
import unittest
from unittest import mock

from pipeline.__main__ import _range_handler
from pipeline.fetch import ROOT
from pipeline.slices import WHOLE_MAX, SLICE, pieces, slices
from tools import store

ARC = {"file": "v_x.pmtiles", "url": store.TILES_ORIGIN + "v_x.pmtiles", "dev_url": "dev/streets/v_x.pmtiles", "sha256": "0" * 64, "bytes": 1000, "slice": 300}
JS = """
import { sliced } from "./web/js/ext/h3/pmtiles.js";
const whole = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) % 251), asked = [];
const read = async (url, o, n) => { const k = url.match(/^https:.*v_x\\.(\\d)\\.pmtiles$/)[1]; asked.push([+k, o, o + n - 1]); return whole.slice(k * 300, k * 300 + 300).slice(o, o + n).buffer; };
const get = sliced("https://t/v_x.pmtiles", 300, read), out = [];
for (const [o, n] of [[0, 10], [290, 10], [290, 11], [299, 302], [600, 300], [900, 100], [250, 700]]) {
  asked.length = 0; const b = new Uint8Array(await get(o, n));
  out.push([o, n, b.length === n && b.every((v, i) => v === whole[o + i]), asked.map((a) => [...a])]);
}
let one = null; await sliced("https://t/v_x.pmtiles", undefined, async (u) => { one = u; })(5, 5);
console.log(JSON.stringify({ out, one }));
"""


class Slices(unittest.TestCase):
    def test_cut(self):
        self.assertEqual(slices(ARC), [("v_x.0.pmtiles", 0, 300), ("v_x.1.pmtiles", 300, 300), ("v_x.2.pmtiles", 600, 300), ("v_x.3.pmtiles", 900, 100)])
        self.assertEqual(slices({**ARC, "slice": None}), [("v_x.pmtiles", 0, 1000)])
        self.assertLess(SLICE, 300 << 20)  # one wrangler upload
        self.assertLess(SLICE, WHOLE_MAX)

    def test_the_games_reader_cuts_alike(self):
        r = json.loads(subprocess.run(["node", "--input-type=module", "-e", JS], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
        self.assertEqual(r["one"], "https://t/v_x.pmtiles")
        for o, n, good, asked in r["out"]:
            self.assertTrue(good, (o, n))
            self.assertEqual([(f"v_x.{k}.pmtiles", a, b) for k, a, b in asked], pieces(ARC, o, o + n - 1))

    def test_the_local_server_joins_them(self):
        whole, asked = bytes(i * 7 % 251 for i in range(1000)), []

        def cdn(req, timeout):
            k, (a, b) = int(req.full_url.split(".")[-2]), map(int, req.headers["Range"][6:].split("-"))
            asked.append(k)
            r = mock.MagicMock(status=206)
            r.__enter__.return_value = r
            r.read.return_value = whole[k * 300:k * 300 + 300][a:b + 1]
            return r
        H = _range_handler()
        h = H.__new__(H)
        h.send_response = h.end_headers = lambda *a: None
        sent = {}
        h.send_header = sent.__setitem__
        with mock.patch("urllib.request.urlopen", cdn):
            got = h.from_slices(ARC, pieces(ARC, 250, 949), 250).read()
        self.assertEqual((got, asked, sent["Content-Range"]), (whole[250:950], [0, 1, 2, 3], "bytes 250-949/1000"))

    def test_the_store_keeps_the_slices(self):
        self.assertEqual(store._pmtiles_files_from_doc({"archive": ARC}), {f"v_x.{k}.pmtiles" for k in range(4)})


if __name__ == "__main__":
    unittest.main()
