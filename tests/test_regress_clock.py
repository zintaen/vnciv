"""Every regress check that measures the 2D map's living layers pins the clock first (tools/regress/common.py DAY): the
regions' and wildlife's figures draw nothing at night and people and traffic follow the hour, so an unpinned check
passed by day and failed in the evening (loop 2D: "every figure layer is on the catalog's size law")."""
import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from regress.runner import checks  # noqa: E402

# what reads the living layers: the 2D probe, the seamless-map sweep, the map canvas's pixels
READS = re.compile(r"dev/probe2d\.js|dev/sweep\.js|getElementById\(\\?'map\\?'\).*getImageData")
PIN = "Date.now = () => Date.parse("
# what reads the 3D look: the picture metrics (regress 253), the scene's fog
READS3D = re.compile(r"__pm\.|scene\.fog|\.fog\.far")


class RegressClock(unittest.TestCase):
    def test_living_layer_checks_pin_the_clock(self):
        n = 0
        for c in checks():
            steps = [json.dumps(s, ensure_ascii=False) for s in c.get("steps", [])]
            first = next((i for i, s in enumerate(steps) if READS.search(s)), None)
            if first is None:
                continue
            n += 1
            with self.subTest(name=c["name"]):
                pinned = PIN in (c.get("init") or "") or any(PIN in s for s in steps[:first])
                self.assertTrue(pinned, "pin the clock (common.py DAY) before the step that reads the map")
            for s in steps:  # (the shading follows a pin only on the "clock" event: ext/daynight's minute tick)
                if PIN in s:
                    with self.subTest(name=c["name"], step=s[:60]):
                        self.assertIn("emit?.('clock')", s, "after pinning Date.now, __app.emit?.('clock')")
        self.assertGreater(n, 20)

    def test_3d_look_checks_pin_the_clock(self):
        """The 3D scene's light, haze and life follow the hour it was entered at: a check that measures the drawn frame or
        the fog pins the clock in its init (common.py RUN_CLOCK), or CI's numbers depend on when it ran (regress 253)."""
        n = 0
        for c in checks():
            body = json.dumps([c.get("steps", []), c.get("expect", "")], ensure_ascii=False)
            if not READS3D.search(body):
                continue
            n += 1
            with self.subTest(name=c["name"]):
                self.assertIn(PIN, c.get("init") or "", "pin the clock in the init (common.py RUN_CLOCK)")
        self.assertGreater(n, 0)


if __name__ == "__main__":
    unittest.main()
