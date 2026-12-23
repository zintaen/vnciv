"""Hidden triangles of a vehicle get their own patch each in the atlas (tools/blender/photoreal/project_6view.py)."""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools" / "blender" / "photoreal"))


class VehicleProjection(unittest.TestCase):
    def test_hidden_patches_stay_in_their_rect_without_overlap(self):
        import project_6view as p6

        rng = np.random.default_rng(1)
        quads = 40
        pts, tris, facing = [], [], []
        for q in range(quads):  # loose walls of all sizes, turned to every view
            view = q % 6
            ax = {0: (0, 1), 1: (0, 1), 2: (2, 1), 3: (2, 1), 4: (2, 0), 5: (2, 0)}[view]
            corner = np.tile(rng.uniform(-2, 2, 3), (4, 1))
            w, h = rng.uniform(0.05, 2.0, 2)
            corner[[1, 2], ax[0]] += w
            corner[[2, 3], ax[1]] += h
            base = 4 * q
            for t in ((0, 1, 2), (0, 2, 3)):
                pts.append(corner[list(t)])
                tris.append([base + i for i in t])
                facing.append(view)
        rect = (0.685, 0.985, 0.015, 0.325)
        uv = p6._pack_hidden_tris(np.array(pts), np.array(tris), np.array(facing), rect).reshape(quads, 6, 2)
        lo, hi = uv.min(axis=1), uv.max(axis=1)
        assert (lo[:, 0] >= rect[0] - 1e-5).all() and (hi[:, 0] <= rect[1] + 1e-5).all()
        assert (lo[:, 1] >= rect[2] - 1e-5).all() and (hi[:, 1] <= rect[3] + 1e-5).all()
        assert (hi - lo > 1e-4).all()  # no wall collapses to a line
        for i in range(quads):
            for j in range(i):
                assert (lo[i] >= hi[j] - 1e-6).any() or (lo[j] >= hi[i] - 1e-6).any(), (i, j)

    def test_leaf_nodes_scale_evenly_so_normals_stay_true(self):
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools" / "blender"))
        import chars_glb

        g = chars_glb.GLB()
        corners = [(0, 0, 0), (2, 0, 0), (0, 0.1, 0.5)]
        g.leaf({"name": "door", "loops": [(p, (0, 1, 0), (1, 1, 1, 1)) for p in corners], "tris": [(0, 1, 2)]}, None)
        assert len(set(g.nodes[0]["scale"])) == 1

    def test_a_cubs_white_leg_shield_counts_and_the_backdrop_does_not(self):
        import project_6view as p6

        img = np.zeros((100, 100, 4), dtype=np.float32)
        img[:, :, :3] = 1.0  # white studio backdrop, transparent
        img[20:90, 30:70] = (0.1, 0.2, 0.4, 1.0)
        assert p6._white_panel_share(img) == 0.0
        img[45:75, 40:55, :3] = 0.9
        assert p6._white_panel_share(img) > 0.12

    def test_a_truck_wall_keeps_its_own_colour_next_to_a_dark_cab_edge(self):
        import project_6view as p6

        y, z = (a.ravel() for a in np.meshgrid(np.linspace(0.6, 2.4, 60), np.linspace(-0.9, 0.9, 60)))
        pts = np.stack([np.full_like(y, 1.0), y, z], axis=1).astype(np.float32)
        nrms = np.tile(np.array([[1.0, 0.0, 0.0]], dtype=np.float32), (len(pts), 1))
        rgb = np.full((len(pts), 3), 0.8, dtype=np.float32)
        rgb[(y > 1.2) & (y < 1.3)] = 0.05  # the cab's roof line, wrongly taken for the wall
        fill = p6._nearest_seen_rgb(pts, nrms, rgb, y > 1.2, y <= 1.2, walls=True)
        assert np.abs(fill - 0.8).max() < 0.01
