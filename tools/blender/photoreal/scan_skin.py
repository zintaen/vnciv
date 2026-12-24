"""An image-to-3D scan (TRELLIS) as one closed skin with its coat on the vertices: such a scan is a single surface with holes,
frayed tips and crumbs. A Poisson surface through its points closes them all; each vertex takes the scan's colour beside it.

  python tools/blender/photoreal/scan_skin.py SCAN.glb OUT.glb [--floor]     # --floor: drop the photo's white floor flakes

OUT (POSITION, COLOR_0 linear) is read by tools/blender/integrate_entities.py like a sheet's shape (sheet_color.py)."""
import sys

import numpy as np


def main(src, out, floor=False):
    import pymeshlab
    import trimesh
    from scipy.spatial import cKDTree
    m = trimesh.load(src, force="mesh", process=False)
    im = np.asarray(m.visual.material.baseColorTexture.convert("RGB"), float) / 255
    h, w = im.shape[:2]
    uv = m.visual.uv
    C = im[((1 - uv[:, 1]) * h).astype(int) % h, (uv[:, 0] * w).astype(int) % w] ** 2.2
    V, F = np.asarray(m.vertices), np.asarray(m.faces)
    _, ix = np.unique(np.round(V * 1e4).astype(int), axis=0, return_inverse=True)
    ix = ix.ravel()
    n = ix.max() + 1
    cnt = np.maximum(np.bincount(ix, minlength=n), 1)[:, None]
    P, K = np.zeros((n, 3)), np.zeros((n, 3))
    np.add.at(P, ix, V)
    np.add.at(K, ix, C)
    P, K, F = P / cnt, K / cnt, ix[F]
    F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
    if floor:
        top = P[:, 1].min() + .025 * np.ptp(P, axis=0).max()
        F = F[~((P[F][:, :, 1].max(1) < top) & ((K[F].min(2) ** (1 / 2.2)).mean(1) > .62))]
    q = trimesh.Trimesh(P, F, process=False)
    part = trimesh.graph.connected_component_labels(q.face_adjacency, node_count=len(F))
    F = F[np.bincount(part)[part] > .02 * len(F)]  # (crumbs)
    used = np.unique(F)
    ms = pymeshlab.MeshSet()
    q = trimesh.Trimesh(P, F, process=False)
    ms.add_mesh(pymeshlab.Mesh(P[used], v_normals_matrix=q.vertex_normals[used]))
    ms.generate_surface_reconstruction_screened_poisson(depth=8, samplespernode=1.5, pointweight=4, preclean=True, threads=1)
    r = ms.current_mesh()
    V2, F2 = r.vertex_matrix(), r.face_matrix()
    d, near = cKDTree(P[used]).query(V2, k=6)
    K2 = np.median(K[used][near], axis=1)
    q = trimesh.Trimesh(V2, F2, process=False, vertex_colors=(np.c_[np.clip(K2, 0, 1), np.ones(len(K2))] * 255).round().astype(np.uint8))
    big = max(q.split(only_watertight=False), key=lambda s: len(s.faces))
    big.export(out)
    print(f"{out}: {len(big.vertices)} vertices, closed {big.is_watertight}, farthest from the scan {d[:, 0].max() / np.ptp(P, axis=0).max():.3f} of its length")


if __name__ == "__main__":
    main(*sys.argv[1:3], floor="--floor" in sys.argv)
