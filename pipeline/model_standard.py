"""Which of the eight steps of docs/MODEL_STANDARD.md a model meets, read from its file.

    python -m pipeline.model_standard                  every model: how many meet each step
    python -m pipeline.model_standard veh=car_audi_a1  one model: each step and what is missing
    python -m pipeline.model_standard --class plant    one class
    python -m pipeline.model_standard --makers         what models are made with: source, licence, link
    python -m pipeline.model_standard --file X.glb thing   a file that is in no list yet (its pieces lie beside it)

The checks read shapes with numpy, which `uv run python -m ...` brings along (about 32 MB, once).

A key is the model's address in the asset manager: veh=<id>, char=<id>, or the catalog's id. `why` is shown there: plain
Vietnamese. Nothing here is stored, so nothing can drift from the files."""
from __future__ import annotations

import collections
import functools
import gzip
import hashlib
import json
import re
import sys
import zlib
from pathlib import Path

try:
    import numpy as np
except ImportError:  # (--makers and --damage go without)
    np = None

ROOT = Path(__file__).resolve().parent.parent
GAME = "web/assets/game"
REVIEW = "data/entity-review.json"
MAKERS = "data/model-makers.json"  # makers: what models are made with, licence and link; before: who made the models older than that rule, by address (never longer)
STEPS = ["Ảnh và số đo", "Bộ khung", "Hình dáng", "Cơ và vải", "Chất liệu", "Cân nặng, va chạm, vỡ", "Nhìn từ xa", "Soi quanh, kiểm máy"]
CLASSES = {"person": "Người", "animal": "Động vật", "vehicle": "Xe, tàu, máy bay", "plant": "Cây", "thing": "Đồ vật trên phố", "house": "Nhà, công trình", "effect": "Hiệu ứng"}
CLASS_OF = {"person": "person", "animal": "animal", "flora": "plant", "prop": "thing", "building": "house", "structure": "house", "fx": "effect"}  # else vehicle
SKIP = {"person": (), "animal": (4,), "vehicle": (4,), "plant": (4,), "thing": (4,), "house": (4,), "effect": (1, 2, 4, 6, 7)}
PARTS = {"plant": ("trunk", "crown"), "house": ("walls", "roof")}  # what must be a part of its own
PART_VI = {"trunk": "thân", "crown": "tán", "walls": "tường", "roof": "mái"}
WHEELS = {"bicycle": (2, "steer"), "ebike": (2, "steer"), "moto": (2, "steer"), "trike": (3, "steer"), "car": (4, "steering"), "bus": (4, "steering"), "truck": (4, "steering")}
HURT = "web/data/game/hurt.json"  # how hard a blow each part stands, by name
OPENS = {"moto": {"seat_lid": "yên", "fuel_cap": "nắp xăng", "centre_stand": "chân chống đứng"}, "car": {"door": "bốn cửa", "bonnet": "nắp máy", "trunk": "cốp", "fuel_flap": "nắp đổ xăng"}}  # what moves on top of wheels, steering and side stand; `without` in the file names what this model really has not
DENT = 0.2  # m: no edge of an outer panel longer than this, so a blow pushes corners in where it lands
SHAPES = ("box", "ball", "rod", "disc", "hull")
MAX_PIECES = {"thing": 12, "vehicle": 24, "plant": 24}
TINY = 500  # triangles below which a model needs no simpler copy
FREE = re.compile(r"(animal\.(air|water)|vessel|vehicle\.cable)\.")
CLOSED = re.compile(r"google|street ?view|gstatic|ggpht", re.I)


# --- the file --------------------------------------------------------------------------------------------------------------
@functools.lru_cache(maxsize=4096)
def _head(path: str, stamp: tuple) -> dict:
    """The JSON of a .glb or .glb.gz: only its first bytes are unpacked."""
    with open(path, "rb") as f:
        z = zlib.decompressobj(31) if f.read(2) == b"\x1f\x8b" else None
        f.seek(0)
        b, need = b"", 20
        while len(b) < need:
            raw = f.read(1 << 16)
            if not raw:
                raise ValueError("tệp bị cụt")
            b += z.decompress(raw) if z else raw
            if need == 20 and len(b) >= 20:
                if b[:4] != b"glTF":
                    raise ValueError("không phải tệp glTF")
                need = 20 + int.from_bytes(b[12:16], "little")
    return json.loads(b[20:need])


def head(path: Path) -> dict:
    s = path.stat()
    return _head(str(path), (s.st_mtime_ns, s.st_size))


@functools.lru_cache(maxsize=4096)
def _sha(path: str, stamp: tuple) -> str:
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()[:16]


def sha(path: Path) -> str:
    """Names the bytes somebody looked at. ponytail: a model that still lies in a pack shares its pack's; another one of the
    pack changed only asks for one more look."""
    s = path.stat()
    return _sha(str(path), (s.st_mtime_ns, s.st_size))


def _mul(a, b):
    return [sum(a[r + 4 * k] * b[k + 4 * c] for k in range(4)) for c in range(4) for r in range(4)]


def _local(n):
    if "matrix" in n:
        return n["matrix"]
    (x, y, z, w), s, t = n.get("rotation", (0, 0, 0, 1)), n.get("scale", (1, 1, 1)), n.get("translation", (0, 0, 0))
    r = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]
    return [r[0] * s[0], r[1] * s[0], r[2] * s[0], 0, r[3] * s[1], r[4] * s[1], r[5] * s[1], 0, r[6] * s[2], r[7] * s[2], r[8] * s[2], 0, *t, 1]


def tree(j: dict, name: str | None = None):
    """[(node, its matrix from the model's own zero)], the model's top node first; name: the model's node in a pack."""
    nodes = j.get("nodes") or []
    kids = {c for n in nodes for c in n.get("children", ())}
    top = [i for i, n in enumerate(nodes) if n.get("name") == name][:1] or [i for i in range(len(nodes)) if i not in kids]
    out = []

    def walk(i, m):
        out.append((nodes[i], m))
        for c in nodes[i].get("children", ()):
            walk(c, _mul(m, _local(nodes[c])))

    for i in top:
        m = _local(nodes[i])
        if not nodes[i].get("children"):  # (a mesh by itself: its place is part of its shape)
            walk(i, m)
        else:
            walk(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    return out


@functools.lru_cache(maxsize=4096)
def _box(path: str, stamp: tuple, node: str | None, bare: bool):
    """(lowest, highest) corner of the model at rest, m. The corners a file states are enough while nothing is turned; else its points are read."""
    j = _head(path, stamp)
    T, bin_ = tree(j, node), None
    lo, hi = np.full(3, 1e9), np.full(3, -1e9)

    def data(i):
        nonlocal bin_
        if bin_ is None:
            raw = Path(path).read_bytes()
            raw = gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw
            bin_ = raw[28 + int.from_bytes(raw[12:16], "little"):]
        a = j["accessors"][i]
        v, t, w = j["bufferViews"][a["bufferView"]], np.dtype({5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]]), {"VEC3": 3, "MAT4": 16}[a["type"]]
        at, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride") or w * t.itemsize
        return np.ndarray((a["count"], w), t, bin_, at, (step, t.itemsize)).astype(float)

    world = {id(n): m for n, m in T}
    for n, m in T:
        if "mesh" not in n or bare and str((n.get("extras") or {}).get("part", "")).startswith("mirror"):
            continue
        if "skin" in n:  # (a figure's points are placed by its bones: the first bone's own matrix undoes the packing)
            s = j["skins"][n["skin"]]
            m = _mul(world.get(id(j["nodes"][s["joints"][0]]), _local(j["nodes"][s["joints"][0]])), list(data(s["inverseBindMatrices"])[0]))
        A = np.array(m, float).reshape(4, 4)
        turned = any(np.count_nonzero(np.abs(r) > 1e-9 * np.abs(A[:3, :3]).max()) > 1 for r in A[:3, :3])
        for p in j["meshes"][n["mesh"]]["primitives"]:
            a = j["accessors"][p["attributes"]["POSITION"]]
            P = data(p["attributes"]["POSITION"]) if turned else np.array([a["min"], a["max"]], float)
            if a.get("normalized"):
                P = P / {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}[a["componentType"]]
            P = P @ A[:3, :3] + A[3, :3]
            lo, hi = np.minimum(lo, P.min(0)), np.maximum(hi, P.max(0))
    return lo.tolist(), hi.tolist()


@functools.lru_cache(maxsize=512)
def _panels(path: str, stamp: tuple) -> float:
    """The longest edge of the painted triangles (COLOR_0's fourth number says painted), m."""
    j, raw = _head(path, stamp), Path(path).read_bytes()
    raw = gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw
    b, most = raw[28 + int.from_bytes(raw[12:16], "little"):], 0.0

    def data(i):
        a = j["accessors"][i]
        v, t, w = j["bufferViews"][a["bufferView"]], np.dtype({5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]]), {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        q = np.ndarray((a["count"], w), t, b, v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride") or w * t.itemsize, t.itemsize)).astype(float)
        return q / {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}[a["componentType"]] if a.get("normalized") else q
    for n, m in tree(j):
        for p in j["meshes"][n["mesh"]]["primitives"] if "mesh" in n else ():
            c = p["attributes"].get("COLOR_0")
            if c is None or j["accessors"][c]["type"] != "VEC4" or "indices" not in p:
                continue
            ix = data(p["indices"]).astype(int).reshape(-1, 3)
            ix = ix[(data(c)[:, 3] > 0.4)[ix].all(1)]
            P = data(p["attributes"]["POSITION"]) @ np.array(m, float).reshape(4, 4)[:3, :3]
            if len(ix):
                most = max(most, max(float(np.linalg.norm(P[ix[:, k]] - P[ix[:, k - 1]], axis=1).max()) for k in range(3)))
    return most


def hurt(pieces: list, table: dict) -> list:
    """What is wrong with how much the pieces stand: each has a line in hurt.json (its own name or the longest one it begins with) or its own `hurt`, the three speeds rise, and what it is fixed to is there."""
    bad, own = [], {x.get("part") for x in pieces}
    for x in pieces:
        p = str(x.get("part"))
        row = {**table.get(max((k for k in table if p == k or p.startswith(k + "_")), key=len, default=""), {}), **(x.get("hurt") or {})}
        v = [row[k] for k in ("dent", "loose", "off") if row.get(k) is not None]
        if not v or v != sorted(v):
            bad.append(f"{p}: chưa ghi chịu va mạnh đến đâu" if not v else f"{p}: móp, long, rơi phải tăng dần")
        elif row.get("on") and not any(q and (q == row["on"] or q.startswith(row["on"] + "_")) for q in own):
            bad.append(f"{p}: gắn vào {row['on']} nhưng không có bộ phận đó")
    return bad


def depth(m: dict, top: dict, N: list, root: Path) -> dict[int, list]:
    """How deep a motorbike or a car goes (docs/MODEL_STANDARD.md): {step: what is missing}. What opens; what a workshop paints, sticks and fits; panels fine enough for dents; nothing of it in the far copies."""
    out, cat = {2: [], 5: [], 6: [], 7: []}, m["rec"].get("category")
    if cat not in OPENS:
        return out
    names = [str(n.get("name", "")) for n, x in N if x.get("joint")] + [x["joint"] for _, x in N if x.get("joint")]
    lack = [vi for k, vi in OPENS[cat].items() if k not in (top.get("without") or ()) and sum(q.endswith(k) or q.startswith("door") and k == "door" for q in names) < 1]
    if lack:
        out[2].append("chưa mở hay gập được: " + ", ".join(lack))
    room = lambda x, n: isinstance(x.get("size"), list) and len(x["size"]) == n and all(_pos(v) for v in x["size"])  # noqa: E731
    if not isinstance(top.get("zones"), dict) or not {"body", "rims", "seat"} <= set(top["zones"]):
        out[5].append("chưa chia vùng sơn (thân, mâm, yên)")
    D = [x for _, x in N if x.get("decal")]
    if not D or not all(room(x, 3) for x in D):
        out[5].append("chưa có chỗ dán hình" if not D else "có chỗ dán hình chưa ghi đủ rộng, cao, sâu")
    F = [x for _, x in N if x.get("fit")]
    if not F or not all(room(x, 3) for x in F):
        out[6].append("chưa có điểm lắp phụ kiện" if not F else "có điểm lắp phụ kiện chưa ghi đủ kích thước")
    table = _json(ROOT / HURT)[cat]
    P = [x for n in head(root / GAME / top["pieces"]).get("nodes", []) for x in [n.get("extras") or {}] if "piece" in x] if isinstance(top.get("pieces"), str) and (root / GAME / top["pieces"]).is_file() else []
    own = {x.get("part") for x in P}
    out[6] += hurt(P, table) if own - {None} else ["mảnh vỡ chưa ghi là bộ phận nào nên chưa biết chịu va mạnh đến đâu"]
    if not {"engine", "tank"} <= {x.get("burn") for _, x in N}:
        out[6].append("chưa có điểm bốc khói và cháy (máy, bình xăng)")
    if cat == "moto" and not {"head", "swing"} <= {x.get("bend") for _, x in N} or cat == "car" and len(top.get("crumple") or ()) != 2:
        out[6].append("chưa ghi chỗ cong của khung" if cat == "moto" else "chưa ghi vùng đầu và đuôi bị ép")
    if any(x.get("joint") == "wheel" and not (_pos(x.get("rim")) and x["rim"] < x.get("r", 0)) for _, x in N):
        out[6].append("bánh chưa ghi vành rộng bao nhiêu nên chưa xì lốp được")
    s = m["file"].stat()
    e = _panels(str(m["file"]), (s.st_mtime_ns, s.st_size))
    if not e or e > DENT:
        out[6].append("chưa biết tấm nào là vỏ sơn nên chưa móp được" if not e else f"tấm vỏ có cạnh dài {e:.2f} m, tối đa {DENT} m thì mới móp đúng chỗ".replace(".", ","))
    for f in (root / GAME / "parked").glob(f"{top.get('id') or '-'}*.glb.gz"):
        if any(n.get("extras") for n in head(f).get("nodes", [])):
            out[7].append("bản nhìn từ xa mang theo chỗ dán hay điểm lắp")
    return out


def box(path: Path, node: str | None = None, bare: bool = False):
    """bare: without its mirrors, as a maker gives a vehicle's width and height."""
    s = path.stat()
    return _box(str(path), (s.st_mtime_ns, s.st_size), node, bare)


# --- the models -------------------------------------------------------------------------------------------------------------
def _json(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def models(root: Path = ROOT) -> dict[str, dict]:
    """Every model by its address: {cls, name, file (Path or None), node, rec (its entry), free (flies, swims, floats), levels: [triangles, finest first]}"""
    g, out = root / GAME, {}
    kit, lod = _json(g / "kit.json"), _json(g / "lod.json")["assets"]
    chars, veh = _json(g / "chars/chars.json"), _json(g / "vehicles/manifest.json")["vehicles"]
    for i, v in veh.items():
        near = [f for f in (g / f"parked/{i}-close.glb.gz", g / f"parked/{i}.glb.gz") if f.exists()]
        out[f"veh={i}"] = dict(cls="vehicle", name=v["name"], file=g / "vehicles" / v["file"], node=i, rec=v, levels=[v["tris"]] + [None] * len(near))
    for i, c in chars["characters"].items():
        f = chars["files"].get(f"people-{i}")
        out[f"char={i}"] = dict(cls="person", name=c.get("label_vi") or i, file=g / "chars" / f["file"] if f else None, node=None, rec=c, levels=[c.get("tris"), *(c[k] for k in ("lod1_tris", "lod2_tris") if c.get(k))])
    cat = root / "web/data/catalog"
    for d in _json(cat / "index.json")["domains"].values():
        for a in _json(cat / d["file"])["archetypes"]:
            if a["visual"].get("chars"):
                continue
            m = a["visual"].get("model")
            r = kit["assets"].get(m)
            f = r and g / (r.get("standalone_file") or kit["packs"][r["pack"]]["file"])
            out[a["id"]] = dict(cls=CLASS_OF.get(a["domain"], "vehicle"), name=a["name"]["vi"], file=f, node=m, rec=r or {}, free=bool(FREE.match(a["id"])),
                                levels=[x["tris"] for x in lod.get(m, {}).get("lods", []) if (g / x["file"]).exists()])
    doc = makers(root)
    for by, keys in doc["before"].items():
        w = next(x for x in doc["makers"] if x["id"] == by)
        for k in keys:
            if k in out:
                out[k]["made"] = {"by": by, "licence": w["licence"], "link": w["link"]}
    return out


def makers(root: Path = ROOT) -> dict:
    f = root / MAKERS
    f = f if f.exists() else ROOT / MAKERS
    return _makers(f, f.stat().st_mtime_ns)


@functools.lru_cache(maxsize=4)
def _makers(f: Path, stamp: int) -> dict:
    return _json(f)


def unmade(made, doc: dict) -> str:
    """What is wrong with a model's record of who made it {by, licence, link}; "" when it is complete."""
    made = made if isinstance(made, dict) else {}
    lack = [vi for k, vi in (("by", "làm bằng gì"), ("licence", "giấy phép"), ("link", "địa chỉ nguồn")) if not str(made.get(k) or "").strip()]
    if lack:
        return "chưa ghi " + ", ".join(lack)
    w = next((x for x in doc["makers"] if x["id"] == made["by"]), None)
    if not w:
        return f"làm bằng {made['by']}, chưa có trong bảng nguồn"
    if made["licence"] != w["licence"]:
        return f"giấy phép ghi {made['licence']}, nguồn này là {w['licence']}"
    return "địa chỉ phải là trang của chính tệp đó, không phải trang chủ" if w.get("page") and made["link"].rstrip("/") == w["link"].rstrip("/") else ""


# --- the steps --------------------------------------------------------------------------------------------------------------
def steps(m: dict, look: dict | None = None, root: Path = ROOT) -> list[dict]:
    """[{n, ok: True | False | None (this class does without), why}] of a model of models(); look: its line of entity-review.json."""
    cls, skip = m["cls"], SKIP[m["cls"]]
    if not m["file"] or not m["file"].exists():
        return [dict(n=i, ok=None if i in skip else False, why="Loại này không cần." if i in skip else "Chưa có tệp mẫu trên máy này.") for i in range(1, 9)]
    try:
        j = head(m["file"])
        T = tree(j, m["node"])
        top = {**(T[0][0].get("extras") or {})}
        lo, hi = box(m["file"], m["node"])
    except (ValueError, KeyError, IndexError, zlib.error) as e:
        return [dict(n=i, ok=None if i in skip else False, why="Loại này không cần." if i in skip else f"Không đọc được tệp mẫu ({e}).") for i in range(1, 9)]
    N = [(n, n.get("extras") or {}) for n, _ in T]
    a, b = box(m["file"], m["node"], bare=True)
    size = [b[c] - a[c] for c in range(3)]
    miss = {i: [] for i in range(1, 9)}

    ref, want = top.get("ref"), top.get("measured") or {}
    ref = [r for r in ref if isinstance(r, dict) and r.get("photo")] if isinstance(ref, list) else []
    if not ref:
        miss[1].append("chưa ghi ảnh thật nào")
    elif any(CLOSED.search(str(r["photo"])) for r in ref):
        miss[1].append("có ảnh từ nguồn không được phép (Google)")
    elif cls == "vehicle" and not (top.get("gen") and any(str(r.get("gen")) == str(top["gen"]) for r in ref)):  # (the same name on another body is another car)
        miss[1].append(f"chưa có ảnh đúng đời {top['gen']} của mẫu" if top.get("gen") else "chưa ghi mẫu là đời xe nào nên chưa biết ảnh có đúng đời không")
    if not any(want.get("size") or ()) or not want.get("src"):
        miss[1].append("chưa ghi số đo thật và nguồn của nó")
    else:
        off = [c for c in range(3) if want["size"][c] and abs(size[c] - want["size"][c]) > max(0.02, 0.03 * want["size"][c])]
        if off:
            miss[1].append("mẫu lệch số đo thật: " + ", ".join(f"{('rộng', 'cao', 'dài')[c]} {size[c]:.2f} m, thật {want['size'][c]:.2f} m".replace(".", ",") for c in off))

    if (w := unmade(top.get("made") or m["rec"].get("made") or m.get("made"), makers(root))):
        miss[1].append(w)

    joints = collections.Counter(x["joint"] for _, x in N if x.get("joint"))
    parts = {x["part"] for _, x in N if x.get("part")}
    bones = {j["nodes"][k].get("name") for s in j.get("skins", []) for k in s["joints"]}
    if cls == "person":
        own = set(_json(root / GAME / "chars/chars.json")["bones"])
        if not bones:
            miss[2].append("chưa có khung xương")
        elif own - bones:
            miss[2].append(f"thiếu {len(own - bones)} xương của khung chung")
    elif cls == "animal":
        if len(bones) < 8:
            miss[2].append("chưa có khung xương")
    else:
        bare = sum("mesh" in n and not x.get("part") and not x.get("joint") and not _under_joint(j, n) for n, x in N)
        if bare:
            miss[2].append("cả mẫu là một khối liền, chưa chia bộ phận" if bare == sum("mesh" in n for n, _ in N) else f"{bare} bộ phận chưa có tên")
        lack = [PART_VI[p] for p in PARTS.get(cls, ()) if p not in parts]
        if lack and not bare:
            miss[2].append("chưa tách riêng " + " và ".join(lack))
        k = WHEELS.get(m["rec"].get("category"))
        if k:
            if joints["wheel"] < k[0]:
                miss[2].append(f"mới có {joints['wheel']} bánh quay được, cần {k[0]}")
            if not joints[k[1]]:
                miss[2].append("tay lái chưa bẻ được" if k[1] == "steer" else "vô lăng chưa quay được")
            if m["rec"]["category"] == "moto" and not joints["kickstand"]:
                miss[2].append("chưa có chân chống")
            if k[1] == "steering" and not joints["door"]:
                miss[2].append("cửa chưa mở được")
            if not any(str(x.get("anchor", "")).startswith("seat") for _, x in N):
                miss[2].append("chưa đánh dấu chỗ ngồi")

    prims = [(n, p) for n, _ in T if "mesh" in n for p in j["meshes"][n["mesh"]]["primitives"]]
    if not prims:
        miss[3].append("mẫu chưa có hình")
    elif cls != "effect" and not top.get("hangs") and not m.get("free"):
        deep = 0.5 if cls == "plant" else 99 if cls == "house" else 0.02  # (roots, foundations)
        if lo[1] > 0.02:
            miss[3].append(f"chân mẫu cao hơn mặt đất {lo[1] * 100:.0f} cm")
        elif lo[1] < -deep:
            miss[3].append(f"chân mẫu chìm dưới đất {-lo[1] * 100:.0f} cm")
    if any("NORMAL" not in p["attributes"] for _, p in prims):
        miss[3].append("có mặt chưa được làm mịn")

    if cls == "vehicle":
        for n, w in depth(m, top, N, root).items():
            miss[n] += w

    helpers = [b for b in bones if str(b).startswith("hlp_")]
    fixes = {t for q in j.get("meshes", []) for t in (q.get("extras") or {}).get("targetNames", []) if t.startswith("fix_")}
    if len(helpers) < 8:
        miss[4].append("chưa có xương phụ ở vai, khuỷu, hông, gối")
    if len(fixes) < 4:
        miss[4].append("chưa có hình sửa cho chỗ gập")

    M = j.get("materials", [])
    flat = 0
    for n, p in prims:
        t, a = M[p["material"]] if "material" in p else {}, p["attributes"]
        b = t.get("pbrMetallicRoughness", {})
        if not ("glass" in n.get("name", "").lower() or "_RM" in a and ("COLOR_0" in a or "baseColorTexture" in b) or {"baseColorTexture", "metallicRoughnessTexture"} <= set(b) and "normalTexture" in t):
            flat += 1
    if flat:
        miss[5].append("cả mẫu chỉ có màu, chưa phân biệt nhám và bóng" if flat == len(prims) else f"{flat} trên {len(prims)} mảng chỉ có màu, chưa phân biệt nhám và bóng")

    kept = top.get("heritage") or bool(m["rec"].get("landmark"))
    if cls != "house" and not kept and not _pos(top.get("kg")):
        miss[6].append("chưa ghi cân nặng")
    if cls not in ("person", "animal") and not any(x.get("collide") in SHAPES for _, x in N):
        miss[6].append("chưa có hình va chạm")
    if top.get("pieces") and (kept or cls in ("house", "person", "animal")):
        miss[6].append("loại này không được vỡ mà lại có mảnh vỡ")
    elif cls in MAX_PIECES and not kept:
        miss[6] += _pieces(top, cls, m.get("beside") or root / GAME)

    L = m["levels"]
    if (L[0] or TINY) > TINY and len(L) < 3 and cls != "effect":
        miss[7].append("chưa có bản đơn giản để nhìn từ xa" if len(L) < 2 else "mới có một bản đơn giản, cần hai")
    if any(a and b and b >= a for a, b in zip(L, L[1:])):
        miss[7].append("bản nhìn từ xa không nhẹ hơn bản gần")

    open_ = [i for i in range(1, 8) if miss[i] and i not in skip]
    if open_:
        miss[8].append(f"còn {len(open_)} bước trước chưa xong")
    if not look or look.get("sha") != sha(m["file"]):
        miss[8].append("mẫu đã đổi sau lần xem trước" if look and look.get("sha") else "chưa ai xem đúng bản này")
    elif look.get("mark") == "fix":
        miss[8].append("đang cần sửa")
    elif look.get("turned", 0) < 8:
        miss[8].append("chưa xoay xem đủ các phía")
    say = lambda w: "; ".join(w)[:1].upper() + "; ".join(w)[1:] + "." if w else "Đạt."  # noqa: E731
    return [dict(n=i, ok=None, why="Loại này không cần.") if i in skip else dict(n=i, ok=not miss[i], why=say(miss[i])) for i in range(1, 9)]


def _pos(v):
    return isinstance(v, (int, float)) and v > 0


def _under_joint(j, n):
    """Whether a mesh hangs directly under a pivot that says what it is (a wheel, a door)."""
    i = next(k for k, q in enumerate(j["nodes"]) if q is n)
    return any(i in q.get("children", ()) and (q.get("extras") or {}).get("joint") for q in j["nodes"])


def _pieces(top, cls, g):
    rel = top.get("pieces")
    if not isinstance(rel, str):
        return ["chưa có mảnh vỡ làm sẵn"]
    g = g.resolve()
    f = (g / rel).resolve()
    if g not in f.parents or not f.is_file():
        return ["không thấy tệp mảnh vỡ"]
    P = [x for n in head(f).get("nodes", []) for x in [n.get("extras") or {}] if "piece" in x]
    kg = sum(x["kg"] for x in P if _pos(x.get("kg")))
    return (["cần ít nhất hai mảnh vỡ"] if len(P) < 2 else []) + ([f"quá nhiều mảnh vỡ: {len(P)}, tối đa {MAX_PIECES[cls]}"] if len(P) > MAX_PIECES[cls] else []) \
        + (["cân nặng các mảnh cộng lại không bằng cả mẫu"] if _pos(top.get("kg")) and abs(kg - top["kg"]) > 0.1 * top["kg"] else [])


def looks(root: Path = ROOT) -> dict:
    f = root / REVIEW
    return _json(f)["marks"] if f.exists() else {}


def seen(root: Path = ROOT) -> dict[str, int]:
    """{key: how high it stands in its class, 0 = met most often near by in the game}: people and vehicles by the lists the
    streets are filled from (live.js, measured/parked.js), then every kind by its share in the catalog. ponytail: read out of
    the code's own lists, no count of a real walk; count one if the order ever looks wrong."""
    def text(p):
        f = root / "web/js/ext/game" / p
        return f.read_text(encoding="utf-8") if f.exists() else ""
    live, w = text("live.js"), collections.Counter()
    for i in re.findall(r'"(\w+)"', "".join(re.findall(r"const MODELS = \{.*?\};", text("measured/parked.js"), re.S) + re.findall(r"const VN_CATALOG_CORE = \[.*?\];", live, re.S))):
        w[f"veh={i}"] += 100
    for i in re.findall(r'"(\w+)"', "".join(re.findall(r"const VN_CATALOG_ROSTER = \{.*?\n\};", live, re.S))):
        w[f"veh={i}"] += 10
    for i, n in re.findall(r'\["(\w+)", (\d+)\]', live):
        w[f"char={i}"] += int(n)
    for f in sorted((root / "web/data/catalog").glob("*.json")):
        rows = _json(f).get("archetypes")
        for a in rows if isinstance(rows, list) else []:
            w[a["id"]] += a.get("share") or 0
    by = collections.defaultdict(list)
    for k, m in models(root).items():
        by[m["cls"]].append(k)
    return {k: n for L in by.values() for n, k in enumerate(sorted(L, key=lambda k: -w[k]))}


def table(root: Path = ROOT, review: Path | None = None) -> dict[str, dict]:
    """{key: {cls, name, steps, seen, stale: marked, and changed since}} of every model."""
    marks, out, rank = looks(review or root), {}, seen(root)
    for k, m in models(root).items():
        k1 = marks.get(k)
        out[k] = dict(cls=m["cls"], name=m["name"], steps=steps(m, k1, root), seen=rank[k], stale=bool(k1 and k1.get("sha") and m["file"] and m["file"].exists() and k1["sha"] != sha(m["file"])))
    return out


def hurts(kind: str) -> str:
    """The damage row of a class (hurt.json `classes`), in words."""
    q = _json(ROOT / HURT)["classes"][kind]
    thick = f", {q['thickness']} m thick where nobody measured" if q.get("thickness") else ""
    by = f"; decided by {q['by']}" if q.get("by") else ""
    return (f"damage ({q['when']}): {q['material'] or 'no material'}{thick}; {' > '.join(q['gives']) or '-'}{by}; "
            f"{'can break' if q['broken'] else 'never breaks'}{', except ' + q['never'] if q.get('never') else ''}; needs: {'; '.join(q['needs']) or '-'}")


def main(argv):
    if argv[:1] == ["--damage"]:
        kinds = [k for k in _json(ROOT / HURT)["classes"] if k != "read me"]
        if argv[1:] and argv[1] not in kinds:
            raise SystemExit(f"--damage: one of {', '.join(kinds)}")
        for k in argv[1:] or kinds:
            print(f"{k:8} {hurts(k)}")
        return
    if argv == ["--makers"]:
        for w in makers()["makers"]:
            print(f"{w['name']} | {w['licence']} | {w['link']} | {w['why']}")
        return
    if np is None:
        raise SystemExit("numpy is missing here; this brings it along (about 32 MB, once): uv run python -m pipeline.model_standard " + " ".join(argv))
    if argv[:1] == ["--file"]:
        f, cls = Path(argv[1]) if argv[1:] else None, argv[2] if argv[2:] else ""
        if cls not in ("thing", "plant", "house", "animal") or not f.is_file():  # (vehicles and people are judged with their line in the lists)
            raise SystemExit("--file FILE.glb thing|plant|house|animal")
        t = sum(j["accessors"][p["indices"]]["count"] // 3 for j in [head(f)] for q in j["meshes"] for p in q["primitives"] if "indices" in p)
        M, marks, argv = {f.stem: dict(cls=cls, name=f.stem, file=f, node=None, rec={}, levels=[t], beside=f.parent)}, {}, [f.stem]
    else:
        M, marks = models(), looks()
    if argv and argv[0] != "--class":
        m = M.get(argv[0])
        if not m:
            raise SystemExit(f"no model {argv[0]!r}: veh=<id>, char=<id> or the catalog's id")
        print(f"{m['name']} ({CLASSES[m['cls']]})")
        for s in steps(m, marks.get(argv[0])):
            print(f"  {'--' if s['ok'] is None else 'ok' if s['ok'] else 'NO'} {s['n']} {STEPS[s['n'] - 1]}: {s['why']}")
        print("  " + hurts(m["cls"]))
        return
    if argv and argv[1:2] and argv[1] not in CLASSES:
        raise SystemExit(f"--class: one of {', '.join(CLASSES)}")
    by = collections.defaultdict(list)
    for k, m in M.items():
        if not argv or m["cls"] == argv[1]:
            by[m["cls"]].append(steps(m, marks.get(k)))
            if argv:
                print(f"{''.join('-' if s['ok'] is None else str(s['n']) if s['ok'] else '.' for s in by[m['cls']][-1])}  {k}  {m['name']}")
    print(f"{'':18}{'models':>7}" + "".join(f"{i:>6}" for i in range(1, 9)))
    for c, rows in by.items():
        print(f"{c:18}{len(rows):>7}" + "".join(f"{'-' if rows[0][i]['ok'] is None else sum(r[i]['ok'] is True for r in rows):>6}" for i in range(8)))


if __name__ == "__main__":
    main(sys.argv[1:])
