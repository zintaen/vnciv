"""world.bin (pipeline/build/pack.py pack_world) decodes in the browser (web/js/app/worldbin.js) to exactly world.json."""
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from pipeline.build.pack import pack_world

ROOT = Path(__file__).resolve().parent.parent
WORLD = ROOT / "web/data/world.json"


@unittest.skipUnless(WORLD.exists() and shutil.which("node"), "needs web/data/world.json and node")
class WorldBin(unittest.TestCase):
    def test_round_trip(self):
        with tempfile.TemporaryDirectory() as d:
            pack_world(json.loads(WORLD.read_text()), Path(d))
            js = f"""
const fs = require("fs");
import("{(ROOT / 'web/js/app/worldbin.js').as_posix()}").then(async ({{ decodeWorld, gunzip }}) => {{
  const b = fs.readFileSync("{d}/world.bin");
  const w = decodeWorld(await gunzip(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
  const j = JSON.parse(fs.readFileSync("{WORLD.as_posix()}", "utf8"));
  process.stdout.write(JSON.stringify(w) === JSON.stringify(j) ? "same" : "differs");
}});"""
            out = subprocess.run(["node", "-e", js], capture_output=True, text=True, timeout=60)
            self.assertEqual(out.stdout, "same", out.stderr)
            self.assertLess((Path(d) / "world.bin").stat().st_size, 0.8 * len(subprocess.run(["gzip", "-6c", str(WORLD)], capture_output=True).stdout))


if __name__ == "__main__":
    unittest.main()
