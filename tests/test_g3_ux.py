"""Phase G3 (UX coherence): the Esc layer stack and the Display settings rules (web/js/app/api.test.mjs), and the
former-province seat rule behind the name-only banners (no "(tỉnh cũ)" on the 34-province map)."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class G3Ux(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_api_node(self):
        out = subprocess.run(["node", str(ROOT / "web/js/app/api.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr + out.stdout)

    def test_former_seats(self):
        # main.js formerSeats: the city's former province is not its province's name, and that province merged several
        cities = json.loads((ROOT / "web/data/cities.json").read_text())
        states = {s["abbr"]: s for s in json.loads((ROOT / "web/data/states.json").read_text())}
        seats = [c for c in cities if c.get("province_old") and (st := states.get((c.get("states") or [None])[0]))
                 and c["province_old"] != st["name"] and len(st.get("former") or []) > 1]
        self.assertEqual(len(seats), 29)
        self.assertEqual(len(cities) - len(seats), 34)


if __name__ == "__main__":
    unittest.main()
