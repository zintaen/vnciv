"""No module of the page uses a name nobody defined or imported: such a line throws only when the game reaches it
(a missing import in the game loop, 2026-12-25). The type checker the deploy pins finds them in about two seconds."""
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TSC = ["npx", "--yes", "-p", "typescript@7.0.2", "tsc", "-p", "tsconfig.names.json"]


class UndefinedNames(unittest.TestCase):
    @unittest.skipUnless(shutil.which("npx"), "no node here")
    def test_every_name_is_defined(self):
        out = subprocess.run(TSC, cwd=ROOT, capture_output=True, text=True, timeout=300).stdout
        if "error TS" not in out:  # (the page's own types always give some: none at all means the checker did not run)
            self.skipTest("the type checker could not be fetched")
        self.assertEqual([], [x for x in out.splitlines() if re.search(r"TS(2304|2552):", x)])


if __name__ == "__main__":
    unittest.main()
