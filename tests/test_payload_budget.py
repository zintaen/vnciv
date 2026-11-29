"""Payload budgets (point 9, performance on real devices): what a visitor downloads, gzip-compressed as served.

* first paint: index.html, the stylesheets and font it links, js/app/boot.js and main.js's static module tree (the
  Vietnamese dictionary included: the default language) and the six data files boot.js asks for;
* startup extensions: every ext/ module installed after the first frame (ext/index.js MODULES less LATE) and the rest
  of the Vietnamese dictionary (i18n/vi-more.js);
* per feature (lazy): each ext/<name> with everything it can import (static and literal dynamic imports), less what
  the first paint and the startup extensions already loaded; the role-play mode's first entry adds its scene, manifests and asset kit;
* per file: every data file the site serves (web/data, web/data/game, web/assets/game), gzip size.

Sizes are of the source (comments included): the deployed build is minified, so the wire is smaller; a budget that
fails here is still a real increase. world.bin and lenses_index.json are packed into a temporary folder (they are
gitignored; CI packs them before the build). To see the numbers: python3 tests/test_payload_budget.py
When a budget fails: make the payload smaller (lazy-load, split, trim), or raise the budget in the same commit with the
reason in its message.
"""
import gzip
import json
import re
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

# --- budgets (kB, gzip). The numbers of 2026-11-29 in the comments; headroom ~10 %. --------------------------------
FIRST_PAINT = 730  # 661 (62 modules + index.html, 3 stylesheets, 1 font + 6 data files)
STARTUP_EXT = 770  # 698
FEATURE_DEFAULT = 60  # any ext/<name> not listed below (today all but these are 0-9 kB)
FEATURE = {
    "game": 1270,  # 1153: three.js (three.module.js + three.core.js), world.js, the mode and its parts
    "advisors": 90,  # 78
}
ROLEPLAY_FIRST_ENTRY = 3780  # 3432: the game feature + the hn scene + manifests + the whole asset kit
TOTAL = 7000  # 6328: every data file and asset a curious visitor could pull (lens/*.json included)
FILE_DEFAULT = 200  # any served data file not listed below
LENS_FILE = 25  # each data/lens/<id>.json, fetched when its lens is picked (largest 14 kB gz, 331 kB raw)
LENS_INDEX = 15  # lenses_index.json, in the first paint (9 kB gz). lenses.json itself (17 MB raw, 303 kB gz) is never served
RAW_MAX = 20 * 1024  # kB: no served file near Cloudflare Workers' 25 MiB static-asset cap
FILE = {
    "communes.json": 510,  # 456
    "sprites@3x.webp": 420,  # 374
    "timeline.json": 390,  # 347
    "game/dn.json": 380,  # 345
    "game/hn.json": 380,  # 345
    "sprites-w@3x.webp": 370,  # 331
    "sprites-v@3x.webp": 350,  # 310
    "sprites@2x.webp": 320,  # 282
    "world.json": 310,  # 276 (only when world.bin fails)
    "sprites-w@2x.webp": 300,  # 270
    "sprites-v@2x.webp": 260,  # 236
    # lazy packs (not in kit.json `core`); phones load their LOD1 files instead (lod.json, assets.js setLite)
    "assets/vehicles2.glb.gz": 550,  # 197 (~500 with the culture3d LODs)
    "assets/vehicles.glb.gz": 400,  # 146 (~360 with the culture3d LODs)
    "world.bin": 210,  # 190
    "poi.json": 210,  # 188
    "game/hcm.json": 210,  # 188
}

def wire(p):
    """Bytes on the wire: gzip -6 of a text file, the file itself if it is already compressed."""
    b = p.read_bytes()
    return len(b) if p.suffix in RAW else len(gzip.compress(b, 6))


STATIC = re.compile(r"""^\s*(?:import|export)\s[^;]*?\bfrom\s*["'](\.[^"']+)["']|^\s*import\s*["'](\.[^"']+)["']""", re.M | re.S)
DYNAMIC = re.compile(r"""import\(\s*["'](\.[^"']+)["']\s*\)""")


def closure(entries, dynamic=False):
    """Every module reachable from entries by relative imports (literal dynamic ones too if dynamic)."""
    seen, todo = set(), [e.resolve() for e in entries]
    while todo:
        f = todo.pop()
        if f in seen or not f.exists():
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
        idx = (js / "ext/index.js").read_text()
        mods = re.findall(r'"\./([a-zA-Z0-9]+)/index\.js"', re.search(r"const MODULES = \[(.*?)\];", idx, re.S).group(1))
        late = set(re.findall(r'"\./([a-zA-Z0-9]+)/index\.js":', re.search(r"const LATE = \{(.*?)\};", idx, re.S).group(1)))
        startup = closure([js / f"ext/{m}/index.js" for m in mods if m not in late] + [js / "i18n/vi-more.js"]) - self.first
        self.startup_ext = kb(startup)
        base = self.first | startup  # (a feature's own lazy part: what it adds to what every visit loads)
        self.features = {d.name: kb(closure([d / "index.js"], dynamic=True) - base) for d in sorted((js / "ext").iterdir()) if (d / "index.js").exists()}
        game = WEB / "data/game"
        # the kit packs a first entry loads (kit.json `core` + the scene's own), the characters, textures and transcoder;
        # not the lazy packs (nature, vehicles2, ...) nor the sounds (after a gesture, only with sound on)
        A = WEB / "assets/game"
        K = json.loads((A / "kit.json").read_text())
        kit = [A / "kit.json"] + [A / K["packs"][n]["file"] for n in K["core"] + K["scenes"].get("hn", [])]
        kit += [p for d in ("chars", "tex", "basis") for p in (A / d).rglob("*") if p.is_file() and p.suffix not in {".md", ""}]
        self.roleplay = self.features["game"] + kb([game / n for n in ("manifest.json", "country.json", "travel.json", "passport.json", "hn.json")] + kit)
        from pipeline.licences import NOT_SHIPPED

        files = [p for p in (WEB / "data").glob("*") if p.is_file() and p.name not in NOT_SHIPPED]  # (tools/build.py leaves these out)
        files += [p for p in (packed.glob("*")) if p.is_file()] + list(game.glob("*.json"))
        files += [p for p in (WEB / "assets/game").glob("*.gz")]
        self.files = {}
        for p in files:
            key = f"game/{p.name}" if p.parent == game else f"assets/{p.name}" if p.parent.name == "game" and p.parent.parent.name == "assets" else p.name
            self.files[key] = wire(p) / KB
        self.lens = {f.name: wire(f) / KB for f in (packed / "lens").glob("*.json")}
        self.total = sum(self.files.values()) + sum(self.lens.values())


P = None


def payload():
    global P
    P = P or Payload()
    return P


class PayloadBudget(unittest.TestCase):
    def test_first_paint(self):
        self.assertLess(payload().first_paint, FIRST_PAINT, "first paint (index.html + startup modules + boot data) over budget")

    def test_startup_extensions(self):
        self.assertLess(payload().startup_ext, STARTUP_EXT)

    def test_features(self):
        for name, v in payload().features.items():
            with self.subTest(feature=name):
                self.assertLess(v, FEATURE.get(name, FEATURE_DEFAULT), f"ext/{name} lazy payload over budget")

    def test_roleplay_first_entry(self):
        self.assertLess(payload().roleplay, ROLEPLAY_FIRST_ENTRY)

    def test_total(self):
        self.assertLess(payload().total, TOTAL, "everything served (data + assets) over budget")

    def test_unshipped_data_unused(self):
        """The N1–N4 files left out of the site (pipeline/licences.py NOT_SHIPPED) only while no installed module reads them."""
        idx = (WEB / "js/ext/index.js").read_text()
        for m in ("flora", "nature", "livelihood", "sacred"):
            self.assertNotIn(f'"./{m}/index.js"', idx, f"ext/{m} is installed: take its files out of NOT_SHIPPED")

    def test_lenses_split(self):
        """lenses.json (17 MB) stays out of the site: the build skips it, no page code asks for it; the split files are small."""
        p = payload()
        self.assertIn("NOT_SHIPPED & set(names)", (ROOT / "tools/build.py").read_text())
        from pipeline.licences import NOT_SHIPPED

        self.assertIn("lenses.json", NOT_SHIPPED)
        for f in (WEB / "js").rglob("*.js"):
            if "vendor" not in f.parts:
                self.assertNotRegex(f.read_text(), r"""(?:fetch|loadJSON|loadData)\(\s*[`"'](?:data/)?lenses(?:\.json)?[`"']""", f.name)
        self.assertLess(p.files["lenses_index.json"], LENS_INDEX)
        self.assertGreater(len(p.lens), 20)
        for name, v in p.lens.items():
            with self.subTest(lens=name):
                self.assertLess(v, LENS_FILE)

    def test_raw_size_cap(self):
        """Every file the build copies is far under the 25 MiB per-file cap of Cloudflare Workers static assets."""
        for f in WEB.rglob("*"):
            rel = f.relative_to(WEB).parts
            if f.is_file() and rel[0] != "dev" and f != WEB / "data/lenses.json":
                with self.subTest(file="/".join(rel)):
                    self.assertLess(f.stat().st_size / KB, RAW_MAX)

    def test_files(self):
        p = payload()
        self.assertIn("world.bin", p.files)
        for name, v in p.files.items():
            with self.subTest(file=name):
                self.assertLess(v, FILE.get(name, FILE_DEFAULT), f"{name} over its gzip budget")


if __name__ == "__main__":
    p = payload()
    print(f"first paint        {p.first_paint:8.0f} kB / {FIRST_PAINT}  ({len(p.first)} modules)")
    print(f"startup extensions {p.startup_ext:8.0f} kB / {STARTUP_EXT}")
    print(f"role-play entry    {p.roleplay:8.0f} kB / {ROLEPLAY_FIRST_ENTRY}")
    for n, v in sorted(p.features.items(), key=lambda x: -x[1]):
        print(f"  ext/{n:<16} {v:8.0f} kB / {FEATURE.get(n, FEATURE_DEFAULT)}")
    for n, v in sorted(p.files.items(), key=lambda x: -x[1])[:40]:
        print(f"  {n:<26} {v:8.0f} kB / {FILE.get(n, FILE_DEFAULT)}")
    print(f"total served data  {p.total:8.0f} kB / {TOTAL}  ({len(p.files)} files + lens/*.json)")
