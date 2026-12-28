"""Tape measurements (m) of a standing body in MakeHuman's rest pose, as the two studies of SIZES took them."""
import numpy as np

# Mean sizes (cm) of young Vietnamese adults. Women: 208 students, 18-25, 30 sizes by hand, table 2 of Phạm Thị Cúc,
# J. of Science and Technology IUH 69A (2024), doi 10.46242/jstiuh.v69i03.5116. Men: 542, 18-25, southern Vietnam, table 7 of the
# study in Science & Technology Development Journal, Engineering and Technology 1(2) (2018) p. 25 (the table's names slipped by a row:
# each value is taken by its own regression line, which reproduces it); men's shoulders and neck: 378 men of 30-60, scanned,
# Journal of Science & Technology 143 (2020) 68-72, table 1. Both tables have
# the neck at its base (40.0, 33.81); the tape here goes round its middle, about 7 % less.
# Men's thigh, calf and upper arm are in neither table: ANSUR II's (below) for a man of 169 cm and 21.5 kg/m², the arm's 5 % less (flexed there).
# Hands: 41 men and 30 women of Vietnamese origin in America (Imrhan and others 1993, as quoted in "Hand anthropometry of Czech
# population"), wrist crease to fingertip; the crease lies 0.8 cm beyond the skeleton's wrist.
SIZES = {
    "f": dict(height=156.41, c7=132.96, inseam=72.82, knee_h=42.94, neck=31.5, bust=81.17, underbust=70.55, waist=64.15, hip=88.74, thigh=51.99,
              knee=35.10, calf=32.97, shoulder=37.03, arm=53.74, biceps=24.80, wrist=14.65, hand=16.5),
    "m": dict(height=169.05, inseam=76.32, neck=37.0, bust=86.29, waist=73.59, hip=91.74, shoulder=43.0, arm=59.29, wrist=16.5, hand=17.7,
              thigh=52.5, calf=34.9, biceps=28.5),
}
SD = {"f": dict(height=5.46, bust=4.23, waist=3.42, hip=3.57), "m": dict(height=5.5, waist=6.09, inseam=5.24)}

# How girths, breadths and depths change with weight for height, age and height: regressions over the 4,082 men and 1,986 women of ANSUR II
# (US Army Natick, technical report 15/007, "approved for public release; distribution is unlimited"; only sizes and age were read, no other column).
# ln(cm) = a + b x + c x² + d ln(height/170) + e (age − 30)/10, x = ln(BMI/24). Only their *change* is used: the young mean stays SIZES.
GIRTHS = {
    "m": {"chest": [4.5767, 0.4839, 0.0311, 0.527, 0.0097], "chestbreadth": [3.3111, 0.2533, 0.0256, 0.5571, 0.0056], "chestdepth": [3.1323, 0.6007, -0.0473, 0.5858, 0.0132], "waist": [4.4243, 0.6642, 0.1084, 0.635, 0.0209], "waistbreadth": [3.3773, 0.5888, 0.0802, 0.6806, 0.0074], "waistdepth": [3.0325, 0.7165, 0.3063, 0.5865, 0.0343], "buttock": [4.54, 0.4579, 0.0112, 0.6546, -0.0052], "buttockdepth": [3.0918, 0.6437, 0.0177, 0.5866, 0.0023], "hipbreadth": [3.4703, 0.3346, 0.1137, 0.6851, -0.0022], "thigh": [4.0335, 0.6416, -0.1662, 0.6083, -0.0151], "lowerthigh": [3.6294, 0.4715, -0.0481, 0.5983, -0.0076], "calf": [3.5936, 0.4368, -0.0283, 0.5148, -0.0081], "ankle": [3.0719, 0.3015, 0.001, 0.6008, -0.0167], "bicepsflexed": [3.4861, 0.5953, -0.1605, 0.4743, -0.0033], "forearmflexed": [3.3659, 0.3791, -0.0494, 0.55, 0.001], "wrist": [2.8202, 0.1596, 0.1146, 0.6396, 0.0025], "neck": [3.6251, 0.3193, 0.0799, 0.325, 0.0065]},
    "f": {"chest": [4.542, 0.4937, 0.0836, 0.4775, 0.0129], "chestbreadth": [3.2992, 0.3187, -0.0284, 0.5438, 0.0012], "chestdepth": [3.1934, 0.6195, 0.074, 0.5242, 0.013], "waist": [4.4378, 0.6968, 0.0145, 0.5409, 0.0131], "waistbreadth": [3.3923, 0.62, 0.007, 0.6472, 0.0098], "waistdepth": [3.0203, 0.8236, 0.2835, 0.4166, 0.017], "buttock": [4.6274, 0.4607, 0.0002, 0.6279, 0.0006], "buttockdepth": [3.1311, 0.6267, 0.1376, 0.5243, 0.0037], "hipbreadth": [3.572, 0.407, -0.0108, 0.6619, 0.0023], "thigh": [4.1151, 0.5929, -0.1029, 0.6146, -0.0034], "lowerthigh": [3.6866, 0.5052, 0.0374, 0.6219, -0.0075], "calf": [3.6199, 0.4333, -0.0449, 0.5826, -0.0109], "ankle": [3.0806, 0.2966, -0.125, 0.5952, -0.0187], "bicepsflexed": [3.4052, 0.6175, 0.0421, 0.5138, 0.006], "forearmflexed": [3.2754, 0.3881, 0.0089, 0.5617, -0.0034], "wrist": [2.7568, 0.1941, -0.0052, 0.6609, -0.0044], "neck": [3.4949, 0.2856, 0.0896, 0.379, 0.0058]},
}


def sized(sex, k, bmi, height, age=25):
    a, b, c, d, e = GIRTHS[sex][k]; x = np.log(bmi / 24); return float(np.exp(a + b * x + c * x * x + d * np.log(height / 170) + e * (age - 30) / 10))


def tape(V, E, p, n, both=False):
    """Length of a tape round the section of the edges E with the plane (p, n): the hull's perimeter (`both`: of these edges and their mirror)."""
    n = n / np.linalg.norm(n); d = (V - p) @ n; a, b = E[:, 0], E[:, 1]; k = d[a] * d[b] < 0
    if k.sum() < 6:
        return 0.0
    a, b = a[k], b[k]; t = (d[a] / (d[a] - d[b]))[:, None]; Q = V[a] * (1 - t) + V[b] * t
    u = np.cross(n, [0, 0, 1.0] if abs(n[2]) < 0.9 else [1.0, 0, 0]); u /= np.linalg.norm(u); w = np.cross(n, u)
    if both: Q = np.concatenate([Q, Q * [-1, 1, 1]])
    c = np.arange(360) * np.pi / 180; h = (np.stack([Q @ u, Q @ w], 1) @ np.stack([np.cos(c), np.sin(c)])).max(0)
    return float(h.sum() * np.pi / 180)  # (Cauchy: the hull's perimeter is the integral of its support)


class Tape:
    def __init__(s, faces, part):
        """part: per vertex 'trunk' | 'arm' | 'leg' (0, 1, 2) of the figure's left side or middle, −1 the rest."""
        E = {tuple(sorted((f[i], f[(i + 1) % len(f)]))) for f in faces for i in range(len(f))}; E = np.array(sorted(E))
        s.E = {k: E[(part[E[:, 0]] == k) & (part[E[:, 1]] == k)] for k in (0, 1, 2)}; s.part = part; s.full = None; s.E["seat"] = E[np.isin(part[E[:, 0]], (0, 2)) & np.isin(part[E[:, 1]], (0, 2))]

    def __call__(s, V, J):
        up = np.array([0, 1.0, 0]); y0 = V[:, 1].min(); H = np.ptp(V[:, 1]); o = {"height": H}
        ring = lambda y: tape(V, s.E[0], np.array([0, y, 0]), up)  # noqa: E731
        S, El, W, Hi, K, A = (J[b] for b in ("upperarm_L", "forearm_L", "hand_L", "thigh_L", "shin_L", "foot_L"))
        T = V[s.part == 0]; mid = T[(np.abs(T[:, 0]) < 0.012) & (T[:, 1] < Hi[1] + 0.02)]; crotch = mid[:, 1].min()
        o["inseam"], o["knee_h"], o["c7"] = crotch - y0, K[1] - y0 - 0.02, J["neck"][1] - y0 + 0.012
        # the tape's level: the fullest point of the chest; the narrowest of the waist; the fullest of the seat
        if s.full is None: i = np.flatnonzero((s.part == 0) & (V[:, 1] > S[1] - 0.24) & (V[:, 1] < S[1] - 0.1 * H / 1.65) & (V[:, 0] > 0.04)); s.full = i[V[i, 2].argmax()]  # one point of the net, found on the first body: a level sought anew each time jumps
        yb = V[s.full, 1]
        o["bust"], o["underbust"] = ring(yb), ring(yb - 0.075 * H / 1.6)
        o["waist"] = min(ring(y) for y in np.linspace(Hi[1] + 0.10, yb - 0.10, 9)); e = s.E["seat"]; e = e[(V[e[:, 0], 0] > -0.002) & (V[e[:, 1], 0] > -0.002)]; o["hip"] = max(tape(V, e, np.array([0, y, 0]), up, True) for y in np.linspace(Hi[1] - 0.05 * H / 1.6, Hi[1] + 0.06 * H / 1.6, 8))
        nk = J["head"] - J["neck"]; o["neck"] = min(tape(V, s.E[0], J["neck"] + nk * t, nk) for t in (0.35, 0.5, 0.65))
        leg = lambda t, a, b: tape(V, s.E[2], a + (b - a) * t, up)  # noqa: E731
        e = s.E["seat"]; o["thigh"] = tape(V, e[(V[e[:, 0], 0] > 0) & (V[e[:, 1], 0] > 0)], np.array([0, crotch - 0.025, 0]), up); o["hand"] = np.linalg.norm(V[s.part == 1] - W, axis=1)[(V[s.part == 1] - W) @ (W - El) > 0].max() - 0.008; o["knee"] = leg(1.0, Hi, K); o["calf"] = max(leg(t, K, A) for t in (0.2, 0.27, 0.34, 0.41))
        o["biceps"] = max(tape(V, s.E[1], S + (El - S) * t, El - S) for t in (0.45, 0.55, 0.65)); o["wrist"] = min(tape(V, s.E[1], El + (W - El) * t, W - El) for t in (0.9, 0.95, 1.0))
        o["shoulder"] = 2 * (S[0] + 0.015) + 0.01; o["arm"] = np.linalg.norm(El - S) + np.linalg.norm(W - El) + 0.015
        def box(p):
            a, b = s.E[0][:, 0], s.E[0][:, 1]; d = V[:, 1] - p; k = d[a] * d[b] < 0; a, b = a[k], b[k]; t = (d[a] / (d[a] - d[b]))[:, None]; q = V[a] * (1 - t) + V[b] * t; return np.ptp(q[:, 0]), np.ptp(q[:, 2])
        yw = min(np.linspace(Hi[1] + 0.10, yb - 0.10, 9), key=ring); o["waistbreadth"], o["waistdepth"] = box(yw); o["chestbreadth"], o["chestdepth"] = box(yb)
        o["buttockdepth"] = max(box(y)[1] for y in np.linspace(crotch + 0.03, Hi[1] + 0.05, 6)); q = V[(s.part == 0) | (s.part == 2) | (s.part == -1)]; q = q[(q[:, 1] > crotch - 0.06) & (q[:, 1] < Hi[1] + 0.05) & (np.abs(q[:, 0]) < 0.35 * H)]; o["hipbreadth"] = 2 * q[:, 0].max()
        o["lowerthigh"] = leg(0.86, Hi, K); o["ankle"] = min(leg(t, K, A) for t in (0.8, 0.85, 0.9)); o["forearm"] = max(tape(V, s.E[1], El + (W - El) * t, W - El) for t in (0.12, 0.2, 0.28))
        return {k: v * 100 for k, v in o.items()}
