"""Hero F, "Áo dài": a lined white silk áo dài (bodice, double yoke, front and back panels draped by Blender's cloth
solver), wide trousers, slim gold cuffs, silk shoes and a long plait over the shoulder. Called by geo.py."""
import numpy as np

import lib as L
from geo_const import SILK, YOKE, YOKE_BOX, spline
from lib import BI, HU, NB  # noqa: F401

ARMS = ("upperarm_L", "forearm_L", "hand_L", "upperarm_R", "forearm_R", "hand_R")


def silk_uv(m):
    x, y, w, h = SILK["body"]
    m["FU"] = [tuple(((x + (u - 0.005) / 0.752 * w) / 2048, (y + (v - 0.03) / 0.92 * h) / 2048) for u, v in f) for f in m["FU"]]
    return m


def leg_uv(m):
    """Trousers: each leg rolled out, his left in the left half; faces over the seam run a little past the edge."""
    x, y, w, h = SILK["legs"]; V = m["V"]; fu = []
    for f in m["F"]:
        P = V[list(f)]; s = 1 if P[:, 0].mean() > 0 else -1; a = (np.arctan2(-s * (P[:, 0] - s * 0.09), P[:, 2] - 0.012) / (2 * np.pi)) % 1  # (0 in front; the seam goes behind)
        a = (a + 0.5) % 1; a = np.where(a < a.max() - 0.5, a + 1, a); fu.append(tuple(((x + w * ((s < 0) + 0.01 + q * 0.9) / 2) / 2048, (y + 2 + (0.97 - v) / 0.95 * (h - 4)) / 2048) for q, v in zip(a, P[:, 1])))
    m["FU"] = fu
    return m


def rect(name, pad=3):
    x, y, w, h = SILK[name]
    return ((x + pad) / 2048, (y + pad) / 2048, (x + w - pad) / 2048, (y + h - pad) / 2048)


def bridge(m, arm):
    """Lined cloth spans the chest from point to point instead of following it: a convex front, level by level."""
    P = m["V"]; k = np.nonzero((arm < 0.35) & (P[:, 1] > 0.98) & (P[:, 1] < 1.27))[0]; z0 = 0.02
    th = np.arctan2(P[k, 0], P[k, 2] - z0); r = np.hypot(P[k, 0], P[k, 2] - z0); front = np.abs(th) < 1.5
    for _ in range(3):
        R = r.copy()
        for i in np.nonzero(front)[0]:
            n = front & (np.abs(P[k, 1] - P[k[i], 1]) < 0.08) & (np.abs(th - th[i]) < 0.62)
            w = np.exp(-((P[k[n], 1] - P[k[i], 1]) / 0.045) ** 2 - ((th[n] - th[i]) / 0.34) ** 2); q = (r[n] * w).sum() / w.sum()
            R[i] = r[i] + (max(q, 0) - r[i]) * (0.85 if q < r[i] else 1.0)
        r = R
    lift = 0.007 * np.clip(np.cos(th), 0, 1); m["V"][k, 0] = np.sin(th) * (r + lift); m["V"][k, 2] = z0 + np.cos(th) * (r + lift)


def panel(D, G, over, side):
    """One panel of the áo dài: pinned round half the waist, smooth over belly and hips, plumb from the widest point (never a
    ridge between the legs: humans.fall), a few long folds toward the hem, a little wider there. hero.js takes it from here."""
    nu, nv, Lh, y0, half = 19, 41, 0.765, 0.945, 1.32; f = side == "F"
    u = np.linspace(-1, 1, nu); v = np.linspace(0, 1, nv); ys = y0 - v * Lh; th = u * half + (0 if f else np.pi)
    low = HU.smooth01((0.72 - ys) / 0.45)[:, None]; R = HU.fall(over, ys, th, 0.02, 0.0028 + 0.001 * np.clip(v / 0.08, 0, 1), relax=0.24 if f else 0.05); R = R + 0.010 * low * (0.5 + 0.5 * np.sin(2 * np.pi * 1.7 * u + (2.1 if f else 0.6)))
    P = np.stack([np.sin(th) * R * (1 + 0.05 * low), np.repeat(ys[:, None], nu, 1), 0.02 + np.cos(th) * R], -1)
    w = np.linalg.norm(np.diff(P, axis=1), axis=2).sum(1); flat = np.stack([u[None] * w[:, None] * (1 + 0.03 * low) / 2, ys[:, None] - y0 + 0 * P[..., 0], 0 * P[..., 0]], -1)
    m = L.orient(L.grid(P, uv=rect("panel")), np.stack([np.sin(th), 0 * th, np.cos(th)], 1)[None].repeat(nv, 0).reshape(-1, 3)); pin = np.zeros((nv, nu)); pin[0] = 1
    W = np.zeros((nu * nv, NB)); y = m["V"][:, 1]; a = np.clip((0.875 - y) / 0.36, 0, 1); b = np.clip((0.499 - y) / 0.12, 0, 1); n = "flap_" + side
    W[:, BI["hips"]] = 1 - a; W[:, BI[n]] = a * (1 - b); W[:, BI[n + "2"]] = a * b; m["W"] = W  # (far away the panels ride these bones: chars.js hang())
    p = G.part("panel_" + side, "silk", m, paint="panel"); p["extra"] = dict(flat=flat.reshape(-1, 3)[:, :2], pin=pin.ravel()); p["dims"] = (nu, nv)


def ponytail(D, G, tree_m):
    """Long hair gathered low behind the ear and laid forward over the left shoulder in a plait."""
    top, zf, zb, zc, ey = D.head_box; S = G.Skin(tree_m)
    ctl = np.array([(-0.030, ey - 0.045, zb + 0.012), (0.030, ey - 0.062, zb + 0.004), (0.068, ey - 0.092, zb + 0.026), (0.086, 1.318, 0.025), (0.082, 1.272, 0.085), (0.070, 1.20, 0.130), (0.060, 1.13, 0.142), (0.056, 1.06, 0.140), (0.055, 1.00, 0.136)])
    n = 34; c = spline(ctl, n); t = np.linspace(0, 1, n); rad = np.interp(t, [0, .08, .2, .3, .5, .75, .92, 1], [.018, .025, .022, .0145, .020, .0175, .0125, .007])
    for i in range(int(n * 0.28), n):  # lie on the dress, not in it
        q, N = S.on(c[i], 0); d = (c[i] - q[0]) @ N[0]; c[i] = c[i] + N[0] * max(0, rad[i] * 0.62 + 0.002 - d)
    for _ in range(3):
        c[1:-1] = (c[:-2] + 2 * c[1:-1] + c[2:]) / 4
    T = np.gradient(c, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); out = c - [0.0, 0, 0.01]; out[:, 1] = 0; N = out - (out * T).sum(1, keepdims=True) * T; N /= np.linalg.norm(N, axis=1, keepdims=True); B = np.cross(T, N)
    b = HU.smooth01((t - 0.16) / 0.3); W = np.zeros((n, NB)); W[:, BI["head"]] = 1 - b; W[:, BI["spine"]] = b; f = lambda s, A: np.stack([np.interp(s, t, A[:, j]) for j in range(A.shape[1])], 1)  # noqa: E731
    y0, y1 = 0.605, 0.995; ms = []

    def tube(s, cc, ra, u0, seg, sq=1.0):  # a round of hair along cc; every tube has its own strip of the map (its shade is baked)
        d = np.gradient(cc, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); m_ = f(s, N); m_ -= (m_ * d).sum(1, keepdims=True) * d; m_ /= np.linalg.norm(m_, axis=1, keepdims=True); e = np.cross(d, m_); a = np.arange(seg) / seg * 2 * np.pi
        P = cc[:, None] + (m_[:, None] * np.cos(a)[None, :, None] * sq + e[:, None] * np.sin(a)[None, :, None]) * ra[:, None, None]
        g = L.orient(L.grid(P, close_u=True, uv=(u0 + 0.004, y0, u0 + 0.116, y1)), (P - cc[:, None]).reshape(-1, 3)); g["W"] = np.repeat(f(s, W), seg, 0); ms.append(g)
    s = np.linspace(0, 0.335, 12); tube(s, f(s, c), np.interp(s, t, rad), 0.0, 14, 0.8)  # gathered, as far as the tie
    s = np.linspace(0.285, 0.955, 56); ln = np.linalg.norm(np.diff(c, axis=0), axis=1).sum(); w = np.interp(s, [.285, .33, .42, .75, .955], [.0085, .0150, .0205, .0180, .0085])
    for j in range(3):  # the plait: three rounds weaving a figure of eight, flat on the dress
        q = 2 * np.pi * ((s - s[0]) * ln / 0.066 + j / 3); tube(s, f(s, c) + f(s, B) * (w * 0.62 * np.sin(q))[:, None] + f(s, N) * (w * 0.36 * np.sin(2 * q) + w * 0.12)[:, None], w * 0.60, 0.125 * (j + 1), 8, 0.92)
    s = np.linspace(0.935, 1.0, 7); e = np.clip((s - 0.935) / 0.065, 0, 1); cc = f(s, c); cc = cc + (cc[-1] - cc[0]) * (e * 0.9)[:, None]; tube(s, cc, np.interp(e, [0, .15, .45, 1], [.0060, .0075, .0105, .0012]), 0.0, 10, 0.8)  # the loose end
    G.part("ponytail", "hair", L.weld(ms)); rings = []
    a = np.linspace(0, 2 * np.pi, 15)[:-1]
    for s, r in ((0.30, 0.0140), (0.945, 0.0085)):
        i = int(n * s); ring = np.array([[c[i] + T[i] * e + (N[i] * np.cos(q) * 0.86 + B[i] * np.sin(q)) * (r + o) for q in a] for e, o in ((-.009, -.001), (-.009, .003), (-.005, .0042), (0, .0034), (.005, .0042), (.009, .003), (.009, -.001))])
        g = L.orient(L.grid(ring, close_u=True, uv=G.uvg("cord")), (ring - c[i]).reshape(-1, 3)); g["W"] = np.repeat(W[i:i + 1], len(g["V"]), 0); rings.append(g)
    G.part("cord", "gold", L.weld(rings))


def shoe(D, G):
    """Hài: a closed silk shoe with a gold lotus on the toe, on a low sole that follows the foot's outline."""
    V = D.V; f = D.inbody & (D.leg > 0.5) & (V[:, 0] > 0) & (V[:, 1] < 0.09); Q = V[f & (V[:, 1] < 0.03)][:, [0, 2]]; ctr = Q.mean(0); nt = 48; t = np.arange(nt) / nt * 2 * np.pi; n2 = np.stack([np.sin(t), np.cos(t)], 1)
    s = np.array([np.max((Q - ctr) @ d) for d in n2]); s = (np.roll(s, 1) + 2 * s + np.roll(s, -1)) / 4; dp = (np.roll(s, -1) - np.roll(s, 1)) / (4 * np.pi / nt); O = ctr + np.stack([np.sin(t) * s + np.cos(t) * dp, np.cos(t) * s - np.sin(t) * dp], 1)
    ring = lambda e, y, k=1.0: np.stack([(ctr + (O - ctr) * k + n2 * e)[:, 0], np.full(nt, y), (ctr + (O - ctr) * k + n2 * e)[:, 1]], 1)  # noqa: E731
    r = np.array([ring(0, 0.0015, 0.02), ring(0, 0.0015, 0.7), ring(0.0005, 0.0015), ring(0.0025, 0.0005), ring(0.003, -0.003), ring(0.002, -0.0045), ring(0.0024, -0.006), ring(0.0012, -0.0135), ring(-0.001, -0.015), ring(0, -0.015, 0.02)])
    sole = L.orient(L.grid(r, close_u=True, uv=G.uvg("sole"), vs=np.array([0, .3, .5, .54, .62, .66, .7, .86, .9, 1])), lambda P: (P - [ctr[0], -0.006, ctr[1]])); L.rigid(sole, "foot_L")
    up, _, ids, *_ = G.upper(D, (.115,), 0.0, G.uvg("shoe"), off=0.0032, nth=26); V = up["V"]; V[:, 1] = np.where(V[:, 1] < 0.03, np.maximum(V[:, 1] - 0.0165, -0.002), V[:, 1] - 0.0165 * np.clip((0.09 - V[:, 1]) / 0.06, 0, 1))  # (the last was cut for a thick sole)
    L.rigid(up, "foot_L"); m = L.weld([up, sole]); G.part("shoes", "gold", L.weld([m, L.mirror(m)]))


def hero_f(D, body, G):
    arm_of = lambda m: m["W"][:, [BI[b] for b in ARMS]].sum(1)  # noqa: E731
    # trousers: wide silk, falling straight from the hip
    ids, tr = G.shell(D, D.bottom(0.955, 0.02), 0.008, 6)
    y = tr["V"][:, 1]; sg = np.sign(tr["V"][:, 0]); k = np.clip((0.80 - y) / 0.72, 0, 1); c = np.stack([sg * 0.098, 0 * y + 0.012], 1); d = tr["V"][:, [0, 2]] - c; r = np.linalg.norm(d, axis=1, keepdims=True); tgt = 0.066 + 0.012 * k[:, None]; g = HU.smooth01((0.76 - y) / 0.2)[:, None]
    q = c + d / np.maximum(r, 1e-5) * np.maximum(r, tgt); tr["V"][:, [0, 2]] = tr["V"][:, [0, 2]] * (1 - g) + q * g; tr["V"][:, 0] = np.where(sg > 0, np.maximum(tr["V"][:, 0], 0.002), np.minimum(tr["V"][:, 0], -0.002)) * (y < 0.70) + tr["V"][:, 0] * (y >= 0.70)
    tr = G.cut(L.subdivide(tr, 2), 0.040, True); pin = np.clip((tr["V"][:, 1] - 0.80) / 0.05, 0, 1)
    tr = L.simulate(tr, [G.without(body, D.arm[D.B.body], 1.3)], 45, pin, shrink=-0.035, stiff=18, bend=0.7, mass=0.2, gravity=0.8, dist=0.005)
    for s in "LR":  # silk bends in a wide round at the knee, and the hem hangs from the shin, not from the foot
        i, j, k = (BI[b + s] for b in ("thigh_", "shin_", "foot_")); w = tr["W"]; tot = w[:, i] + w[:, j] + w[:, k]; t = HU.smooth01((0.55 - tr["V"][:, 1]) / 0.22); w[:, i], w[:, j], w[:, k] = tot * (1 - t), tot * t, 0
    tr = L.smooth(tr, 3); leg_uv(tr); G.part("trousers", "silk", G.hem(L.decimate(tr, 0.075), 0.002), hi=tr, paint="body")
    # bodice with long sleeves
    ids, tp = G.shell(D, D.top(0.865, 0.80, neck=0.006, front_drop=0.008), lambda P: 0.0075 + 0.006 * np.exp(-((P[:, 1] - 1.09) / 0.10) ** 2), 8); arm = arm_of(tp); bridge(tp, arm); tp["V"] = HU.relax(tp["V"], tp["F"], 3, D.V[ids], D.N[ids], np.full(len(ids), 0.004))
    tp = L.subdivide(tp, 2); tp = G.cut(tp, 0.822, True, arm_of(tp) > 0.5); arm = arm_of(tp); tp = G.cut(tp, 0.885, True, arm < 0.5); arm = arm_of(tp); P = tp["V"]
    pin = np.where((arm < 0.4) & ((P[:, 1] > 1.13) | (P[:, 1] < 0.96)), 1.0, 0.0); pin = np.maximum(pin, ((arm > 0.5) & (P[:, 1] < 0.832)) * 1.0)
    tp = L.simulate(tp, [G.without(body, D.arm[D.B.body], 0.79)], 30, pin, shrink=-0.04, stiff=20, bend=1.0, mass=0.2, gravity=0.6)
    tp = L.smooth(tp, 4); silk_uv(tp); lo = L.decimate(tp, 0.075); G.part("bodice", "silk", G.hem(lo, 0.002), hi=tp, paint="body")
    trunk = dict(tp); trunk["F"] = [f for f in tp["F"] if arm[list(f)].max() < 0.35]; ys = np.linspace(0.89, 1.33, 70); ax = lambda yy: (0.0, 0.02)  # noqa: E731
    R = L.radial(L.bvh(trunk), ys, ax, 128); R = L.blur((R + R[:, (-np.arange(128)) % 128]) / 2, 3)
    # the yoke: a second layer over the chest, its lower edge a curve piped in gold
    kf = 0.12

    def at(s, y, off):
        t = np.asarray(s) / kf; r = L.bilin(R, ys, t, np.clip(y, ys[0], ys[-1])) + off
        return np.stack([np.sin(t) * r, np.asarray(y), 0.02 + np.cos(t) * r], -1)
    half = spline(YOKE, 49); out = np.vstack([half, (half * [-1, 1])[-2:0:-1]]); ctr = np.array([0, 1.205]); d = out - ctr; Q, W = [], []
    for e in (0.001, .15, .3, .45, .6, .74, .86, .95, .985, 1.0):
        Q.append(ctr + d * e); W.append(0.0024 if e < 0.99 else 0.0018)
    Q.append(ctr + d * 1.003); W.append(-0.0006); P = np.array([at(q[:, 0], q[:, 1], o) for q, o in zip(Q, W)]); g = L.grid(P, close_u=True); Q = np.array(Q).reshape(-1, 2); x0, y0, x1, y1 = YOKE_BOX; u0, v0, u1, v1 = rect("yoke", 0)
    uv = np.stack([u0 + (Q[:, 0] - x0) / (x1 - x0) * (u1 - u0), v0 + (y1 - Q[:, 1]) / (y1 - y0) * (v1 - v0)], 1); g["FU"] = [tuple(map(tuple, uv[list(f)])) for f in g["F"]]
    L.orient(g, lambda V: (V - [0, 0, 0.02]) * [1, 0, 1]); L.near_w(g, tp, 8); G.part("yoke", "silk", g); b = G.PARTS["bodice"]; b["lo"] = L.cull(b["lo"], g)
    # mandarin collar
    nk = lambda yy: (0.0, 0.0165 + (yy - 1.33) * 0.35)  # noqa: E731
    B = dict(V=D.V, F=[f for f in D.B.body_faces if D.V[list(f), 1].min() > 1.27 and D.arm[list(f)].max() < 0.3], W=D.B.W18, FU=[])
    yn = np.linspace(1.29, 1.385, 20); Rn = L.blur(np.clip(L.radial(L.bvh(B), yn, nk, 64), 0.03, 0.075), 5)
    c = G.ring_loft(Rn, yn, nk, [(1.300, .020, 1), (1.311, .0135, .88), (1.322, .0085, .74), (1.334, .0062, .52), (1.346, .0056, .28), (1.3535, .0056, .12), (1.3555, .0042, .05), (1.354, .002, 0)], 64, rect("collar")); q = c["V"]; q[:, 1] -= 0.010 * np.clip((q[:, 2] - 0.02) / 0.06, 0, 1)
    L.near_w(c, dict(V=D.V[D.inbody], W=D.B.W18[D.inbody]), 10); G.part("collar", "silk", c)
    # panels
    ysp = np.linspace(0.80, 1.0, 36); Rp = L.blur(L.radial(L.bvh(L.weld([dict(trunk, FU=trunk["FU"]), dict(tr)])), ysp, ax, 96), 3)
    over = np.vstack([trunk["V"][np.unique(np.concatenate([list(f) for f in trunk["F"]]))], tr["V"]])
    for s in "FB":
        panel(D, G, over, s)
    # a slim gold belt over the join of bodice and panels
    b = G.ring_loft(Rp, ysp, ax, [(0.9335, .001, 1), (0.9335, .0052, .93), (0.9365, .0064, .84), (0.9465, .0066, .5), (0.9565, .0064, .16), (0.9595, .0052, .07), (0.9595, .001, 0)], 48, G.uvg("cuff")); b["FU"] = [tuple((min(u * 4 - np.floor(min(q[0] for q in c) * 4 + 1e-6), 0.996), v) for u, v in c) for c in b["FU"]]
    L.rigid(b, "hips"); b["W"][:, BI["hips"]] = 0.75; b["W"][:, BI["spine"]] = 0.25; G.part("belt", "gold", b)
    # gold: cuffs, clasps, buttons down the slanting seam
    fa = dict(V=tp["V"], F=[f for f in tp["F"] if arm[list(f)].min() > 0.6 and tp["V"][list(f), 0].min() > 0], W=tp["W"], FU=[]); ya = np.linspace(0.832, 0.98, 30); axa = lambda yy: (0.16, 0.0149)  # noqa: E731
    Ra = L.blur(L.radial(L.bvh(fa), ya, axa, 64), 6); br = G.bracer(D, Ra, ya, axa, 0.818, 0.882, uv=G.uvg("cuff"), nu=30, off=0.0044, flare=0.002); G.part("cuffs", "gold", L.weld([br, L.mirror(br)]))
    BK = [(0.02, .0070), (.12, .0070), (.25, .0062), (.45, .0055), (.65, .0050), (.80, .0050), (.88, .0060), (.95, .0056), (1.0, .003), (1.0, -.004)]
    cc = at(0.094, 1.272, 0.0065); n = at(0.094, 1.272, 0.03) - cc; cl = G.disc(cc, n, (0, 1, 0), 0.018, BK, G.uvg("clasp"), 24); L.rigid(cl, "spine"); ms = [cl, L.mirror(cl)]
    for i, q in enumerate(spline([(0.052, 1.292), (0.092, 1.245), (0.128, 1.19), (0.150, 1.12)], 5)[1:]):
        b0 = at(-q[0], q[1], 0.0022); m = G.disc(b0, at(-q[0], q[1], 0.02) - b0, (0, 1, 0), 0.0046, [(0.05, .0042), (.5, .0036), (.85, .002), (1, 0), (1, -.002)], G.uvg("button"), 14); L.near_w(m, tp, 6); ms.append(m)
    G.part("clasps", "gold", L.weld(ms)); shoe(D, G)
    G.limbs(D, arm_from=0.86); ponytail(D, G, tp)
    D.dress = [tp]
    return cc
