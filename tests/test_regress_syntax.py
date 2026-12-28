"""Every script of the browser checks parses: a merge that kept both sides of one left check 282 unable to run, unseen by git."""
import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from regress.runner import checks  # noqa: E402

NODE = """const bad = []; for (const [n, s] of JSON.parse(require('fs').readFileSync(0, 'utf8'))) try { new Function(s); } catch (e) { bad.push(`${n}: ${e.message}`); }
console.log(JSON.stringify(bad));"""


@unittest.skipUnless(shutil.which("node"), "node not installed")
class RegressSyntax(unittest.TestCase):
    def test_scripts_parse(self):
        steps = [(c["name"], s) for c in checks() for s in c.get("steps", [])]
        src = [(f"{n} [{s[1]}]", f"return ({s[2].strip().rstrip(';')}\n)") for n, s in steps if s[0] == "save"] + [(f"{n} [js]", s[1]) for n, s in steps if s[0] == "js"]
        self.assertGreater(len(src), 500)
        self.assertEqual(json.loads(subprocess.run(["node", "-e", NODE], input=json.dumps(src), capture_output=True, text=True, check=True).stdout), [])


if __name__ == "__main__":
    unittest.main()
