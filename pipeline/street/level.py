"""street level [--base] [--claims a,b]: how far every place of the country is built ("mức độ dựng") -> web/data/game/level.json, which the asset
manager and the game both read (web/js/core/build_level.js: the five levels' names, colours and patterns, and the level at a place).
0 no houses in the game (the page tells apart where outlines are at hand); 1 plain blocks in the game: outlines at their true place; 2 being measured or built; 3 built and every check passed: no fault of `check`, nothing
unmatched in built.json, no row under "Open points of <street>" in BUILD_STREET_NOTES.md, only the owner's eye is wanting; 4 approved by the owner.
Nothing here is typed by hand: the streets come from clusters.json, claims (claim.json, open pull requests: the area alone, never who), notes.json, the
measured files, `check` and the game's own list (measured/index.json); 4 is written by the owner's click in the asset manager (approve below) and holds for
that very data. --base also counts houses and roads anew, from the two tile archives and data/interim/osmfull/osm.sqlite (a maintainer's computer):
    uv run --group h3 --with numpy python -m pipeline street level --base"""
import base64
import datetime as dt
import gzip
import json
import math
import subprocess
from pathlib import Path

from . import dated, rules
from .check import DATA, NOTES, ROOT, looked_at, scene
from .check import street as faults
from .game import small

FILE = "web/data/game/level.json"
APPROVED = DATA + "approved.json"
SAMPLE = "ton-that-thiep"  # (the sample street, measured before the areas of clusters.json: its two files are its source)
Z, W, H = 12, 4096, 4096  # the squares of 800 m over the map (the street tiles' own)
REACH = 25  # m to each side of a street that is only being measured
BEHIND = 7  # m behind the farthest measured front: the houses it stands for
ROADS = ("motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "pedestrian", "road")
SEEN = {"mapillary": "ảnh Mapillary", "kartaview": "ảnh KartaView", "osm": "OpenStreetMap", "overture": "Overture", "openbuildings": "Open Buildings", "web": "ảnh trên mạng", "google_look": "nhìn và đo từ Google Maps"}
KIND = {"fronts": "mặt tiền", "numbers": "số nhà", "boards": "biển hiệu", "blades": "biển vẫy", "trees": "cây", "pits": "ô trồng cây", "signs": "biển báo", "lamps": "đèn", "furniture": "đồ trên vỉa hè",
        "kerbs": "bó vỉa", "openings": "lối vào hẻm", "ramps": "dốc lên lề", "paving": "gạch lát", "tactile": "gạch dẫn hướng", "covers": "nắp cống", "crossings": "vạch qua đường", "marks": "vạch kẻ đường",
        "bays": "ô đỗ xe", "cables": "dây điện", "ends": "hai đầu đường", "parking": "xe đỗ", "traffic": "xe chạy", "people": "người"}


OPEN = "docs/agents/BUILD_STREET_NOTES.md"
POINTS = {"Frame time": "tốc độ khung hình buổi tối vượt mức cho phép (chậm hơn 11 đến 17%, mức là 10%), cần đo lại", "Night sheet": "chưa có bộ hình so sánh ban đêm",
          "Belgó and the west side under an overcast sky": "chưa so lại phía tây (tiệm Belgó) lúc trời âm u", "Orange corner beside 62 Thanh Xuân": "chưa xem lại bụi cây ở góc màu cam cạnh số 62",
          "Traffic check in the running game": "chưa chạy lại kiểm tra xe cộ lúc 10 giờ", "Parked cars": "chưa xem xe đỗ mới trong game", "Crowns": "chưa so độ dày tán cây với ảnh",
          "Not looked at": "chưa xem lúc mưa, bằng WebGPU và chỗ nối với Hồ Tùng Mậu", "Only m 45 to 92": "mới so từng nhà với ảnh ở đoạn mét 45 đến 92"}  # (the panel's words; a row without any is shown as written)


def points(sid, root=ROOT):
    """The open points somebody wrote down for a street: the first column of its table."""
    out, on = [], False
    for q in (Path(root) / OPEN).read_text().splitlines():
        if q.startswith("## "):
            on = q[3:].strip() == f"Open points of {'the sample street' if sid == SAMPLE else sid}"
        elif on and q.startswith("|") and not q.startswith(("| Point |", "|---")):
            k = q.split("|")[1].strip()
            out.append(next((v for w, v in POINTS.items() if k.startswith(w)), k))
    return out


def sha(text):
    return dated.seal(text)


def source(sid, root=ROOT):
    """A street's data as text, by its id in level.json; None: there is no such street."""
    d = Path(root) / DATA
    if sid == SAMPLE:
        return (d / f"{SAMPLE}.json").read_text() + (d / f"{SAMPLE}.fronts.json").read_text()
    for f in d.glob("*-*-*/*.json"):
        if f.name not in NOTES and f"{f.parent.name}/{f.stem}" == sid:
            return f.read_text()
    return None


def approved(root=ROOT):
    f = Path(root) / APPROVED
    return json.loads(f.read_text()) if f.exists() else []


def changed(sid, root):
    """The day a street's data last changed in the repository."""
    f = [f"{SAMPLE}.json", f"{SAMPLE}.fronts.json"] if sid == SAMPLE else [f"{sid}.json"]
    r = subprocess.run(["git", "log", "-1", "--format=%cs", "--", *f], cwd=Path(root) / DATA, capture_output=True, text=True)
    return {"changed": r.stdout.strip()} if r.returncode == 0 and r.stdout.strip() else {}


def length(L):
    k = math.cos(math.radians(L[0][1])) * 111320
    return sum(math.hypot((q[0] - p[0]) * k, (q[1] - p[1]) * 110600) for p, q in zip(L, L[1:]))


def row(sid, name, line, level, miss, **k):
    return dict(id=sid, name=name, l=level, m=round(length(line)), r=k.pop("r", [REACH, REACH]), miss=miss, **k, line=[[round(x, 6), round(y, 6)] for x, y in line])


def built(sid, D, F, text, ok, listed, root):
    """A street with a data file -> its row: 4, 3, or 2 while something of the rules or of the drawing is open."""
    key = sid.replace("/", "--")
    drawn = key in listed
    miss = []
    if sid != SAMPLE:
        g = Path(root) / DATA / f"{key}.json"
        if drawn and (not g.exists() or json.loads(g.read_text()) != json.loads(json.dumps(small(json.loads(text))[0]))):
            drawn = False
            miss.append("bản trong game cũ hơn số liệu đo")
        n = len(faults(D))
        if n:
            miss.append(f"{n} điểm của bước kiểm tra chưa đạt")
        b = Path(root) / DATA / sid.split("/")[0] / "built.json"
        B = (json.loads(b.read_text()) if b.exists() else {}).get(D["id"])
        if not B:
            miss.append("chưa so cảnh dựng với số liệu đo")
        else:
            un, ex = ([w for w, why in B[k].items() if not str(why).strip()] for k in ("missing", "extra"))
            if un or ex:
                miss.append(f"{len(un)} vật chưa khớp giữa cảnh dựng và số liệu đo" + (f", {len(ex)} vật thừa" if ex else ""))
            if B["sha"] != sha(text):
                miss.append("số liệu đã đổi sau lần so đó, cần so lại")
            elif scene(B, text) and not (un or ex):
                miss.append("có loại vật chưa được vẽ")
    elif not D.get("complete"):
        miss.append("chưa có bảng đếm hai lượt như các đường đo sau này")
    if key not in listed:
        miss.insert(0, "chưa dựng vào game")
    miss += points(sid, root)
    miss += [f"đã đổi từ {'/'.join(reversed(c['day'].split('-')))} ở {c['a0']:.0f} đến {c['a1']:.0f} m, chờ ảnh mới" for c in D.get("changes") or [] if c.get("waiting")]
    yes = next((a for a in ok if a["sha"] == sha(text)), None)
    level = 2 if miss or not drawn else 4 if yes else 3  # (an approved street with something open again goes back)
    unseen = [KIND.get(k, k) for k, c in (D.get("complete") or {}).items() if c.get("state") == "not visible"]
    if unseen:
        miss.append("ảnh không cho thấy: " + ", ".join(unseen))
    if L := looked_at(D):
        miss.append("chỉ thấy trên Google, chưa có người đọc thứ hai: " + ", ".join(f"{n} {KIND.get(k, k)}" for k, n in L.items()))
    if D.get("inferred"):
        miss.append(f"{D['inferred']:.0%} là suy đoán")
    O = {s: max([abs(f.get("o", 0)) for f in F if f.get("side") == s] or [REACH - BEHIND]) + BEHIND for s in ("left", "right")}
    day = max([str(t["date"]) for t in F if t.get("date")] + [str(D.get("measured") or D.get("day") or "").split("/")[-1].strip()])
    src = [SEEN.get(s, s) for s in D.get("sources") or []] or [SEEN[k] for k, w in (("mapillary", "Mapillary"), ("kartaview", "KartaView"), ("osm", "OpenStreetMap")) if w in str(D.get("source"))]
    return row(sid, D["name"], D["axis"], level, miss, r=[round(O["left"], 1), round(O["right"], 1)], seen=day, src=src, sha=sha(text), **changed(sid, root), **({"drawn": True} if drawn else {}), **({"day": yes["date"]} if level == 4 else {}))


def streets(claimed=(), root=ROOT):
    """Every street above level 1, from what stands in the repository."""
    from .plan import clusters
    from .work import pieces
    d, ok, R, have = Path(root) / DATA, approved(root), [], set()
    listed = json.loads((d / "index.json").read_text()).get("streets", {})
    if (d / f"{SAMPLE}.json").exists():
        D = json.loads((d / f"{SAMPLE}.json").read_text())
        F = json.loads((d / f"{SAMPLE}.fronts.json").read_text())["fronts"]
        R.append(built(SAMPLE, D, F, source(SAMPLE, root), ok, listed, root))
    for f in sorted(d.glob("*-*-*/*.json")):
        if f.name not in NOTES:
            text = f.read_text()
            D = json.loads(text)
            have.add((f.parent.name, f.stem))
            R.append(built(f"{f.parent.name}/{f.stem}", D, D.get("fronts") or [], text, ok, listed, root))
    notes = json.loads(Path(__file__).with_name("notes.json").read_text())["areas"]
    held = set(claimed) | {f.parent.name for f in d.glob("*-*-*/claim.json")}
    for c in clusters():
        N = {n["street"].split()[0]: n["date"] for n in notes.get(c["id"], [])}
        if c["id"] not in held and not N:
            continue
        can = {s["id"] for s in c["stretches"] if rules.measurable(s)}
        for p in pieces(c)[0]:
            if (c["id"], p["slug"]) in have or not (p["slug"] in N or c["id"] in held and any(s in can for s in p["stretches"])):
                continue
            R.append(row(f"{c['id']}/{p['slug']}", p["name"] or "Hẻm không tên", p["line"], 2, ["đang đo, chưa có số liệu hoàn chỉnh"], src=[SEEN["mapillary"], SEEN["osm"]], **({"seen": N[p["slug"]]} if p["slug"] in N else {})))
    return sorted(R, key=lambda r: (-r["l"], r["id"]))


def write(root=ROOT, out=None, claimed=None, base=None):
    """-> the document; the counts of houses and roads and the claims last known are kept where none are given."""
    out = Path(out or root)
    f = out / FILE if (out / FILE).exists() else Path(root) / FILE
    old = json.loads(f.read_text()) if f.exists() else {}
    base = base or {k: old[k] for k in ("base", "grid", "cells", "data", "wards")}
    claimed = sorted(old.get("claimed", []) if claimed is None else claimed)
    D = {"sources": ["h3_osm_vietnam", "vnciv"], **base, "claimed": claimed, "streets": streets(claimed, out)}
    text = json.dumps(D, ensure_ascii=False, separators=(",", ":"))
    text = text.replace('"streets":[', '"streets":[\n').replace('},{"id":', '},\n{"id":') + "\n"
    (out / FILE).parent.mkdir(parents=True, exist_ok=True)
    t = (out / FILE).with_suffix(".part")
    t.write_text(text)
    t.replace(out / FILE)
    return D


def approve(sid, digest, yes, out, today=None):
    """The owner's click: level 3 -> 4 for this very data, or back. The caller holds the lock and has made the backup."""
    if not isinstance(sid, str) or not isinstance(yes, bool):
        raise ValueError("id và yes (true/false) là bắt buộc")
    text = source(sid, out)
    r = next((r for r in streets((), out) if r["id"] == sid), None)
    if text is None or not r:
        raise ValueError(f"không có đường {sid!r}")
    if digest != sha(text):
        raise ValueError("số liệu của đường này đã đổi từ lúc mở trang: tải lại trang rồi xem lại")
    if yes and r["l"] != 3:
        raise ValueError(f"chỉ duyệt được đường ở mức 3 (đã dựng, chờ duyệt); đường này đang ở mức {r['l']}")
    A = [a for a in approved(out) if a["sha"] != digest]
    if yes:
        A.append(dict(street=sid, sha=digest, date=today or dt.date.today().isoformat()))
    f = Path(out) / APPROVED
    t = f.with_suffix(".part")
    t.write_text(json.dumps(A, ensure_ascii=False, indent=1) + "\n")
    t.replace(f)
    return next(r for r in write(out=out, root=out)["streets"] if r["id"] == sid)


# --- the base: which squares hold houses, how many metres of street a ward has ------------------------------------------
def _houses(job):
    from pmtiles.reader import MmapSource, Reader
    path, tiles = job
    rd, out = Reader(MmapSource(open(path, "rb"))), []
    for x, y in tiles:
        d = json.loads(gzip.decompress(rd.get(Z, x, y)))
        s = d.get("stats") or {}
        if sum(s.get(k) or 0 for k in ("osm", "ms", "gob", "parts")) or any(d.get(k) for k in ("buildings", "buildings_ms")):
            out.append((x, y))
    return out


def base():
    import sqlite3
    from concurrent.futures import ProcessPoolExecutor

    import numpy as np
    from pmtiles.reader import MmapSource, all_tiles

    from ..build.game_country import decode_tile
    from ..build.h3grid import to_map
    man = lambda n: json.loads((ROOT / f"web/data/game/{n}.json").read_text())["archive"]
    data, bits = np.zeros((H, W), bool), np.zeros((H, W), bool)  # outlines at hand (the country layer's houses); houses drawn in the game (the street tiles)
    for (z, x, y), raw in all_tiles(MmapSource(open(ROOT / "web" / man("country")["dev_url"], "rb"))):
        if z == 9:
            d = decode_tile(gzip.decompress(raw))
            data[y * 8 + (d["hy"].astype(int) * 8 >> 16), x * 8 + (d["hx"].astype(int) * 8 >> 16)] = True
    p = ROOT / "web" / man("streets")["dev_url"]
    T = [(x, y) for (z, x, y), _ in all_tiles(MmapSource(open(p, "rb"))) if z == Z]
    with ProcessPoolExecutor(4) as ex:
        for part in ex.map(_houses, [(p, T[i::16]) for i in range(16)]):
            for x, y in part:
                bits[y, x] = True
    data |= bits
    print(f"{int(data.sum()):,} squares with house data, {int(bits.sum()):,} of them in the game", flush=True)
    # every road's pieces, by 100 m squares: metres and their middle
    db = sqlite3.connect(f"file:{ROOT / 'data/interim/osmfull/osm.sqlite'}?mode=ro", uri=True)
    acc = {}
    G = []

    def put():
        if G:
            xy, m = np.concatenate([g[0] for g in G]), np.concatenate([g[1] for g in G])
            k = (xy[:, 1] * 2).astype(np.int64) * 65536 + (xy[:, 0] * 2).astype(np.int64)
            u, i = np.unique(k, return_inverse=True)
            for key, s, sx, sy in zip(u.tolist(), np.bincount(i, m), np.bincount(i, m * xy[:, 0]), np.bincount(i, m * xy[:, 1])):
                a = acc.setdefault(key, [0., 0., 0.])
                a[0] += s; a[1] += sx; a[2] += sy
            G.clear()
    q = f"SELECT geom FROM feat WHERE fam='road' AND kind='l' AND json_extract(tags,'$.highway') IN ({','.join('?' * len(ROADS))})"
    for i, (g,) in enumerate(db.execute(q, ROADS)):
        a = np.frombuffer(g, np.int32)
        k = 1 + int(a[0])
        for L in a[1:k].tolist():
            r = a[k:k + 2 * L].reshape(-1, 2) / 1e7
            k += 2 * L
            if L > 1:
                P = np.stack(to_map(r[:, 0], r[:, 1]), 1)
                D = P[1:] - P[:-1]
                s = np.hypot(D[:, 0], D[:, 1])
                parts = np.maximum(1, np.ceil(s / .5)).astype(int)  # (no piece longer than 100 m)
                j = np.repeat(np.arange(len(s)), parts)
                t = (np.concatenate([np.arange(c) for c in parts]) + .5) / parts[j]
                G.append((P[j] + D[j] * t[:, None], s[j] / parts[j] * 200))
        if i % 200000 == 199999:
            put()
    put()
    A = np.array(list(acc.values()))
    m, x, y = A[:, 0], A[:, 1] / A[:, 0], A[:, 2] / A[:, 0]
    at = np.clip((y / 4).astype(int), 0, H - 1), np.clip((x / 4).astype(int), 0, W - 1)
    full, inside = data[at], bits[at]
    print(f"{m.sum() / 1000:,.0f} km of street, {m[full].sum() / 1000:,.0f} km of it in squares with house data, {m[inside].sum() / 1000:,.0f} km in the game", flush=True)
    order = np.argsort(x)
    m, x, y, full, inside = m[order], x[order], y[order], full[order], inside[order]
    wards, got = {}, 0
    for w, R in rings():
        X = np.concatenate([r[:, 0] for r in R])
        i, j = np.searchsorted(x, [X.min(), X.max()])
        ins = np.zeros(j - i, bool)
        for r in R:
            for (ax, ay), (bx, by) in zip(r, np.roll(r, -1, 0)):
                if ay != by:
                    c = (y[i:j] < ay) != (y[i:j] < by)
                    ins[c] ^= x[i:j][c] < ax + (y[i:j][c] - ay) / (by - ay) * (bx - ax)
        a, b, c = m[i:j][ins].sum(), m[i:j][ins & full[i:j]].sum(), m[i:j][ins & inside[i:j]].sum()
        got += a
        wards[w["id"]] = [round(a), round(b), round(c)]
    print(f"{got / m.sum():.1%} of it inside a ward", flush=True)
    pack = lambda B: base64.b64encode(gzip.compress(np.packbits(B).tobytes(), 9, mtime=0)).decode()
    return dict(base=dict(country=man("country")["file"], streets=man("streets")["file"], osm=db.execute("SELECT v FROM meta WHERE k='osm_date'").fetchone()[0]),
                grid=[Z, W, H], cells=pack(bits), data=pack(data), wards=wards)


def rings(p=None):
    """Every ward of communes.json with its outline's rings in map units."""
    import numpy as np
    D = json.loads((ROOT / "web/data/communes.json").read_text())
    A = [np.cumsum(np.array(a).reshape(-1, 2), 0) / D["q"] for a in D["arcs"]]
    for w in D["communes"]:
        yield w, [np.concatenate([A[k] if k >= 0 else A[~k][::-1] for k in r]) for r in w["r"]]


def stale():
    """→ (level.json counts other archives than the game draws, they are on this computer, the streets' archive)"""
    old = json.loads((ROOT / FILE).read_text())["base"]
    M = {k: json.loads((ROOT / f"web/data/game/{k}.json").read_text())["archive"] for k in ("streets", "country")}
    return any(old[k] != m["file"] for k, m in M.items()), all((ROOT / "web" / m["dev_url"]).exists() for m in M.values()), M["streets"]


def follow():
    """Whoever makes another archive the live one calls this last (the builds, tools/tiles_upload.py --promote): no build ends
    with a level.json that counts the old one (the zoom shut Tô Hạp, built since). The claims stay as last known; nobody is asked."""
    new, here, man = stale()
    if new and not here:
        raise SystemExit(f"level.json still counts the old squares: {man['file']} or the country's is not on this computer; run `python -m pipeline street level --base` where they are")
    if new:
        write(claimed=json.loads((ROOT / FILE).read_text()).get("claimed"), base=base())
        print(f"{FILE}: counted anew", flush=True)


def main(a):
    from .plan import open_claims
    if set(a) - {"--base", "--claims"} and "--claims" not in a:
        print(__doc__)
        return 2
    if "--claims" in a:
        claimed = [c for c in a[a.index("--claims") + 1].split(",") if c]
    else:
        C = open_claims()
        claimed = None if C is None else [c for c, h in C.items() if not h[2]]
        if C is None:
            print("(no answer from GitHub: the claims last known are kept)")
    # another build of the street squares: what stands in the game is counted anew by itself
    new, here, man = stale()
    if new and not here:
        print(f"(the squares in the game are counted from an older build: {man['file']} is not on this computer; a maintainer runs this command)")
    D = write(claimed=claimed, base=base() if "--base" in a or new and here else None)
    N = [sum(r["l"] == k for r in D["streets"]) for k in (2, 3, 4)]
    print(f"{FILE}: {(ROOT / FILE).stat().st_size / 1000:.0f} kB; streets being measured {N[0]}, built {N[1]}, approved {N[2]}")
    return 0
