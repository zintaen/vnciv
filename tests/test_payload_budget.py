"""Lazy-loading invariants and Cloudflare Workers hard raw-size guard (artificial payload kB/MB budgets removed).

Checks kept:
* Role-play phase order (desktop): no coarser /lod/ pack fetched before the first frame, LATE packs load after the
  first frame, faces.glb.gz stays lazy, and at most one character's LOD0 is loaded up front (the player's).
* Unshipped data files (NOT_SHIPPED, including lenses.json) are never fetched by page code; lenses remain split into
  per-lens files alongside lenses_index.json.
* Hard Cloudflare Workers 25 MiB per-file static asset limit (RAW_MAX = 24 MiB).

To inspect sizes without blocking caps: python3 tests/test_payload_budget.py
"""
import gzip
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
sys.path.insert(0, str(ROOT))
KB = 1024
# already compressed (served as is)
RAW = {".woff2", ".webp", ".png", ".jpg", ".ktx2", ".gz", ".basis", ".wasm", ".glb"}
RAW_MAX = 24 * 1024  # kB: hard limit under Cloudflare Workers' 25 MiB per-file static asset cap


def wire(p):
    """Bytes on the wire: gzip -6 of a text file, the file itself if it is already compressed."""
    b = p.read_bytes()
    return len(b) if p.suffix in RAW else len(gzip.compress(b, 6))


STATIC = re.compile(r"""^\s*(?:import|export)\s[^;]*?\bfrom\s*["'](\.[^"']+)["']|^\s*import\s*["'](\.[^"']+)["']""", re.M | re.S)
DYNAMIC = re.compile(r"""import\(\s*["'](\.[^"']+)["']\s*\)""")


def closure(entries, dynamic=False, stop=frozenset()):
    """Every module reachable from entries by relative imports (literal dynamic ones too if dynamic)."""
    seen, todo = set(), [e.resolve() for e in entries]
    first, stop = set(todo), {Path(p).resolve() for p in stop}
    while todo:
        f = todo.pop()
        if f in seen or not f.exists() or (f in stop and f not in first):
            continue
        seen.add(f)
        src = f.read_text()
        deps = [a or b for a, b in STATIC.findall(src)] + (DYNAMIC.findall(src) if dynamic else [])
        todo += [(f.parent / d).resolve() for d in deps]
    return seen


def kb(files):
    return sum(wire(f) for f in files) / KB


class Payload:
    """The measured sets (built once)."""

    def __init__(self):
        from pipeline.build.pack import pack, pack_world

        self.tmp = tempfile.TemporaryDirectory()
        packed = Path(self.tmp.name)
        pack(out=packed)
        pack_world(out=packed)
        data = lambda n: packed / n if (packed / n).exists() else WEB / "data" / n  # noqa: E731
        html = (WEB / "index.html").read_text()
        links = re.findall(r'<link rel="(?:stylesheet|preload)" href="([^"]+)"', html)
        js = WEB / "js"
        self.first = closure([js / "main.js", js / "app/boot.js"])
        boot = re.search(r"BOOT = \[(.*?)\]", (js / "app/boot.js").read_text()).group(1)
        self.first_data = [data(n.removeprefix("data/")) for n in re.findall(r'"([^"]+)"', boot)]
        self.first_paint = kb(self.first) + kb([WEB / "index.html", *(WEB / h for h in links)]) + kb(self.first_data)
        idx = (js / "ext/list.js").read_text()  # (generated from the manifests: tools/regen.py)
        mods = re.findall(r'"\./([a-zA-Z0-9]+)/index\.js"', re.search(r"const MODULES = \[(.*?)\];", idx, re.S).group(1))
        late = set(re.findall(r'"\./([a-zA-Z0-9]+)/index\.js":', re.search(r"const LATE = \{(.*?)\};", idx, re.S).group(1)))
        startup = closure([js / f"ext/{m}/index.js" for m in mods if m not in late] + [js / "i18n/vi-more.js"]) - self.first
        self.startup_ext = kb(startup)
        base = self.first | startup
        fsets = {d.name: closure([d / "index.js"], dynamic=True) - base for d in sorted((js / "ext").iterdir()) if (d / "index.js").exists()}
        self.features = {k: kb(v) for k, v in fsets.items()}
        game = WEB / "data/game"
        out = subprocess.run(["node", str(ROOT / "tests/payload_phases.mjs")], capture_output=True, text=True, check=True).stdout
        self.phases = json.loads(out)
        look = json.loads((game / "look/index.json").read_text())["scenes"]
        scene_data = lambda sc: [game / f"{n}.json" for n in ("manifest", "country", "travel", "passport", sc, "landmarks")] + [game / "look/index.json"] + ([game / f"look/{sc}.json"] if sc in look else [])  # noqa: E731
        W = lambda l: [WEB / p for p in l]  # noqa: E731
        self.entry = {sc: self.features["game"] + kb(scene_data(sc)) + kb(W(ph["first"])) for sc, ph in self.phases.items()}
        self.roleplay = max(self.entry.values())
        model = lambda l: [p for p in l if p.endswith(".glb.gz") and "/chars/" not in p]  # noqa: E731
        self.steady = {sc: kb(W(model(ph["first"] + ph["late"] + ph["landmarks"]))) for sc, ph in self.phases.items()}
        self.levels = {sc: kb(W(ph["levels"])) for sc, ph in self.phases.items()}
        self.people = {sc: kb(W(ph["people"])) for sc, ph in self.phases.items()}
        A = WEB / "assets/game"
        self.game_files = {f.relative_to(WEB).as_posix(): wire(f) / KB for f in A.rglob("*") if f.is_file() and f.suffix not in {".md", ""}
                           and f.relative_to(A).parts[0] != "packs"}
        self.game_files.update({f.relative_to(WEB).as_posix(): wire(f) / KB for f in (WEB / "assets/map").glob("*") if f.is_file()})
        from pipeline.licences import NOT_SHIPPED

        files = [p for p in (WEB / "data").glob("*") if p.is_file() and p.name not in NOT_SHIPPED]
        files += [p for p in packed.glob("*") if p.is_file()] + list(game.glob("*.json"))
        self.files = {}
        for p in files:
            key = f"game/{p.name}" if p.parent == game else p.name
            self.files[key] = wire(p) / KB
        self.lens = {f.name: wire(f) / KB for f in (packed / "lens").glob("*.json")}
        self.total = sum(self.files.values()) + sum(self.lens.values()) + sum(self.game_files.values())


P = None


def payload():
    global P
    P = P or Payload()
    return P


class PayloadBudget(unittest.TestCase):
    def test_roleplay_phases(self):
        """Per scene on desktop: structural lazy-loading invariants before the first frame."""
        p = payload()
        for sc, ph in p.phases.items():
            with self.subTest(scene=sc):
                self.assertFalse([f for f in ph["first"] if "/lod/" in f], "no coarser level before the first frame on desktop")
                self.assertFalse([f for f in ph["first"] if re.search(r"^assets/game/(vehicles|boats|trees|people|animals)\.glb", f)], "LATE packs after the first frame")
                self.assertFalse([f for f in ph["first"] if f.endswith("faces.glb.gz")], "the face tier is lazy")
                self.assertLessEqual(len([f for f in ph["first"] if re.search(r"chars/people-(?!base|lod1|hair)", f)]), 1, "one character's LOD0 up front (the player's)")

    def test_unshipped_data_unused(self):
        """No page code asks for a file the build leaves out (pipeline/licences.py NOT_SHIPPED)."""
        from pipeline.licences import NOT_SHIPPED

        src = "\n".join(f.read_text() for f in (WEB / "js").rglob("*.js") if "vendor" not in f.parts)
        for name in NOT_SHIPPED:
            with self.subTest(file=name):
                self.assertNotRegex(src, r"""(?:fetch|loadJSON|loadData)\(\s*[`"'](?:data/)?""" + re.escape(name.removesuffix(".json")) + r"""(?:\.json)?[`"']""")

    def test_lenses_split(self):
        """lenses.json stays out of the site: the build skips it, no page code asks for it, per-lens split files exist."""
        p = payload()
        from pipeline.licences import NOT_SHIPPED
        from tools.build import left_out
        self.assertEqual(left_out(WEB / "data", [*NOT_SHIPPED, "x.json"]), set(NOT_SHIPPED))

        self.assertIn("lenses.json", NOT_SHIPPED)
        for f in (WEB / "js").rglob("*.js"):
            if "vendor" not in f.parts:
                self.assertNotRegex(f.read_text(), r"""(?:fetch|loadJSON|loadData)\(\s*[`"'](?:data/)?lenses(?:\.json)?[`"']""", f.name)
        self.assertIn("lenses_index.json", p.files)
        self.assertGreater(len(p.lens), 20)

    def test_raw_size_cap(self):
        """Every file the build copies stays under the 25 MiB per-file cap of Cloudflare Workers static assets."""
        for f in WEB.rglob("*"):
            rel = f.relative_to(WEB).parts
            if f.is_file() and rel[0] != "dev" and f != WEB / "data/lenses.json":
                with self.subTest(file="/".join(rel)):
                    self.assertLess(f.stat().st_size / KB, RAW_MAX)


if __name__ == "__main__":
    p = payload()
    print(f"first paint        {p.first_paint:8.0f} kB  ({len(p.first)} modules)")
    print(f"startup extensions {p.startup_ext:8.0f} kB")
    print(f"role-play entry    {p.roleplay:8.0f} kB")
    for sc in sorted(p.entry):
        print(f"  {sc:>3} desktop first {p.entry[sc]:6.0f}  steady models {p.steady[sc]:6.0f}  levels {p.levels[sc]:6.0f}  people {p.people[sc]:6.0f}")
    for n, v in sorted(p.features.items(), key=lambda x: -x[1]):
        print(f"  ext/{n:<16} {v:8.0f} kB")
    for n, v in sorted(p.files.items(), key=lambda x: -x[1])[:40]:
        print(f"  {n:<26} {v:8.0f} kB")
    print(f"total served data  {p.total:8.0f} kB  ({len(p.files)} files + lens/*.json)")
