"""The asset manager's local write & studio API (web/dev/assets.html), served by `python -m pipeline serve` on 127.0.0.1 only.
Never part of the site: tools/build.py leaves web/dev out, and nothing here is reachable from the built pages.

  GET  /dev-api/source?kind=kit|char&id=<name>[&sandbox=1]      the entity's source record (packs/<pack>.json, chars.json)
  GET  /dev-api/overview[&sandbox=1]                             dashboard overview: tools, CDN sync, packs, textures, backups
  GET  /dev-api/export-model?kind=kit|char&id=<name>[&sandbox=1] download uncompressed .glb of one asset for Blender
  GET, POST /dev-api/thumb?id=<key>                              a model's picture on the page (WebP), made from the model itself
  GET  /dev-api/vehicle-ref?id=<vid>                             local vehicle 6-view reference sheet (read-only)
  GET  /dev-api/npc-ref?sector=<key>                             local NPC profession / faces reference sheet (read-only)
  GET  /dev-api/ref-sheets[&sandbox=1]                           index + per-domain counts of studio & real reference sheets
  GET  /dev-api/ref-sheet?domain=<d>&id=<id>[&source=auto|studio|real]  serve 6-view studio (.webp) or real/Wikimedia reference image
  GET  /dev-api/backups[&sandbox=1]                              list automatic local backups
  GET  /dev-api/jobs                                             list local background pipeline jobs
  GET  /dev-api/job?id=<job_id>                                  status + log tail of one background pipeline job
  GET  /dev-api/doc?name=vehicles|vehicle-edits|edits|chars|review|levels[&sandbox=1]  one of the files the page edits, as it is now
  GET  /dev-api/history?id=<section>/<id>[&sandbox=1]            what was set by hand on one entity, and when
  GET  /dev-api/standard[?sandbox=1]                             every model's eight steps (docs/MODEL_STANDARD.md), who works on what, whose computer this is
  POST /dev-api/entity[?sandbox=1]                               a kit model's or a person's record: what differs from the
                                                                 generated one goes to web/assets/game/edits.json + regen
  POST /dev-api/edit[?sandbox=1]                                 a vehicle's values, or those of all of its kind
                                                                 (vehicles/edits.json), then fit.py puts the parts there
  POST /dev-api/review[?sandbox=1]                               marks by eye and fault texts (data/entity-review.json)
                                                                 with the spots pointed at; only the owner's "ok" stays one
  POST /dev-api/take[?sandbox=1]                                 {id, do: take|drop|send}: begin a model, give it up, hand it to the owner
  POST /dev-api/approve-street[?sandbox=1]                       {id, sha, yes}: the owner approves a built street (level 4), or takes
                                                                 it back: measured/approved.json, then level.json anew
  GET  /dev-api/contributions[?fresh=1]                          pull requests from outside, as GitHub said last (fresh: asked now); pipeline/review.py
  GET  /dev-api/contribution?n=N                                 one of them: table, pictures, what only eyes can say (slow)
  GET  /dev-api/contribution-pic?n=N&sha=S&f=F                   a picture of it
  POST /dev-api/contribution                                     {n, sha, do: accept|changes|pictures|agree|undo, words, eye}: only the owner and members, never the sandbox
  POST /dev-api/file?path=<rel>[&sandbox=1]                      replace one existing asset file (GLB, texture, sprite sheet)
  POST /dev-api/replace-model?id=<name>[&...][&sandbox=1]        normalize & splice a single GLB into its kit pack + regen
  POST /dev-api/restore[?sandbox=1]                              restore a local backup snapshot by id + regen
  POST /dev-api/job                                              launch an allowlisted local pipeline job (regen, lod, bake2d, web-scan)

Guards: Host and Origin must be this server (a page of another site can't post here, nor rebind a name to it); a
path must be an existing file in ALLOW (no "..", no absolute path, no symlink, resolved inside its folder); bodies
are capped at MAX_BYTES; files are checked by their magic bytes; JSON records are checked against the catalog schema
through the builder itself; writes are atomic (temp file in the same folder, then rename). tests/test_devapi.py."""
from __future__ import annotations

import atexit
import datetime as dt
import functools
import gzip
import hashlib
import importlib.util
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import zlib
from collections import deque
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from . import edits as E
from . import glb_merge, issues, review, rights
from . import kept, model_gate, model_standard as M, model_states
from .street import level as L

ROOT = Path(__file__).resolve().parent.parent
MAX_BYTES = 32 << 20  # an upload (the biggest pack GLB is a few MB)
MAX_MODEL_UPLOAD = 64 << 20  # unoptimized Blender/Meshy upload before compression
CF_ASSET_CAP = 25 << 20  # Cloudflare static-asset limit (tests/test_repo_budget.py)
CDN_THRESHOLD = 200 << 10  # tools/store.py WEB_MIN threshold (200 KiB)
GAME = "web/assets/game"
PACKS = f"{GAME}/packs"
CHARS = f"{GAME}/chars/chars.json"
VEHICLES_MANIFEST = f"{GAME}/vehicles/manifest.json"
REVIEW = "data/entity-review.json"
THUMBS = "data/interim/model_pictures"
FOR_ALL = ("/dev-api/review", "/dev-api/take", "/dev-api/thumb", "/dev-api/validate-model", "/dev-api/report")  # what BUILD needs, and the text of a fault report; every other write is for the owner and members
DOCS = {"vehicles": VEHICLES_MANIFEST, "vehicle-edits": E.VEHICLES, "edits": E.EDITS, "chars": CHARS, "review": REVIEW, "levels": L.FILE, "approved": L.APPROVED}
MARKS = ("ok", "fix", "recheck")  # by eye: good, to be mended, look again; without a mark: not looked at
REFS_6VIEW_REL = Path("data/interim/photoreal_3d/refs_6view")
WIKIMEDIA_REFS_REL = Path("data/interim/photoreal_3d/wikimedia_refs")
CANONICAL_REF_DOMAINS = (
    "vehicle",
    "person",
    "animal",
    "flora",
    "building",
    "structure",
    "prop",
    "vessel",
    "rail",
    "fx",
)
_REF_DOMAIN_ALIASES = {
    **{d: d for d in CANONICAL_REF_DOMAINS},
    "people": "person",
    "char": "person",
    "chars": "person",
    "vehicles": "vehicle",
}
_REF_EXTS = (".webp", ".jpg", ".jpeg", ".png")
_MULTI_ANGLE_RE = re.compile(r"__\d+$")
VEHICLE_EXACT_REFS_REL = Path("data") / "vehicle_exact_refs.json"


def _load_exact_vehicle_refs_doc() -> dict:
    try:
        doc = json.loads((ROOT / VEHICLE_EXACT_REFS_REL).read_text(encoding="utf-8"))
        return doc if isinstance(doc, dict) else {}
    except Exception:
        return {}


_EXACT_VEHICLE_REFS_DOC = _load_exact_vehicle_refs_doc()
VEHICLE_REFS_REL = Path(
    _EXACT_VEHICLE_REFS_DOC.get("refs_index_rel")
    or ".gemini/antigravity/brain/3920aacf-42d7-453b-9ad5-d55974bfcd3a/vehicle_refs/refs_index.json"
)
NPC_REFS_DIR_REL = Path(
    _EXACT_VEHICLE_REFS_DOC.get("brain_refs_dir_rel")
    or ".gemini/antigravity/brain/3920aacf-42d7-453b-9ad5-d55974bfcd3a"
)
NPC_REF_FILES = {
    "safety": "npc_ref_g1_safety_1797377044620.jpg",
    "health_edu": "npc_ref_g2_health_edu_1797377054295.jpg",
    "office_tech": "npc_ref_g3_office_tech_1797377042070.jpg",
    "transport": "npc_ref_g4_transport_1797377047916.jpg",
    "food_service": "npc_ref_g5_food_service_1797377042462.jpg",
    "trades_env": "npc_ref_g6_trades_env_1797377041517.jpg",
    "agri_culture_life": "npc_ref_g7_agri_culture_life_1797377046710.jpg",
    "faces_hats": "npc_ref_faces_hats_1797377068659.jpg",
    "faces_hats_detail": "npc_ref_faces_hats_1797377048553.jpg",
}
_EXACT_WAVES = _EXACT_VEHICLE_REFS_DOC.get("waves") or {}
WAVE2_VEHICLE_REF_FILES = {
    k: os.path.basename(v) for k, v in (_EXACT_WAVES.get("wave2") or {}).items() if isinstance(v, str) and v
}
WAVE3_VEHICLE_REF_FILES = {
    k: os.path.basename(v) for k, v in (_EXACT_WAVES.get("wave3") or {}).items() if isinstance(v, str) and v
}
BACKUP_DIR = Path.home() / ".cache" / "vnciv-dev-backups"
MAX_BACKUPS = 40
# folder → file suffixes a swap may replace there (the asset folders the catalog's archetypes reference)
ALLOW = {
    GAME: (".glb.gz",),
    f"{GAME}/lod": (".glb.gz",),
    f"{GAME}/chars": (".glb.gz",),
    f"{GAME}/chars/tex": (".webp", ".ktx2"),
    f"{GAME}/tex": (".webp", ".ktx2", ".png"),
    f"{GAME}/tex/ground": (".webp", ".ktx2", ".png"),
    "web/assets/twofive": (".webp",),
}
KIT_EDIT = ("note", "life")  # a kit entry's other fields (size, min, verts, tris, tint) are measured from the GLB
CHAR_EDIT = ("note", "paints", "skin", "hair", "hat", "scale", "life")
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
PACK_RE = re.compile(r"^[a-z0-9_-]+$")
ID_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
MODEL_RE = re.compile(r"^[a-z0-9_][a-z0-9_-]{0,63}$")
MAGIC = {
    ".webp": lambda b: b[:4] == b"RIFF" and b[8:12] == b"WEBP",
    ".png": lambda b: b[:8] == b"\x89PNG\r\n\x1a\n",
    ".ktx2": lambda b: b[:12] == b"\xabKTX 20\xbb\r\n\x1a\n",
}
LOCK = threading.Lock()  # one save (and its regen) at a time
_JOB_LOCK = threading.Lock()  # one heavy pipeline job at a time
_JOBS_STATE_LOCK = threading.Lock()
_JOBS: dict[str, dict] = {}
_JOB_ORDER: list[str] = []
_sandbox = None
OWNER_KEY = Path.home() / ".config/vnciv/r2.env"


class Bad(ValueError):
    """A request the API refuses (→ 400 with this message)."""


def dumps(j) -> str:
    return json.dumps(j, indent=1, ensure_ascii=False) + "\n"  # (tools/kitpacks.py's format, chars.json's too)


def origin_ok(origin, host, port) -> bool:
    """A write comes from a page of this server: Origin and Host both 127.0.0.1:port or localhost:port."""
    ok = {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}
    return origin in ok and f"http://{host}" in ok


def _validate_rel(rel) -> list[str]:
    if not isinstance(rel, str) or not rel or "\\" in rel or "\x00" in rel or rel.startswith("/") or re.match(r"^[A-Za-z]:", rel):
        raise Bad("path: relative, forward slashes only")
    parts = rel.split("/")
    if any(p in ("", ".", "..") for p in parts):
        raise Bad("path: no empty, . or .. parts")
    return parts


def safe_path(rel, root: Path = ROOT) -> Path:
    """rel (a repo-relative path) → the resolved path of an existing file a swap may replace, else Bad."""
    parts = _validate_rel(rel)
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


def _restorable_path(rel: str, root: Path, out: Path) -> Path:
    parts = _validate_rel(rel)
    folder = "/".join(parts[:-1])
    if rel in (CHARS, E.EDITS, L.FILE, L.APPROVED) or (folder == PACKS and parts[-1].endswith(".json") and parts[-1] != "_index.json"):
        p = root
        for part in parts:
            p = p / part
            if p.is_symlink():
                raise Bad("path: a symlink")
        if not p.resolve().is_file():
            raise Bad(f"path: no such file ({rel})")
        return out / rel
    safe_path(rel, root)
    return out / rel


def atomic_write(path: Path, data: bytes):
    path.parent.mkdir(parents=True, exist_ok=True)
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
            shutil.copytree(ROOT / L.DATA, d / L.DATA)  # (the measured streets: approving one reads its data)
            for rel in (*DOCS.values(), E.HISTORY, L.OPEN):
                if (ROOT / rel).exists():
                    (d / rel).parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(ROOT / rel, d / rel)
            atexit.register(shutil.rmtree, d, True)
            _sandbox = d
    return _sandbox


def _backup_dir(sand: bool, out: Path) -> Path:
    return (out / "_backups") if sand else BACKUP_DIR


def _sha256_file(path: Path) -> str:
    s = path.stat()
    return _sha_at(path, s.st_size, s.st_mtime_ns)


@functools.lru_cache(maxsize=8192)
def _sha_at(path: Path, size: int, mtime: int) -> str:  # (a gigabyte of models: read again only what has changed)
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _find_blender() -> str | None:
    p = shutil.which("blender")
    if p:
        return p
    hb = Path("/opt/homebrew/bin/blender")
    return str(hb) if hb.is_file() else None


def _read_out_or_root(rel: str, root: Path, out: Path) -> Path:
    cand = out / rel
    if cand.is_file():
        return cand
    return root / rel


# --- backups -----------------------------------------------------------------------------------------------------------
def _snapshot_backup(bdir: Path, action: str, asset: str, pack: str | None, rels: list[str], root: Path, out: Path) -> str | None:
    files_meta = []
    snap_data: list[tuple[str, bytes]] = []
    for rel in rels:
        src = _read_out_or_root(rel, root, out)
        if src.is_file():
            b = src.read_bytes()
            snap_data.append((rel, b))
            files_meta.append({"rel": rel, "bytes": len(b)})
    if not snap_data:
        return None
    bdir.mkdir(parents=True, exist_ok=True)
    slug = re.sub(r"[^A-Za-z0-9_.-]+", "_", asset or pack or "file").strip("._") or "asset"
    bid = f"{dt.datetime.now(dt.timezone.utc).strftime('%Y%m%d-%H%M%S-%f')}_{slug[:40]}"
    entry_dir = bdir / bid
    for rel, b in snap_data:
        dst = entry_dir / "files" / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(b)
    meta = {
        "id": bid,
        "ts": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "action": action,
        "asset": asset,
        "pack": pack,
        "files": files_meta,
    }
    atomic_write(entry_dir / "meta.json", dumps(meta).encode())
    dirs = sorted((p for p in bdir.iterdir() if p.is_dir() and (p / "meta.json").is_file()), key=lambda p: p.name, reverse=True)
    for old in dirs[MAX_BACKUPS:]:
        shutil.rmtree(old, ignore_errors=True)
    return bid


def list_backups(bdir: Path | None) -> list[dict]:
    if not bdir or not bdir.is_dir():
        return []
    out = []
    for d in sorted((p for p in bdir.iterdir() if p.is_dir()), key=lambda p: p.name, reverse=True):
        mf = d / "meta.json"
        if not mf.is_file():
            continue
        try:
            out.append(json.loads(mf.read_text()))
        except Exception:
            continue
        if len(out) >= MAX_BACKUPS:
            break
    return out


def restore_backup(backup_id: str, root: Path, out: Path, backup_dir: Path | None = None) -> dict:
    if not isinstance(backup_id, str) or not ID_RE.fullmatch(backup_id):
        raise Bad("backup_id không hợp lệ")
    bdir = backup_dir or BACKUP_DIR
    entry_dir = (bdir / backup_id).resolve()
    if entry_dir.parent != bdir.resolve() or not (entry_dir / "meta.json").is_file():
        raise Bad(f"Không tìm thấy bản sao lưu: {backup_id}")
    meta = json.loads((entry_dir / "meta.json").read_text())
    writes: list[tuple[str, Path, bytes]] = []
    for item in meta.get("files") or []:
        rel = item["rel"]
        dst = _restorable_path(rel, root, out)
        src = (entry_dir / "files" / rel).resolve()
        if not str(src).startswith(str((entry_dir / "files").resolve()) + os.sep) or not src.is_file():
            raise Bad(f"Tệp sao lưu bị thiếu hoặc không hợp lệ: {rel}")
        writes.append((rel, dst, src.read_bytes()))
    restored = []
    for rel, dst, data in writes:
        atomic_write(dst, data)
        restored.append(rel)
    return {"ok": True, "backup_id": backup_id, "restored": restored}


# --- sources -----------------------------------------------------------------------------------------------------------
def pack_of(name, root: Path) -> Path:
    for f in sorted((root / PACKS).glob("*.json")):
        if f.stem != "_index" and name in json.loads(f.read_text())["assets"]:
            return f
    raise Bad(f"no kit asset {name!r}")


def source(kind, name, root: Path):
    if kind == "kit":
        return E.overlay(json.loads(pack_of(name, root).read_text())["assets"][name], E.load(root / E.EDITS).get("kit", {}).get(name))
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
    """What of `new` differs from the generated record becomes the entity's hand edit; the rest falls back to it."""
    cur = source(kind, name, root)
    rec = checked(kind, name, cur, new)
    gen = E.strip(json.loads(json.dumps(cur)))
    if kind == "char":
        man = json.loads((root / CHARS).read_text())
        if rec.get("hair") not in [*man["hairs"], None] or rec.get("hat") not in [*man["props"], None]:
            raise Bad(f"hair: one of {man['hairs']}; hat: a chars.json prop or null")
    want: dict = {}
    for f in KIT_EDIT if kind == "kit" else CHAR_EDIT:
        if f == "life":
            old, now = gen.get("life") or {}, rec.get("life") or {}
            want["life"] = {k: now.get(k) if now.get(k) != old.get(k) else E.DROP for k in [*old, *now]}
        else:
            want.setdefault("text" if f == "note" else "look", {})[f] = rec.get(f) if rec.get(f) != gen.get(f) else E.DROP
    _put_record(kind, name, want, root)


def _put_record(kind, name, want, root: Path) -> list[dict]:
    doc = E.load(root / E.EDITS)
    try:
        rows = E.put(doc, kind, name, want)
    except ValueError as e:
        raise Bad(str(e)) from e
    look = want.get("look")
    if look and look is not E.DROP and look.get("k", E.DROP) is not E.DROP and (source(kind, name, root).get("landmark") or name.startswith("lma_")):
        raise Bad("vị trí và kích thước của nơi có thật bị khóa")
    rec = E.overlay(source(kind, name, root), doc.get(kind, {}).get(name))
    checked(kind, name, rec, rec)
    atomic_write(root / E.EDITS, E.dumps(doc).encode())
    if kind == "char":
        E.apply_chars(root)
    E.record(root, rows)
    return rows


def _fit_cmd() -> list[str]:
    if all(importlib.util.find_spec(m) for m in ("numpy", "PIL")):
        return [sys.executable]
    if shutil.which("uv"):
        return ["uv", "run", "--no-project", "--with", "numpy", "--with", "pillow", "python"]
    raise Bad("Cần numpy + Pillow hoặc `uv` để đặt lại các chi tiết lên thân xe")


def save_edit(j: dict, root: Path, out: Path) -> dict:
    """{section: vehicles|kinds|kit|char, id, set: {part: {field: value}}, drop: [[part] or [part, field]]}: into the
    section's edits.json; for vehicles fit.py then lays it on the bodies. A value out of its range, or one the body has no place for, leaves everything as it was."""
    section, eid = j.get("section"), j.get("id")
    want = {p: dict(v) for p, v in (j.get("set") or {}).items()}
    for d in j.get("drop") or []:
        if len(d) == 1:
            want[d[0]] = E.DROP
        elif want.get(d[0]) is not E.DROP:
            want.setdefault(d[0], {})[d[1]] = E.DROP
    if section in ("kit", "char"):
        source(section, eid, out)  # (Bad when there is no such entity)
        return {"ok": True, "saved": eid, "changed": len(_put_record(section, eid, want, out))}
    veh = json.loads((out / VEHICLES_MANIFEST).read_text())["vehicles"]
    known = {"vehicles": set(veh), "kinds": {v["chassis"] for v in veh.values()}}.get(section, ())
    if eid not in known:
        raise Bad(f"không có {section}/{eid}")
    path = out / E.VEHICLES
    old = path.read_bytes()
    doc = json.loads(old)
    try:
        rows = E.put(doc, section, eid, want)
    except ValueError as e:
        raise Bad(str(e)) from e
    atomic_write(path, E.dumps(doc).encode())
    # ponytail: the page waits for the fit (0.1 to 0.6 s a vehicle, under a minute for the largest kind); a job if that grows
    folder = f"{GAME}/vehicles"
    r = subprocess.run([*_fit_cmd(), str(ROOT / "tools/blender/vehicles/fit.py"), "--dir", str(out / folder), "--models", str(root / folder),
                        "--workers", "4", "--faults"], cwd=ROOT, capture_output=True, text=True, timeout=1200)
    if r.returncode:
        atomic_write(path, old)
        raise Bad("Không đặt được lên thân xe, chưa lưu gì: " + ("; ".join(r.stdout.strip().splitlines()[:3]) or r.stderr.strip()[-300:]))
    E.record(out, rows)
    faults: dict = {}
    for line in r.stdout.splitlines():
        if m := re.match(r"fault (\S+): (.+)", line):
            faults.setdefault(m[1], []).append(m[2])
    return {"ok": True, "saved": eid, "changed": len(rows), "faults": faults}


# --- marks by eye --------------------------------------------------------------------------------------------------------
def approve_street(j: dict, root: Path, out: Path, bdir: Path) -> dict:
    """{id, sha: of the data that was looked at, yes} -> the street's row of level.json as it is now"""
    bid = _snapshot_backup(bdir, "approve-street", str(j.get("id")), None, [L.APPROVED, L.FILE], root, out)
    try:
        return {"ok": True, "row": L.approve(j.get("id"), j.get("sha"), j.get("yes"), out), "backup_id": bid}
    except ValueError as e:
        raise Bad(str(e)) from None


def review_ids(root: Path, out: Path) -> set[str]:
    """Every entity the page lists, named as its address in the page: veh=<id>, char=<id>, or the catalog's id."""
    cat = root / "web/data/catalog"
    ids = {a["id"] for d in json.loads((cat / "index.json").read_text())["domains"].values() for a in json.loads((cat / d["file"]).read_text())["archetypes"]
           if not a["visual"].get("chars")}  # (a person with a figure of its own is that figure: char=<id>)
    return ids | {f"veh={v}" for v in _vehicles_manifest_map(root, out)} | {f"char={c}" for c in json.loads(_read_out_or_root(CHARS, root, out).read_text())["characters"]}


def role(sand: bool, q: dict) -> str:
    """Whose computer this is: "owner" where the project's upload keys lie, else "builder" (docs/MODEL_STANDARD.md "Whose yes counts": against
    mistakes, not against cheats). The sandbox writes nothing real: it is the owner's unless asked with as=builder."""
    return "owner" if level(sand, q) == "owner" else "builder"


_level = [0.0, None]


def level(sand: bool, q: dict) -> str:
    """owner, member or outside (docs/agents/RULES.md "Who may do what"), as GitHub knows who is logged in here, asked again every ten
    minutes; where GitHub cannot be asked, the owner's computer is the one with the upload keys. The sandbox plays whom it is told (as=)."""
    if sand:
        return {"builder": "outside", "outside": "outside", "member": "member"}.get(q.get("as"), "owner")
    if time.monotonic() > _level[0]:
        who = rights.level()
        _level[:] = [time.monotonic() + (600 if who else 60), who or ("owner" if OWNER_KEY.exists() else "outside")]
    return _level[1]


def _model(key: str, root: Path) -> dict | None:
    try:
        return M.models(root).get(key)
    except FileNotFoundError:  # (a checkout without the game's lists)
        return None


def _notes(notes, key) -> list[dict]:
    """[{text, at: [x, y, z] in the model's own metres at rest, part: the part or bone under it}]"""
    if not isinstance(notes, list) or len(notes) > 20:
        raise Bad(f"{key}: notes là danh sách, không quá 20 điểm")
    out = []
    for n in notes:
        text, at, part = n.get("text"), n.get("at"), n.get("part") or ""
        if not isinstance(text, str) or not 0 < len(text.strip()) <= 500 or not text.replace("\n", "").isprintable():
            raise Bad(f"{key}: mỗi điểm cần một câu, không quá 500 ký tự")
        if not isinstance(at, list) or len(at) != 3 or not all(type(v) in (int, float) and math.isfinite(v) and abs(v) < 1000 for v in at):
            raise Bad(f"{key}: chỗ của mỗi điểm là ba số (mét)")
        if not isinstance(part, str) or len(part) > 80 or not part.isprintable():
            raise Bad(f"{key}: tên bộ phận sai")
        out.append({"text": text.strip(), "at": [round(v, 3) for v in at], **({"part": part} if part else {})})
    return out


def _write_review(doc: dict, path: Path):
    doc["marks"] = dict(sorted(doc["marks"].items()))
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write(path, E.dumps(doc).encode())


def _review_doc(root: Path, out: Path) -> dict:
    f = _read_out_or_root(REVIEW, root, out)
    return json.loads(f.read_text()) if f.exists() else {"marks": {}}


def save_review(j: dict, root: Path, out: Path, who: str = "owner") -> dict:
    """{marks: {id: {mark, fault, notes, turned: eighths of a turn looked at} or null}, keep: true = only where there is no mark yet (what a
    browser held before)}. Only the owner's "ok" is a yes: another's is saved as "recheck". Nobody writes over or takes away a mark of somebody
    above them (owner, main developer, contributor): what they say is kept in it, under `beside`, by their level."""
    rank = {"owner": 2, "member": 1}  # (a mark without `by` is the owner's)
    known, day = review_ids(root, out), dt.date.today().isoformat()
    doc = _review_doc(root, out)
    marks, n = doc["marks"], 0
    for key, m in (j.get("marks") or {}).items():
        if key not in known:
            if j.get("keep"):
                continue
            raise Bad(f"không có thực thể {key!r}")
        if j.get("keep") and key in marks:
            continue
        n += 1
        above = key in marks and rank.get(marks[key].get("by", "owner"), 0) > rank.get(who, 0)
        if m is None:
            if above and not marks[key].get("beside", {}).pop(who, None):
                raise Bad("chỉ chủ dự án bỏ được dấu của mình" if marks[key].get("by", "owner") == "owner" else "dấu này của người phát triển chính")
            if not above:
                old = marks.pop(key, {})
                if who != "owner" and "before" in old:  # (the owner's mark on what was there before comes back)
                    marks[key] = old["before"]
            continue
        mark, fault, turned = m.get("mark"), m.get("fault") or "", m.get("turned")
        if mark not in MARKS or not isinstance(fault, str) or len(fault) > 2000 or not fault.replace("\n", "").isprintable():
            raise Bad(f"{key}: mark là một trong {MARKS}; fault là chữ, không quá 2000 ký tự")
        notes = _notes(m.get("notes") or [], key)
        f = (_model(key, root) or {}).get("file")
        new = {"mark": "recheck" if who != "owner" and mark == "ok" else mark, "date": day, **({"by": who} if who != "owner" else {}),
                      **({"sha": M.sha(f)} if f and f.exists() else {}), **({"turned": turned} if type(turned) is int and 0 < turned <= 8 else {}),
                      **({"fault": fault.strip()} if fault.strip() else {}), **({"notes": notes} if notes else {})}
        if above:
            marks[key].setdefault("beside", {})[who] = new
            continue
        old = marks.get(key, {})
        marks[key] = {**new, **{k: old[k] for k in ("beside", *(("before",) if who != "owner" else ())) if old.get(k)}}
        if mark == "ok":
            doc.get("doing", {}).pop(key, None)
    _write_review(doc, out / REVIEW)
    return {"ok": True, "saved": n, "marks": doc["marks"]}


def take(j: dict, root: Path, out: Path, who: str = "outside") -> dict:
    """{id, do: "take" | "drop" | "send"}: somebody begins a model, gives it up, or hands it to the owner. It is handed over only when every step a
    machine can check (1 to 7) is met."""
    key, do, day = j.get("id"), j.get("do"), dt.date.today().isoformat()
    m = _model(key, root) if isinstance(key, str) else None
    if not m or do not in ("take", "drop", "send"):
        raise Bad("id: một mẫu có trong kho; do: take, drop hoặc send")
    if who not in ("owner", "member") and do != "drop" and (no := model_gate.shut(m["cls"])):
        raise Bad(no)
    doc = _review_doc(root, out)
    doing = doc.setdefault("doing", {})
    if do == "take":
        doing.setdefault(key, {"since": day})
    elif do == "drop":
        doing.pop(key, None)
    else:
        open_ = [M.STEPS[s["n"] - 1] for s in M.steps(m, None, root)[:7] if s["ok"] is False]
        if open_:
            raise Bad(f"chưa gửi được, còn {len(open_)} bước: {', '.join(open_)}")
        doing.pop(key, None)
        old = doc["marks"].get(key)  # (the model is another one now and waits for a new look; what the owner had said about the old one stays readable)
        doc["marks"][key] = {"mark": "recheck", "date": day, "by": who, "sent": True, "sha": M.sha(m["file"]), **({"before": old if old.get("by", "owner") == "owner" else old["before"]} if old and (old.get("by", "owner") == "owner" or "before" in old) else {})}
    _write_review(doc, out / REVIEW)
    return {"ok": True, "doing": doing, "marks": doc["marks"]}


def standard(root: Path, out: Path, who: str) -> dict:
    """What the page shows of docs/MODEL_STANDARD.md: the steps' names, every model's steps, who is at work on what, what nobody has made."""
    marks, files = _review_doc(root, out), None
    d = kept.kept(("standard", str(root)), lambda: _standard(root), lambda: kept.stamp(*(root / p for p in STANDARD_READS), thumbs(root)), M.KEEP.with_name("standard_kept.json") if root == ROOT else None,
                  (__file__, M.__file__, model_states.__file__)).get()
    models = dict(d["models"])
    for k, look in marks["marks"].items():  # (what was said about a model is always as it stands now)
        if (m := models.get(k)) and (f := d["files"].get(k)) and (f := root / f).exists():
            models[k] = m | {"steps": [*m["steps"][:7], M.looked(sum(s["ok"] is False for s in m["steps"][:7]), look, f)], "stale": bool(look.get("sha") and look["sha"] != M.sha(f))}
    M._keep()
    return {"role": who, **{k: v for k, v in d.items() if k != "files"}, "models": models, "doing": marks.get("doing", {})}


STANDARD_READS = (GAME, "web/data/catalog", "web/data/game", "web/js/ext/game", "web/js/ext/street/fleet.js", "data/web-assets.json", M.MAKERS, model_states.BEFORE)


def _standard(root: Path) -> dict:
    """All of it that does not hang on what people said; a few seconds of work, so pipeline/kept.py keeps it."""
    if M.np is None:
        raise Bad("Máy này thiếu thư viện numpy nên chưa mở được kho mẫu. Nhắn trợ lý: “cài numpy cho python3”. Cài xong trang tự mở.")
    f = root / "web/data/game/measured/needs.json"
    pics, models = _pictured(root), M.table(root)
    files, rows = M.models(root), {}  # (rows: a line of states once, however many models have it)
    for k, m in models.items():
        m["pic"] = k in pics
        m["states"] = [rows.setdefault(json.dumps(s, ensure_ascii=False), len(rows)) for s in (model_states.states(files[k], root) if k in files else [])]
    lack = [e["bytes"] for rel, e in _load_web_assets(root).items() if not (root / rel).exists()]  # (what is not here counts as not made: the page says so)
    return {"files": {k: str(m["file"].relative_to(root)) for k, m in files.items() if m["file"]}, "lack": [len(lack), round(sum(lack) / 1e6)], "steps": M.STEPS, "classes": M.CLASSES, "makers": M.makers(root)["makers"], "models": models, "states": [json.loads(s) for s in rows],
            "needs": [n for n in (json.loads(f.read_text()) if f.exists() else []) if not n.get("done")]}


# --- files & single-model replacement ----------------------------------------------------------------------------------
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
        try:
            glb = glb_merge.unwrap_glb(data)
        except glb_merge.GlbError as e:
            raise Bad(str(e)) from e
        names = glb_nodes(glb)
        folder, name = rel.rsplit("/", 1)
        pack = root / PACKS / name.replace(".glb.gz", ".json")
        if folder == GAME and pack.exists():  # a kit pack: every asset it lists is a node of the new file
            miss = sorted(set(json.loads(pack.read_text())["pack"]["assets"]) - names)
            if miss:
                raise Bad(f"GLB: missing the pack's assets {miss[:8]}")
        out_gz = gzip.compress(glb, mtime=0)
        if len(out_gz) > CF_ASSET_CAP:
            raise Bad("Gói .glb.gz sau nén vượt giới hạn 25 MiB của Cloudflare")
        return out_gz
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


def save_file(rel, data: bytes, root: Path, out: Path, backup_dir: Path | None = None):
    safe_path(rel, root)  # (the file must exist in the repo; out is the repo or the sandbox)
    body = checked_file(rel, data, root)
    file = rel[len(GAME) + 1:] if rel.startswith(GAME + "/") else None
    raw = len(gunzip_capped(body)) if (file is not None and rel.endswith(".gz")) else 0

    meta_updates: list[tuple[Path, str, dict]] = []
    snap_rels = [rel]
    if file is not None:
        for f in [*sorted((out / PACKS).glob("*.json")), out / CHARS]:
            if f.name == "_index.json" or not f.is_file():
                continue
            doc = json.loads(f.read_text())
            name = file.removeprefix("chars/") if f.name == "chars.json" else file
            if _resize(doc, name, len(body), raw):
                f_rel = CHARS if f.name == "chars.json" else f"{PACKS}/{f.name}"
                snap_rels.append(f_rel)
                meta_updates.append((f, f_rel, doc))

    bid = _snapshot_backup(backup_dir, "file", Path(rel).name, None, snap_rels, root, out) if backup_dir else None
    atomic_write(out / rel, body)
    for f, _, doc in meta_updates:
        atomic_write(f, dumps(doc).encode())
    return bid


def export_model(kind: str, name: str, root: Path = ROOT, out: Path | None = None) -> tuple[bytes, str]:
    out = out or root
    safe_name = re.sub(r"[^A-Za-z0-9_.-]+", "_", name or "").strip("._") or "model"
    if kind == "kit":
        pf = pack_of(name, out)
        doc = json.loads(pf.read_text())
        rel = f"{GAME}/{doc['pack']['file']}"
        src = _read_out_or_root(rel, root, out)
        if not src.is_file():
            raise Bad(f"Thiếu tệp gói: {rel}")
        try:
            glb_bytes = glb_merge.extract_single_glb(src.read_bytes(), name)
        except glb_merge.GlbError as e:
            raise Bad(str(e)) from e
        return glb_bytes, f"{safe_name}.glb"
    if kind == "char":
        cdoc = json.loads(_read_out_or_root(CHARS, root, out).read_text())
        if name not in cdoc["characters"]:
            raise Bad(f"no character {name!r}")
        fkey = f"people-{name}"
        finfo = cdoc["files"].get(fkey)
        if not finfo:
            raise Bad(f"Không có tệp GLB riêng cho nhân vật {name!r}")
        rel = f"{GAME}/chars/{finfo['file']}"
        src = _read_out_or_root(rel, root, out)
        if not src.is_file():
            raise Bad(f"Thiếu tệp nhân vật: {rel}")
        return gunzip_capped(src.read_bytes()), f"people-{safe_name}.glb"
    raise Bad("kind: kit or char")


def replace_model(
    name: str,
    upload_bytes: bytes,
    opts: dict | None = None,
    root: Path = ROOT,
    out: Path | None = None,
    backup_dir: Path | None = None,
) -> dict:
    out = out or root
    pf = pack_of(name, out)
    doc = json.loads(pf.read_text())
    pack_id = pf.stem
    pack_rel = f"{GAME}/{doc['pack']['file']}"
    safe_path(pack_rel, root)
    src = _read_out_or_root(pack_rel, root, out)
    if not src.is_file():
        raise Bad(f"Thiếu tệp gói: {pack_rel}")

    old_rec = doc["assets"][name]
    old_stats = {k: old_rec.get(k) for k in ("size", "min", "verts", "tris", "pbr", "tint")}
    try:
        new_glb_gz, new_stats = glb_merge.normalize_and_merge_into_pack(src.read_bytes(), name, upload_bytes, opts)
    except glb_merge.GlbError as e:
        raise Bad(str(e)) from e
    if len(new_glb_gz) > CF_ASSET_CAP:
        raise Bad("Gói .glb.gz sau khi thay mô hình vượt quá giới hạn 25 MiB của Cloudflare")

    pack_json_rel = f"{PACKS}/{pack_id}.json"
    bid = _snapshot_backup(backup_dir, "replace-model", name, pack_id, [pack_rel, pack_json_rel], root, out) if backup_dir else None

    atomic_write(out / pack_rel, new_glb_gz)
    raw_bytes = len(gunzip_capped(new_glb_gz))
    doc["pack"]["bytes"] = len(new_glb_gz)
    doc["pack"]["glb_bytes"] = raw_bytes
    doc["assets"][name] = {
        **old_rec,
        "size": new_stats["size"],
        "min": new_stats["min"],
        "verts": new_stats["verts"],
        "tris": new_stats["tris"],
        "tint": new_stats["tint"],
        "pbr": new_stats["pbr"],
    }
    lod_entry = (doc.get("lod") or {}).get(name)
    if isinstance(lod_entry, dict):
        dx, dy, dz = new_stats["size"]
        lod_entry["radius"] = round(math.sqrt(dx * dx + dy * dy + dz * dz) / 2.0, 3)
        for lv in lod_entry.get("lods") or []:
            if lv.get("level") == 0:
                lv["tris"] = new_stats["tris"]
                lv["verts"] = new_stats["verts"]
                lv["bytes"] = len(new_glb_gz)
    _resize(doc.get("lod") or {}, doc["pack"]["file"], len(new_glb_gz), raw_bytes)
    atomic_write(pf, dumps(doc).encode())

    return {
        "ok": True,
        "id": name,
        "pack": pack_id,
        "file": pack_rel,
        "old_stats": old_stats,
        "new_stats": new_stats,
        "backup_id": bid,
        "note": cdn_note(pack_rel, root, out),
    }


def regen(root: Path):
    r = subprocess.run([sys.executable, "tools/regen.py"], cwd=root, capture_output=True, text=True, timeout=600)
    return {"regen_ok": r.returncode == 0, "regen": (r.stdout + r.stderr).strip().splitlines()[-4:]}


def _load_web_assets(root: Path) -> dict[str, dict]:
    m = root / "data/web-assets.json"
    if not m.is_file():
        return {}
    try:
        return json.loads(m.read_text()).get("files") or {}
    except Exception:
        return {}


def cdn_note(rel, root: Path, out: Path | None = None):
    if not rel:
        return None
    files = _load_web_assets(root)
    check_path = _read_out_or_root(rel, root, out or root)
    if rel in files:
        return "Tệp thuộc CDN (data/web-assets.json): chạy `uv run python tools/store.py web-scan` (hoặc Quét CDN), rồi chạy `web-push` trước khi merge."
    if rel.startswith("web/assets/") and check_path.is_file() and check_path.stat().st_size >= CDN_THRESHOLD:
        return "Tệp >= 200 kB (ngưỡng CDN): nhớ thêm vào .gitignore, chạy `web-scan` và `web-push` trước khi merge."
    return None


# --- overview ----------------------------------------------------------------------------------------------------------
def _cdn_summary(root: Path, out: Path) -> tuple[dict, dict[str, str]]:
    files = _load_web_assets(root)
    items = []
    status_by_rel: dict[str, str] = {}
    counts = {"total": len(files), "synced": 0, "modified": 0, "missing": 0, "oversized_local": 0}
    for rel, info in sorted(files.items()):
        p = _read_out_or_root(rel, root, out)
        if not p.is_file():
            st = "missing"
            local_bytes = 0
        else:
            local_bytes = p.stat().st_size
            st = "synced" if _sha256_file(p) == info.get("sha256") else "modified"
        counts[st] += 1
        status_by_rel[rel] = st
        items.append({
            "path": rel,
            "status": st,
            "bytes": local_bytes,
            "manifest_bytes": info.get("bytes", 0),
            "name": info.get("name", ""),
        })

    oversized = []
    assets_root = root / "web/assets"
    if assets_root.is_dir():
        seen_rels: set[str] = set()
        for base_dir in (out / "web/assets", assets_root):
            if not base_dir.is_dir():
                continue
            for p in sorted(base_dir.rglob("*")):
                if not p.is_file() or p.is_symlink():
                    continue
                if not p.name.endswith((".glb.gz", ".webp", ".ktx2", ".png")):
                    continue
                rel = p.relative_to(out if base_dir == out / "web/assets" else root).as_posix()
                if rel in seen_rels:
                    continue
                seen_rels.add(rel)
                if rel not in files and p.stat().st_size >= CDN_THRESHOLD:
                    counts["oversized_local"] += 1
                    status_by_rel[rel] = "oversized"
                    oversized.append({"path": rel, "status": "oversized", "bytes": p.stat().st_size})

    dirty = [x for x in items if x["status"] != "synced"] + oversized
    return {"counts": counts, "dirty": dirty}, status_by_rel


def _packs_summary(root: Path, out: Path, status_by_rel: dict[str, str]) -> list[dict]:
    packs_dir = out / PACKS
    if not packs_dir.is_dir():
        packs_dir = root / PACKS
    idx_file = packs_dir / "_index.json"
    idx = json.loads(idx_file.read_text()).get("kit", {}) if idx_file.is_file() else {}
    core_set = set(idx.get("core") or [])
    scene_map: dict[str, list[str]] = {}
    for sc, plist in (idx.get("scenes") or {}).items():
        for p in plist:
            scene_map.setdefault(p, []).append(sc)

    out_packs = []
    for pf in sorted(packs_dir.glob("*.json")):
        if pf.stem == "_index":
            continue
        doc = json.loads(pf.read_text())
        pmeta = doc.get("pack") or {}
        assets = doc.get("assets") or {}
        lod_map = doc.get("lod") or {}
        lods = sorted({lv.get("level", 0) for entry in lod_map.values() for lv in (entry.get("lods") or [])})
        rel = f"{GAME}/{pmeta.get('file', pf.stem + '.glb.gz')}"
        pbr_count = sum(1 for a in assets.values() if a.get("pbr"))
        out_packs.append({
            "id": pf.stem,
            "file": rel,
            "bytes": pmeta.get("bytes", 0),
            "glb_bytes": pmeta.get("glb_bytes", 0),
            "asset_count": len(assets),
            "pbr_count": pbr_count,
            "tris_total": sum(int(a.get("tris") or 0) for a in assets.values()),
            "lod_levels": lods or [0],
            "scenes": scene_map.get(pf.stem, []),
            "is_core": pf.stem in core_set,
            "cdn_status": status_by_rel.get(rel, "local"),
        })
    return out_packs


def _textures_summary(root: Path, out: Path, status_by_rel: dict[str, str]) -> list[dict]:
    groups = [
        ("tex", f"{GAME}/tex"),
        ("ground", f"{GAME}/tex/ground"),
        ("chars", f"{GAME}/chars/tex"),
        ("twofive", "web/assets/twofive"),
    ]
    rows = []
    for grp, folder in groups:
        d = out / folder if (out / folder).is_dir() else root / folder
        if not d.is_dir():
            continue
        entries = [p for p in sorted(d.iterdir()) if p.is_file() and not p.is_symlink()]
        by_stem: dict[str, dict[str, Path]] = {}
        for p in entries:
            if p.suffix.lower() in (".webp", ".png", ".ktx2"):
                by_stem.setdefault(p.stem, {})[p.suffix.lower()] = p
        for stem, exts in sorted(by_stem.items()):
            primary = exts.get(".webp") or exts.get(".png") or exts.get(".ktx2")
            ktx = exts.get(".ktx2")
            rel = f"{folder}/{primary.name}"
            ktx_rel = f"{folder}/{ktx.name}" if ktx and ktx != primary else None
            st = status_by_rel.get(rel, "local")
            if ktx_rel and status_by_rel.get(ktx_rel) in ("modified", "missing", "oversized"):
                st = status_by_rel[ktx_rel]
            rows.append({
                "path": rel,
                "group": grp,
                "name": primary.name,
                "ext": primary.suffix.lower().lstrip("."),
                "bytes": primary.stat().st_size,
                "has_ktx2": bool(ktx),
                "ktx2_path": f"{folder}/{ktx.name}" if ktx else None,
                "ktx2_bytes": ktx.stat().st_size if ktx else 0,
                "cdn_status": st,
            })
    return rows


def _vehicles_manifest_summary(root: Path, out: Path) -> tuple[bool, int]:
    mp = _read_out_or_root(VEHICLES_MANIFEST, root, out)
    if not mp.is_file():
        return False, 0
    try:
        doc = json.loads(mp.read_text(encoding="utf-8"))
        vehicles = doc.get("vehicles") or {}
        total = int(doc.get("total_vehicles") or len(vehicles))
        return True, total
    except Exception:
        return False, 0


def _canon_ref_domain(raw: str | None) -> str | None:
    if not isinstance(raw, str):
        return None
    return _REF_DOMAIN_ALIASES.get(raw.strip().lower())


def _safe_ref_id(raw: str | None) -> str | None:
    if not isinstance(raw, str) or not raw or raw in (".", "..") or ".." in raw:
        return None
    return raw if ID_RE.fullmatch(raw) else None


def _safe_image_file(base_dir: Path, cand: Path) -> Path | None:
    if not base_dir.is_dir() or base_dir.is_symlink() or cand.is_symlink():
        return None
    base_resolved = base_dir.resolve()
    rp = cand.resolve()
    if rp.is_relative_to(base_resolved) and rp.suffix.lower() in _REF_EXTS and rp.is_file():
        return rp
    return None


def _load_vehicle_refs_index() -> tuple[dict[str, str], dict[Path, Path], dict[str, Path]]:
    env_idx = os.environ.get("VNCIV_VEHICLE_REFS_INDEX")
    refs: dict[str, str] = {}
    if env_idx:
        idx_path = Path(env_idx)
        if not idx_path.is_file() or idx_path.is_symlink():
            return {}, {}, {}
        try:
            loaded = json.loads(idx_path.read_text(encoding="utf-8"))
        except Exception:
            return {}, {}, {}
        if not isinstance(loaded, dict):
            return {}, {}, {}
        refs.update(loaded)
        brain_root = idx_path.parent.parent.resolve()
    else:
        doc = _load_exact_vehicle_refs_doc()
        brain_rel = doc.get("brain_refs_dir_rel")
        brain_root = (Path.home() / brain_rel).resolve() if isinstance(brain_rel, str) and brain_rel else (Path.home() / VEHICLE_REFS_REL).parent.parent.resolve()
        idx_path = Path.home() / VEHICLE_REFS_REL
        if idx_path.is_file() and not idx_path.is_symlink():
            try:
                loaded = json.loads(idx_path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    refs.update(loaded)
            except Exception:
                pass
        for vid, fname in (doc.get("refs") or {}).items():
            if isinstance(fname, str) and fname:
                cand = brain_root / os.path.basename(fname)
                if cand.is_file() and not cand.is_symlink():
                    refs[vid] = str(cand)
        for alias, canon in (doc.get("legacy_aliases") or {}).items():
            if canon in refs:
                refs[alias] = refs[canon]
    if not refs:
        return {}, {}, {}
    allowed: dict[Path, Path] = {}
    allowed_by_name: dict[str, Path] = {}
    for p_str in refs.values():
        if not isinstance(p_str, str) or not p_str:
            continue
        cp = Path(p_str)
        if cp.is_symlink():
            continue
        rp = cp.resolve()
        if rp.is_relative_to(brain_root) and rp.suffix.lower() in _REF_EXTS and rp.is_file():
            allowed[rp] = rp
            allowed_by_name[rp.name] = rp
    return refs, allowed, allowed_by_name


def _resolve_vehicle_ref_entry(
    vid: str,
    refs: dict[str, str],
    allowed: dict[Path, Path],
    allowed_by_name: dict[str, Path],
    vehicles_doc: dict | None = None,
) -> Path | None:
    cand_str = refs.get(vid)
    if not cand_str and isinstance(vehicles_doc, dict):
        entry = vehicles_doc.get(vid)
        if isinstance(entry, dict):
            cand_str = entry.get("ref_sheet")
    if not isinstance(cand_str, str) or not cand_str:
        return None
    if "/" not in cand_str and "\\" not in cand_str:
        return allowed_by_name.get(cand_str)
    cp = Path(cand_str)
    if cp.is_symlink():
        return None
    return allowed.get(cp.resolve())


def _vehicles_manifest_map(root: Path, out: Path) -> dict[str, dict]:
    mp = _read_out_or_root(VEHICLES_MANIFEST, root, out)
    if not mp.is_file() or mp.is_symlink():
        return {}
    try:
        doc = json.loads(mp.read_text(encoding="utf-8"))
        vehicles = doc.get("vehicles")
        return vehicles if isinstance(vehicles, dict) else {}
    except Exception:
        return {}


def _vehicle_ref_path(vid: str | None, root: Path, out: Path) -> Path | None:
    safe_vid = _safe_ref_id(vid)
    if not safe_vid:
        return None
    refs, allowed, allowed_by_name = _load_vehicle_refs_index()
    if allowed or allowed_by_name:
        vehicles_doc = None if refs.get(safe_vid) else _vehicles_manifest_map(root, out)
        hit = _resolve_vehicle_ref_entry(safe_vid, refs, allowed, allowed_by_name, vehicles_doc)
        if hit is not None:
            return hit
    # Later sheets live only in the repo's own raw folder, named <vid>.jpg
    raw_dir = root / (_EXACT_VEHICLE_REFS_DOC.get("raw_refs_dir_rel") or "data/interim/photoreal_3d/raw")
    return _safe_image_file(raw_dir, raw_dir / f"{safe_vid}.jpg")


def _npc_ref_path(sector: str | None) -> Path | None:
    if not isinstance(sector, str) or sector not in NPC_REF_FILES:
        return None
    env_dir = os.environ.get("VNCIV_NPC_REFS_DIR")
    base_dir = Path(env_dir) if env_dir else (Path.home() / NPC_REFS_DIR_REL)
    return _safe_image_file(base_dir, base_dir / NPC_REF_FILES[sector])


def _find_domain_ref_file(rel_root: Path, domain: str, eid: str, root: Path, out: Path) -> Path | None:
    bases = [out] if out == root else [out, root]
    for base in bases:
        base_root = base / rel_root
        dom_dir = base_root / domain
        if not dom_dir.is_dir() or dom_dir.is_symlink():
            continue
        for ext in _REF_EXTS:
            hit = _safe_image_file(base_root, dom_dir / f"{eid}{ext}")
            if hit is not None:
                return hit
    return None


def _scan_domain_ref_stems(rel_root: Path, domain: str, root: Path, out: Path) -> set[str]:
    stems: set[str] = set()
    bases = [out] if out == root else [out, root]
    for base in bases:
        base_root = base / rel_root
        dom_dir = base_root / domain
        if not base_root.is_dir() or base_root.is_symlink() or not dom_dir.is_dir() or dom_dir.is_symlink():
            continue
        base_resolved = base_root.resolve()
        for entry in dom_dir.iterdir():
            if entry.is_symlink() or entry.suffix.lower() not in _REF_EXTS:
                continue
            rp = entry.resolve()
            if rp.is_relative_to(base_resolved) and rp.is_file() and _safe_ref_id(entry.stem) and not _MULTI_ANGLE_RE.search(entry.stem):
                stems.add(entry.stem)
    return stems


def _person_sector_map(root: Path, out: Path) -> dict[str, str]:
    cp = _read_out_or_root(CHARS, root, out)
    if not cp.is_file() or cp.is_symlink():
        return {}
    try:
        doc = json.loads(cp.read_text(encoding="utf-8"))
        chars = doc.get("characters") or {}
        return {
            cid: str(info.get("sector") or "")
            for cid, info in chars.items()
            if isinstance(cid, str) and isinstance(info, dict) and _safe_ref_id(cid)
        }
    except Exception:
        return {}


def _catalog_domain_entries(
    domain: str,
    root: Path,
    out: Path,
) -> tuple[list[str], dict[str, str], dict[str, list[str]]]:
    cp = _read_out_or_root(f"web/data/catalog/{domain}.json", root, out)
    if not cp.is_file() or cp.is_symlink():
        return [], {}, {}
    try:
        doc = json.loads(cp.read_text(encoding="utf-8"))
        canon_ids: list[str] = []
        seen_ids: set[str] = set()
        alias_to_canon: dict[str, str] = {}
        canon_to_aliases: dict[str, list[str]] = {}
        for item in doc.get("archetypes") or []:
            if not isinstance(item, dict):
                continue
            cid = _safe_ref_id(item.get("id"))
            if not cid:
                continue
            if cid not in seen_ids:
                seen_ids.add(cid)
                canon_ids.append(cid)
            aliases = canon_to_aliases.setdefault(cid, [cid])
            alias_to_canon[cid] = cid
            vis = item.get("visual")
            model_id = _safe_ref_id(vis.get("model")) if isinstance(vis, dict) else None
            if model_id:
                alias_to_canon.setdefault(model_id, cid)
                if model_id not in aliases:
                    aliases.append(model_id)
                if domain == "prop" and model_id == "non_la":
                    alias_to_canon.setdefault("prop_nonla", cid)
                    if "prop_nonla" not in aliases:
                        aliases.append("prop_nonla")
        return canon_ids, alias_to_canon, canon_to_aliases
    except Exception:
        return [], {}, {}


def _catalog_domain_ids(domain: str, root: Path, out: Path) -> set[str]:
    canon_ids, _, _ = _catalog_domain_entries(domain, root, out)
    return set(canon_ids)


def _person_catalog_aliases(root: Path, out: Path) -> dict[str, str]:
    cp = _read_out_or_root("web/data/catalog/person.json", root, out)
    if not cp.is_file() or cp.is_symlink():
        return {}
    try:
        doc = json.loads(cp.read_text(encoding="utf-8"))
        out_map: dict[str, str] = {}
        for item in doc.get("archetypes") or []:
            if not isinstance(item, dict):
                continue
            cid = _safe_ref_id(item.get("id"))
            vis = item.get("visual")
            ch_id = _safe_ref_id(vis.get("chars")) if isinstance(vis, dict) else None
            if cid and ch_id:
                out_map[cid] = ch_id
        return out_map
    except Exception:
        return {}


def _covered(p: Path, wiki: Path) -> Path | None:
    """The copy of a found photo with its number plates and faces covered (tools/cover_photos.swift)."""
    c = wiki.parent / "wikimedia_covered" / p.parent.name / f"{p.stem}.jpg"
    return c if c.is_file() and not c.is_symlink() else None




@functools.lru_cache(maxsize=64)
def thumbs(root: Path) -> Path:
    """Where the models' pictures lie: with the repository's main folder, one place for all its worktrees (each had its own once, so HQ served from a new
    worktree had none)."""
    r = subprocess.run(["git", "-C", str(root), "rev-parse", "--path-format=absolute", "--git-common-dir"], capture_output=True, text=True)
    return (Path(r.stdout.strip()).parent if r.returncode == 0 else root) / THUMBS


def _thumb(key: str, m: dict, root: Path, listed: dict) -> str | None:
    """The name of its picture: whose it is and of which bytes, so another version of the model has another picture, whatever the files' times say. A
    model that is not on this computer yet goes by the list of what lies online."""
    f = m["file"]
    s = M.sha(f) if f and f.exists() else listed.get(str(f.relative_to(root)), {}).get("sha256", "")[:16] if f else ""
    return f"{key.replace('=', '-')}.{s}.webp" if s else None


def thumb_path(key, root: Path) -> Path:
    """The picture of a model on the page, made from the model itself."""
    m = M.models(root).get(key)
    if not m or not (n := _thumb(key, m, root, _load_web_assets(root))):
        raise Bad(f"không có mẫu {key!r}")
    return thumbs(root) / n


def _pictured(root: Path) -> set[str]:
    have, listed = {f.name for f in thumbs(root).glob("*.webp")}, _load_web_assets(root)
    return {k for k, m in M.models(root).items() if _thumb(k, m, root, listed) in have}


def _ref_sheet_path(
    domain_raw: str | None,
    eid_raw: str | None,
    source_raw: str | None,
    root: Path,
    out: Path,
) -> Path | None:
    domain = _canon_ref_domain(domain_raw)
    eid = _safe_ref_id(eid_raw)
    if not domain or not eid:
        return None
    src = (source_raw or "auto").strip().lower()
    if src not in ("auto", "studio", "real", "target"):
        return None

    candidates: list[str] = [eid]
    if domain == "person":
        mapped = _person_catalog_aliases(root, out).get(eid)
        if mapped and mapped not in candidates:
            candidates.append(mapped)
    elif domain != "vehicle":
        _, alias_to_canon, canon_to_aliases = _catalog_domain_entries(domain, root, out)
        canon = alias_to_canon.get(eid, eid)
        if canon not in candidates:
            candidates.append(canon)
        for al in canon_to_aliases.get(canon, ()):
            if al not in candidates:
                candidates.append(al)

    def _studio() -> Path | None:
        for cid in candidates:
            hit = _find_domain_ref_file(REFS_6VIEW_REL, domain, cid, root, out)
            if hit is not None:
                return hit
        return None

    def _real() -> Path | None:
        for cid in candidates:
            wiki = _find_domain_ref_file(WIKIMEDIA_REFS_REL, domain, cid, root, out)
            if wiki is not None:
                return _covered(wiki, root / WIKIMEDIA_REFS_REL) or wiki
        if domain == "vehicle":
            return _vehicle_ref_path(eid, root, out)
        if domain == "person":
            sector_map = _person_sector_map(root, out)
            for cid in candidates:
                sector = sector_map.get(cid)
                if not sector and cid in NPC_REF_FILES:
                    sector = cid
                hit = _npc_ref_path(sector)
                if hit is not None:
                    return hit
        return None

    if src == "studio":
        return _studio()
    if src == "target":
        return _vehicle_ref_path(eid, root, out) if domain == "vehicle" else _studio()
    if src == "real":
        return _real()
    return _studio() or _real()


def _ref_sheets_index(root: Path, out: Path, include_items: bool = True) -> dict:
    vehicles_doc = _vehicles_manifest_map(root, out)
    person_sectors = _person_sector_map(root, out)
    veh_refs, veh_allowed, veh_by_name = _load_vehicle_refs_index()
    npc_avail = {sec: (_npc_ref_path(sec) is not None) for sec in NPC_REF_FILES}

    counts: dict[str, dict[str, int]] = {}
    items: dict[str, dict] = {}
    for domain in CANONICAL_REF_DOMAINS:
        studio_stems = _scan_domain_ref_stems(REFS_6VIEW_REL, domain, root, out)
        wiki_stems = _scan_domain_ref_stems(WIKIMEDIA_REFS_REL, domain, root, out)
        if domain == "vehicle":
            ids = {vid for vid in vehicles_doc if _safe_ref_id(vid)} | studio_stems | wiki_stems
            studio_canon = studio_stems
            wiki_canon = wiki_stems
        elif domain == "person":
            ids = set(person_sectors.keys()) | studio_stems | wiki_stems
            studio_canon = studio_stems
            wiki_canon = wiki_stems
        else:
            canon_ids, alias_to_canon, _ = _catalog_domain_entries(domain, root, out)
            studio_canon = {alias_to_canon.get(s, s) for s in studio_stems}
            wiki_canon = {alias_to_canon.get(s, s) for s in wiki_stems}
            ids = (set(canon_ids) | studio_canon) if canon_ids else (studio_canon | wiki_canon)

        covered = {f.stem for f in (root / WIKIMEDIA_REFS_REL).parent.glob(f"wikimedia_covered/{domain}/*.jpg")}
        if domain not in ("vehicle", "person"):
            covered = {alias_to_canon.get(s, s) for s in covered}
        studio_n = 0
        real_n = 0
        for eid in sorted(ids):
            has_studio = eid in studio_canon
            has_real = eid in wiki_canon
            has_target = False
            if domain == "vehicle":
                has_target = _resolve_vehicle_ref_entry(eid, veh_refs, veh_allowed, veh_by_name, vehicles_doc) is not None
                if not has_real:
                    has_real = has_target
            elif not has_real and domain == "person":
                sector = person_sectors.get(eid) or (eid if eid in npc_avail else "")
                has_real = bool(sector and npc_avail.get(sector))
            if has_studio:
                studio_n += 1
            if has_real:
                real_n += 1
            if include_items:
                entry_doc = {
                    "studio": has_studio,
                    "real": has_real,
                    "studio_url": f"/dev-api/ref-sheet?domain={domain}&id={eid}&source=studio" if has_studio else None,
                    "real_url": f"/dev-api/ref-sheet?domain={domain}&id={eid}&source=real" if has_real else None,
                }
                if domain == "person" and has_real:
                    entry_doc["real_kind"] = "sheet"
                if eid in wiki_canon:
                    entry_doc["real_kind"] = "wiki"
                    entry_doc["covered"] = eid in covered
                if domain == "vehicle":
                    entry_doc["target"] = has_target
                    entry_doc["target_url"] = f"/dev-api/vehicle-ref?id={eid}" if has_target else None
                    entry_doc["real_kind"] = "wiki" if (eid in wiki_canon) else ("sheet" if has_target else None)
                items[f"{domain}/{eid}"] = entry_doc
        counts[domain] = {"total": len(ids), "studio": studio_n, "real": real_n}

    out_doc: dict = {"counts": counts}
    if include_items:
        out_doc["items"] = items
    return out_doc


def overview(root: Path = ROOT, out: Path | None = None, backup_dir: Path | None = None) -> dict:
    out = out or root
    blender_path = _find_blender()
    cdn, status_by_rel = _cdn_summary(root, out)
    veh_ready, veh_total = _vehicles_manifest_summary(root, out)
    return {
        "tools": {
            "blender": bool(blender_path),
            "blender_path": blender_path,
            "playwright": importlib.util.find_spec("playwright") is not None,
            "uv": shutil.which("uv") is not None,
        },
        "cdn": cdn,
        "packs": _packs_summary(root, out, status_by_rel),
        "textures": _textures_summary(root, out, status_by_rel),
        "backups": list_backups(backup_dir),
        "vehicles_manifest": veh_ready,
        "vehicles_total": veh_total,
        "ref_sheets": _ref_sheets_index(root, out, include_items=False)["counts"],
    }


# --- background jobs ---------------------------------------------------------------------------------------------------
def _job_snapshot(job: dict) -> dict:
    return {
        "id": job["id"],
        "action": job["action"],
        "pack": job.get("pack"),
        "model": job.get("model"),
        "status": job["status"],
        "started_at": job["started_at"],
        "finished_at": job["finished_at"],
        "exit_code": job["exit_code"],
        "log": list(job["log"]),
    }


def list_jobs() -> list[dict]:
    with _JOBS_STATE_LOCK:
        return [_job_snapshot(_JOBS[jid]) for jid in reversed(_JOB_ORDER[-20:])]


def get_job(jid: str) -> dict:
    with _JOBS_STATE_LOCK:
        if jid not in _JOBS:
            raise Bad(f"Không tìm thấy tác vụ {jid!r}")
        return _job_snapshot(_JOBS[jid])


def _bake2d_cmd(only: str | None = None) -> list[str]:
    extra = ["--only", only] if only else []
    if importlib.util.find_spec("playwright") is not None and importlib.util.find_spec("PIL") is not None:
        return [sys.executable, "tools/twofive_bake.py", *extra]
    if shutil.which("uv"):
        return ["uv", "run", "--with", "playwright==1.66.0", "--with", "pillow", "python", "tools/twofive_bake.py", *extra]
    raise Bad("Cần Playwright + Pillow hoặc `uv` để nướng sprite 2D")


def _validate_pack_for_lod(pack: str | None, root: Path) -> str:
    if not isinstance(pack, str) or not PACK_RE.fullmatch(pack):
        raise Bad("Tên gói không hợp lệ")
    if not (root / PACKS / f"{pack}.json").is_file() or not (root / GAME / f"{pack}.glb.gz").is_file():
        raise Bad(f"Không tìm thấy gói {pack!r}")
    return pack


def _job_commands(action: str, pack: str | None, root: Path, model: str | None = None) -> list[list[str]]:
    if action == "regen":
        return [[sys.executable, "tools/regen.py"]]
    if action == "web-scan":
        return [[sys.executable, "tools/store.py", "web-scan"]]
    if action == "bake2d":
        return [_bake2d_cmd()]
    if action == "bake2d-one":
        if not isinstance(model, str) or not MODEL_RE.fullmatch(model):
            raise Bad("Tên mô hình không hợp lệ")
        return [_bake2d_cmd(model)]
    if action == "lod":
        _validate_pack_for_lod(pack, root)
        if not _find_blender():
            raise Bad("Không tìm thấy Blender trên máy để tạo lại LOD")
        return [
            [sys.executable, "tools/lod.py", f"{GAME}/{pack}.glb.gz", "--pack", pack, "--kind", "kit"],
            [sys.executable, "tools/regen.py"],
        ]
    if action == "rebake-asset":
        if not isinstance(model, str) or not MODEL_RE.fullmatch(model):
            raise Bad("Tên mô hình không hợp lệ")
        cmds: list[list[str]] = []
        if pack:
            _validate_pack_for_lod(pack, root)
            if _find_blender():
                cmds.append([sys.executable, "tools/lod.py", f"{GAME}/{pack}.glb.gz", "--pack", pack, "--kind", "kit"])
        cmds.append(_bake2d_cmd(model))
        cmds.append([sys.executable, "tools/regen.py"])
        return cmds
    raise Bad(f"Tác vụ không được hỗ trợ: {action!r}")


def start_job(action: str, pack: str | None = None, root: Path = ROOT, model: str | None = None) -> dict:
    cmds = _job_commands(action, pack, root, model=model)
    jid = uuid.uuid4().hex[:12]
    job = {
        "id": jid,
        "action": action,
        "pack": pack,
        "model": model,
        "status": "queued",
        "started_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "finished_at": None,
        "exit_code": None,
        "log": deque(maxlen=400),
    }
    with _JOBS_STATE_LOCK:
        _JOBS[jid] = job
        _JOB_ORDER.append(jid)

    def run():
        env = {**os.environ, "PYTHONUNBUFFERED": "1"}
        code = 0
        with _JOB_LOCK:
            with _JOBS_STATE_LOCK:
                job["status"] = "running"
            try:
                for cmd in cmds:
                    with _JOBS_STATE_LOCK:
                        job["log"].append("$ " + " ".join(cmd))
                    proc = subprocess.Popen(
                        cmd,
                        cwd=root,
                        stdout=subprocess.PIPE,
                        stderr=subprocess.STDOUT,
                        text=True,
                        bufsize=1,
                        env=env,
                    )
                    assert proc.stdout is not None
                    for line in proc.stdout:
                        with _JOBS_STATE_LOCK:
                            job["log"].append(line.rstrip("\r\n"))
                    code = proc.wait()
                    if code != 0:
                        break
            except Exception as exc:
                code = 1
                with _JOBS_STATE_LOCK:
                    job["log"].append(f"LỖI: {exc}")
            finally:
                kept.old()
                with _JOBS_STATE_LOCK:
                    job["exit_code"] = code
                    job["status"] = "done" if code == 0 else "error"
                    job["finished_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")

    threading.Thread(target=run, daemon=True, name=f"devapi-job-{jid}").start()
    return get_job(jid)


# --- the handler -------------------------------------------------------------------------------------------------------
def reply(h, code, obj):
    b = json.dumps(obj, ensure_ascii=False).encode()
    h.send_response(code)
    h.send_header("Content-Type", "application/json; charset=utf-8")
    h.send_header("Content-Length", str(len(b)))
    h.send_header("Cache-Control", "no-store")
    h.end_headers()
    h.wfile.write(b)


def reply_binary(h, data: bytes, filename: str, mime: str = "model/gltf-binary"):
    h.send_response(200)
    h.send_header("Content-Type", mime)
    h.send_header("Content-Disposition", f'attachment; filename="{filename}"')
    h.send_header("Content-Length", str(len(data)))
    h.send_header("Cache-Control", "no-store")
    h.end_headers()
    h.wfile.write(data)


def reply_image(h, path: Path):
    ext = path.suffix.lower()
    mime = "image/png" if ext == ".png" else "image/webp" if ext == ".webp" else "image/jpeg"
    data = path.read_bytes()
    h.send_response(200)
    h.send_header("Content-Type", mime)
    h.send_header("Content-Length", str(len(data)))
    h.send_header("Cache-Control", "no-store")
    h.end_headers()
    h.wfile.write(data)


def _float_arg(q: dict, key: str, default: float) -> float:
    raw = q.get(key)
    if raw is None or raw == "":
        return default
    try:
        v = float(raw)
    except ValueError as e:
        raise Bad(f"{key}: không phải số hợp lệ") from e
    if not math.isfinite(v):
        raise Bad(f"{key}: giá trị không hữu hạn")
    return v


def _bool_arg(q: dict, key: str, default: bool = False) -> bool:
    raw = q.get(key)
    if raw is None or raw == "":
        return default
    return raw in ("1", "true", "True", "yes", "on")


def _parse_transform_opts(q: dict) -> dict:
    return {
        "rotate_y": _float_arg(q, "rotate_y", 0.0),
        "scale": _float_arg(q, "scale", 1.0),
        "target_height": _float_arg(q, "target_height", 0.0),
        "center_xz": _bool_arg(q, "center_xz", False),
        "snap_ground": _bool_arg(q, "snap_ground", False),
    }


def busy() -> bool:
    """is a job at work? (HQ does not start itself anew under it)"""
    return _JOB_LOCK.locked()


def handle(h, root: Path = ROOT):
    """GET or POST /dev-api/… on a http.server handler h."""
    u = urlsplit(h.path)
    q = {k: v[0] for k, v in parse_qs(u.query).items()}
    port = h.server.server_address[1]
    if f"http://{h.headers.get('Host', '')}" not in {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}:
        return reply(h, 403, {"error": "Host"})
    sand = q.get("sandbox") == "1"
    try:
        out = sandbox() if sand else root
        bdir = _backup_dir(sand, out)
        if h.command == "GET":
            if u.path == "/dev-api/source":
                return reply(h, 200, {"record": source(q.get("kind"), q.get("id"), out), "sandbox": sand})
            if u.path == "/dev-api/doc":
                if q.get("name") not in DOCS:
                    raise Bad(f"name: một trong {sorted(DOCS)}")
                return reply(h, 200, json.loads(_read_out_or_root(DOCS[q["name"]], root, out).read_text()))
            if u.path == "/dev-api/history":
                return reply(h, 200, {"rows": E.history(out, q.get("id", ""))})
            if u.path == "/dev-api/names":  # (at once and without numpy: a task names its models before the library is read)
                return reply(h, 200, {k: m["name"] for k, m in M.models(root).items()})
            if u.path == "/dev-api/standard":
                return reply(h, 200, standard(root, out, role(sand, q)) | {"sandbox": sand, "level": (who := level(sand, q)), "shut": "" if who in ("owner", "member") else model_gate.shut(), "release": issues.release()})
            if u.path == "/dev-api/overview":
                return reply(h, 200, kept.kept(("overview", str(root), str(out)), lambda: overview(root, out, bdir)).get() | {"sandbox": sand})
            if u.path == "/dev-api/export-model":
                data, fname = export_model(q.get("kind"), q.get("id"), root, out)
                return reply_binary(h, data, fname)
            if u.path == "/dev-api/backups":
                return reply(h, 200, {"backups": list_backups(bdir), "sandbox": sand})
            if u.path == "/dev-api/jobs":
                return reply(h, 200, {"jobs": list_jobs()})
            if u.path == "/dev-api/job":
                return reply(h, 200, get_job(q.get("id")))
            if u.path == "/dev-api/vehicle-ref":
                ref_path = _vehicle_ref_path(q.get("id"), root, out)
                if not ref_path:
                    return reply(h, 404, {"error": "vehicle reference not found"})
                return reply_image(h, ref_path)
            if u.path == "/dev-api/npc-ref":
                ref_path = _npc_ref_path(q.get("sector"))
                if not ref_path:
                    return reply(h, 404, {"error": "npc reference not found"})
                return reply_image(h, ref_path)
            if u.path == "/dev-api/thumb":
                p = thumb_path(q.get("id"), root)
                return reply_image(h, p) if p.is_file() else reply(h, 404, {"error": "chưa có hình của mẫu này"})
            if u.path == "/dev-api/ref-sheets":
                return reply(h, 200, _ref_sheets_index(root, out, include_items=True))
            if u.path == "/dev-api/ref-sheet":
                ref_path = _ref_sheet_path(q.get("domain"), q.get("id"), q.get("source"), root, out)
                if not ref_path:
                    return reply(h, 404, {"error": "reference sheet not found"})
                return reply_image(h, ref_path)
            if u.path == "/dev-api/issues":
                return reply(h, 200, issues.seen("outside" if sand else level(sand, q)))
            if u.path == "/dev-api/issue-shot":
                b = issues.shot(q.get("n"), "outside" if sand else level(sand, q))
                h.send_response(200)
                for k, v in (("Content-Type", "image/jpeg"), ("X-Content-Type-Options", "nosniff"), ("Content-Length", str(len(b))), ("Cache-Control", "private, max-age=600")):
                    h.send_header(k, v)
                h.end_headers()
                return h.wfile.write(b)
            if u.path == "/dev-api/contributions":
                return reply(h, 200, review.contributions(q.get("fresh") == "1") | {"may": not sand and level(sand, q) != "outside"})
            if u.path == "/dev-api/contribution":
                return reply(h, 200, review.contribution(q.get("n")) | {"may": not sand and level(sand, q) != "outside"})
            if u.path == "/dev-api/contribution-pic" and (p := review.picture(q.get("n"), q.get("sha"), q.get("f"))):
                return reply_image(h, p)
            return reply(h, 404, {"error": "no such endpoint"})

        if h.command != "POST" or u.path not in (
            "/dev-api/entity",
            "/dev-api/edit",
            "/dev-api/review",
            "/dev-api/take",
            "/dev-api/thumb",
            "/dev-api/approve-street",
            "/dev-api/contribution",
            "/dev-api/report",
            "/dev-api/issue",
            "/dev-api/file",
            "/dev-api/validate-model",
            "/dev-api/replace-model",
            "/dev-api/restore",
            "/dev-api/job",
        ):
            return reply(h, 404, {"error": "no such endpoint"})
        if not origin_ok(h.headers.get("Origin"), h.headers.get("Host"), port):
            return reply(h, 403, {"error": "Origin: only this server's own pages may save"})
        if u.path not in FOR_ALL and level(sand, q) == "outside":
            return reply(h, 403, {"error": "Sửa thẳng vào dự án là việc của chủ dự án và người phát triển chính. Bạn góp bằng BUILD: dựng mẫu hoặc đường phố rồi gửi yêu cầu trên GitHub."})
        cap = MAX_MODEL_UPLOAD if u.path in ("/dev-api/replace-model", "/dev-api/validate-model") else MAX_BYTES
        n = int(h.headers.get("Content-Length") or -1)
        if not 0 < n <= cap:
            return reply(h, 413, {"error": f"body: 1 … {cap} bytes, with a Content-Length"})
        body = h.rfile.read(n)

        if u.path == "/dev-api/job":
            if sand:
                return reply(h, 400, {"error": "Không chạy tác vụ nền ở chế độ sandbox"})
            j = json.loads(body)
            job = start_job(j.get("action"), j.get("pack"), root, model=j.get("model"))
            return reply(h, 202, {"ok": True, "job": job})

        if u.path == "/dev-api/report":  # (writes nothing, here or on GitHub)
            return reply(h, 200, issues.report(json.loads(body)))
        if u.path == "/dev-api/issue":
            if sand:
                return reply(h, 403, {"error": "Chế độ thử không nhận việc."})
            j = json.loads(body)
            if j.get("do") == "drop":
                return reply(h, 200, issues.shot(j["n"], level(sand, q), drop=True))
            return reply(h, 200, issues.say(j["n"], j.get("do", "take"), level(sand, q), j.get("to")))
        if u.path == "/dev-api/contribution":
            if sand:
                return reply(h, 403, {"error": "Chế độ thử không duyệt bài gửi."})
            return reply(h, 200, review.act(json.loads(body), level(sand, q)))

        if u.path == "/dev-api/validate-model":
            opts = _parse_transform_opts(q)
            old_rec = source("kit", q.get("id"), out) if q.get("id") else None
            res = glb_merge.validate_upload_glb(body, old_rec=old_rec, opts=opts)
            return reply(h, 200, res | {"sandbox": sand})

        if u.path == "/dev-api/thumb":  # (a picture made from the model, kept beside the other local files; no decision, so the sandbox keeps it as well)
            p = thumb_path(q.get("id"), root)
            if not (len(body) < 200_000 and body[:4] == b"RIFF" and body[8:12] == b"WEBP"):
                raise Bad("hình: tệp WebP dưới 200 kB")
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(body)
            return reply(h, 200, {"ok": True})

        with LOCK:
            if u.path == "/dev-api/entity":
                j = json.loads(body)
                save_entity(j.get("kind"), j.get("id"), j.get("record"), out)
                res = {"ok": True, "saved": j.get("id")}
            elif u.path == "/dev-api/review":
                return reply(h, 200, save_review(json.loads(body), root, out, level(sand, q)) | {"sandbox": sand})
            elif u.path == "/dev-api/take":
                return reply(h, 200, take(json.loads(body), root, out, level(sand, q)) | {"sandbox": sand})
            elif u.path == "/dev-api/approve-street":
                if role(sand, q) != "owner":
                    return reply(h, 403, {"error": "chỉ chủ dự án duyệt được một con đường"})
                return reply(h, 200, approve_street(json.loads(body), root, out, bdir) | {"sandbox": sand})
            elif u.path == "/dev-api/edit":
                j = json.loads(body)
                res = save_edit(j, root, out)
                if j["section"] in ("vehicles", "kinds"):  # (not a source of the generated files)
                    kept.old()
                    return reply(h, 200, res | {"sandbox": sand})
            elif u.path == "/dev-api/file":
                bid = save_file(q.get("path"), body, root, out, backup_dir=bdir)
                res = {"ok": True, "saved": q.get("path"), "backup_id": bid, "note": cdn_note(q.get("path"), root, out)}
            elif u.path == "/dev-api/replace-model":
                opts = _parse_transform_opts(q)
                res = replace_model(q.get("id"), body, opts=opts, root=root, out=out, backup_dir=bdir)
            else:  # /dev-api/restore
                j = json.loads(body)
                res = restore_backup(j.get("backup_id"), root, out, backup_dir=bdir)
            if not sand and (root / "tools/regen.py").exists():
                res |= regen(root)
            kept.old()
        return reply(h, 200, res | {"sandbox": sand})
    except review.No as e:  # (a sentence for the person)
        return reply(h, 400, {"error": str(e)})
    except (Bad, json.JSONDecodeError, KeyError, TypeError, AttributeError) as e:
        return reply(h, 400, {"error": f"{type(e).__name__}: {e}"})
    except Exception as e:  # (an answer, not a dropped connection)
        return reply(h, 500, {"error": f"{type(e).__name__}: {e}"})
