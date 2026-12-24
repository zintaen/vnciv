"""A shape made from a six-view sheet (run_hy3d_mv.py) gets the sheet's own colours, per vertex: each view is laid over the
shape's outline and gives the vertices that face it and that it sees; what no view sees takes its nearest seen neighbours'.

  python tools/blender/photoreal/sheet_color.py SHAPE.glb VIEWS_DIR OUT.glb [--shave]     # VIEWS_DIR: crop_6view.py's front.png …

OUT has POSITION and COLOR_0 (linear); tools/blender/integrate_entities.py reads it. Vertex colours, not a texture: the
animals are drawn from vertex-colour packs, and the dense shape (> 100k vertices) holds the sheet's detail."""
import sys
from pathlib import Path

import numpy as np

np.seterr(all="ignore")  # (Accelerate raises false matmul warnings on macOS)
# view: (toward the viewer, image right, image up); +x the animal's left, +y up, +z ahead; TOP and BOTTOM have the head to the left
VIEWS = {"front": ((0, 0, 1), (1, 0, 0), (0, 1, 0)), "rear": ((0, 0, -1), (-1, 0, 0), (0, 1, 0)),
         "left": ((1, 0, 0), (0, 0, -1), (0, 1, 0)), "right": ((-1, 0, 0), (0, 0, 1), (0, 1, 0)),
         "top": ((0, 1, 0), (0, 0, -1), (-1, 0, 0)), "bottom": ((0, -1, 0), (0, 0, -1), (1, 0, 0))}


LOW = .3  # the upright views are laid over the body above this height: a tail on the ground lies one way in the sheet, another in the shape


def color(V, F, N, views):
    """V, F, N: the shape; views {name: RGBA float array} → (linear rgb per vertex, which were seen)."""
    from scipy.ndimage import binary_erosion, maximum_filter
    from scipy.spatial import cKDTree
    span, acc, sw, n = np.ptp(V, axis=0).max(), np.zeros((len(V), 3)), np.zeros(len(V)), 360
    P = np.vstack([V, V[F].mean(1)])
    for k, im in views.items():
        d, r, u = (np.array(q, float) for q in VIEWS[k])
        a = im[..., 3] > .5
        ys, xs = np.nonzero(a)
        x, y, z = V @ r, V @ u, V @ d
        q, t = (y > y.min() + LOW * np.ptp(y), ys < ys.max() - LOW * np.ptp(ys)) if k not in ("top", "bottom") else (y == y, ys == ys)
        px = xs[t].min() + (x - x[q].min()) / np.ptp(x[q]) * np.ptp(xs[t])
        py = ys.max() - (y - y.min()) / np.ptp(y) * np.ptp(ys)
        Z = np.full((n + 2, n + 2), -1e9)  # what it sees: the nearest surface per cell of a depth picture

        def cell(s, t, x0=x.min(), y0=y.min()):
            return ((s - x0) / span * n).astype(int), ((t - y0) / span * n).astype(int)
        np.maximum.at(Z, cell(P @ r, P @ u), P @ d)
        near = z > maximum_filter(Z, 3)[cell(x, y)] - .02 * span
        i, j = np.clip(py.round().astype(int), 0, a.shape[0] - 1), np.clip(px.round().astype(int), 0, a.shape[1] - 1)
        w = np.clip(N @ d, 0, 1) ** 5 * near * binary_erosion(a, iterations=4)[i, j] * (.4 if k in ("top", "bottom") else 1)
        acc += w[:, None] * im[i, j, :3] ** 2.2
        sw += w
    seen = sw > .01
    C = acc / np.maximum(sw, 1e-9)[:, None]
    C[~seen] = C[seen][cKDTree(V[seen]).query(V[~seen], k=12)[1]].mean(1)
    return C, seen


def shave(V, N, thin=.011):
    """A cat's whiskers come out as twigs: what is that thin round the muzzle (the ears are above it) falls back onto the cheek."""
    from scipy.spatial import cKDTree
    span, y = np.ptp(V, axis=0).max(), (V[:, 1] - V[:, 1].min()) / np.ptp(V[:, 1])
    at = np.flatnonzero((V[:, 2] > V[:, 2].max() - .2 * span) & (y > .35) & (y < .82))
    t = cKDTree(V[at])
    back = np.array([(N[at[q]] @ N[j] < -.5).any() for j, q in zip(at, t.query_ball_point(V[at], thin * span))])  # (its far side is near)
    strand = np.array([back[q].mean() > .5 for q in t.query_ball_point(V[at], thin * span)])
    V[at[strand]] = V[at[~strand]][cKDTree(V[at[~strand]]).query(V[at[strand]])[1]]
    print(f"{strand.mean():.0%} of the muzzle was whiskers")


def main(shape, views, out, *how):
    import trimesh
    from PIL import Image
    m = trimesh.load(shape, force="mesh", process=True)
    im = {k: np.asarray(Image.open(p).convert("RGBA"), float) / 255 for k in VIEWS if (p := Path(views) / f"{k}.png").exists()}
    if "front" in im:  # (the shape comes out broader or thinner than drawn: as wide for its height as the front view)
        ys, xs = np.nonzero(im["front"][..., 3] > .5)
        y = np.ptp(m.vertices[:, 1])
        x = np.ptp(m.vertices[m.vertices[:, 1] > m.vertices[:, 1].min() + LOW * y][:, 0])
        m.apply_scale([np.clip(np.ptp(xs[ys < ys.max() - LOW * np.ptp(ys)]) / np.ptp(ys) * y / x, .7, 1.3), 1, 1])
    if "--shave" in how:
        shave(m.vertices, np.asarray(m.vertex_normals))
        m = trimesh.Trimesh(m.vertices, m.faces, process=True)
    C, seen = color(np.asarray(m.vertices), np.asarray(m.faces), np.asarray(m.vertex_normals), im)
    q = trimesh.Trimesh(m.vertices, m.faces, process=False, vertex_colors=(np.c_[np.clip(C, 0, 1), np.ones(len(C))] * 255).round().astype(np.uint8))
    q.export(out)
    print(f"{out}: {len(C)} vertices, {seen.mean():.0%} seen by a view, size {np.ptp(m.vertices, axis=0).round(3)}")


if __name__ == "__main__":
    main(*sys.argv[1:])
