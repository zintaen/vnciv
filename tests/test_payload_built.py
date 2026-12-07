"""Lazy feature budgets on the wire: what a user downloads when a feature opens, gzip -6 of the minified build
(tools/build.py → dist/). Each ext/<name>: its built entry and every chunk it reaches (static and dynamic imports),
less what every visit already loads (main.js's static chunks and the startup extensions'). Budget: its manifest's
"budget": {"built": kB}. Runs when a build exists (CI's build job; locally after `python3 tools/build.py dist`, or with
PAYLOAD_DIST=<dir>); skipped otherwise. The eager caps (first paint, startup) stay in test_payload_budget.py, measured on
the sources, as the page loads them unbundled in development and the shell precaches them."""
import gzip
import os
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = Path(os.environ.get("PAYLOAD_DIST", ROOT / "dist"))
sys.path.insert(0, str(ROOT / "tools"))
from regen import manifests  # noqa: E402

KB = 1024
DEFAULT = 60  # kB: a feature whose manifest names no "built" budget
STAT = re.compile(r"""(?:from|import)\s*["'](\.{1,2}/[^"']+\.js)["']""")
ANY = re.compile(r"""(?:from|import)\s*\(?\s*["'](\.{1,2}/[^"']+\.js)["']""")


def walk(entries, pattern, stop=frozenset()):
    """Every built file reachable from entries, not walking on from those in stop (what the page already has: its
    ext/index.js imports every extension, so walking through it would count all of them)."""
    seen, todo = set(), [e.resolve() for e in entries]
    first = set(todo)
    while todo:
        f = todo.pop()
        if f in seen or not f.exists() or (f in stop and f not in first):
            continue
        seen.add(f)
        todo += [(f.parent / m).resolve() for m in pattern.findall(f.read_text())]
    return seen


def built():
    """{feature: kB on the wire} from DIST."""
    js = DIST / "js"
    idx = (ROOT / "web/js/ext/list.js").read_text()  # (the startup extensions: MODULES less LATE, as the page loads them)
    mods = re.findall(r'"\./([a-zA-Z0-9]+)/index\.js"', re.search(r"const MODULES = \[(.*?)\];", idx, re.S).group(1))
    late = set(re.findall(r'"\./([a-zA-Z0-9]+)/index\.js":', re.search(r"const LATE = \{(.*?)\};", idx, re.S).group(1)))
    base = walk([js / "main.js", *(js / f"ext/{m}/index.js" for m in mods if m not in late)], STAT)
    wire = lambda f: len(gzip.compress(f.read_bytes(), 6))  # noqa: E731
    return {d.name: sum(map(wire, walk([d / "index.js"], ANY, base) - base)) / KB for d in sorted((js / "ext").iterdir()) if (d / "index.js").exists()}


@unittest.skipUnless((DIST / "js/main.js").exists(), "no build (tools/build.py dist)")
class BuiltPayload(unittest.TestCase):
    def test_features(self):
        caps = {n: m.get("budget", {}).get("built", DEFAULT) for n, m in manifests().items()}
        for name, v in built().items():
            with self.subTest(feature=name):
                self.assertLess(v, caps.get(name, DEFAULT), f"ext/{name}: {v:.1f} kB built, over its budget")


if __name__ == "__main__":  # the sizes, and a non-zero exit when one is over its cap (as the test fails)
    caps = {n: m.get("budget", {}).get("built", DEFAULT) for n, m in manifests().items()}
    over = []
    for n, v in sorted(built().items(), key=lambda x: -x[1]):
        cap = caps.get(n, DEFAULT)
        print(f"  ext/{n:<16} {v:8.1f} kB built  (cap {cap})" + ("  OVER" if v >= cap else ""))
        if v >= cap:
            over.append(n)
    sys.exit(f"over the cap: {', '.join(over)}" if over else 0)
