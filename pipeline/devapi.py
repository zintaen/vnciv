"""The asset manager's local write & studio API (web/dev/assets.html), served by `python -m pipeline serve` on 127.0.0.1 only.
Never part of the site: tools/build.py leaves web/dev out, and nothing here is reachable from the built pages.

  GET  /dev-api/source?kind=kit|char&id=<name>[&sandbox=1]      the entity's source record (packs/<pack>.json, chars.json)
  GET  /dev-api/overview[&sandbox=1]                             dashboard overview: tools, CDN sync, packs, textures, backups
  GET  /dev-api/export-model?kind=kit|char&id=<name>[&sandbox=1] download uncompressed .glb of one asset for Blender
  GET  /dev-api/vehicle-ref?id=<vid>                             local vehicle 6-view reference sheet (read-only)
  GET  /dev-api/npc-ref?sector=<key>                             local NPC profession / faces reference sheet (read-only)
  GET  /dev-api/ref-sheets[&sandbox=1]                           index + per-domain counts of studio & real reference sheets
  GET  /dev-api/ref-sheet?domain=<d>&id=<id>[&source=auto|studio|real]  serve 6-view studio (.webp) or real/Wikimedia reference image
  GET  /dev-api/backups[&sandbox=1]                              list automatic local backups
  GET  /dev-api/jobs                                             list local background pipeline jobs
  GET  /dev-api/job?id=<job_id>                                  status + log tail of one background pipeline job
  POST /dev-api/entity[?sandbox=1]                               edit entity metadata (packs/<pack>.json, chars.json) + regen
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
import uuid
import zlib
from collections import deque
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from . import glb_merge

ROOT = Path(__file__).resolve().parent.parent
MAX_BYTES = 32 << 20  # an upload (the biggest pack GLB is a few MB)
MAX_MODEL_UPLOAD = 64 << 20  # unoptimized Blender/Meshy upload before compression
CF_ASSET_CAP = 25 << 20  # Cloudflare static-asset limit (tests/test_repo_budget.py)
CDN_THRESHOLD = 200 << 10  # tools/store.py WEB_MIN threshold (200 KiB)
GAME = "web/assets/game"
PACKS = f"{GAME}/packs"
CHARS = f"{GAME}/chars/chars.json"
VEHICLES_MANIFEST = f"{GAME}/vehicles/manifest.json"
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
VEHICLE_REFS_REL = Path(".gemini") / "antigravity" / "brain" / "3920aacf-42d7-453b-9ad5-d55974bfcd3a" / "vehicle_refs" / "refs_index.json"
NPC_REFS_DIR_REL = Path(".gemini") / "antigravity" / "brain" / "3920aacf-42d7-453b-9ad5-d55974bfcd3a"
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
WAVE2_VEHICLE_REF_FILES = {
    "moto_piaggio_liberty": "piaggio_liberty_bianco_innocenza_6view_1797514060484.jpg",
    "moto_vinfast_evo200": "vinfast_evo200_white_turnaround_1797514058872.jpg",
    "honda_dream_ii": "honda_dream_ii_6view_turnaround_1797514058832.jpg",
    "honda_lead": "honda_lead_125_orthographic_turnaround_1797514057858.jpg",
    "honda_winner": "honda_winner_x_150_6view_turnaround_v3_1797514136769.jpg",
    "yamaha_grande": "yamaha_grande_orthographic_turnaround_1797514060397.jpg",
    "car_vinfast_lux_a20": "vinfast_lux_a20_orthographic_turnaround_1797514188590.jpg",
    "car_vinfast_vf5": "vinfast_vf5_orthographic_turnaround_v2_1797514081733.jpg",
    "car_vinfast_vf9": "vinfast_vf9_orthographic_turnaround_1797514066797.jpg",
    "car_toyota_camry": "toyota_camry_attitude_black_6view_orthographic_1797514122138.jpg",
    "car_toyota_innova": "toyota_innova_blueprint_6view_1797514114446.jpg",
    "car_honda_crv": "honda_crv_blueprint_6view_1797514128964.jpg",
    "car_hyundai_accent": "hyundai_accent_atlas_white_turnaround_v2_1797514132412.jpg",
    "car_kia_morning": "kia_morning_turnaround_6view_tinted_1797514149327.jpg",
    "car_ford_transit": "ford_transit_white_orthographic_6view_clean_1797514151334.jpg",
    "bus_thaco_mobihome": "thaco_mobihome_turnaround_sheet_1797514118178.jpg",
    "bus_hyundai_universe": "hyundai_universe_atlas_white_turnaround_v2_1797514178128.jpg",
    "truck_kia_frontier": "kia_frontier_k200_k250_orthographic_6view_1797514129085.jpg",
    "truck_thaco_ollin": "thaco_ollin_6view_turnaround_1797514133642.jpg",
    "truck_howo_dump": "howo_8x4_blueprint_sheet_v2_1797514183396.jpg",
}
WAVE3_VEHICLE_REF_FILES = {
    "honda_airblade": "honda_air_blade_turnaround_6view_1797545203173.jpg",
    "honda_future": "honda_future_125_fi_turnaround_1797545205586.jpg",
    "honda_vario": "honda_vario_160_6view_turnaround_1797545204686.jpg",
    "honda_pcx": "honda_pcx_160_orthographic_6view_v2_1797545224267.jpg",
    "yamaha_nvx": "yamaha_nvx_155_vva_turnaround_v2_1797545228583.jpg",
    "car_mazda_cx5": "mazda_cx5_2024_6view_orthographic_1797545204835.jpg",
    "car_hyundai_tucson": "tucson_nx4_6view_orthographic_1797545204316.jpg",
    "car_hyundai_santafe": "hyundai_santa_fe_mx5_6view_turnaround_final_1797545242374.jpg",
    "car_kia_seltos": "kia_seltos_2024_orthographic_6view_1797545224566.jpg",
    "car_toyota_corolla_cross": "corolla_cross_2024_orthographic_6view_v3_1797545266997.jpg",
    "car_ford_everest": "ford_everest_titanium_6view_turnaround_v3_1797545254340.jpg",
    "car_mitsu_triton": "triton_2024_athlete_6view_turnaround_1797545221879.jpg",
    "bus_vinfast_eb12": "vinbus_eb12_orthographic_turnaround_v2_1797545244684.jpg",
    "truck_isuzu_qkr": "isuzu_qkr270_orthographic_turnaround_1797545225645.jpg",
    "car_la_dalat": "citroen_la_dalat_turnaround_v2_1797545252419.jpg",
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
    if rel == CHARS or (folder == PACKS and parts[-1].endswith(".json") and parts[-1] != "_index.json"):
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
            (d / CHARS).parent.mkdir(parents=True)
            shutil.copy2(ROOT / CHARS, d / CHARS)
            atexit.register(shutil.rmtree, d, True)
            _sandbox = d
    return _sandbox


def _backup_dir(sand: bool, out: Path) -> Path:
    return (out / "_backups") if sand else BACKUP_DIR


def _sha256_file(path: Path) -> str:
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
    idx_path = Path(env_idx) if env_idx else (Path.home() / VEHICLE_REFS_REL)
    if not idx_path.is_file() or idx_path.is_symlink():
        return {}, {}, {}
    try:
        refs = json.loads(idx_path.read_text(encoding="utf-8"))
    except Exception:
        return {}, {}, {}
    if not isinstance(refs, dict):
        return {}, {}, {}
    brain_root = idx_path.parent.parent.resolve()
    if not env_idx:
        for vid, fname in (*WAVE2_VEHICLE_REF_FILES.items(), *WAVE3_VEHICLE_REF_FILES.items()):
            cand = brain_root / fname
            if cand.is_file() and not cand.is_symlink():
                refs[vid] = str(cand)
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
    if not allowed and not allowed_by_name:
        return None
    vehicles_doc = None
    if not refs.get(safe_vid):
        vehicles_doc = _vehicles_manifest_map(root, out)
    return _resolve_vehicle_ref_entry(safe_vid, refs, allowed, allowed_by_name, vehicles_doc)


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
                return wiki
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
        return ["uv", "run", "--with", "playwright", "--with", "pillow", "python", "tools/twofive_bake.py", *extra]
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


def handle(h, root: Path = ROOT):
    """GET or POST /dev-api/… on a http.server handler h."""
    u = urlsplit(h.path)
    q = {k: v[0] for k, v in parse_qs(u.query).items()}
    port = h.server.server_address[1]
    if f"http://{h.headers.get('Host', '')}" not in {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}:
        return reply(h, 403, {"error": "Host"})
    sand = q.get("sandbox") == "1"
    out = sandbox() if sand else root
    bdir = _backup_dir(sand, out)
    try:
        if h.command == "GET":
            if u.path == "/dev-api/source":
                return reply(h, 200, {"record": source(q.get("kind"), q.get("id"), out), "sandbox": sand})
            if u.path == "/dev-api/overview":
                return reply(h, 200, overview(root, out, bdir) | {"sandbox": sand})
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
            if u.path == "/dev-api/ref-sheets":
                return reply(h, 200, _ref_sheets_index(root, out, include_items=True))
            if u.path == "/dev-api/ref-sheet":
                ref_path = _ref_sheet_path(q.get("domain"), q.get("id"), q.get("source"), root, out)
                if not ref_path:
                    return reply(h, 404, {"error": "reference sheet not found"})
                return reply_image(h, ref_path)
            return reply(h, 404, {"error": "no such endpoint"})

        if h.command != "POST" or u.path not in (
            "/dev-api/entity",
            "/dev-api/file",
            "/dev-api/validate-model",
            "/dev-api/replace-model",
            "/dev-api/restore",
            "/dev-api/job",
        ):
            return reply(h, 404, {"error": "no such endpoint"})
        if not origin_ok(h.headers.get("Origin"), h.headers.get("Host"), port):
            return reply(h, 403, {"error": "Origin: only this server's own pages may save"})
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

        if u.path == "/dev-api/validate-model":
            opts = _parse_transform_opts(q)
            old_rec = source("kit", q.get("id"), out) if q.get("id") else None
            res = glb_merge.validate_upload_glb(body, old_rec=old_rec, opts=opts)
            return reply(h, 200, res | {"sandbox": sand})

        with LOCK:
            if u.path == "/dev-api/entity":
                j = json.loads(body)
                save_entity(j.get("kind"), j.get("id"), j.get("record"), out)
                res = {"ok": True, "saved": j.get("id")}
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
        return reply(h, 200, res | {"sandbox": sand})
    except (Bad, json.JSONDecodeError, KeyError, TypeError, AttributeError) as e:
        return reply(h, 400, {"error": f"{type(e).__name__}: {e}"})
    except Exception as e:  # (an answer, not a dropped connection)
        return reply(h, 500, {"error": f"{type(e).__name__}: {e}"})
