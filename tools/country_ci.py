"""The country's street squares on GitHub's runners (.github/workflows/country.yml): a part a machine, no secret, no upload.
The order and the squares are pipeline/build/street_order.py's, the builder is game_streets.part().

    python tools/country_ci.py plan               the parts still to do, in order, for the workflow's matrix
    python tools/country_ci.py fetch PART|store    what one part reads (or what the feature table is made of), hash-checked
    python tools/country_ci.py run PART            that part → data/interim/osmfull/streets/parts/PART.*
    python tools/country_ci.py collect            on the maintainer's machine: the finished parts of the branch ci/country-build fetched, laid over the live archive
    python tools/country_ci.py branch             the local branch ci/country-build: one commit on origin/main with only the files a part reads (READS)
    python tools/country_ci.py table               data/country-src.json anew from the local files
    python tools/country_ci.py puts                the uploads the table needs: key, bytes, local file

.github/country-build.json says which: {"parts": ["1", "2", "3", "4"]}, stages or parts by name. A finished part is an artifact named
after the code and the sources it was made from: one that is there is not built again, one made by other code is not taken."""
from __future__ import annotations

import concurrent.futures as cf
import hashlib
import json
import math
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
REPO, TABLE, CONFIG = "zintaen/vnciv", ROOT / "data" / "country-src.json", ROOT / ".github" / "country-build.json"
CDN = "https://tiles.atlasvn.online/country-src/"
BIG = "data/raw/big/"
MS, GOB = BIG + "h3_ms_buildings/", BIG + "game_google_buildings/"
OSM = BIG + "h3_osm_vietnam/vietnam-261127.osm.pbf"
ADM = "data/raw/hdx_cod_ab_vnm/vnm_admin_boundaries.shp.zip"
OURS = [OSM, ADM, "data/interim/streets/ms/points3/outline_shift_checked.json.gz", "data/interim/streets/none/traced.csv.gz"]
BRANCH = "ci/country-build"
B = "pipeline/build/"
READS = [".github/workflows/country.yml", ".github/country-build.json", "LICENSE", "LICENSE-DATA.md", "pyproject.toml", "uv.lock", "data/country-src.json", "tools/country_ci.py",
         *(f"pipeline/{m}.py" for m in ("__init__ admin fetch geo ground hexgrid osm_fixes outline_shift sources_game store worldcover street/__init__ street/measure/metres").split()),
         *(f"{B}{m}.py" for m in ("__init__ common communestats communestats2 core_roads core_space ext_commune_seats ext_communes ext_communes_land ext_z_on_land game_city game_country "
                                  "game_far game_ghsl game_ground game_heights game_look game_streets ground_cover h3grid house_places osm_full road_room sea_check shore_houses street_order wards world").split()),
         "pipeline/freshness.json", "pipeline/google_heights.json", "pipeline/houses_alone.json", "pipeline/roofs_back.json", "pipeline/osm_fixes.json", "web/data/catalog/infer.json", "web/data/catalog/osm_map.json",
         *(f"web/data/{m}.json" for m in ("cities coast2d_10 communes game/manifest islands2d islands2d_big places poi relics road_lines states vehmix wonders").split())]
LEVEL = "web/data/game/level.json"  # (only which squares there are goes with it: "grid", "cells", "data")
MOST = 4000  # squares a part: a larger job of the list is cut into bands


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while b := f.read(1 << 22):
            h.update(b)
    return h.hexdigest()


def table():
    """path → [sha256, bytes, address]: Microsoft's outlines from Microsoft, the rest from our public bucket by its hash."""
    ms = json.loads((ROOT / MS / "manifest.json").read_text())
    out = {MS + k: [v["sha256"], v["bytes"], v["url"]] for k, v in ms.items() if k.startswith("vn_")}
    for p in OURS + [str(f.relative_to(ROOT)) for g in (GOB + "vn_*.csv.gz", BIG + "game_ghsl_height_100m/*.zip") for f in sorted(ROOT.glob(g))]:
        h = sha(ROOT / p)
        out[p] = [h, (ROOT / p).stat().st_size, CDN + h]
    TABLE.write_text(json.dumps(out, indent=0) + "\n")


def git(*a, stdin=None, env=None):
    return subprocess.run(["git", *a], cwd=ROOT, check=True, capture_output=True, text=True, input=stdin, env=env).stdout.strip()


def branch():
    """The branch to push: the unpublished history stays at home, no other workflow is on it, and a file that is missing stops a part."""
    env = os.environ | {"GIT_INDEX_FILE": str(Path(git("rev-parse", "--absolute-git-dir")) / "index-country")}
    git("read-tree", "--empty", env=env)
    lines = git("ls-tree", "HEAD", "--", *READS).splitlines()
    if len(lines) != len(READS):
        raise SystemExit(f"not committed: {sorted(set(READS) - {v.split(chr(9))[1] for v in lines})}")
    level = json.loads(git("show", f"HEAD:{LEVEL}"))
    blob = git("hash-object", "-w", "--stdin", stdin=json.dumps({k: level[k] for k in ("grid", "cells", "data")}) + "\n")
    git("update-index", "--index-info", stdin="\n".join([*lines, f"100644 blob {blob}\t{LEVEL}"]) + "\n", env=env)
    main = git("rev-parse", "origin/main")
    c = git("commit-tree", git("write-tree", env=env), "-p", main, "-m", "The country's street squares built on GitHub's runners: only the files a part reads")
    git("branch", "-f", BRANCH, c)
    print(f"{BRANCH}: {c}, on {main[:10]}, {len(lines) + 1} files, key {digest(BRANCH)}")


def digest(at="HEAD"):
    """The key of a finished part: the code and tables it was made with (all of pipeline/ on that branch), and the sources."""
    tree = subprocess.run(["git", "rev-parse", f"{at}:pipeline"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    return hashlib.sha256((tree + TABLE.read_text()).encode()).hexdigest()[:10]


def parts():
    """→ {part: squares} in the order to build."""
    from pipeline.build.street_order import jobs
    out = {}
    for j, sq in jobs().items():
        n = math.ceil(len(sq) / MOST)
        out |= {j + (chr(97 + i) if n > 1 else ""): sq[len(sq) * i // n:len(sq) * (i + 1) // n] for i in range(n)}
    return out


def files(want):
    """What these squares' part reads: Microsoft's and Google's files that lie under them, and all that is whole."""
    from pipeline.build import game_streets as GS
    from pipeline.build.game_city import quadkey
    from pipeline.build.game_heights import s2_token
    at = {((i + a) * GS.CELL, (j + b) * GS.CELL) for i, j in GS.cells_of(sorted(GS.ringed(want))) for a in (0, 1) for b in (0, 1)}
    ms, gob = {quadkey(*p) for p in at}, {s2_token(*p, 4) for p in at}
    return [p for p in json.loads(TABLE.read_text()) if not (p.startswith(MS) and p[len(MS) + 3:-7] not in ms) and not (p.startswith(GOB) and p[len(GOB) + 3:-7] not in gob)]


def fetch(paths):
    T = json.loads(TABLE.read_text())

    def one(p):
        want, size, url = T[p]
        f = ROOT / p
        if f.exists() and sha(f) == want:
            return 0
        f.parent.mkdir(parents=True, exist_ok=True)
        for n in range(5):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"user-agent": "curl/8"}), timeout=120) as r, open(f"{f}.part", "wb") as o:
                    while b := r.read(1 << 22):
                        o.write(b)
                if sha(f"{f}.part") != want:
                    raise OSError("another content than the table's")
                os.replace(f"{f}.part", f)
                return size
            except OSError as e:
                print(f"    {f.name}: {e}, try {n + 1}", flush=True)
                time.sleep(10 * 2 ** n)
        raise SystemExit(f"{p}: not to be had from {url}")
    with cf.ThreadPoolExecutor(6) as ex:
        print(f"    {len(paths)} files, {sum(ex.map(one, paths)) / 1e6:.0f} MB fetched", flush=True)


def store():
    """The feature table and the list of new nodes, both from the extract (the workflow caches them)."""
    from pipeline.build import game_streets as GS, osm_full as OF, road_room
    if not OF.STORE.exists():
        OF.ingest()
    road_room.new_nodes(GS.PBF, OF.STORE.parent / f"nodes_since_{GS.RASTER_DAY}.npy")


def run(name):
    from pipeline.build import game_heights, game_streets as GS
    want = set(parts()[name])
    store()
    t0 = time.time()
    game_heights.fetch_squares(GS.ringed(want), 2)  # (a file is up to 3.6 GB in memory: two at a time in 16 GB)
    print(f"    Google's heights: {time.time() - t0:.0f} s", flush=True)
    GS.part(name, want)
    import resource
    k = 1e9 if sys.platform == "darwin" else 1e6  # (bytes there, kB on Linux)
    print("    most memory: itself {:.1f} GB, its largest child {:.1f} GB".format(*(resource.getrusage(w).ru_maxrss / k for w in (resource.RUSAGE_SELF, resource.RUSAGE_CHILDREN))), flush=True)


def there(d):
    """{part: run} of the finished ones with this key: artifacts of this repository."""
    out = {}
    for page in range(1, 50):
        q = subprocess.run(["gh", "api", f"repos/{REPO}/actions/artifacts?per_page=100&page={page}"], check=True, capture_output=True, text=True).stdout
        rows = json.loads(q)["artifacts"]
        out |= {a["name"].removeprefix(f"street-{d}-"): a["workflow_run"]["id"] for a in rows if a["name"].startswith(f"street-{d}-") and not a["expired"]}
        if len(rows) < 100:
            return out
    raise SystemExit("more artifacts than looked at")


def stage(part):
    return part.split("-")[1][0]


def plan():
    ask, P = json.loads(CONFIG.read_text())["parts"], parts()
    if bad := [a for a in ask if a not in P and a not in {stage(p) for p in P}]:
        raise SystemExit(f"{CONFIG.name}: no such part or stage: {bad}")
    want, have = [p for p in P if p in ask or stage(p) in ask], there(digest())
    todo = [p for p in want if p not in have]
    print(f"{len(want)} parts asked, {len(want) - len(todo)} there, {len(todo)} to build: {sum(len(P[p]) for p in todo):,} squares")
    if len(todo) > 256:
        print("a run takes 256 at most: the first 256 now, the rest at the next start")
    with open(os.environ.get("GITHUB_OUTPUT", os.devnull), "a") as f:
        f.write(f"parts={json.dumps(todo[:256])}\ndigest={digest()}\n")


# a part that rightly holds nothing: its squares are looked at once, by hand, and named here (a part that is not named is missing, never empty)
EMPTY = {"VN56-2": "one square (1469, 1629) by the sea at Cam Ranh, with one outline, Microsoft's; the shift table says Google's alone are to be used there (game_city.true_place), and Google has none; no road's line in it either"}


def collect(join=True):
    from pipeline.build import game_streets as GS
    d = digest(BRANCH)
    P, have = parts(), there(d)
    GS.PARTS = GS.PARTS / d  # (parts of other code stay apart)
    GS.PARTS.mkdir(parents=True, exist_ok=True)
    got = []
    for p in P:
        if p in have:
            if not (GS.PARTS / f"{p}.json").exists():
                subprocess.run(["gh", "run", "download", str(have[p]), "-R", REPO, "-n", f"street-{d}-{p}", "-D", str(GS.PARTS)], check=True)
            assert json.loads((GS.PARTS / f"{p}.json").read_text())["squares"] == len(P[p]), p
            got.append(p)
    print(f"{len(got)} of {len(P)} parts, {sum(len(P[p]) for p in got):,} of {sum(map(len, P.values())):,} squares; not there: {' '.join(p for p in P if p not in have and p not in EMPTY)}")
    for p in EMPTY:
        print(f"empty: {p}: {EMPTY[p]}")
    if got and join:
        GS.join(got)
    return GS.PARTS, got, [p for p in P if p not in got and p not in EMPTY and stage(p) != "5"]


if __name__ == "__main__":
    what, *a = sys.argv[1:]
    if what == "fetch":
        fetch([OSM, ADM])  # (which squares are whose hangs on the provinces' borders)
        if a != ["store"]:
            fetch(files(parts()[a[0]]))
    elif what == "puts":
        for p, (h, n, url) in json.loads(TABLE.read_text()).items():
            if url.startswith(CDN):
                print(url.split("/", 3)[3], n, p)
    else:
        dict(plan=plan, run=lambda: run(a[0]), collect=collect, branch=branch, table=table, store=store)[what]()
