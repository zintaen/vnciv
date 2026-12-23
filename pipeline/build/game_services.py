"""Real sites of the places a player goes back to (web/data/game/services.json): per role-play scene the nearest mapped
health stations / hospitals, ward police posts and phở shops, in the scene's metres (x east, y north of its origin).

    uv run python -m pipeline.build.game_services

Read from the OpenStreetMap feature table (data/interim/osmfull/osm.sqlite, pipeline/build/osm_full.py). The game stands its
clinic, police post and phở shop on the nearest free roadside plot to these points (web/js/ext/game/social/hubs3d.js);
a scene with none mapped has no entry of that kind and the game picks a plot near the start.
"""
from __future__ import annotations

import json
import math
import re
import sqlite3
import unicodedata

from ..fetch import ROOT
from ..geo import R_EARTH_KM

DB = ROOT / "data" / "interim" / "osmfull" / "osm.sqlite"
MANIFEST = ROOT / "web" / "data" / "game" / "manifest.json"
OUT = ROOT / "web" / "data" / "game" / "services.json"
KEEP = 6  # sites kept per scene and kind
# kind → [(amenity values, name pattern)…], the best match first: a commune health station before a hospital before a private clinic
KINDS = {
    "clinic": [(("clinic", "hospital", "doctors"), r"trạm y tế|trung tâm y tế"), (("hospital",), r"."), (("clinic",), r"phòng khám đa khoa")],
    "police": [(("police",), r"công an (phường|xã|thị trấn|p\.)"), (("police",), r"công an|đồn")],
    "pho": [(("restaurant", "fast_food", "food_court"), r"^(quán |tiệm )?phở\b")],
}


def rank(kind: str, tags: dict) -> int | None:
    """How well an OSM feature stands for `kind` (0 = best), None when it does not."""
    name = unicodedata.normalize("NFC", tags.get("name") or "").strip().lower()
    for i, (amenities, rx) in enumerate(KINDS[kind]):
        if name and tags.get("amenity") in amenities and re.search(rx, name):
            return i
    return None


def build() -> dict:
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    want = sorted({a for rows in KINDS.values() for am, _ in rows for a in am})
    rows = con.execute(f"select lon, lat, tags from feat where json_extract(tags, '$.amenity') in ({','.join('?' * len(want))})", want).fetchall()
    ky = R_EARTH_KM * 1000 * math.pi / 180
    scenes = {}
    for c in json.loads(MANIFEST.read_text())["cities"]:
        kx, lim, found = ky * math.cos(math.radians(c["lat"])), c["half_m"] - 60, {}
        for lon, lat, raw in rows:
            x, y = (lon - c["lon"]) * kx, (lat - c["lat"]) * ky
            if abs(x) > lim or abs(y) > lim:
                continue
            tags = json.loads(raw)
            for kind in KINDS:
                r = rank(kind, tags)
                if r is not None:
                    found.setdefault(kind, []).append((r + math.hypot(x, y) / 400, round(x), round(y), unicodedata.normalize("NFC", tags["name"]).strip()))
        scenes[c["id"]] = {k: [s[1:] for s in sorted(set(v))[:KEEP]] for k, v in sorted(found.items())}
    return {"version": 1, "osm_date": dict(con.execute("select k, v from meta"))["osm_date"], "sources": ["h3_osm_vietnam"],
            "rules": "[x, y, name] in scene metres; order: the kind of place first, then the distance to the scene's origin", "scenes": scenes}


if __name__ == "__main__":
    d = build()
    OUT.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n")
    n = {k: sum(k in s for s in d["scenes"].values()) for k in KINDS}
    print(f"{OUT.relative_to(ROOT)}: {len(d['scenes'])} scenes, with a site: {n}; {OUT.stat().st_size} bytes")
