"""What a picture shows of a built model and its mesh does not say: faces that lie in one plane over each other (they
flicker, z-fighting) and parts that touch nothing (they float). Reads the shipped packs, needs numpy only.

    uv run --with numpy python tools/blender/surface_audit.py                    # every landmark pack (lma-*)
    uv run --with numpy python tools/blender/surface_audit.py lma-hcm-ubnd nhaong --list 10

audit_kit.py runs the same two checks on what it builds.
fights: pairs of triangles that face the same way, less than GAP apart, share more than AREA, do not look the same and
can be seen (a ray leaves the model from there); pairs that look the same or are hidden are counted apart.
loose: groups of parts more than TOUCH from the ground and from every part that stands on it, and going through none."""
import argparse
import gzip
import sys
from pathlib import Path

import numpy as np

GAP, AREA, TOUCH = 0.004, 0.004, 0.03  # m, m2, m
GAPS = (0.06, 0.12, 0.25, 0.5, 1.0, 2.0, 4.0)


def _clip(p, q):
    """The area two triangles (3x2, counter-clockwise) share."""
    out = [tuple(x) for x in p]
    for i in range(3):
        ax, ay = q[i]; bx, by = q[(i + 1) % 3]
        side = lambda v, ax=ax, ay=ay, bx=bx, by=by: (bx - ax) * (v[1] - ay) - (by - ay) * (v[0] - ax)  # noqa: E731
        src, out = out, []
        for k, v in enumerate(src):
            w = src[k - 1]; sv, sw = side(v), side(w)
            if (sv >= 0) != (sw >= 0):
                t = sw / (sw - sv); out.append((w[0] + (v[0] - w[0]) * t, w[1] + (v[1] - w[1]) * t))
            if sv >= 0:
                out.append(v)
        if len(out) < 3:
            return 0.0, None
    a = sum(out[k - 1][0] * out[k][1] - out[k][0] * out[k - 1][1] for k in range(len(out))) / 2
    return a, np.mean(out, axis=0)


def _free(P, o, n):
    """Whether light from outside reaches the point o on a face with normal n: some ray of a small fan leaves the model."""
    t = np.cross(n, [0, 1, 0] if abs(n[1]) < 0.9 else [1, 0, 0]); t /= np.linalg.norm(t); b = np.cross(n, t)
    e1, e2 = P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]
    for r in (0.0, 0.7, 1.4):
        for a in ([0] if not r else np.arange(6) * np.pi / 3 + r):
            d = n + r * (np.cos(a) * t + np.sin(a) * b); d /= np.linalg.norm(d)
            h = np.cross(d, e2); det = np.einsum("ij,ij->i", e1, h); ok = np.abs(det) > 1e-12; f = 1 / np.where(ok, det, 1)
            s = o + n * 0.006 - P[:, 0]; u = f * np.einsum("ij,ij->i", s, h); q = np.cross(s, e1); v = f * (q @ d); dist = f * np.einsum("ij,ij->i", e2, q)
            if not np.any(ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (dist > 1e-4)):
                return True
    return False


def fights(P, look, skip=None):
    """P: (n, 3, 3) metres; look: per triangle, anything comparable that says how it looks; skip: triangles left out (leaf
    cards). -> [(i, j, area, point)] seen, and how many look the same or lie hidden."""
    N = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); A = np.linalg.norm(N, axis=1); good = A > 2 * AREA
    good &= ~((N[:, 1] < -0.9 * A) & (P[..., 1].max(1) < 0.1))  # (undersides on the ground: never seen)
    if skip is not None:
        good &= ~skip
    N = N / np.maximum(A, 1e-12)[:, None]; seen, same, hidden, done = [], 0, 0, set()
    for shift in (0.0, 0.5):  # (two grids: a pair on one grid's edge lies inside a cell of the other)
        by = {}
        for i, k in zip(np.nonzero(good)[0], np.floor(N[good] * 500 + shift).astype(int)):
            by.setdefault(tuple(k), []).append(i)
        for ids in by.values():
            if len(ids) < 2:
                continue
            ids = np.array(ids); n = N[ids].mean(0); n /= np.linalg.norm(n); D = P[ids] @ n; mid = D.mean(1); o = np.argsort(mid); ids, D, mid = ids[o], D[o], mid[o]
            t = np.cross(n, [0, 1, 0] if abs(n[1]) < 0.9 else [1, 0, 0]); t /= np.linalg.norm(t); b = np.cross(n, t)
            U = np.stack([P[ids] @ t, P[ids] @ b], 2); lo, hi = U.min(1), U.max(1)
            for x in range(len(ids)):
                y1 = np.searchsorted(mid, mid[x] + GAP + 0.08); c = np.arange(x + 1, y1)
                c = c[np.all((lo[c] < hi[x] - 1e-3) & (hi[c] > lo[x] + 1e-3), axis=1)]
                for y in c:
                    i, j = sorted((int(ids[x]), int(ids[y])))
                    if (i, j) in done or N[i] @ N[j] < 0.9995:
                        continue
                    done.add((i, j)); area, at = _clip(U[x], U[y])
                    if area < AREA:
                        continue
                    h = [(N[k] @ (P[k, 0] - at[0] * t - at[1] * b)) / (N[k] @ n) for k in (i, j)]  # (how high each lies right there)
                    if abs(h[0] - h[1]) > GAP:
                        continue
                    if look[i] == look[j]:
                        same += 1; continue
                    pt = at[0] * t + at[1] * b + n * max(h)
                    if _free(P, pt, n):
                        seen.append((i, j, float(area), pt))
                    else:
                        hidden += 1
    return seen, same, hidden


def _samples(T, step):
    """Points over triangles, about `step` apart, corners and edges included."""
    out = []
    for a, b, c in T:
        k = int(np.clip(max(np.linalg.norm(b - a), np.linalg.norm(c - a), np.linalg.norm(c - b)) / step, 1, 24))
        out += [a + (b - a) * i / k + (c - a) * j / k for i in range(k + 1) for j in range(k + 1 - i)]
    return np.array(out)


def _near(S, T, r):
    """Whether a point of S lies within r of a triangle of T."""
    T = T[np.all((T.min(1) < S.max(0) + r) & (T.max(1) > S.min(0) - r), axis=1)]
    if not len(T):
        return False
    a, ab, ac = T[:, 0], T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]; n = np.cross(ab, ac); L = np.maximum(np.linalg.norm(n, axis=1), 1e-12); n = n / L[:, None]
    n0 = len(S) // 200 + 1
    for s in range(n0):  # (a few points from everywhere at a time: parts that touch mostly show it at once)
        w = S[s::n0, None] - a[None]; h = np.einsum("ijk,jk->ij", w, n); near = np.abs(h) < r
        if not near.any():
            continue
        u = np.einsum("ijk,jk->ij", np.cross(w, ac[None]), n) / L; v = np.einsum("ijk,jk->ij", np.cross(ab[None], w), n) / L
        e = r / np.sqrt(L)
        if np.any(near & (u > -e) & (v > -e) & (u + v < 1 + e)):
            return True
    return False


def _cross(A, B):
    """Whether an edge of a triangle of A goes through a triangle of B."""
    A = A[np.all((A.min(1) < B.max((0, 1))) & (A.max(1) > B.min((0, 1))), axis=1)]; B = B[np.all((B.min(1) < A.max((0, 1))) & (B.max(1) > A.min((0, 1))), axis=1)] if len(A) else A
    if not len(A) or not len(B):
        return False
    o = A.reshape(-1, 3); d = np.roll(A, -1, 1).reshape(-1, 3) - o; e1, e2 = B[:, 1] - B[:, 0], B[:, 2] - B[:, 0]
    for k in range(0, len(o), 300):
        h = np.cross(d[k:k + 300, None], e2[None]); det = np.einsum("jk,ijk->ij", e1, h); ok = np.abs(det) > 1e-12; f = 1 / np.where(ok, det, 1)
        s = o[k:k + 300, None] - B[None, :, 0]; u = f * np.einsum("ijk,ijk->ij", s, h); q = np.cross(s, e1[None]); v = f * np.einsum("ijk,ik->ij", q, d[k:k + 300]); t = f * np.einsum("jk,ijk->ij", e2, q)
        if np.any(ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t >= 0) & (t <= 1)):
            return True
    return False


def loose(P, ground=None):
    """-> [(triangles, size, centre, gap at most)] of the parts that neither stand on the ground nor touch, over others,
    one that does."""
    key = np.round(P.reshape(-1, 3), 3); _, at = np.unique(key, axis=0, return_inverse=True); at = at.reshape(-1, 3); par = np.arange(at.max() + 1)

    def find(x):
        while par[x] != x:
            par[x] = par[par[x]]; x = par[x]
        return x
    for a, b, c in at:
        a, b, c = find(a), find(b), find(c); par[b] = a; par[find(c)] = a
    comp = np.array([find(t[0]) for t in at]); parts = [np.nonzero(comp == c)[0] for c in np.unique(comp)]
    lo = np.array([P[t].min((0, 1)) for t in parts]); hi = np.array([P[t].max((0, 1)) for t in parts])
    ground = P[..., 1].min() if ground is None else ground
    held = lo[:, 1] < max(ground, 0.0) + 0.05; todo = list(np.nonzero(held)[0]); S = {}
    pts = lambda k: S.setdefault(k, _samples(P[parts[k]], max(0.05, np.linalg.norm(hi[k] - lo[k]) / 40)))  # noqa: E731
    while todo:
        k = todo.pop(); c = np.nonzero(~held & np.all((lo < hi[k] + TOUCH) & (hi > lo[k] - TOUCH), axis=1))[0]
        for q in c:
            box = lambda pp, m: pp[np.all((pp > lo[m] - TOUCH) & (pp < hi[m] + TOUCH), axis=1)]  # noqa: E731
            sq, sk = box(pts(q), k), box(pts(k), q)
            if _cross(P[parts[q]], P[parts[k]]) or _cross(P[parts[k]], P[parts[q]]) or (len(sq) and _near(sq, P[parts[k]], TOUCH)) or (len(sk) and _near(sk, P[parts[q]], TOUCH)):
                held[q] = True; todo.append(q)
    on, out = P[np.concatenate([parts[k] for k in np.nonzero(held)[0]] or [[]]).astype(int)], []
    for k in np.nonzero(~held)[0]:
        gap = next((r for r in GAPS if len(on) and _near(pts(k), on, r)), 9.0)
        out.append((len(parts[k]), (hi[k] - lo[k]).round(2).tolist(), ((hi[k] + lo[k]) / 2).round(2).tolist(), gap))
    return out


def of_record(rec):
    """(triangles, looks, leaf cards) of a kit record (glb.read_kit)."""
    idx = np.array(rec["idx"]).reshape(-1, 3); P = np.array(rec["pos"], float)[idx]; C = np.array(rec["rgba"], float)[idx][..., :3].mean(1)
    mat = np.zeros(len(idx), int)
    for t0, n, m in rec.get("primitives", ()):
        mat[t0:t0 + n] = -1 if m is None else m
    w = rec["attrs"].get("_WIND"); card = np.all(np.array(w["values"], float)[idx][..., 1] > 0.02, axis=1) if w else np.zeros(len(idx), bool)
    uv = rec["attrs"].get("TEXCOORD_0"); u = np.array(uv["values"], float)[idx] if uv else None  # (a textured face under another: the pictures differ)
    look = [(int(mat[i]), *(np.round(C[i] * 12).astype(int).tolist()), *(np.round(u[i, 0], 2).tolist() if u is not None and mat[i] > 0 else ())) for i in range(len(idx))]
    return P, look, card


def main():
    root = Path(__file__).resolve().parents[2]; sys.path.insert(0, str(Path(__file__).resolve().parent))
    from glb import read_kit
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0]); ap.add_argument("packs", nargs="*"); ap.add_argument("--list", type=int, default=0)
    a = ap.parse_args(); game = root / "web/assets/game"
    for p in a.packs or sorted(f.name[:-7] for f in game.glob("lma-*.glb.gz")):
        for rec in read_kit(gzip.decompress((game / f"{p}.glb.gz").read_bytes())):
            P, look, card = of_record(rec); f, same, hid = fights(P, look, card); L = loose(P)
            print(f"{p}/{rec['name']}: {len(P)} tris, {len(f)} fights ({sum(q[2] for q in f):.1f} m2 seen), {same} alike, {hid} hidden, {len(L)} loose", flush=True)
            for i, j, ar, at in sorted(f, key=lambda q: -q[2])[:a.list]:
                print(f"    fight {ar:.3f} m2 at {at.round(2).tolist()} {look[i][:4]} over {look[j][:4]}")
            for q in sorted(L, key=lambda q: (-q[3], -max(q[1])))[:a.list]:
                print(f"    loose {q[0]} tris, size {q[1]} at {q[2]}, {q[3]} m off")


if __name__ == "__main__":
    main()
