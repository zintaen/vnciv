"""Scanned faces for the bodies of build.py: the mean and the first forms of ICT-FaceKit Light (MIT, USC-ICT 2020), laid on our own head's points once,
so that a face is a short list of numbers: how much of each form. Nobody's scan is used as it is: every face is a blend.
  ict.py OURS.json IDS.json ICT_FOLDER OUT.npz    lays the scans on our points
  ict.py pack OURS.json IDS.json OUT.npz FILE.gz   writes them for the game and prints the numbers of three invented people (ours: the mean heads of both sexes without lids let down; ids: rounds of points at lids and lips)"""
import heapq, json, sys
from pathlib import Path
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree

LM = [1278, 1272, 12, 1834, 243, 781, 2199, 1447, 966, 3661, 4390, 3022, 2484, 4036, 2253, 3490, 3496, 268, 493, 1914, 2044, 1401, 3615, 4240, 4114, 2734, 2509, 978, 4527, 4942, 4857, 1140, 2075, 1147, 4269, 3360,
      1507, 1542, 1537, 1528, 1518, 1511, 3742, 3751, 3756, 3721, 3725, 3732, 5708, 5695, 2081, 0, 4275, 6200, 6213, 6346, 6461, 5518, 5957, 5841, 5702, 5711, 5533, 6216, 6207, 6470, 5517, 5966]
FORMS = 60


def obj(p, faces=False):
    V, F = [], []
    for s in open(p):
        if s.startswith("v "): V.append([float(x) for x in s.split()[1:4]])
        elif faces and s.startswith("f "): F.append([int(x.split("/")[0]) - 1 for x in s.split()[1:]])
    return np.array(V) / 100, F


def way(V, near, a, b):
    """The shortest way along edges."""
    D, P, q = {a: 0}, {}, [(0, a)]
    while q:
        d, v = heapq.heappop(q)
        if v == b: break
        if d > D[v]: continue
        for w in near[v]:
            e = d + np.linalg.norm(V[v] - V[w])
            if e < D.get(w, 9): D[w] = e; P[w] = v; heapq.heappush(q, (e, w))
    o = [b]
    while o[-1] != a: o.append(P[o[-1]])
    return V[o[::-1]]


def along(L, n):
    """n points evenly along a line of points."""
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))]; return np.stack([np.interp(np.linspace(0, s[-1], n), s, L[:, k]) for k in range(3)], 1)


def share(L, own):
    """Points along a line where `own` points lie along theirs."""
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(own, axis=0), axis=1))]; t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))]; return np.stack([np.interp(s / s[-1], t / t[-1], L[:, k]) for k in range(3)], 1)


def nearest(P, V, T, N, TN, tree, k=24):
    """Closest point of a surface to each P, on triangles that look the same way: triangle, corner weights, distance."""
    C = tree.query(P, k)[1]; A, B, Q = V[T[C, 0]], V[T[C, 1]], V[T[C, 2]]; p = P[:, None]; ab, ac, ap = B - A, Q - A, p - A
    d1, d2, d3, d4, d5 = (ab * ab).sum(2), (ab * ac).sum(2), (ac * ac).sum(2), (ap * ab).sum(2), (ap * ac).sum(2); den = np.maximum(d1 * d3 - d2 * d2, 1e-18); v = (d3 * d4 - d2 * d5) / den; w = (d1 * d5 - d2 * d4) / den
    W = np.clip(np.stack([1 - v - w, v, w], 2), 0, 1); W /= W.sum(2, keepdims=True); X = W[..., :1] * A + W[..., 1:2] * B + W[..., 2:] * Q; d = np.linalg.norm(X - p, axis=2) + 0.02 * np.maximum(0, 0.5 - (TN[C] * N[:, None]).sum(2)); i = d.argmin(1); r = np.arange(len(P)); return C[r, i], W[r, i], X[r, i], d[r, i]


def normals(V, T):
    n = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); o = np.stack([np.bincount(T.ravel(), np.repeat(n[:, k], 3), len(V)) for k in range(3)], 1); u = lambda x: x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-12); return u(o), u(n)  # noqa: E731


def main(ours, ids, ict, out):
    O, I = json.load(open(ours)), json.load(open(ids)); M = Path(ict) / "FaceXModel"; V, F = obj(M / "generic_neutral_mesh.obj", True); F = [f for f in F if max(f) <= 11247]; T = np.array([[f[0], f[i], f[i + 1]] for f in F for i in range(1, len(f) - 1)])
    near = {}; [near.setdefault(a, set()).add(b) or near.setdefault(b, set()).add(a) for f in F for a, b in zip(f, f[1:] + f[:1])]
    X = np.array(O["f"]).reshape(-1, 3)[:O["nb"]]; fa = np.array([i for i in O["faceat"] if i < O["nb"]]); on = np.zeros(O["nb"], bool); on[fa] = True; scalp = np.full(O["nb"], -60.0); s = np.array(O["scalp"], float); scalp[:len(s)] = s[:O["nb"]]
    P = I["pts"]; rim = np.array(O["rim"]).reshape(4, 28)[:2]; lm = V[LM]
    # ---- the same places on both: lids, lips, nose, chin
    pairs = []
    for r, e in ((rim[0], (42, 43, 44, 45, 46, 47)), (rim[1], (39, 38, 37, 36, 41, 40))):
        L = [LM[i] for i in e]; up = np.concatenate([way(V, near, L[i], L[i + 1])[:-1] for i in range(3)] + [V[[L[3]]]]); lo = np.concatenate([way(V, near, a, b)[:-1] for a, b in ((L[3], L[4]), (L[4], L[5]), (L[5], L[0]))] + [V[[L[0]]]])
        pairs += list(zip(r[:14], share(up, X[r[:14]]))) + list(zip(r[13:], share(lo, X[np.r_[r[13:], r[0]]])[:-1]))[1:]
    def lips(loop, up, lo):
        c = np.array(loop); a, b = c[X[c, 0].argmin()], c[X[c, 0].argmax()]; i, j = loop.index(a), loop.index(b); h1 = loop[i:j + 1] if i < j else loop[i:] + loop[:j + 1]; h2 = (loop[j:i + 1] if j < i else loop[j:] + loop[:i + 1])[::-1]
        u, d = (h1, h2) if X[h1, 1].mean() > X[h2, 1].mean() else (h2, h1)
        for own, e in ((u, up), (d, lo)): L = [LM[k] for k in e]; pairs.extend(zip(own, share(np.concatenate([way(V, near, p, q)[:-1] for p, q in zip(L, L[1:])] + [V[[L[-1]]]]), X[own])))
    lips(I["loops"]["466"], range(48, 55), [48, 59, 58, 57, 56, 55, 54]); lips(I["loops"]["537"], range(60, 65), [60, 67, 66, 65, 64])
    pairs += [(P["SN"], lm[33]), (P["N"], lm[27]), (P["GN"], lm[8])]; pi, pq = np.array([p for p, _ in pairs]), np.stack([q for _, q in pairs])
    a, b = X[pi], pq; ca, cb = a.mean(0), b.mean(0); U, S, Vt = np.linalg.svd((b - cb).T @ (a - ca)); R = Vt.T @ np.diag([1, 1, np.sign(np.linalg.det(Vt.T @ U.T))]) @ U.T; k = S.sum() / ((b - cb) ** 2).sum(); fit = lambda Z: (Z - cb) @ R.T * k + ca  # noqa: E731
    V2, pq = fit(V), fit(pq); print("scale", k, "landmarks off (mm)", 1000 * np.abs(pq - X[pi]).mean(0))
    # ---- first a smooth warp by those places, then onto the scanned surface, neighbours kept together
    # (a place in the middle of the face has its mirror image: both halves alike)
    K = lambda A, B: np.linalg.norm(A[:, None] - B[None], axis=2)  # noqa: E731
    G = K(X[pi], X[pi]) + 1e-4 * np.eye(len(pi)); Q = np.c_[np.ones(len(pi)), X[pi]]; sol = np.linalg.lstsq(np.block([[G, Q], [Q.T, np.zeros((4, 4))]]), np.r_[pq - X[pi], np.zeros((4, 3))], rcond=None)[0]; W0 = X + K(X, X[pi]) @ sol[:-4] + np.c_[np.ones(len(X)), X] @ sol[-4:]
    quads = np.array(O["quads"]); hq = quads[on[quads].all(1)]; E = np.unique(np.sort(np.concatenate([hq[:, [i, (i + 1) % 4]] for i in range(4)]), axis=1), axis=0); n = len(X); tq = np.concatenate([hq[:, [0, 1, 2]], hq[:, [0, 2, 3]]])
    used = np.zeros(n, bool); used[E.ravel()] = True; idx = np.flatnonzero(used); at = np.full(n, -1); at[idx] = np.arange(len(idx)); e = at[E]; m = len(idx); Lw = coo_matrix((np.r_[np.ones(len(e)), -np.ones(len(e))], (np.r_[np.arange(len(e)), np.arange(len(e))], np.r_[e[:, 0], e[:, 1]])), (len(e), m)).tocsr(); LL = (Lw.T @ Lw)
    N2, TN = normals(V2, T); tree = cKDTree(V2[T].mean(1)); ear = np.array(I["ears"])[idx]; inner = np.zeros(n, bool); inner[np.array(O["rim"]).reshape(4, 28)[2:].ravel()] = True
    mouth = set(I["loops"]["520"]); zone = (ear < 0.03) & (scalp[idx] < 12) & ~inner[idx]; lipd = np.min(K(X[idx], X[I["loops"]["520"]]), 1)
    t2 = cKDTree(X[idx][:, :2]); hidden = np.array([(X[idx][j, 2] > z + 0.003).any() for j, z in zip(t2.query_ball_point(X[idx][:, :2], 0.0015), X[idx, 2])]) & (np.array(I["nose"])[idx] > 0.02); zone &= ~hidden  # (nor the inside of the nose)
    Y = W0[idx].copy(); base = W0[idx]; pw = np.zeros(m); pt = np.zeros((m, 3)); pw[at[pi]] = 3.0; pt[at[pi]] = pq
    for it, lam in enumerate([30, 12, 6, 3, 2, 1.2, 0.8, 0.6]):
        full = W0.copy(); full[idx] = Y; nn = normals(full, tq)[0][idx]; t, w, q, d = nearest(Y, V2, T, nn, TN, tree); ok = zone & (d < [0.012, 0.01, 0.008, 0.006, 0.005, 0.005, 0.004, 0.004][it]) & ((TN[t] * nn).sum(1) > 0.4)
        ok &= ~((lipd < 0.02) & (Y[:, 2] < full[P["STO"], 2] - 0.012)) # (not the inside of the mouth)
        A = diags(ok * 1.0 + pw) + lam * LL + 1e-6 * diags(np.ones(m)); rhs = (ok[:, None] * q + pw[:, None] * pt) + lam * (LL @ base) + 1e-6 * base; Y = splu(A.tocsc()).solve(rhs)
        base = Y if it > 3 else base; print(it, "on the surface", ok.sum(), "of", m, "mean off", 1000 * d[ok].mean())
    full = W0.copy(); full[idx] = Y; t, w, q, d = nearest(Y, V2, T, normals(full, tq)[0][idx], TN, tree); ok &= d < 0.0015
    # ---- each form of the scans at our points; where a point has no place on the scan it follows its neighbours
    fill = splu((diags(ok * 20.0) + LL + 1e-6 * diags(np.ones(m))).tocsc()); modes = []
    for i in range(FORMS):
        d = (obj(M / f"identity{i:03d}.obj")[0] - V) @ R.T * k; g = sum(w[:, [c]] * d[T[t, c]] for c in range(3)); modes.append(fill.solve(20.0 * ok[:, None] * g))
    # how much of the scan holds: the face whole, nothing at the ears, the neck and under the hair
    ey = X[rim].mean((0, 1))[1]; P3 = X[idx]; ph = np.degrees(np.arctan2(np.abs(P3[:, 0]), P3[:, 2] - (X[idx, 2].max() + X[idx, 2].min()) / 2)); ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))  # noqa: E731
    jaw = -0.075 - 0.035 * (1 - ss(ph, 15, 70)); hold = (1 - ss(ph, 58, 82)) * (1 - ss(scalp[idx], -4, 22)) * ss(P3[:, 1] - ey, jaw - 0.022, jaw) * (1 - ss(ear, 0.0, 0.1)); LL2 = LL
    for _ in range(6): hold = 0.5 * hold + 0.5 * (np.bincount(e.ravel(), hold[e[:, ::-1].ravel()], m) / np.maximum(np.bincount(e.ravel(), minlength=m), 1))
    np.savez_compressed(out, idx=idx, face=Y, hold=hold, modes=np.stack(modes), k=k, quads=hq, X=X, ok=ok); print("hold", hold.min(), hold.max())


def tape(Y, I, O, idx):
    """mm of a face's points, for the most part the measures of face.py's MEAN; only differences from our own mean head count, which was fitted to them."""
    P, r = I["pts"], np.array(O["rim"]).reshape(4, 28); V = np.zeros((O["nb"], 3)); V[idx] = Y; ey = V[r[:2]].mean((0, 1))[1]; y = V[:, 1] - ey; on = np.zeros(len(V), bool); on[idx] = True; nose = np.array(I["nose"]) > 0.3; ear = np.array(I["ears"]) > 0.02
    zc = 0.02; a = np.degrees(np.arctan2(np.abs(V[:, 0]), V[:, 2] - zc)); w = lambda m: 2000 * np.sort(np.abs(V[m & on, 0]))[-2:].mean(); h = lambda p, q: 1000 * (V[P[p], 1] - V[P[q], 1])  # noqa: E731
    return dict(zy=w(~ear & (y < 0) & (y > -0.036) & (a < 60)), go=w(~ear & (y < -0.058) & (y > -0.074) & (a < 80)), eye=1000 * np.linalg.norm(V[r[2][0]] - V[r[2][13]]), open=1000 * (V[r[0][5], 1] - V[r[0][20], 1]), en=2000 * V[r[2][0], 0], al=w(nose & (np.abs(V[:, 1] - V[P["SN"], 1]) < 0.012)), ch=2000 * abs(V[P["corner"], 0]), ngn=h("N", "GN"), nsn=h("N", "SN"), lipup=h("SN", "STO"), chin=h("STO", "GN"))


# three invented people: what each measure is over the mean of 18-25 years (mm), and how far into the scans' own spread they go (seed)
PEOPLE = {"f22": ("f", 3, 0.35, dict(zy=-3, go=-7, eye=1.2, open=0.6, al=-2.5, ch=-1, chin=-0.5, lipup=-1.5)), "f32": ("f", 11, 0.45, dict(zy=0, go=-3, eye=0.6, al=-1, ch=1.5, ngn=3, nsn=1.5)), "m27": ("m", 5, 0.45, dict(zy=-1, go=0, eye=0.5, al=-1.5, ngn=5, nsn=1.5, chin=1.5, ch=1))}


def pack(ours, ids, reg, out):
    import gzip
    O, I, Z = json.load(open(ours)), json.load(open(ids)), np.load(reg); idx, hold = Z["idx"], Z["hold"][:, None]; keep = Z["hold"] > 0.004; X = {s: np.array(O[s]).reshape(-1, 3)[idx] for s in "fm"}; F, D = Z["face"], Z["modes"] * hold
    f = lambda s: X[s] + (F - X[s] - shift[s]) * hold  # noqa: E731
    shift = {s: np.r_[0, ((F - X[s]) * hold).sum(0)[1:] / hold.sum()] for s in "fm"}  # (each sex's head keeps its own height over the ground)
    names, forms = ["scanf", "scanm"], [f("f") - X["f"], f("m") - X["m"]]; who = {}; some = np.flatnonzero(Z["hold"] > 0.5)[::7]
    for n, (sex, seed, wild, more) in PEOPLE.items():
        want = {k: v + more.get(k, 0) for k, v in tape(X[sex], I, O, idx).items()}; own = np.random.default_rng(seed).normal(size=len(D)) * wild; c = own.copy(); y0 = f(sex); tol = {"zy": 1.5, "go": 2.5, "open": 0.6, "en": 1, "eye": 0.7, "al": 0.8, "ngn": 2}
        run = lambda c: np.array([(v - want[k]) / tol.get(k, 1.2) for k, v in tape(y0 + np.tensordot(c, D, 1), I, O, idx).items()] + list(((y0 + np.tensordot(c, D, 1) - X[sex])[some] * hold[some] * 1000 / 3 / np.sqrt(len(some) / 60)).ravel()))  # (and all over not far from our own mean head: 3 mm)  # noqa: E731
        for _ in range(8): r = run(c); G = np.stack([(run(c + 0.1 * e) - r) / 0.1 for e in np.eye(len(c))], 1); lam = 2.5; c = c - 0.8 * np.linalg.solve(G.T @ G + lam * np.eye(len(c)), G.T @ r + lam * (c - own))
        m = tape(y0 + np.tensordot(c, D, 1), I, O, idx); print(n, "  ".join(f"{k} {m[k]:.0f}/{want[k]:.0f}" for k in m), "largest", np.abs(c).max().round(2)); who[n] = c
    use = np.argsort(-sum(np.abs(c) for c in who.values()) * np.abs(D).max((1, 2)))[:28]; names += [f"s{i}" for i in use]; forms += [D[i] for i in use]
    left = {n: np.abs(np.tensordot(np.delete(c, use), np.delete(D, use, 0), 1)).max() * 1000 for n, c in who.items()}; print("left out (mm)", left)
    B = np.round(np.stack(forms)[:, keep] / 1e-4).astype("<i2"); at = idx[keep].astype("<u2"); h = dict(names=names, a=dict(at=[0, len(at), "<u2"], form=[at.nbytes, B.size, "<i2"])); h = json.dumps(h).encode(); h += b" " * (-len(h) % 4); z = gzip.compress(np.array([len(h)], "<u4").tobytes() + h + at.tobytes() + B.tobytes(), 9, mtime=0); Path(out).write_bytes(z); print("bytes", len(z), "points", len(at))
    for n, c in who.items(): print(n, json.dumps({f"scan{PEOPLE[n][0]}": 1, **{f"s{i}": round(float(c[i]), 2) for i in sorted(use) if abs(c[i]) > 0.02}}))


if __name__ == "__main__":
    pack(*sys.argv[2:]) if sys.argv[1] == "pack" else main(*sys.argv[1:])
