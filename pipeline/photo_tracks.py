"""Where people drove with a camera: positions of all Mapillary photos of a province, from the public vector tiles (positions only, no picture).

  uv run --no-project --with numpy --with mapbox-vector-tile python -m pipeline.photo_tracks osm.sqlite PROVINCE WORK   -> WORK/tiles/, WORK/tracks.npz

The key stays in its file (env VNCIV_MAPILLARY_KEY_FILE) ; this service takes it only in the address, which is never printed. Stops at the first refusal."""
import json
import math
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

Z = 14
URL = "https://tiles.mapillary.com/maps/vtp/mly1_computed_public/2/{}/{}/{}"


def tile(lon, lat):
    n = 2 ** Z
    return int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)


def main(db, prov, work):
    import mapbox_vector_tile as mvt
    T = Path(work) / "tiles"
    T.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    names = [p[1] for p in json.loads(c.execute("select v from meta where k='provinces'").fetchone()[0])]
    want = sorted({tile(*r) for r in c.execute("select lon,lat from feat where fam='road' and prov=?", (names.index(prov) + 1,))})
    key = Path(os.environ.get("VNCIV_MAPILLARY_KEY_FILE") or "~/.config/vnciv/mapillary_token").expanduser().read_text().strip()
    stop = []

    def get(t):
        f = T / "{}_{}.mvt".format(*t)
        if f.exists() or stop:
            return
        for k in range(4):
            try:
                q = urllib.request.Request(URL.format(Z, *t) + "?access_token=" + key, headers={"User-Agent": "generic-client/1.0"})
                f.write_bytes(urllib.request.urlopen(q, timeout=60).read())
                return
            except urllib.error.HTTPError as e:
                if e.code in (401, 403, 429):
                    stop.append(e.code)
                    return
                if e.code == 404:
                    f.write_bytes(b"")
                    return
            except OSError:
                pass
            time.sleep(2 ** k)
    with ThreadPoolExecutor(4) as p:
        list(p.map(get, want))
    if stop:
        sys.exit(f"refused with {stop[0]}: stopped, nothing more is asked")
    P, S = [], {}
    for f in sorted(T.glob("*.mvt")):
        b = f.read_bytes()
        if not b:
            continue
        x, y = map(int, f.stem.split("_"))
        L = mvt.decode(b, default_options={"y_coord_down": True}).get("image") or dict(features=[], extent=4096)
        for g in L["features"]:
            u, v = g["geometry"]["coordinates"]
            q = g["properties"]
            lon = (x + u / L["extent"]) / 2 ** Z * 360 - 180
            lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + v / L["extent"]) / 2 ** Z))))
            P.append((lon, lat, q.get("captured_at") or 0, S.setdefault(q.get("sequence_id"), len(S))))
    A = np.array(P, float).reshape(-1, 4)
    A = A[np.lexsort((A[:, 2], A[:, 3]))]
    np.savez_compressed(Path(work) / "tracks.npz", at=A[:, :2], t=A[:, 2].astype(np.int64), seq=A[:, 3].astype(np.int32))
    print(len(want), "tiles,", len(A), "photos in", len(S), "drives")


if __name__ == "__main__":
    main(*sys.argv[1:4])
