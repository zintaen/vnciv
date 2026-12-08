"""The asset manager's local write API (web/dev/assets.html), served by `python -m pipeline serve` on 127.0.0.1 only.
Never part of the site: tools/build.py leaves web/dev out, and nothing here is reachable from the built pages.

  GET  /dev-api/source?kind=kit|char&id=<name>[&sandbox=1]   the entity's source record (packs/<pack>.json, chars.json)
  POST /dev-api/entity[?sandbox=1]   {kind, id, record}: write the record's editable fields into its source file
  POST /dev-api/file?path=<rel>[&sandbox=1]   raw bytes: replace one existing asset file (GLB, texture, sprite sheet)

The sources are the files the entity catalog is generated from (pipeline/build/catalog_entities.py): a kit model's
web/assets/game/packs/<pack>.json entry, a rigged figure's chars.json entry. A save edits that one definition, then runs
tools/regen.py, which remakes kit.json, lod.json, ASSETS.md and web/data/catalog/*.json from it (so regen --check stays
clean). sandbox=1 writes a per-process temporary copy instead of the repo (the regress check; never the real files).

Guards: Host and Origin must be this server (a page of another site can't post here, nor rebind a name to it); a
path must be an existing file in ALLOW (no "..", no absolute path, no symlink, resolved inside its folder); bodies
are capped at MAX_BYTES; files are checked by their magic bytes (a GLB of a kit pack must hold every asset the pack
lists); JSON records are checked against the catalog schema through the builder itself; writes are atomic (temp file
in the same folder, then rename). tests/test_devapi.py."""
from __future__ import annotations

import atexit
import gzip
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import zlib
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent.parent
MAX_BYTES = 32 << 20  # an upload (the biggest pack GLB is a few MB)
GAME = "web/assets/game"
PACKS = f"{GAME}/packs"
CHARS = f"{GAME}/chars/chars.json"
# folder → file suffixes a swap may replace there (the asset folders the catalog's archetypes reference)
ALLOW = {
    GAME: (".glb.gz",),
    f"{GAME}/lod": (".glb.gz",),
    f"{GAME}/chars": (".glb.gz",),
    f"{GAME}/chars/tex": (".webp", ".ktx2"),
    f"{GAME}/tex": (".webp", ".ktx2", ".png"),
    "web/assets/twofive": (".webp",),
}
KIT_EDIT = ("note", "life")  # a kit entry's other fields (size, min, verts, tris, tint) are measured from the GLB
CHAR_EDIT = ("note", "paints", "skin", "hair", "hat", "scale", "life")
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
MAGIC = {".webp": lambda b: b[:4] == b"RIFF" and b[8:12] == b"WEBP", ".png": lambda b: b[:8] == b"\x89PNG\r\n\x1a\n",
         ".ktx2": lambda b: b[:12] == b"\xabKTX 20\xbb\r\n\x1a\n"}
LOCK = threading.Lock()  # one save (and its regen) at a time
_sandbox = None


class Bad(ValueError):
    """A request the API refuses (→ 400 with this message)."""


def dumps(j) -> str:
    return json.dumps(j, indent=1, ensure_ascii=False) + "\n"  # (tools/kitpacks.py's format, chars.json's too)


def origin_ok(origin, host, port) -> bool:
    """A write comes from a page of this server: Origin and Host both 127.0.0.1:port or localhost:port."""
    ok = {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}
    return origin in ok and f"http://{host}" in ok


def safe_path(rel, root: Path = ROOT) -> Path:
    """rel (a repo-relative path) → the resolved path of an existing file a swap may replace, else Bad."""
    if not isinstance(rel, str) or not rel or "\\" in rel or "\x00" in rel or rel.startswith("/") or re.match(r"^[A-Za-z]:", rel):
        raise Bad("path: relative, forward slashes only")
    parts = rel.split("/")
    if any(p in ("", ".", "..") for p in parts):
        raise Bad("path: no empty, . or .. parts")
    folder = "/".join(parts[:-1])
    if folder not in ALLOW or not parts[-1].endswith(ALLOW[folder]):
        raise Bad(f"path: not an asset file a save may replace ({rel})")
    p = root
    for part in parts:
        p = p / part
        if p.is_symlink():
            raise Bad("path: a symlink")
    real = p.resolve()
    if real.parent != (root / folder).resolve() or not real.is_file():
        raise Bad(f"path: no such file ({rel})")
    return real


def atomic_write(path: Path, data: bytes):
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def sandbox() -> Path:
    """This process's temporary copy of the source files (made on first use)."""
    global _sandbox
    with LOCK:
        if _sandbox is None:
            d = Path(tempfile.mkdtemp(prefix="vnciv-assets-"))
            shutil.copytree(ROOT / PACKS, d / PACKS)
            (d / CHARS).parent.mkdir(parents=True)
            shutil.copy2(ROOT / CHARS, d / CHARS)
            atexit.register(shutil.rmtree, d, True)
            _sandbox = d
    return _sandbox


# --- sources -----------------------------------------------------------------------------------------------------------
def pack_of(name, root: Path) -> Path:
    for f in sorted((root / PACKS).glob("*.json")):
        if f.stem != "_index" and name in json.loads(f.read_text())["assets"]:
            return f
    raise Bad(f"no kit asset {name!r}")


def source(kind, name, root: Path):
    if kind == "kit":
        return json.loads(pack_of(name, root).read_text())["assets"][name]
    if kind == "char":
        c = json.loads((root / CHARS).read_text())["characters"]
        if name not in c:
            raise Bad(f"no character {name!r}")
        return c[name]
    raise Bad("kind: kit or char")


def _schema_errors(rec):
    from .build import catalog_entities as ce
    schema = json.loads(ce.SCHEMA.read_text())
    return ce.validate(rec, schema["$defs"]["archetype"], schema)


def checked(kind, name, old, new):
    """The edited record (only the editable fields taken from `new`), checked as the catalog builds it, else Bad."""
    if not isinstance(new, dict):
        raise Bad("record: an object")
    edit = KIT_EDIT if kind == "kit" else CHAR_EDIT
    rec = {**old, **{k: new[k] for k in edit if k in new}}
    if not isinstance(rec.get("note", ""), str) or not isinstance(rec.get("life") or {}, dict):
        raise Bad("note: text; life: an object")
    from .build import catalog_entities as ce
    if kind == "kit":
        wl = json.loads((ROOT / "web/data/wildlife.json").read_text())
        wild = {s["id"]: s for s in wl["species"]} | {"_links": wl["links"]}
        arch = ce.archetype(name, rec, {}, {}, wild)
    else:
        if not all(isinstance(p, str) and HEX.match(p) for p in [*(rec.get("paints") or []), rec.get("skin") or "#000000"]):
            raise Bad("paints, skin: #rrggbb")
        if not isinstance(rec.get("scale"), (int, float)) or not 0.5 <= rec["scale"] <= 1.5:
            raise Bad("scale: 0.5 … 1.5")
        arch = ce.char_archetype(name, rec, {})
        arch["id"] = f"person.{arch['class']}.{arch['kind']}"
    errs = _schema_errors(arch) if arch else ["not in the catalog's taxonomy"]
    if errs:
        raise Bad("catalog shape: " + "; ".join(errs[:5]))
    return rec


def save_entity(kind, name, new, root: Path):
    if kind == "kit":
        f = pack_of(name, root)
        doc = json.loads(f.read_text())
        doc["assets"][name] = checked(kind, name, doc["assets"][name], new)
    elif kind == "char":
        f = root / CHARS
        doc = json.loads(f.read_text())
        if name not in doc["characters"]:
            raise Bad(f"no character {name!r}")
        rec = checked(kind, name, doc["characters"][name], new)
        if rec.get("hair") not in [*doc["hairs"], None] or rec.get("hat") not in [*doc["props"], None]:
            raise Bad(f"hair: one of {doc['hairs']}; hat: a chars.json prop or null")
        doc["characters"][name] = rec
    else:
        raise Bad("kind: kit or char")
    atomic_write(f, dumps(doc).encode())


# --- files -------------------------------------------------------------------------------------------------------------
def glb_nodes(glb: bytes):
    """Node names of a GLB (its JSON chunk), else Bad."""
    if glb[:4] != b"glTF" or len(glb) < 20:
        raise Bad("not a GLB")
    n, kind = struct.unpack_from("<II", glb, 12)
    if kind != 0x4E4F534A:
        raise Bad("GLB: no JSON chunk")
    return {x.get("name") for x in json.loads(glb[20:20 + n]).get("nodes", [])}


def gunzip_capped(b: bytes, cap=256 << 20) -> bytes:
    d = zlib.decompressobj(16 + zlib.MAX_WBITS)
    out = d.decompress(b, cap)
    if d.unconsumed_tail:
        raise Bad("gzip: too big unpacked")
    return out


def checked_file(rel, data: bytes, root: Path) -> bytes:
    """The bytes to write for rel (a raw GLB is gzipped for a .glb.gz), else Bad."""
    if rel.endswith(".glb.gz"):
        glb = data if data[:4] == b"glTF" else gunzip_capped(data) if data[:2] == b"\x1f\x8b" else b""
        names = glb_nodes(glb)
        folder, name = rel.rsplit("/", 1)
        pack = root / PACKS / name.replace(".glb.gz", ".json")
        if folder == GAME and pack.exists():  # a kit pack: every asset it lists is a node of the new file
            miss = sorted(set(json.loads(pack.read_text())["pack"]["assets"]) - names)
            if miss:
                raise Bad(f"GLB: missing the pack's assets {miss[:8]}")
        return gzip.compress(glb, mtime=0)
    if not MAGIC[Path(rel).suffix](data):
        raise Bad(f"not a {Path(rel).suffix} file")
    return data


def _resize(node, file, size, raw):
    """Every {file, bytes} row naming `file` gets the new sizes (pack entries, lod levels, chars.json files)."""
    hit = False
    if isinstance(node, dict):
        if node.get("file") == file and "bytes" in node:
            node["bytes"] = size
            if "glb_bytes" in node and raw:
                node["glb_bytes"] = raw
            hit = True
        for v in node.values():
            hit |= _resize(v, file, size, raw)
    elif isinstance(node, list):
        for v in node:
            hit |= _resize(v, file, size, raw)
    return hit


def save_file(rel, data: bytes, root: Path, out: Path):
    safe_path(rel, root)  # (the file must exist in the repo; out is the repo or the sandbox)
    body = checked_file(rel, data, root)
    target = out / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    atomic_write(target, body)
    file = rel[len(GAME) + 1:] if rel.startswith(GAME + "/") else None
    if file is None:
        return
    raw = len(gunzip_capped(body)) if rel.endswith(".gz") else 0
    for f in [*sorted((out / PACKS).glob("*.json")), out / CHARS]:  # the rows that record this file's size
        doc = json.loads(f.read_text())
        name = file.removeprefix("chars/") if f.name == "chars.json" else file
        if _resize(doc, name, len(body), raw):
            atomic_write(f, dumps(doc).encode())


def regen(root: Path):
    r = subprocess.run([sys.executable, "tools/regen.py"], cwd=root, capture_output=True, text=True, timeout=600)
    return {"regen_ok": r.returncode == 0, "regen": (r.stdout + r.stderr).strip().splitlines()[-4:]}


def cdn_note(rel, root: Path):
    m = root / "data/web-assets.json"
    if m.exists() and rel.removeprefix("web/") in m.read_text():
        return "CDN file: run `uv run python tools/store.py web-scan`; the owner uploads it (web-push) before it can land"
    return None


# --- the handler -------------------------------------------------------------------------------------------------------
def reply(h, code, obj):
    b = json.dumps(obj, ensure_ascii=False).encode()
    h.send_response(code)
    h.send_header("Content-Type", "application/json; charset=utf-8")
    h.send_header("Content-Length", str(len(b)))
    h.send_header("Cache-Control", "no-store")
    h.end_headers()
    h.wfile.write(b)


def handle(h, root: Path = ROOT):
    """GET or POST /dev-api/… on a http.server handler h."""
    u = urlsplit(h.path)
    q = {k: v[0] for k, v in parse_qs(u.query).items()}
    port = h.server.server_address[1]
    if f"http://{h.headers.get('Host', '')}" not in {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}:
        return reply(h, 403, {"error": "Host"})
    sand = q.get("sandbox") == "1"
    out = sandbox() if sand else root
    try:
        if h.command == "GET" and u.path == "/dev-api/source":
            return reply(h, 200, {"record": source(q.get("kind"), q.get("id"), out), "sandbox": sand})
        if h.command != "POST" or u.path not in ("/dev-api/entity", "/dev-api/file"):
            return reply(h, 404, {"error": "no such endpoint"})
        if not origin_ok(h.headers.get("Origin"), h.headers.get("Host"), port):
            return reply(h, 403, {"error": "Origin: only this server's own pages may save"})
        n = int(h.headers.get("Content-Length") or -1)
        if not 0 < n <= MAX_BYTES:
            return reply(h, 413, {"error": f"body: 1 … {MAX_BYTES} bytes, with a Content-Length"})
        body = h.rfile.read(n)
        with LOCK:
            if u.path == "/dev-api/entity":
                j = json.loads(body)
                save_entity(j.get("kind"), j.get("id"), j.get("record"), out)
                res = {"ok": True, "saved": j.get("id")}
            else:
                save_file(q.get("path"), body, root, out)
                res = {"ok": True, "saved": q.get("path"), "note": cdn_note(q.get("path"), root)}
            if not sand and (root / "tools/regen.py").exists():
                res |= regen(root)
        return reply(h, 200, res | {"sandbox": sand})
    except (Bad, json.JSONDecodeError, KeyError, TypeError, AttributeError) as e:
        return reply(h, 400, {"error": f"{type(e).__name__}: {e}"})
    except Exception as e:  # (an answer, not a dropped connection)
        return reply(h, 500, {"error": f"{type(e).__name__}: {e}"})
