"""The licence of every data file in web/data, worked out from the licences of the sources it uses.

A file names its sources (registry ids) under any key called `sources` / `source` / `*_source(s)` (a list, a dict of
lists, or per item); a file may also state its own `license`. Each source's free-text licence (pipeline/sources*.py)
is sorted into a class (CLASSES); the file then carries every share-alike or non-commercial obligation of its sources
(ODbL, CC BY-SA, CC BY-NC), else the strongest of the rest (CC BY-style attribution > public domain). ODbL and CC BY-SA
in one file are both kept and reported as a conflict (two share-alike licences that do not mix), as is NC with a
share-alike licence. `catalog` writes the result to web/data/data-licences.json; LICENSE-DATA.md explains it.
"""
from __future__ import annotations

import json
import re

from .store import WEB

# class → name, link, rank (higher = more obligations), flags
CLASSES = {
    "pd": dict(name="Public domain / CC0", url="https://creativecommons.org/publicdomain/zero/1.0/", rank=0),
    "own": dict(name="MIT (original to this repository)", url="https://opensource.org/license/mit", rank=0.5),
    "by": dict(name="Attribution (CC BY 4.0 or similar)", url="https://creativecommons.org/licenses/by/4.0/", rank=1),
    "per-item": dict(name="Per item (each item names its own free licence)", url="https://commons.wikimedia.org/wiki/Commons:Licensing", rank=1),
    "odbl": dict(name="ODbL 1.0", url="https://opendatacommons.org/licenses/odbl/1-0/", rank=2, share_alike=True),
    "by-sa": dict(name="CC BY-SA 4.0", url="https://creativecommons.org/licenses/by-sa/4.0/", rank=2, share_alike=True),
    "nc": dict(name="CC BY-NC 4.0 (non-commercial)", url="https://creativecommons.org/licenses/by-nc/4.0/", rank=3, non_commercial=True),
    "nc-sa": dict(name="CC BY-NC-SA 4.0 (non-commercial, share-alike)", url="https://creativecommons.org/licenses/by-nc-sa/4.0/", rank=3,
                  share_alike=True, non_commercial=True),
}
# First match wins; a registry licence that matches none fails tests/test_licence.py (add a rule, never a default).
RULES = [
    ("own", r"original to this repository"),
    ("per-item", r"\bper (file|station|item|photo)\b|each file's own"),
    ("odbl", r"\bODbL\b"),
    ("nc-sa", r"BY-NC-SA"),
    ("by-sa", r"BY-SA"),
    ("by", r"\bfacts\b|\bcited\b|\bquoted\b|cross-check"),  # only facts are taken (not copyrightable), credited
    ("nc", r"(BY-NC|non-commercial)(?!.*excluded)"),
    ("by", r"CC BY\b"),
    ("pd", r"public domain|\bCC0\b|not (protected by|subject to) copyright|public legal document|no restriction"),
    ("by", r"attribution|terms of use|CDLA|\bMIT\b|©|official|statistics|licence"),
]
OSM = "© OpenStreetMap contributors"
# Files whose shape has no room for a `sources` key (a bare list) or that predate the convention. New files name their
# sources in the file instead; tests/test_licence.py fails on a file that has neither.
LEGACY = {
    "cities.json": ["nso_yearbook", "geonames", "hdx_cod_ab_vnm"],
    "states.json": ["nso_yearbook", "pci", "hdx_cod_ab_vnm", "hdx_cod_ab_vnm_2020", "osm_power", "gppd"],
    "nation.json": ["nso_yearbook", "worldbank_fx"],
    "world.json": ["hdx_cod_ab_vnm", "hdx_cod_ab_vnm_2020", "wikidata", "natural_earth", "etopo", "worldcover", "osm_rivers"],
    "sources.json": ["vnciv"],
}
VNCIV = dict(id="vnciv", publisher="vnciv contributors", license="Original to this repository (MIT)")
SKIP = {"data-licences.json", "lenses_index.json"}  # (this file; a build copy of lenses.json)
SKIP_DIRS = {"lens"}  # (build copies of lenses.json, one per lens)
# tools/build.py leaves these out of the site: lenses.json (the page reads lenses_index.json + lens/), and the N1–N4
# data files no page reads yet (their map layers are ROADMAP "N1–N4 rendering"; ~0.8 MB gz that would put the site over
# its 7 MB payload budget, tests/test_payload_budget.py). They stay in the repo; a file leaves this set with its layer.
NOT_SHIPPED = {"lenses.json"}
KEY = re.compile(r"(^|_)sources?$")


def classify(text: str) -> str | None:
    for cls, rx in RULES:
        if re.search(rx, text or "", re.I):
            return cls
    return None


def registry() -> dict:
    from .build.catalog import EXTRA
    from .sources import SOURCES
    return {s["id"]: s for s in [*SOURCES, *EXTRA, VNCIV]}


def source_ids(obj, ids, inside=False, out=None) -> list:
    """Registry ids named under a sources-like key anywhere in the file, in first-seen order."""
    out = [] if out is None else out
    if isinstance(obj, dict):
        for k, v in obj.items():
            source_ids(v, ids, inside or bool(KEY.search(str(k))), out)
    elif isinstance(obj, list):
        for v in obj:
            source_ids(v, ids, inside, out)
    elif inside and isinstance(obj, str) and obj in ids and obj not in out:
        out.append(obj)
    return out


def combine(classes) -> list:
    """The licence classes a file carries: every share-alike / NC one, else the single strongest."""
    cs = set(classes)
    strong = sorted((c for c in cs if CLASSES[c]["rank"] >= 2), key=lambda c: (-CLASSES[c]["rank"], c))
    return strong or ([max(cs, key=lambda c: CLASSES[c]["rank"])] if cs else [])


def conflicts(lic) -> list:
    out = []
    if {"odbl", "by-sa"} <= set(lic):
        out.append("odbl+by-sa")
    if {"nc", "nc-sa"} & set(lic) and {"odbl", "by-sa"} & set(lic):
        out.append("nc+share-alike")
    return out


def file_licence(name: str, data, reg: dict) -> dict | None:
    sids = source_ids(data, reg) or LEGACY.get(name, [])
    classes = {s: classify(reg[s].get("license", "")) for s in sids}
    own = data.get("license") or data.get("licence") if isinstance(data, dict) else None
    if isinstance(own, str):
        classes["(file)"] = classify(own)
    if not classes or None in classes.values():
        return None
    lic = combine(classes.values())
    attr = []
    for s in sids:
        pub = reg[s].get("publisher") or s  # (an ODbL source from another publisher, e.g. Google Open Buildings, keeps its credit)
        a = OSM if classes[s] == "odbl" and ("OpenStreetMap" in pub or "Geofabrik" in pub or "Overpass" in pub) else pub
        if a not in attr:
            attr.append(a)
    if "(file)" in classes and isinstance(data.get("source"), str) and data["source"] not in attr:
        attr.append(data["source"])
    return {"licence": lic, "sources": sids, "conflicts": conflicts(lic), "attribution": " · ".join(attr),
            **({"file_licence": classes["(file)"]} if "(file)" in classes else {})}


# Measured streets by area (docs/agents/BUILD.md): one line for all of them, not one a file. A builder's pull request may
# change nothing but its own area, so a line a file would leave this catalog stale after every street.
AREAS = re.compile(r"^game/measured/([a-z]{2,5}-\d{2,3}-\d{2,3}/|(state|approved|needs)\.json$)")
AREA_SOURCES = ("h3_osm_vietnam", "mapillary_photos", "kartaview_photos")


def data_files(web=WEB):
    for p in sorted(web.rglob("*.json")):
        rel = p.relative_to(web).as_posix()
        if p.name in SKIP or set(p.relative_to(web).parts[:-1]) & SKIP_DIRS or AREAS.match(rel):
            continue
        yield rel, p


def archives(web=WEB) -> dict:
    """The tile archives that carry another licence than the manifest that names them (its "made_from")."""
    out = {}
    for f in ("country", "streets"):
        p = web / f"game/{f}.json"
        for a in (v for v in (json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}).values() if isinstance(v, dict) and "made_from" in v):
            out[a["file"]] = {"licence": [classify(a["licence"])], "sources": [a["made_from"]], "attribution": a["attribution"]}
    return out


def build(web=WEB) -> dict:
    reg = registry()
    files = {}
    for rel, p in data_files(web):
        doc = json.loads(p.read_text(encoding="utf-8"))
        idx = p.parent / "index.json"  # (a folder of per-scene files, e.g. core/roads/: index.json names their sources)
        if isinstance(doc, dict) and "sources" not in doc and "license" not in doc and p != idx and idx.exists():
            doc = doc | {"sources": json.loads(idx.read_text(encoding="utf-8")).get("sources", [])}
        e = file_licence(rel.rsplit("/", 1)[-1], doc, reg)
        files[rel] = e | {"site": False} if e and rel in NOT_SHIPPED else e
    if any(AREAS.match(p.relative_to(web).as_posix()) for p in web.glob("game/measured/*/*.json")):
        files["game/measured/AREA/"] = file_licence("AREA", {"sources": [x for x in AREA_SOURCES if x in reg]}, reg)
    return {
        "version": 1,
        "rule": "Each file carries every share-alike or non-commercial licence among its sources (ODbL, CC BY-SA, "
                "CC BY-NC), else the strongest of the rest (attribution > public domain). Code is MIT; see LICENSE-DATA.md.",
        "licences": {k: {x: v[x] for x in ("name", "url", "share_alike", "non_commercial") if x in v} for k, v in CLASSES.items()},
        "sources": {k: classify(s.get("license", "")) for k, s in reg.items()},
        "files": files,
        "archives": archives(web),
    }


if __name__ == "__main__":  # python -m pipeline.licences: refresh data-licences.json alone (catalog also writes it)
    from .store import write_web
    write_web("data-licences.json", build())
