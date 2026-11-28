"""ext/video ("Tải video 15 giây"): the clip timing and the MP4 muxer (node self-test), and its wiring."""
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT = ROOT / "web/js/ext/video"


class VideoTest(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_plan_and_mp4(self):
        out = subprocess.run(["node", str(EXT / "video.test.mjs")], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)

    def test_wiring(self):
        self.assertIn('"./video/index.js"', (ROOT / "web/js/ext/index.js").read_text())
        self.assertIn('"vi-video": videoDict', "".join((ROOT / "web/js/i18n" / f).read_text() for f in ("vi-core.js", "vi-more.js")))
        # the muxer ships with the site (web/dev is dropped from the deploy), and the dev trailer uses the same file
        self.assertFalse((ROOT / "web/dev/trailer/mp4.js").exists())
        self.assertIn("../../js/ext/video/mp4.js", (ROOT / "web/dev/trailer/main.js").read_text())

    def test_hooks(self):
        self.assertIn("overlays: () => [...overlays]", (ROOT / "web/js/main.js").read_text())
        self.assertIn("get seconds()", (ROOT / "web/js/ext/explore/fly.js").read_text())
        self.assertRegex((ROOT / "web/js/app/share.js").read_text(), r"export function makerBadge\(")

    def test_clock_restored(self):
        # the virtual clock and the held frames must come back in a finally block
        src = (EXT / "render.js").read_text()
        fin = src[src.rindex("} finally {"):]
        self.assertIn("delete performance.now", fin)
        self.assertIn("window.requestAnimationFrame = realRaf", fin)


if __name__ == "__main__":
    unittest.main()
