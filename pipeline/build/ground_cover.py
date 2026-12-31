"""What the ground of a street square is, by OpenStreetMap: `cover` of game_streets.py's tiles (owner 2026-12-25: a city must not
read as built in a desert: grass where it is green, paved yards grey, bare earth only where the map says so)."""
import json
import math
import sqlite3

import numpy as np

KINDS = ["park", "grass", "wood", "pitch", "court", "track", "cemetery", "farm", "paved", "bare", "sand", "scrub"]
HARD = {"tennis", "basketball", "volleyball", "badminton", "skateboard", "skating", "pickleball", "futsal", "handball", "multi", "table_tennis", "netball"}
_BY = {("leisure", k): v for k, v in dict(park="park", garden="park", dog_park="park", nature_reserve="wood", golf_course="grass", track="track",
                                          playground="paved", sports_centre="paved", stadium="paved", swimming_pool=None).items()}
_BY |= {("landuse", k): v for k, v in dict(grass="grass", recreation_ground="grass", village_green="grass", flowerbed="grass", meadow="grass", greenfield="grass",
                                           forest="wood", orchard="wood", cemetery="cemetery", farmland="farm", farmyard="paved", construction="bare", brownfield="bare",
                                           landfill="bare", quarry="bare", industrial="paved", commercial="paved", retail="paved", garages="paved").items()}
_BY |= {("natural", k): v for k, v in dict(grassland="grass", heath="scrub", scrub="scrub", wood="wood", sand="sand", beach="sand", shoal="sand", bare_rock="bare").items()}
_BY |= {("amenity", k): v for k, v in dict(grave_yard="cemetery", parking="paved", motorcycle_parking="paved", fuel="paved", marketplace="paved", school="paved",
                                           kindergarten="paved", bus_station="paved").items()}
_BY |= {("place", "square"): "paved"}


def kind_of(tags, m2=1e9):
    """An area's surface (KINDS) by its tags, or None: they say nothing of the ground."""
    if tags.get("leisure") == "pitch":
        hard = set(tags.get("sport", "").split(";")) & HARD or tags.get("surface") in ("asphalt", "concrete", "acrylic", "paved", "hard", "tartan")
        return "court" if hard or (not tags.get("sport") and m2 < 1500) else "pitch"
    if tags.get("surface") in ("sand", "earth", "dirt", "ground") and tags.get("leisure") == "playground":
        return "bare"
    for k in ("leisure", "natural", "landuse", "amenity", "place"):
        if (k, tags.get(k)) in _BY:
            return _BY[k, tags[k]]
    return None


GREENS = {KINDS.index(k) for k in ("park", "grass", "wood", "cemetery", "scrub")}
PATHS = dict(footway=2.5, path=2, pedestrian=5, cycleway=2.5, steps=2.5)  # m


def read(want):
    """The store's areas over the tiles `want` → ([(m², kind, [rings in map units])], {tile: [index]}, {tile: [(width m, line)]}),
    the largest first; the lines: the footways of the tiles that hold something green."""
    from .game_far import CHUNK, osm_box
    from .game_streets import M, SIDE
    from .osm_full import STORE
    if not STORE.exists() or not want:
        return [], {}, {}
    db, rows, by, paths, parts = sqlite3.connect(f"file:{STORE}?mode=ro", uri=True), [], {}, {}, {}
    for k in want:  # (a chunk of the store at a time: osm_box knows no more than one, a whole province once got the first one's ground only)
        parts.setdefault((k[0] // CHUNK, k[1] // CHUNK), set()).add(k)
    for part in (parts[c] for c in sorted(parts)):
        _read(db, part, rows, by, paths, osm_box, M, SIDE)
    return rows, by, paths


def _read(db, want, rows, by, paths, osm_box, M, SIDE):
    """The part of read() in one chunk of the store: its areas after `rows`, its tiles into `by` and `paths`."""
    xs, ys, got = [k[0] for k in want], [k[1] for k in want], []
    for _, kind, tags, rings in osm_box(db, min(xs) * SIDE, min(ys) * SIDE, (max(xs) + 1) * SIDE, (max(ys) + 1) * SIDE, ("landuse", "amenity", "worship", "tourism", "market")):
        if kind not in ("a", "m") or str(tags.get("layer", "0")).startswith("-") or "building" in tags:
            continue
        area = lambda r: abs(float((r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1]).sum())) / 2 * M * M  # noqa: E731
        rings = [r for r in rings if len(r) > 2]
        m2 = max((area(r) for r in rings), default=0)
        k = kind_of(tags, m2)
        if k and m2 >= 30:
            got.append((m2, KINDS.index(k), rings))
    got.sort(key=lambda r: -r[0])  # (a pitch in a park lies over the park)
    base = len(rows)
    rows += got
    for i, (_, _, rings) in enumerate(got, base):
        lo, hi = np.min([r.min(0) for r in rings], 0) / SIDE, np.max([r.max(0) for r in rings], 0) / SIDE
        for x in range(math.floor(lo[0]), math.floor(hi[0]) + 1):
            for y in range(math.floor(lo[1]), math.floor(hi[1]) + 1):
                if (x, y) in want:
                    by.setdefault((x, y), []).append(i)
    green = {t for t in want if any(rows[i][1] in GREENS for i in by.get(t, ()))}
    if green:
        gx, gy = [k[0] for k in green], [k[1] for k in green]
        for _, _, tags, rings in osm_box(db, min(gx) * SIDE, min(gy) * SIDE, (max(gx) + 1) * SIDE, (max(gy) + 1) * SIDE, ("road",)):
            if tags.get("highway") in PATHS and tags.get("tunnel") != "yes" and tags.get("area") != "yes" and tags.get("footway") not in ("sidewalk", "crossing"):
                for r in rings:
                    for t in {(math.floor(x / SIDE), math.floor(y / SIDE)) for x, y in r} & green:
                        paths.setdefault(t, []).append((PATHS[tags["highway"]], r))


def tile_paths(cover, key, local, clip_line, simplify_line, H):
    """The footways of a tile that has something green: [width m, x, y, …]."""
    out = []
    for w, r in cover[2].get(key, ()):
        for piece in clip_line(list(zip(*local(*key, r[:, 0], r[:, 1]))), H):
            s = simplify_line(piece, 0.7)
            if s:
                out.append([w] + [v for p in s for v in p])
    return out


def tile_rows(cover, key, local, clip, simplify, H):
    """A tile's rows [kind, ring, ring…] (tile metres, even-odd: a ring in a ring is a hole)."""
    rows, by, _ = cover
    out = []
    for i in by.get(key, ()):
        _, kind, rings = rows[i]
        got = []
        for r in rings:
            X, Y = local(*key, r[:, 0], r[:, 1])
            q = clip(list(zip(X, Y)), H)
            q = simplify(q, 1.0) if len(q) > 2 else None
            if q:
                got.append([v for p in q for v in p])
        if got:
            out.append([kind, *got])
    return out


if __name__ == "__main__":
    for t, m2, k in (({"leisure": "pitch", "sport": "soccer"}, 6000, "pitch"), ({"leisure": "pitch", "sport": "tennis"}, 250, "court"), ({"leisure": "park", "landuse": "retail"}, 9e4, "park"),
                     ({"landuse": "residential"}, 9e4, None), ({"natural": "beach"}, 900, "sand"), ({"natural": "scrub"}, 900, "scrub"), ({"natural": "heath"}, 900, "scrub")):
        assert kind_of(t, m2) == k, (t, kind_of(t, m2))
    print("ok", json.dumps(KINDS))
