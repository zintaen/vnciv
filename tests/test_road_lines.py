"""One road, one line: the role-play draws a street from the scene file, the traffic drives it on the road file
(web/data/core/roads). In every scene laid out in true metres the two stay within APART of each other."""
import json
import unittest
from pathlib import Path

import numpy as np

from pipeline.build.game_city import present_scenes
from pipeline.geo import TRUE_FRAME, scene_scale

WEB = Path(__file__).parents[1] / "web" / "data"
APART = 0.5  # m: the true-positions gate's
TUNNEL = 16  # (core_roads.F_TUNNEL: a tunnel of 300 m and more is driven and not drawn, game_city.py)


def samples(S, H):
    """Segments [x0, y0, x1, y1] → a point every metre of them inside the square."""
    out = [np.zeros((0, 2))]
    for x0, y0, x1, y1 in S:
        n = max(1, int(np.hypot(x1 - x0, y1 - y0)))
        t = (np.arange(n) + .5) / n
        out.append(np.stack([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t], 1))
    P = np.concatenate(out)
    return P[(np.abs(P) <= H).all(1)]


def away(P, S):
    """Each point's distance from the nearest of the segments."""
    a, e = S[:, :2], S[:, 2:] - S[:, :2]
    L = np.maximum((e * e).sum(1), 1e-9)
    d = np.zeros(len(P))
    for i in range(0, len(P), 256):
        p = P[i:i + 256]
        near = ((np.minimum(a, a + e) <= p.max(0) + 20) & (np.maximum(a, a + e) >= p.min(0) - 20)).all(1)
        w = p[:, None] - a[near][None]
        t = np.clip((w * e[near][None]).sum(2) / L[near], 0, 1)
        d[i:i + 256] = np.sqrt(((w - t[..., None] * e[near][None]) ** 2).sum(2)).min(1, initial=20.0)
    return d


def segments(lines):
    A = [np.array(p, float).reshape(-1, 2) for p in lines]
    return np.concatenate([np.zeros((0, 4))] + [np.hstack([a[:-1], a[1:]]) for a in A if len(a) > 1])


def parted(scene, core, measured=()):
    """→ (points of the drawn rows, points of the driven edges) farther than APART from the other file's lines. measured:
    [(x, y, r)] m: a street measured from photos is drawn from its own measure, not from the scene's row."""
    N = core["nodes"]
    drawn = [r[1:] for r in scene["roads"]]
    top = max((r[0] for r in scene["roads"]), default=0)
    both = [[N[2 * e[0]], N[2 * e[0] + 1], *e[3:], N[2 * e[1]], N[2 * e[1] + 1]] for e in core["edges"]]
    driven = [c for c, e in zip(both, core["edges"]) if core["ways"][e[2]][1] <= top and not core["ways"][e[2]][2] & TUNNEL]
    out = []
    for mine, theirs in ((drawn, both), (driven, drawn)):
        # (the square's own edge is no road: a lane grazing it is cut a metre apart by the two files' 0.1 m rounding)
        P = samples(segments(mine), scene["half_m"] - APART)
        for x, y, r in measured:
            P = P[np.hypot(P[:, 0] - x, P[:, 1] - y) > r]
        P = P[np.lexsort((P[:, 0], P[:, 1] // 40))]  # (neighbours together: each block looks at few segments)
        out.append(P[away(P, segments(theirs)) > APART])
    return out


class OneRoadOneLine(unittest.TestCase):
    def test_true_scenes(self):
        streets = json.loads((WEB / "game" / "measured" / "index.json").read_text())["streets"]
        scenes = present_scenes()  # (the squares not in web/data are in the local archive)
        for sid in sorted(TRUE_FRAME):
            with self.subTest(sid):
                scene = scenes.get(sid)
                if scene is None:
                    self.skipTest("no local scene archive")
                core = json.loads((WEB / "core/roads" / f"{sid}.json").read_text())
                if not core["edges"]:
                    continue  # nothing is driven there, so there is no second line (the islands: none in the extract)
                o = scene["origin"]
                kx, ky = scene_scale(sid, o["lat"])
                measured = [((lon - o["lon"]) * kx, (lat - o["lat"]) * ky, r) for lon, lat, r in (v[:3] for v in streets.values())]
                drawn, driven = parted(scene, core, measured)
                self.assertEqual((len(drawn), len(driven)), (0, 0), f"first: {drawn[:3].round(1).tolist()} {driven[:3].round(1).tolist()}")

    def test_it_sees_a_parting(self):
        scene = dict(half_m=50, roads=[[4, 0, 0, 40, 0]])
        core = dict(nodes=[0, 0, 40, 0], edges=[[0, 1, 0]], ways=[[1, 4, 0]])
        self.assertEqual([len(p) for p in parted(scene, core)], [0, 0])
        core["nodes"] = [0, 1, 40, 1]
        self.assertEqual([len(p) for p in parted(scene, core)], [40, 40])


class Room(unittest.TestCase):
    def test_every_room_names_an_edge(self):  # (a tool a step behind the road decoder wrote {"undefined": dm})
        for f in sorted((WEB / "core" / "roads").glob("*.json")):
            d = json.loads(f.read_text())
            if "edges" not in d:
                continue
            with self.subTest(f.stem):
                self.assertIn("room", d, "core_roads ends with tools/lane_room.mjs")
                self.assertEqual([k for k in d["room"] if not (k.isdigit() and int(k) < len(d["edges"]))], [])

if __name__ == "__main__":
    unittest.main()
