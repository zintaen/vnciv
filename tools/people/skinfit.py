"""Corrective shapes of the one body: what the skin of shoulder, elbow, hip and knee does when they bend, so that it keeps its volume
(plain skinning swells an armpit under a raised arm by some 4 % of the whole body and thins a bent hip by 6 %). For three bodies in the
poses of poses.mjs the skin near those joints settles as a soft shell does: as stiff as possible, the body's volume kept, the rest held
where skinning puts it. A linear fit over all poses gives four shapes a joint; the solver weighs them (move.js bends()).

  node tools/people/poses.mjs data/interim/poses.bin && uv run --no-project --with numpy --with scipy python tools/people/skinfit.py
Writes tools/people/correct.npz, which build.py packs."""
import gzip
import json
import multiprocessing
from pathlib import Path

import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as sl

ROOT = Path(__file__).resolve().parents[2]
CAP = 0.015  # (m, on a body of 1.6 m)
PARENT = ("clavicle", "upperarm", "hips", "thigh")  # the corrections of a joint are turns of this bone: it does not collapse as a blend of bones does
JOINTS = {"shoulder": ("clavicle", "shoulder", "upperarm_twist"), "elbow": ("elbow",), "hip": ("hip", "thigh_twist"), "knee": ("knee",)}


def load():
    b = gzip.decompress(b"".join((ROOT / f"web/assets/game/people/body.{i}.gz").read_bytes() for i in range(3))); n = np.frombuffer(b[:4], "<u4")[0]; h = json.loads(b[4:4 + n]); d = b[4 + n:]
    return h, lambda k: np.frombuffer(d, h["a"][k][2], h["a"][k][1], h["a"][k][0])


def main():
    h, A = load(); nb = h["nb"]; BO = [x[0] for x in h["bones"]]; nB = len(BO); W = np.zeros((nb, nB)); np.add.at(W, (np.repeat(np.arange(nb), 4), A("ji")), A("jw") / 255)
    T = A("src")[A("index")].reshape(-1, 3).astype(int); raw = np.fromfile(ROOT / "data/interim/poses.bin", "<f4").astype(float); one = nB * 12 + 32; joints = raw[-12:].reshape(2, 2, 3); raw = raw[:-12]; st = nb * 3 + 16 * one; bodies = [(r[:nb * 3].reshape(-1, 3), r[nb * 3:].reshape(16, one)) for r in raw.reshape(-1, st)]
    E = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0); S0 = sp.csr_matrix((np.ones(2 * len(E)), (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), (nb, nb)); S0 = sp.diags(1 / np.asarray(S0.sum(1)).ravel()) @ S0
    left = bodies[0][0][:, 0] >= 0; near = np.stack([W[:, [BO.index(f"{b}_{s}") for b in v for s in "LR"]].sum(1) for v in JOINTS.values()], 1)
    for _ in range(14): near = 0.4 * near + 0.6 * (S0 @ near)
    three = np.stack([W[:, [BO.index(f"{b}_{s}") for s in "LR"]].sum(1) for b in ("upperarm_twist", "upperarm_mid", "upperarm")], 1); down = np.clip((-0.06 + 0.48 * (three @ [0, 1, 2]) / np.maximum(three.sum(1), 1e-9) - 0.2) / 0.3, 0, 1) * (three.sum(1) > 0.3)
    near[:, 0] *= 1 - down * down * (3 - 2 * down)  # (from the middle of the arm on its three bones do the work: tools/people/rig.py)
    joint = near.argmax(1); par = np.array([[BO.index(b if b == "hips" else f"{b}_{s}") for b in PARENT] for s in "LR"])[np.where(left, 0, 1), joint]; free = np.clip((near.max(1) - 0.06) / 0.25, 0, 1); free = free * free * (3 - 2 * free); pin = 3.0 * (1 - free) ** 2 + 1e-3; head = W[:, [BO.index("head"), BO.index("jaw")]].sum(1) > 0.5; pin[head] = 3
    H = lambda V: np.concatenate([V, np.ones((nb, 1))], 1)  # noqa: E731
    vol = lambda V: (V[T[:, 0]] * np.cross(V[T[:, 1]], V[T[:, 2]])).sum() / 6  # noqa: E731
    acc = {(j, s): [np.zeros((4, 4)), np.zeros((4, nb, 3))] for j in range(4) for s in (0, 1)}; D, F, O = [], [], []
    # a raised arm gathers its deltoid: a round cap over the shoulder's end that a passive skin does not make (it lies flat from the neck to the arm)
    V0 = bodies[0][0]; caps = []; ss = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1))  # noqa: E731
    for i, q in enumerate("LR"):
        on = W[:, [BO.index(f"{b}_{q}") for b in ("shoulder", "upperarm_twist", "upperarm_mid", "upperarm")]].sum(1); S1, E1 = joints[i]; ax = E1 - S1; t = (V0 - S1) @ ax / (ax @ ax); r = V0 - S1 - t[:, None] * ax; r /= np.maximum(np.linalg.norm(r, axis=1, keepdims=True), 1e-6); top = np.array([0.0, 1, 0]) - ax * ax[1] / (ax @ ax); top /= np.linalg.norm(top)
        caps.append(ss((t + 0.16) / 0.26) * ss((0.6 - t) / 0.45) * ss((r @ top + 0.35) / 1.1) * np.clip(on * 1.5, 0, 1) - 0.45 * ss((t + 0.5) / 0.3) * ss((0.4 - t) / 0.35) * ss((-0.05 - r @ top) / 0.6))  # (it adds nothing to the body: under the arm the skin draws in)
    def round_(X):
        N = np.zeros((nb, 3)); fn = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]])
        for k in range(3): np.add.at(N, T[:, k], fn)
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12); return N * CAP * sum(caps)[:, None]
    global settle
    def settle(body):
        V, R = body; D, F, O = [], [], []
        S = V[:, 1].max() / 1.6; C = []
        for k in range(3): a, b, c = V[T[:, k]], V[T[:, (k + 1) % 3]], V[T[:, (k + 2) % 3]]; u, v = b - a, c - a; C.append(np.clip((u * v).sum(1) / np.maximum(np.linalg.norm(np.cross(u, v), axis=1), 1e-12), 0.05, 5) / 2)
        Q = sp.csr_matrix((np.concatenate(C), (np.r_[T[:, 1], T[:, 2], T[:, 0]], np.r_[T[:, 2], T[:, 0], T[:, 1]])), (nb, nb)); Q = Q + Q.T; m = np.asarray(Q.sum(1)).ravel(); L = sp.diags(m) - Q; K = 0.03 * L.T @ sp.diags(1 / m) @ L; lu = sl.splu((L + K + sp.diags(pin)).tocsc()); Q = Q.tocoo(); e = V[Q.row] - V[Q.col]; KV = K @ V
        for p in range(16):
            M = R[p, :nB * 12].reshape(nB, 3, 4); BM = np.einsum("vb,bij->vij", W, M, optimize=True); X0 = np.einsum("vij,vj->vi", BM, H(V)); X = X0.copy()
            for _ in range(25):
                G = np.zeros((nb, 3, 3)); np.add.at(G, Q.row, Q.data[:, None, None] * e[:, :, None] * (X[Q.row] - X[Q.col])[:, None, :]); U, _, Vt = np.linalg.svd(G); Ro = np.swapaxes(U @ Vt, 1, 2); U[np.linalg.det(Ro) < 0, :, 2] *= -1; Ro = np.swapaxes(U @ Vt, 1, 2)
                r = np.zeros((nb, 3)); np.add.at(r, Q.row, 0.5 * Q.data[:, None] * np.einsum("nij,nj->ni", Ro[Q.row] + Ro[Q.col], e)); X = lu.solve(r + np.einsum("nij,nj->ni", Ro, KV) + pin[:, None] * X0)
                N = np.zeros((nb, 3)); fn = np.cross(X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]) / 6
                for k in range(3): np.add.at(N, T[:, k], fn)
                dX = lu.solve(N * free[:, None]); X = X + dX * ((vol(X0) if p in (12, 13, 14) else vol(V)) - vol(X)) / max((N * dX).sum(), 1e-9)
            BM = M[par][:, :, :3]; d = np.einsum("vji,vj->vi", BM, X - X0) / S; l = np.linalg.norm(d, axis=1, keepdims=True); d *= np.minimum(1, 0.12 / np.maximum(l, 1e-9)); D.append(d); F.append(R[p, nB * 12:].reshape(2, 4, 4)); O.append((V, BM, X0, X, S))
            print(p, f"volume: skinned {vol(X0) / vol(V):.3f}, settled {vol(X) / vol(V):.3f}", flush=True)
        return D, F, O
    with multiprocessing.get_context("fork").Pool(3) as pool:
        for d, f, o in pool.map(settle, bodies): D += d; F += f; O += o
    most = np.tile(np.where(np.isin(np.arange(16), (3, 7)), 4.0, 1.0), 3)[:, None]; shape = np.zeros((4, nb, 3)); D, F = np.array(D), np.array(F)
    for j in range(4):
        for s in (0, 1):
            v = (joint == j) & (left == (s == 0)); f = F[:, s, j]; use = np.abs(f).max(0) > 1e-6; f = f[:, use]; shape[np.ix_(np.nonzero(use)[0], np.nonzero(v)[0])] = np.einsum("kp,pvc->kvc", np.linalg.solve(f.T @ (f * most) + 0.01 * np.eye(f.shape[1]), (f * most).T), D[:, v])
    for _ in range(2): shape = 0.5 * shape + 0.5 * np.stack([S0 @ x for x in shape])
    for k, p, a in ((1, 1, 1.0), (3, 5, 0.4), (2, 7, 0.1)):  # (each of the shoulder's shapes belongs to one direction of the arm; the round is added to it as it is, a fit over all poses would lose most of it)
        M = bodies[0][1][p, :nB * 12].reshape(nB, 3, 4); shape[k] += np.where((joint == 0)[:, None], np.einsum("vji,vj->vi", M[par][:, :, :3], round_(O[p][3])) * a, 0)
    shape *= np.clip(near.max(1) / 0.06, 0, 1)[None, :, None]; before, after = [], []
    for i, (V, BM, X0, X, S) in enumerate(O):
        w = F[i][np.where(left, 0, 1), joint]; Y = X0 + np.einsum("vij,vj->vi", BM, np.einsum("vk,kvc->vc", w, shape) * S); g = free > 0.3; b, a = np.linalg.norm(X0 - X, axis=1)[g], np.linalg.norm(Y - X, axis=1)[g]; before.append(b); after.append(a)
        if i < 16: print(i, f"off the settled skin: skinned rms {1000 * np.sqrt((b ** 2).mean()):.1f} max {1000 * b.max():.0f} mm, corrected {1000 * np.sqrt((a ** 2).mean()):.1f} max {1000 * a.max():.0f} mm, volume {vol(X0) / vol(V):.3f} -> {vol(Y) / vol(V):.3f}")
    np.savez_compressed(ROOT / "tools/people/correct.npz", shape=np.round(shape * 5e4).astype("<i2"), joint=(joint + 4 * ~left).astype("u1"), bone=par.astype("u1")); np.array([o[3] for o in O[:32]]).astype("<f4").tofile(ROOT / "data/interim/settled.f32")
    print("all poses, three bodies: rms", *(round(1000 * float(np.sqrt((np.concatenate(x) ** 2).mean())), 1) for x in (before, after)), "mm; file", (ROOT / "tools/people/correct.npz").stat().st_size)


if __name__ == "__main__":
    main()
