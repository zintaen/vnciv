"""Large works that change streets (works.json: metro, bridges, widenings, clearance), each checked against the page of an authority or a newspaper.
Every entry: id, name, what, `area` [[lon, lat], ...] (its line, or its outline when the first point comes again), `wide` m to each side of the line,
`kinds` it touches (none: all), state planned | under way | open, `began` and `opened` (days: each is a change day of the streets it touches), `source` and
`read`, the day somebody last read that page. `approx`: true = the page names streets, the place was put in from the map."""
import json
import math
from pathlib import Path

from .measure.metres import scale

FILE = Path(__file__).with_name("works.json")
STATES = ("planned", "under way", "open")


def load():
    return json.loads(FILE.read_text(encoding="utf-8"))["works"]


def hit(w, p):
    """Is the place p [lon, lat] touched by the work?"""
    kx, ky = scale(p[1])
    P = [((x - p[0]) * kx, (y - p[1]) * ky) for x, y in w["area"]]
    if P[0] == P[-1] and len(P) > 3:
        odd = False
        for (x0, y0), (x1, y1) in zip(P, P[1:]):
            if (y0 > 0) != (y1 > 0) and x0 + (x1 - x0) * -y0 / (y1 - y0) > 0:
                odd = not odd
        if odd:
            return True
    for (x0, y0), (x1, y1) in zip(P, P[1:]):
        dx, dy = x1 - x0, y1 - y0
        t = max(0, min(1, -(x0 * dx + y0 * dy) / (dx * dx + dy * dy or 1)))
        if math.hypot(x0 + t * dx, y0 + t * dy) <= w.get("wide", 0):
            return True
    return False


def touched(D, w, step=2):
    """-> [(a0, a1, side or None)] of the street that lie in the work's area, looked at 6 m to each side of the axis"""
    from .check import lonlat
    n = int(D["length"] // step) + 1
    S = {s: [hit(w, lonlat(D, i * step, o)) for i in range(n)] for s, o in (("left", 6), ("right", -6))}
    R = []
    for side, on in ((None, [a and b for a, b in zip(*S.values())]), *((s, [a and not all(q[i] for q in S.values()) for i, a in enumerate(v)]) for s, v in S.items())):
        i = 0
        while i < n:
            j = i
            while j < n and on[j]:
                j += 1
            if j > i:
                R.append((i * step, min(D["length"], j * step), side))
            i = max(j, i + 1)
    return R


def lacking(D, W=None):
    """[(work, change day, a0, a1, side)] that the street's `changes` does not name yet; what is only planned has changed nothing."""
    have = {(c.get("work"), c.get("day")) for c in D.get("changes") or []}
    return [(w, day, *t) for w in (load() if W is None else W) for day in (w.get("began"), w.get("opened")) if day and w["state"] != "planned" and (w["id"], day) not in have for t in touched(D, w)]
