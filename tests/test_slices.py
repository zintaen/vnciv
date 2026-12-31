"""An archive on the store in slices: Python's cut (upload, pull, relay, the list of live files) and the game's reader agree."""
import gzip
import importlib.util
import json
import os
import struct
import subprocess
import tempfile
import unittest
from pathlib import Path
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

FINE_JS = """
import { readFileSync } from "node:fs";
import { configure, fineHeights } from "./web/js/ext/game/country.js";
const [, dir, slice, list] = [null, ...process.argv.slice(1)], asked = [];
configure({ base: "https://t/", host: "t", search: "", fetch: async (u, o = {}) => {
  if (u.endsWith("country.json")) return new Response(JSON.stringify({ version: 1, classes: [], archive: { url: "https://t/c.pmtiles" }, fine: { url: "https://t/f.pmtiles", ...(+slice ? { slice: +slice } : {}) } }));
  const [, a, b] = /bytes=(\\d+)-(\\d+)/.exec(o.headers.Range), f = u.split("/").pop(), body = readFileSync(`${dir}/${f}`).subarray(+a, +b + 1); asked.push(f);
  return body.length ? new Response(body, { status: 206 }) : new Response("", { status: 416 });
} });
const out = {}; for (const [x, y] of JSON.parse(list)) { asked.length = 0; const t = await fineHeights(x, y); out[`${x}/${y}`] = [t && [t.F, ...t.h], [...new Set(asked)].sort()]; }
console.log(JSON.stringify(out));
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

    @unittest.skipUnless(importlib.util.find_spec("pmtiles"), "needs the h3 group")
    def test_the_fine_ground_is_read_from_slices(self):
        """A small real archive, whole and cut: its first tile, its last and one that lies across a cut have the same heights from both."""
        from pmtiles.reader import MemorySource, Reader, all_tiles
        from pmtiles.tile import Compression, TileType, zxy_to_tileid
        from pmtiles.writer import Writer
        F, P = 64, 65
        want, tiles = {}, {}
        for i, (x, y) in enumerate((x, y) for x in range(400, 404) for y in range(200, 203)):
            h = [[int.from_bytes(os.urandom(2), "little", signed=True) for _ in range(P)] for _ in range(P)]
            want[x, y] = [F, *(v for r in h for v in r)]
            d = [((v - (r[k - 1] if k else 0) + 32768) % 65536) - 32768 for r in h for k, v in enumerate(r)]
            tiles[x, y] = gzip.compress(b"VCF\x01" + struct.pack("<BBHII", 9, 0, F, x, y) + struct.pack(f"<{P * P}h", *d))
        order = sorted(tiles, key=lambda k: zxy_to_tileid(9, *k))
        with tempfile.TemporaryDirectory() as d:
            whole = Path(d) / "f.pmtiles"
            with open(whole, "wb") as f:
                w = Writer(f)
                for k in order:
                    w.write_tile(zxy_to_tileid(9, *k), tiles[k])
                w.finalize({"tile_type": TileType.UNKNOWN, "tile_compression": Compression.GZIP, "min_zoom": 9, "max_zoom": 9, "min_lon_e7": 0, "min_lat_e7": 0, "max_lon_e7": 0, "max_lat_e7": 0,
                            "center_zoom": 9, "center_lon_e7": 0, "center_lat_e7": 0}, {})
            data = whole.read_bytes()
            head = Reader(MemorySource(data)).header()
            self.assertEqual(len(list(all_tiles(MemorySource(data)))), len(order))
            cut, at = 20000, head["tile_data_offset"]  # (over the 16 kB the reader asks for first)
            across = []
            for k in order:
                if at // cut != (at + len(tiles[k]) - 1) // cut:
                    across.append(k)
                at += len(tiles[k])
            self.assertTrue(set(across) - {order[0], order[-1]})
            for f, a, n in slices({"file": "f.pmtiles", "bytes": len(data), "slice": cut}):
                (Path(d) / f).write_bytes(data[a:a + n])
            ask = [order[0], *across, order[-1]]
            read = lambda s: json.loads(subprocess.run(["node", "--input-type=module", "-e", FINE_JS, d, str(s), json.dumps(ask)], cwd=ROOT, stdout=subprocess.PIPE, text=True, check=True).stdout)  # noqa: E731
            one = read(0)
            whole.unlink()  # (from here on only the slices are there, as on the store)
            many = read(cut)
        for k in ask:
            key = f"{k[0]}/{k[1]}"
            self.assertEqual(one[key][0], want[k])
            self.assertEqual(many[key][0], want[k], key)
        self.assertTrue(any(len([f for f in v[1] if f != "country.json"]) > 1 for v in many.values()), "a tile came from two files")


if __name__ == "__main__":
    unittest.main()
