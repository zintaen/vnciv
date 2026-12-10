"""Repository hygiene guard: no tracked file over Cloudflare Workers' 25 MiB static-asset cap and no Blender sources in git
(they live in the artifact store: tools/store.py, tools/blender/README.md).
"""
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MB = 1 << 20
MAX_FILE = 25 * MB


def tracked():
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    for rel in out.decode().split("\0"):
        p = ROOT / rel
        if rel and p.is_file() and not p.is_symlink():
            yield rel, p.stat().st_size


class RepoBudgetTest(unittest.TestCase):
    def test_budgets(self):
        files = dict(tracked())
        self.assertTrue(files)
        big = [f"{r}: {s / MB:.1f} MB" for r, s in files.items() if s > MAX_FILE]
        self.assertEqual(big, [], "over 25 MiB Cloudflare static-asset limit: keep it out of git or build in CI")
        blends = [r for r in files if r.endswith(".blend")]
        self.assertEqual(blends, [], "Blender files go to the artifact store: tools/blender/README.md")


if __name__ == "__main__":
    unittest.main()
