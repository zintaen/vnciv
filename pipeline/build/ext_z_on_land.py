"""The last word on where a land thing stands (named to run after every ext_*): a park, a beach, a relic, a dish or a
commune's name whose point its source gives in the middle of a bay, a lake or a river stands on the nearest dry land.

What the map draws as water is asked, not a list of names: the true coast (coast2d_10, islands2d, islands2d_big) and
OpenStreetMap's water areas (data/shores). Points OpenStreetMap maps one by one (temples, schools, dams) are left: an
islet's temple stands where it is. Things of the water itself (a bay, a lagoon, a marine reserve, a sea battle) stay.
`python -m pipeline.build.ext_z_on_land` does it to the published files alone; tests/test_on_land.py holds them to it."""
from __future__ import annotations

import json
import re

import numpy as np

from ..fetch import ROOT
from ..store import load_web, write_web
from .common import World

M = 1 / 200  # map units a metre
REACH_M, DEEP_M, MAIN = 5000, 25, 25.0  # searched so far; DEEP_M: a point nearer than this to the bank is left; MAIN: a park of the sea goes to an island of 1 km² or more (map units²)
WATER = re.compile(r"^(Vịnh|Đầm|Phá|Hồ|Bàu|Cửa|Cầu|Thác|Bến|Hải chiến|Trận Cửa|Trận Rạch|Tàu|Lễ hội đầm|Chiến tranh Tống|Đột kích|Xung đột|Trận cảng)\b|biển|ngập (nước|mặn)|^(Kênh|Chợ nổi|Cù Lao Rùa|Đôi bờ)|Thác", re.I)
# file → [(path to the rows, the point's inset in metres, land of MAIN size only)]
WHAT = {
    "wonders.json": [("wonders", 100, True)],
    "wildlife.json": [("sites", 100, True)],
    "poi.json": [("points.beach", 15, False), ("points.protected", 100, False)],
    "relics.json": [("relics", 40, False)],
    "sacred_relics.json": [("rows", 40, False), ("special_placed", 40, False)],
    "sacred_quotes.json": [("beaches", 40, False)],
    "regions.json": [("items", 40, False)],
    "seasons.json": [("sights", 40, False)],
    "geo.json": [("battles", 40, False)],
    "communes.json": [("communes", 40, False)],
}


def rings(name, key):
    d = load_web(name)
    return [np.cumsum(np.array(o["p"], np.int64).reshape(-1, 2), axis=0) / d["q"] for o in d[key]]


class Water:
    """wet(points, main) for the drawn sea, lakes and rivers."""

    def __init__(self):
        land = rings("islands2d.json", "islands") + rings("islands2d_big.json", "islands")
        for c in rings("coast2d_10.json", "chains"):  # (closed over the north-west, where the land goes on)
            land.append(np.vstack([c, [[c[-1, 0], -500], [-500, -500], [-500, c[0, 1]]]]))
        area = lambda r: abs(np.dot(r[:, 0], np.roll(r[:, 1], 1)) - np.dot(r[:, 1], np.roll(r[:, 0], 1))) / 2
        self.land = [(r, r.min(0), r.max(0), area(r)) for r in land]
        self.lakes = {}

    def lake(self, X, Y):
        if (X, Y) not in self.lakes:
            f, out = ROOT / f"web/data/shores/{X}_{Y}.json", []
            if f.exists():
                d = json.loads(f.read_text())
                for a in d["water"]:
                    rs = [np.cumsum(np.array(r, np.int64).reshape(-1, 2), axis=0) / d["q"] + (X * 256, Y * 256) for r in a]
                    v = np.vstack(rs)
                    out.append((rs, v.min(0), v.max(0)))
            self.lakes[X, Y] = out
        return self.lakes[X, Y]

    def wet(self, p, main=False):
        """p (n, 2) → which are on water; main: small islets count as water too."""
        lo, hi = p.min(0), p.max(0)
        near = lambda a, b: (a <= hi).all() and (b >= lo).all()
        dry = np.zeros(len(p), bool)
        for r, a, b, km in self.land:
            if near(a, b) and (km >= MAIN or not main):
                dry |= inside(r, p)
        wet = ~dry
        for X in range(int(lo[0] // 256), int(hi[0] // 256) + 1):
            for Y in range(int(lo[1] // 256), int(hi[1] // 256) + 1):
                for rs, a, b in self.lake(X, Y):
                    if near(a, b):
                        wet |= np.logical_xor.reduce([inside(r, p) for r in rs])
        return wet

    def land_at(self, x, y, inset, main=False):
        """The nearest point with dry land all round it at `inset` metres, or None within REACH_M."""
        t = np.arange(24) * np.pi / 12
        ring = np.c_[np.cos(t), np.sin(t)]
        around = np.vstack([[[0, 0]], ring[::4]]) * inset * M
        for r in np.r_[np.arange(20, 400, 20), np.arange(400, REACH_M, 50)]:
            c = ring * r * M + (x, y)
            ok = ~self.wet((c[:, None] + around).reshape(-1, 2), main).reshape(len(c), -1).any(1)
            if ok.any():
                return c[ok.argmax()]
        return None


def inside(r, p):
    a, b = r, np.roll(r, -1, axis=0)
    k = (np.minimum(a[:, 1], b[:, 1]) <= p[:, 1].max()) & (np.maximum(a[:, 1], b[:, 1]) >= p[:, 1].min())
    a, b = a[k], b[k]
    x, y = p[:, :1], p[:, 1:]
    cross = (a[:, 1] > y) != (b[:, 1] > y)
    dy = np.where(b[:, 1] == a[:, 1], 1, b[:, 1] - a[:, 1])
    return (np.count_nonzero(cross & (a[:, 0] + (y - a[:, 1]) * (b[:, 0] - a[:, 0]) / dy > x), axis=1) % 2).astype(bool)


def rows(doc, path):
    for k in path.split("."):
        doc = doc[k]
    return doc


def read(o):
    """(x, y, name) of a row, an object or a list by columns."""
    if isinstance(o, dict):
        return o.get("x"), o.get("y"), o.get("name") or o.get("vi") or o.get("n") or ""
    return o[0], o[1], o[2] or ""


def off_land(water, doc, path):
    """The rows of land things that stand on water → [(row, x, y, name)]."""
    out = []
    for o in rows(doc, path):
        x, y, name = read(o)
        if x is None or WATER.search(name) or name in ("Hoàng Sa", "Trường Sa"):  # (the archipelagos' names stand over their islands)
            continue
        d = DEEP_M * M
        if water.wet(np.array([[x, y], [x + d, y], [x - d, y], [x, y + d], [x, y - d]], float)).all():
            out.append((o, x, y, name))
    return out


def build():
    water, W = Water(), World()
    for f, what in WHAT.items():
        doc, n = load_web(f), 0
        for path, inset, main in what:
            for o, x, y, name in off_land(water, doc, path):
                q = water.land_at(x, y, inset, main)
                if q is None:
                    print(f"    {f} {name}: no land within {REACH_M} m, left")
                    continue
                a, b = ("x", "y") if isinstance(o, dict) else (0, 1)
                o[a], o[b], n = round(float(q[0]), 1), round(float(q[1]), 1), n + 1
                if isinstance(o, dict) and "lon" in o:
                    o["lon"], o["lat"] = (round(v, 5) for v in W.proj.inverse(o["x"], o["y"]))
                print(f"    {f} {name}: {np.hypot(q[0] - x, q[1] - y) / M:.0f} m")
        if n:
            write_web(f, doc)


if __name__ == "__main__":
    build()
