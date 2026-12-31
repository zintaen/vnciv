"""What is merged is not online yet: the public site changes at a version's tag and at nothing else (docs/CONTRIBUTING.md, "Release day, and the way back")."""
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class Publish(unittest.TestCase):
    def test_only_a_versions_tag_publishes(self):
        y = (ROOT / ".github/workflows/pages.yml").read_text(encoding="utf-8")
        self.assertRegex(y, r'tags: \["v\*"\]')
        parts = re.split(r"\n(?=      - |  \w+:\n)", y)  # steps and jobs
        out = [p for p in parts if re.search(r"^\s*(run: .*wrangler@\S+ deploy|uses: actions/upload-pages-artifact|- uses: actions/upload-pages-artifact|environment:)", p, re.M)]
        self.assertEqual(len(out), 3, "Cloudflare, the spare host's upload and its deploy")
        for p in out:
            self.assertRegex(p, r"(?m)^\s+if: github\.ref_type == 'tag'(?: && [^|]+)?$", p[:80])

    def test_the_tag_is_the_version_the_page_shows(self):
        y = (ROOT / ".github/workflows/pages.yml").read_text(encoding="utf-8")
        line = next(l.split("run: ", 1)[1] for l in y.splitlines() if "GITHUB_REF_NAME#v" in l)
        now = re.search(r'RELEASE = "(.+?)"', (ROOT / "web/js/app/version.js").read_text())[1]
        for tag, ok in ((f"v{now}", True), ("v1999.01.1", False)):
            self.assertEqual(subprocess.run(["bash", "-c", line], cwd=ROOT, env={"PATH": "/usr/bin:/bin", "GITHUB_REF_NAME": tag}, capture_output=True).returncode == 0, ok, tag)


if __name__ == "__main__":
    unittest.main()
