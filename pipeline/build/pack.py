"""Pack the browser's copies of two big build artefacts.

1. Split web/data/lenses.json (the build artefact every lens builder appends to, ~14 MB) for the browser:
lenses_index.json (every lens without its per-hex values, ~35 kB) and lens/<id>.json (one lens's values, a list per
hex cell), which the page fetches only when something needs that lens.
2. web/data/world.json (2.3 MB, 280 kB gzipped) → world.bin (~200 kB gzipped, and no 2.3 MB JSON parse before the
first frame): the same object, with every long list of numbers stored as a little-endian typed array (int8/16/32;
values on a 0.1 grid, the river points, as integers ×10; delta-coded where that compresses better; 16/32-bit
values stored as byte planes, all low bytes first, which gzip packs ~12% smaller). Layout:
"VNW1", u32 header length, the header (UTF-8 JSON: the world with each such list replaced by {"$": k}, plus
"$arrays": [[type, offset, count, delta, scale], …]), then the arrays, each at a 4-byte-aligned offset from the
start of the file, the whole file gzipped (most static hosts, GitHub Pages included, do not compress
application/octet-stream). web/js/app/worldbin.js decodes it back to the identical object (plain arrays).
store.write_web runs these whenever lenses.json / world.json is written, so the copies never fall behind; CI runs
them before the Pages upload."""
import gzip
import json
import struct
import zlib

from ..store import WEB, load_web


def lens_nature(l):
    """{nature, nature_note?}: the lens's own, else its source's (registry `nature`), else "measured"."""
    from ..sources import BY_ID
    src = BY_ID.get(l.get("source"), {})
    n = l.get("nature") or src.get("nature") or "measured"
    note = l.get("nature_note") or (src.get("nature_note") if n == src.get("nature") else None)
    return {"nature": n, **({"nature_note": note} if note else {})}


def pack(L=None, out=WEB):
    L = L if L is not None else load_web("lenses.json")
    d = out / "lens"
    d.mkdir(parents=True, exist_ok=True)
    dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    ids = set()
    for l in L["lenses"]:
        ids.add(l["id"])
        (d / f"{l['id']}.json").write_text(dump(l["values"]))
    for p in d.glob("*.json"):  # a lens that was removed
        if p.stem not in ids:
            p.unlink()
    index = {**L, "lenses": [{k: v for k, v in l.items() if k != "values"} | lens_nature(l) for l in L["lenses"]]}
    (out / "lenses_index.json").write_text(dump(index))


INT = {"i8": ("b", -128, 127), "i16": ("h", -32768, 32767), "i32": ("i", -2**31, 2**31 - 1)}


def _bytes(ints, t):
    """Little-endian values, as byte planes (byte 0 of every value, then byte 1, …)."""
    raw = struct.pack(f"<{len(ints)}{INT[t][0]}", *ints)
    k = struct.calcsize(INT[t][0])
    return b"".join(raw[j::k] for j in range(k))


def _int_type(a):
    lo, hi = min(a), max(a)
    return next((t for t, (_, a0, a1) in INT.items() if a0 <= lo and hi <= a1), None)


def _encode(a):
    """A list of numbers → (type, delta, scale, ints) or None to keep it as JSON."""
    if len(a) < 16 or not all(type(v) in (int, float) for v in a):
        return None
    scale = 1
    if any(type(v) is float for v in a):
        if not all(abs(v * 10 - round(v * 10)) < 1e-6 and round(v * 10) / 10 == v for v in a):
            return None
        scale = 10
    q = [round(v * scale) for v in a]
    d = [q[0]] + [q[i] - q[i - 1] for i in range(1, len(q))]
    gz = lambda ints, t: len(zlib.compress(_bytes(ints, t), 6))
    tq, td = _int_type(q), _int_type(d)
    if tq is None and td is None:
        return None
    use_d = td is not None and (scale != 1 or tq is None or (len(a) >= 1000 and gz(d, td) < gz(q, tq)))
    return (td, 1, scale, d) if use_d else (tq, 0, scale, q)


def pack_world(world=None, out=WEB):
    world = world if world is not None else load_web("world.json")
    if world is None:
        return
    arrays, blobs = [], []

    def walk(o):
        if isinstance(o, list):
            e = _encode(o)
            if e:
                t, delta, scale, ints = e
                arrays.append([t, 0, len(ints), delta, scale])
                blobs.append(_bytes(ints, t))
                return {"$": len(arrays) - 1}
            return [walk(v) for v in o]
        if isinstance(o, dict):
            return {k: walk(v) for k, v in o.items()}
        return o

    head = walk(world)
    pad = lambda n: (-n) % 4
    # Offsets depend on the header's length, which depends on the offsets: settle it in a few passes.
    hlen = 0
    for _ in range(5):
        off = 8 + hlen + pad(8 + hlen)
        for a, b in zip(arrays, blobs):
            a[1] = off
            off += len(b) + pad(len(b))
        hb = json.dumps({**head, "$arrays": arrays}, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
        if len(hb) == hlen:
            break
        hlen = len(hb)
    body = bytearray(b"VNW1" + struct.pack("<I", len(hb)) + hb)
    for a, b in zip(arrays, blobs):
        body += b"\0" * pad(len(body))
        assert len(body) == a[1]
        body += b
    tmp = out / ".world.bin.tmp"
    tmp.write_bytes(gzip.compress(bytes(body), 9, mtime=0))
    tmp.replace(out / "world.bin")


def ensure():
    """Pack when a source is newer than its packed copy (a fresh clone, or a file edited by hand)."""
    src, idx = WEB / "lenses.json", WEB / "lenses_index.json"
    if src.exists() and (not idx.exists() or idx.stat().st_mtime < src.stat().st_mtime):
        pack()
    src, out = WEB / "world.json", WEB / "world.bin"
    if src.exists() and (not out.exists() or out.stat().st_mtime < src.stat().st_mtime):
        pack_world()


def build():
    pack()
    pack_world()
    print(f"    wrote web/data/lenses_index.json, web/data/lens/*.json and web/data/world.bin")
