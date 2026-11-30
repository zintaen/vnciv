"""Payload budgets (point 9, performance on real devices): what a visitor downloads, gzip-compressed as served.

* first paint: index.html, the stylesheets and font it links, js/app/boot.js and main.js's static module tree (the
  Vietnamese dictionary included: the default language) and the six data files boot.js asks for;
* startup extensions: every ext/ module installed after the first frame (ext/list.js MODULES less LATE) and the rest
  of the Vietnamese dictionary (i18n/vi-more.js);
* per feature (lazy): each ext/<name> with everything it can import (static and literal dynamic imports), less what
  the first paint and the startup extensions already loaded;
* the role-play mode, per scene (hn, hcm, dn) and device (desktop: real tier, phone: clean tier, lite), phase by phase as
  the loaders themselves fetch it (tests/payload_phases.mjs runs assets.js, chars.js and world/materials.js with a
  recording fetch, LOD files and texture tiers included): the first entry (the game feature, the scene's data and what
  comes before its first frame), the steady state (the models a camera standing anywhere in the scene has fetched once
  streaming settles), the coarser kit levels, the people, and every other game file (lazy: on approach or never);
* per file: every data file the site serves (web/data, web/data/game), gzip size; every game asset by its phase.

Sizes are of the source (comments included): the deployed build is minified, so the wire is smaller; a budget that
fails here is still a real increase. world.bin and lenses_index.json are packed into a temporary folder (they are
gitignored; CI packs them before the build). To see the numbers: python3 tests/test_payload_budget.py
When a budget fails: make the payload smaller (lazy-load, split, trim), or raise the budget in the same commit with the
reason in its message.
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

# --- budgets (kB, gzip). The numbers of 2026-11-29 in the comments; headroom ~10 %. --------------------------------
FIRST_PAINT = 730  # 661 (62 modules + index.html, 3 stylesheets, 1 font + 6 data files)
STARTUP_EXT = 750  # 679 (2026-11-30, present: the year bar, fast-forward and boundaries modules gone, timeline.json no longer fetched at install; was 770 for 698–770)
FEATURE_DEFAULT = 60  # any ext/<name> not listed below (today all but these are 0-9 kB)
FEATURE = {
    "game": 1320,  # 1317 (2026-12-01, osmfull: core/rules.js thingProbe and the per-set street checks +1.4 kB, geom.js roof shares and building parts +0.3, place.js infer spacing +0.2, the camera arm over the roofs +0.5; lazy, the mode only); 1305 (2026-11-30, real3: cover.js 2.5 kB lazy chunk, ground.js PBR layers +3 kB, assets.js leaf cards + wind +2 kB, squid lamps; lazy, the mode only); 1289 (2026-11-30, batch C: + C14 street detail planning in 3D, ground3d's surface, its own raise to 1290; + art's shop signs, AC units and laundry, world/clutter.js 3.6 kB, built with the scene; lazy, not at startup); 1274 after playlife + feel + motion + divlife (life3d a lazy chunk); 1153: three.js (three.module.js + three.core.js), world.js, the mode and its parts
    "advisors": 90,  # 78
    "twofive": 700,  # 635: three.js and the kit loader (assets.js, 459) once a role-play square is in view at street zoom;
    #   the role-play's world modules (world.js and its parts, the city loader) only when zooming on into the 3D street (A1)
}
# Lazy chunks: code a feature fetches only on a rare action, never when it opens. Each is counted on its own (what it adds
# to its feature), not in the feature's payload; the feature's walk stops at it.
LAZY_CHUNKS = {
    "js/ext/game/life/interior.js": 30,  # 7 (playlife C10: the rooms and their controller, fetched at the first door)
    "js/ext/game/drive/cruise.js": 10,  # 3 (G5d: the road-leg cruise, fetched only when a leg is driven on a vehicle)
    "js/ext/game/life3d.js": 22,  # 16 (divlife: life at places, with core/life and core/entities; fetched with the scene's data, not with the mode)
}
# The role-play mode (2026-11-30, worst scene × device in the comments). Owner's rule: quality stays, load smart: the
# first frame waits only for what it draws; the rest streams after it by proximity and need (docs/DATA_CONTRACTS.md
# "Game asset streaming").
ROLEPLAY_FIRST_ENTRY = 3780  # 3,029 (hn desktop): the game feature, the scene's data, the packs the first frame is built
#   from (props, nhaong, midrise, the tier-A models the build reads), the people's base files, the largest player LOD0 +
#   hair and the texture tier (was 6,608 with every pack, every LOD level and the whole people file up front)
EAGER_FILE = 200  # 152: any game file fetched before the first frame (in `first`)
LAZY_FILE = 450  # 405: any other game file: streamed after the first frame, on approach or never (a tier-A model, a LATE
#   or culture pack, a coarser level, a character, the face tier)
LAZY_FILE_X = {  # documented exceptions
    "assets/game/vehicles2.glb.gz": 550,  # 483: nothing loads it yet (vehicles_v.js not wired into the world); split it
    #   by model, as tools/kit_split.py does the landmarks, when it is
    "assets/game/basis/basis_transcoder.wasm": 560,  # 515: fetched only by a page whose CSP allows WebAssembly (not ours:
    #   world/materials.js then takes the WebP twins); the KTX2 path for embeds that allow it
}
STEADY_MODELS = 1600  # 1,471 (hcm desktop): per scene, the kit models a camera standing at the worst spot has fetched
#   (base packs + the tier-A models at the levels it draws), was 1.3 MB of core + whole scene packs at LOD0 in
#   assets.test.mjs (hn 1.66 MB, hcm 1.56 MB): +0.3 MB because the scenes now carry 30 tier-A models (lm-int)
STEADY_LEVELS = 1200  # 1,121 (hn desktop): the coarser kit levels (L1–L3, all of them, as any can come into view):
#   fetched per pack and level when an instance first falls in that band, after the first frame; they replace nothing
#   (the finer level draws until they land) and buy frame time on the GPU
PEOPLE = 3300  # 3,074 (desktop): every character's LOD0 + hair (the crowd streams them on approach) + the face tier
#   (was 2,200 for 12 characters; owner 2026-11-30 "không cần giới hạn dung lượng" while per-user loading stays lazy: 21 characters for variety, each LOD0 streamed per character on approach; eager and first-entry caps unchanged)
TOTAL = 29000  # 26,195 (2026-11-30, present: -683 kB of history data: timeline.json 347 → indicators.json 31, forest_loss 131, storm_tracks 101, history 58, borders_history 26, merger 2, living_built; was 30,000 at 26,878); 25,818 (divassets: +2.3 MB of lazy kit packs and their LOD levels for the varied map and role-play life,
#   the old sticker sheets -1.9 MB; owner 2026-11-30: totals may rise, per-user loading stays lazy). Was 22,500 (20,723): every data file and game file a curious visitor could pull (lens/*.json included). Raised
#   from 7,000 (11,089 by then, over it): the count now takes every game file, not only the top-level packs (the LOD
#   levels 5.2 MB, the people 2.3 MB, sounds 1.0 MB, textures and their KTX2 twins, the Basis transcoder) and the content
#   grew (30 tier-A landmarks, the MakeHuman people, the culture3d packs); none of it comes up front: the phases above
#   bound what a visit downloads
FILE_DEFAULT = 200  # any served data file not listed below
LENS_FILE = 25  # each data/lens/<id>.json, fetched when its lens is picked (largest 14 kB gz, 331 kB raw)
LENS_INDEX = 15  # lenses_index.json, in the first paint (9 kB gz). lenses.json itself (17 MB raw, 303 kB gz) is never served
RAW_MAX = 20 * 1024  # kB: no served file near Cloudflare Workers' 25 MiB static-asset cap
FILE = {
    "communes.json": 510,  # 456
    "game/dn.json": 380,  # 345
    "game/hn.json": 380,  # 345
    "world.json": 310,  # 276 (only when world.bin fails)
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


# lazy chunks: loaded on demand inside a feature, after its first use (counted apart, LAZY_CHUNK, not in the feature)
LAZY = {"js/ext/game/detail/draw.js": "C14 street detail: when the player nears the scene square's edge",
        "js/ext/game/world/signs.js": "street-name plates and QCVN 41 signs: once the scene is built",
        "js/ext/game/countrylife.js": "divworld regional country life and sea vessels (planning): once the player walks on the country layer",
        "js/ext/game/countrydraw.js": "divworld regional country life and sea vessels (drawing): with countrylife.js",
        "js/ext/game/detail/tiles.js": "the street tiles' reader for the 2D atlas's street things (people/life2d.js street): at street zoom"}
LAZY_CHUNK = 40  # kB each: its own modules + those of the worker it starts not already fetched (detail/: 14 kB; the
#   built worker bundle, tools/build.py, is 34 kB gzipped with its share of three.core, measured 2026-11-30)


def closure(entries, dynamic=False, stop=frozenset()):
    """Every module reachable from entries by relative imports (literal dynamic ones too if dynamic), not walking into
    the modules in stop (lazy chunks) unless they are entries."""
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
        base = self.first | startup  # (a feature's own lazy part: what it adds to what every visit loads)
        chunks = {(WEB / c).resolve() for c in [*LAZY_CHUNKS, *LAZY]}  # (both kinds of lazy chunk stay out of their feature)
        fsets = {d.name: closure([d / "index.js"], dynamic=True, stop=chunks) - base for d in sorted((js / "ext").iterdir()) if (d / "index.js").exists()}
        self.features = {k: kb(v) for k, v in fsets.items()}
        owner = lambda c: next(k for k in fsets if f"/ext/{k}/" in c)  # noqa: E731
        self.chunks = {c: kb(closure([WEB / c], dynamic=True, stop=chunks - {(WEB / c).resolve()}) - base - fsets[owner(c)]) for c in LAZY_CHUNKS}
        lazy = [WEB / p for p in LAZY]
        game = closure([js / "ext/game/index.js"], dynamic=True, stop=chunks) | base
        worker = lambda f: [f.parent / w for w in re.findall(r"""new Worker\(\s*new URL\(\s*["']([^"']+)["']""", f.read_text())]  # noqa: E731
        self.lazy = {}
        for f in lazy:
            mods = closure([f], dynamic=True)
            ws = [w for m in mods | {js / "ext/game/index.js"} for w in worker(m) if "detail" in str(w)]  # (the workers this chunk starts: standalone bundles)
            self.lazy[f.relative_to(WEB).as_posix()] = kb((mods | closure(ws)) - game)  # (the worker's modules the page has not fetched)
        game = WEB / "data/game"
        # the role-play mode by phase, as the loaders fetch it (tests/payload_phases.mjs)
        out = subprocess.run(["node", str(ROOT / "tests/payload_phases.mjs")], capture_output=True, text=True, check=True).stdout
        self.phases = json.loads(out)
        look = json.loads((game / "look/index.json").read_text())["scenes"]
        scene_data = lambda sc: [game / f"{n}.json" for n in ("manifest", "country", "travel", "passport", sc, "landmarks")] + [game / "look/index.json"] + ([game / f"look/{sc}.json"] if sc in look else [])  # noqa: E731
        W = lambda l: [WEB / p for p in l]  # noqa: E731
        self.entry = {(sc, dev): self.features["game"] + kb(scene_data(sc)) + kb(W(ph["first"])) for sc, v in self.phases.items() for dev, ph in v.items()}
        self.roleplay = max(self.entry.values())
        model = lambda l: [p for p in l if p.endswith(".glb.gz") and "/chars/" not in p]  # noqa: E731
        self.steady = {(sc, dev): kb(W(model(ph["first"] + ph["late"] + ph["landmarks"]))) for sc, v in self.phases.items() for dev, ph in v.items()}
        self.levels = {(sc, dev): kb(W(ph["levels"])) for sc, v in self.phases.items() for dev, ph in v.items()}
        self.people = {(sc, dev): kb(W(ph["people"])) for sc, v in self.phases.items() for dev, ph in v.items()}
        self.eager = {p for v in self.phases.values() for ph in v.values() for p in ph["first"]}
        A = WEB / "assets/game"
        self.game_files = {f.relative_to(WEB).as_posix(): wire(f) / KB for f in A.rglob("*") if f.is_file() and f.suffix not in {".md", ""}}
        from pipeline.licences import NOT_SHIPPED

        files = [p for p in (WEB / "data").glob("*") if p.is_file() and p.name not in NOT_SHIPPED]  # (tools/build.py leaves these out)
        files += [p for p in (packed.glob("*")) if p.is_file()] + list(game.glob("*.json"))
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
    def test_first_paint(self):
        self.assertLess(payload().first_paint, FIRST_PAINT, "first paint (index.html + startup modules + boot data) over budget")

    def test_startup_extensions(self):
        self.assertLess(payload().startup_ext, STARTUP_EXT)

    def test_features(self):
        for name, v in payload().features.items():
            with self.subTest(feature=name):
                self.assertLess(v, FEATURE.get(name, FEATURE_DEFAULT), f"ext/{name} lazy payload over budget")

    def test_lazy_chunks(self):
        for c, v in payload().chunks.items():
            with self.subTest(chunk=c):
                self.assertTrue((WEB / c).exists(), c)
                self.assertLess(v, LAZY_CHUNKS[c], f"{c}: lazy chunk over budget")
        for name, v in payload().lazy.items():
            with self.subTest(chunk=name):
                self.assertLess(v, LAZY_CHUNK, f"{name} ({LAZY.get(name)}) over budget")

    def test_roleplay_first_entry(self):
        for k, v in payload().entry.items():
            with self.subTest(scene=k):
                self.assertLess(v, ROLEPLAY_FIRST_ENTRY)

    def test_roleplay_phases(self):
        """Per scene and device: the steady-state models, the coarser levels, the people; first entry only what it draws."""
        p = payload()
        for k in p.steady:
            with self.subTest(scene=k):
                self.assertLess(p.steady[k], STEADY_MODELS, "steady-state models")
                self.assertLess(p.levels[k], STEADY_LEVELS, "coarser kit levels")
                self.assertLess(p.people[k], PEOPLE, "people")
                ph = p.phases[k[0]][k[1]]
                self.assertFalse([f for f in ph["first"] if "/lod/" in f and k[1] == "desktop"], "no coarser level before the first frame on a desktop")
                self.assertFalse([f for f in ph["first"] if re.search(r"^assets/game/(vehicles|boats|trees|people|animals)\.glb", f)], "LATE packs after the first frame")
                self.assertFalse([f for f in ph["first"] if f.endswith("faces.glb.gz")], "the face tier is lazy")
                self.assertLessEqual(len([f for f in ph["first"] if re.search(r"chars/people-(?!base|lod1|hair)", f)]), 1, "one character's LOD0 up front (the player's)")

    def test_game_files(self):
        """Every game file: <= EAGER_FILE when fetched before a first frame, else <= LAZY_FILE (documented exceptions)."""
        p = payload()
        for name, v in p.game_files.items():
            with self.subTest(file=name):
                self.assertLess(v, EAGER_FILE if name in p.eager else LAZY_FILE_X.get(name, LAZY_FILE))

    def test_total(self):
        self.assertLess(payload().total, TOTAL, "everything served (data + assets) over budget")

    def test_unshipped_data_unused(self):
        """No page code asks for a file the build leaves out (pipeline/licences.py NOT_SHIPPED)."""
        from pipeline.licences import NOT_SHIPPED

        src = "\n".join(f.read_text() for f in (WEB / "js").rglob("*.js") if "vendor" not in f.parts)
        for name in NOT_SHIPPED:
            with self.subTest(file=name):
                self.assertNotRegex(src, r"""(?:fetch|loadJSON|loadData)\(\s*[`"'](?:data/)?""" + re.escape(name.removesuffix(".json")) + r"""(?:\.json)?[`"']""")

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
    for k in sorted(p.entry):
        print(f"  {k[0]:>3} {k[1]:<7} first {p.entry[k]:6.0f}  steady models {p.steady[k]:6.0f} / {STEADY_MODELS}  levels {p.levels[k]:6.0f} / {STEADY_LEVELS}  people {p.people[k]:6.0f} / {PEOPLE}")
    for n, v in sorted(p.features.items(), key=lambda x: -x[1]):
        print(f"  ext/{n:<16} {v:8.0f} kB / {FEATURE.get(n, FEATURE_DEFAULT)}")
    for c, v in p.chunks.items():
        print(f"  lazy chunk {c}: {v:.1f} kB / {LAZY_CHUNKS[c]}")
    for n, v in sorted(p.files.items(), key=lambda x: -x[1])[:40]:
        print(f"  {n:<26} {v:8.0f} kB / {FILE.get(n, FILE_DEFAULT)}")
    print(f"total served data  {p.total:8.0f} kB / {TOTAL}  ({len(p.files)} files + lens/*.json)")
