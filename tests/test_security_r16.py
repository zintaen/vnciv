"""Audit round 16 (security): CSV formula cells, prototype-free place lookups, the video clock always put back, NPC
source links http(s) only, and the service worker never filling a build's cache from the browser's HTTP cache."""
import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "web/js"


@unittest.skipUnless(shutil.which("node"), "needs node")
class AnalysisCore(unittest.TestCase):
    def node(self, body):
        js = f'import("{(JS / "ext/analysis/core.js").as_posix()}").then((C) => {{ {body} }});'
        out = subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, timeout=60)
        self.assertEqual(out.returncode, 0, out.stderr)
        return out.stdout

    def test_csv_formula_cells_neutralised(self):
        out = self.node("""process.stdout.write(C.toCsv({ meta: { title: "T,=1+1", sources: [], note: "n,@SUM(A1)" },
          columns: [{ key: "a", label: "=H()" }, { key: "b", label: "B" }],
          rows: [{ a: "=1+1", b: -3.5 }, { a: "+x", b: "@x" }, { a: "-2", b: "\\tx" }, { a: "Hà Nội", b: 0 }] }));""")
        lines = out.lstrip("\ufeff").splitlines()
        for ln in lines:  # no cell of any line (comments included) starts with a formula character
            for c in ln.split(","):
                if not re.fullmatch(r"-?\d+(\.\d+)?", c):  # (a number may be negative)
                    self.assertNotRegex(c.strip('"'), r"^[=+\-@\t]", ln)
        self.assertIn("'=1+1,-3.5", lines)  # text prefixed, numbers (negative too) as they are
        self.assertIn("Hà Nội,0", lines)

    def test_place_maps_have_no_prototype(self):
        out = self.node("""const g = C.makeGeo({ states: [{ abbr: "HN", name: "Hà Nội" }], counties: [{ geoid: "01", name: "Hà Nội" }],
          owner: [0], county: [0] });
          process.stdout.write(JSON.stringify(["constructor", "__proto__", "toString"].map((k) => [g.name34[k], g.name63[k], g.members[k], g.parent[k]])
            .flat().every((v) => v === undefined) && g.name34.HN === "Hà Nội" && g.parent["01"] === "HN"));""")
        self.assertEqual(json.loads(out), True)


class Static(unittest.TestCase):
    def test_video_clock_installed_inside_try(self):
        s = (JS / "ext/video/render.js").read_text()
        i_try = s.index("const last = mk(W, H);\n  try {")
        for line in ("performance.now = () => vt;", "window.requestAnimationFrame = (cb) =>"):
            self.assertEqual(s.count(line), 1, line)
            self.assertGreater(s.index(line), i_try, f"{line} before the try: an early throw would leave it installed")

    def test_npc_source_links_http_only(self):
        s = (JS / "ext/npc/index.js").read_text()
        self.assertRegex(s, r"const lineHtml = .*/\^https\?:\\/\\//\.test\(l\.src\.url")

    def test_service_worker_revalidates(self):
        s = (ROOT / "web/sw.js").read_text()
        self.assertRegex(s, r'c\.addAll\(.*new Request\(u, \{ cache: "no-cache" \}\)')
        self.assertEqual(len(re.findall(r'fetch\(req, \{ cache: "no-cache" \}\)', s)), 1)  # static files and data/ (cache first, one branch)


if __name__ == "__main__":
    unittest.main()
