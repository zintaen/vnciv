"""The head's own shapes for build.py: MakeHuman's CC0 face targets as pairs of one name each, kept only at the points they move;
the mean Vietnamese face, fitted to measured people; what an expression moves; the lids' rims and where hair grows.

Mean sizes (mm): 3,068 men and 4,308 women of 18-25 in Hanoi and Bình Dương, measured by hand: table 1 of "Một số kích thước và chỉ số
vùng đầu mặt của người Kinh độ tuổi 18-25 tại Hà Nội và Bình Dương", Tạp chí Nghiên cứu Y học 162(1), 2023, p. 178-185 (means only; how far
people differ from them is not given there, and the height of the open eye, `open`, is chosen, so the spread of our invented faces is chosen, not measured)."""
import numpy as np

MEAN = {"m": dict(circ=554.77, breadth=152.25, length=180.84, zy=138.59, go=119.61, eye=31.55, open=9.0, en=35.19, al=40.76, ch=50.44, ngn=108.29, nsn=50.31, lipup=21.26, chin=42.81, ear=59.15),
        "f": dict(circ=541.70, breadth=148.93, length=174.59, zy=131.24, go=117.88, eye=30.80, open=10.2, en=34.23, al=37.51, ch=48.28, ngn=106.10, nsn=48.12, lipup=24.14, chin=37.04, ear=55.70)}
two = lambda t: (f"eyes/l-eye-{t}", f"eyes/r-eye-{t}")  # noqa: E731
side = lambda d, t: (f"{d}/l-{d[:-1] if d == 'ears' else d}-{t}", f"{d}/r-{d[:-1] if d == 'ears' else d}-{t}")  # noqa: E731
ud = lambda t, a="incr", b="decr": (t + "-" + a, t + "-" + b)  # noqa: E731
E2 = lambda t, a="incr", b="decr": (two(f"{t}-{a}"), two(f"{t}-{b}"))  # noqa: E731
S2 = lambda d, t, a="incr", b="decr": (side(d, f"{t}-{a}"), side(d, f"{t}-{b}"))  # noqa: E731
FACE = {  # name: what + does, what − does
    "headwide": ud("head/head-scale-horiz"), "headdeep": ud("head/head-scale-depth"), "headtall": ud("head/head-scale-vert"), "back": ud("head/head-back-scale-depth"),
    "round": ("head/head-round", "head/head-rectangular"), "square": ("head/head-square", "head/head-invertedtriangular"), "oval": ("head/head-oval", "head/head-triangular"), "diamond": ("head/head-diamond", None),
    "fat": ud("head/head-fat"), "old": ud("head/head-age"), "forehead": ud("forehead/forehead-trans", "forward", "backward"), "foreheadtall": ud("forehead/forehead-scale-vert"), "temple": ud("forehead/forehead-temple"), "browbone": ("forehead/forehead-nubian-decr", "forehead/forehead-nubian-incr"),
    "browup": ud("eyebrows/eyebrows-trans", "up", "down"), "browtilt": ud("eyebrows/eyebrows-angle", "up", "down"), "browout": ud("eyebrows/eyebrows-trans", "forward", "backward"),
    "eyeopen": E2("height2"), "eyeinner": E2("height1"), "eyeouter": E2("height3"), "eyebig": E2("scale"), "eyeapart": E2("trans", "out", "in"), "eyeup": E2("trans", "up", "down"), "eyetilt": ([*two("corner1-down"), *two("corner2-up")], [*two("corner1-up"), *two("corner2-down")]), "eyewide": None,
    "epicanthus": E2("epicanthus", "in", "out"), "fold": E2("eyefold", "down", "up"), "foldfull": E2("eyefold", "convex", "concave"), "foldtilt": E2("eyefold-angle", "up", "down"), "eyedeep": E2("push1", "in", "out"), "bag": E2("bag"),
    "nosewide": ud("nose/nose-scale-horiz"), "noselong": ud("nose/nose-scale-vert"), "nosedeep": ud("nose/nose-scale-depth"), "bridge": ud("nose/nose-greek"), "hump": ud("nose/nose-hump"), "nosecurve": ud("nose/nose-curve", "convex", "concave"), "bridgewide": ud("nose/nose-width1"), "nosemid": ud("nose/nose-width2"), "noselow": ud("nose/nose-width3"),
    "wings": ud("nose/nose-flaring"), "nostrils": ud("nose/nose-nostrils-width"), "tipwide": ud("nose/nose-point-width"), "tipup": ud("nose/nose-point", "up", "down"), "nosevol": ud("nose/nose-volume"), "nosebase": ud("nose/nose-base", "up", "down"),
    "mouthwide": ud("mouth/mouth-scale-horiz"), "mouthup": ud("mouth/mouth-trans", "up", "down"), "mouthout": ud("mouth/mouth-trans", "forward", "backward"), "lipup": ud("mouth/mouth-upperlip-volume"), "liplow": ud("mouth/mouth-lowerlip-volume"), "liptall": ud("mouth/mouth-upperlip-height"), "liplowtall": ud("mouth/mouth-lowerlip-height"), "cupid": ud("mouth/mouth-cupidsbow"), "corners": ud("mouth/mouth-angles", "up", "down"), "philtrum": ud("mouth/mouth-philtrum-volume"), "laugh": ud("mouth/mouth-laugh-lines", "in", "out"),
    "cheekbone": S2("cheek", "bones"), "cheekin": S2("cheek", "inner"), "cheekup": S2("cheek", "trans", "up", "down"),
    "chinwide": ud("chin/chin-width"), "chintall": ud("chin/chin-height"), "chinout": ud("chin/chin-prominent"), "jawout": ud("chin/chin-prognathism"), "jawdrop": ud("chin/chin-jaw-drop"), "jaw": ud("chin/chin-bones"), "cleft": ud("chin/chin-cleft"), "chinpoint": ("chin/chin-triangle", None),
    "ears": S2("ears", "scale"), "earwing": S2("ears", "wing"), "lobe": S2("ears", "lobe"), "earturn": S2("ears", "rot", "backward", "forward"), "eartall": S2("ears", "scale-vert")}
X = "expression/units/asian/"
EXPR = {"blink": (X + "eye-left-closure", X + "eye-right-closure"), "smile": (X + "mouth-corner-puller", X + "mouth-elevation"), "brows": (X + "eyebrows-left-up", X + "eyebrows-right-up")}
# the lid's rim (MakeHuman's points), from the inner corner over the upper lid to the outer corner and back under it
RIM = [13363, 13364, 13369, 13371, 13359, 13352, 13353, 13358, 13357, 13356, 13355, 13354, 13377, 13376, 13375, 13379, 13366, 13374, 13373, 13372, 13370, 13368, 13367, 13378, 13362, 13361, 13360, 13365]
INNER = [7768, 7772, 7767, 7766, 7765, 7748, 7747, 7749, 7750, 7751, 7752, 7753, 7754, 7755, 7756, 11716, 7757, 7758, 7759, 7760, 7761, 7762, 7763, 11717, 7764, 7771, 7770, 7769]  # the same round behind it, where the lid meets the eyeball
# where hair grows, in the head's own round: degrees from the nose, mm over the eyes. The study's forehead: the hairline 68-72 mm over the nose's root (chosen: the rest of the line)
LINE = [(0, 67), (14, 68), (27, 65), (37, 58), (45, 45), (50, 30), (54, 14), (59, 2), (61, -14), (66, -20), (71, -18), (76, -7), (82, 4), (90, 8), (101, 6), (109, -2), (114, -12), (120, -30), (132, -43), (148, -49), (180, -52)]
N, SN, GN, STO, CROWN = 132, 5072, 5171, 520, 881


def target(B, t):
    return 0 if t is None else sum(B.target(u) for u in ([t] if isinstance(t, str) else t))


def wide(B):
    """The eye's outer corner further out, along the eyeball (MakeHuman's own eye is wide open but short)."""
    V, d = B.V, np.zeros_like(B.V)
    for s, c in ((1, 7755), (-1, None)):
        p = V[7755] * [s, 1, 1]; r = V - p; w = np.exp(-(r ** 2).sum(1) / (2 * 0.0075 ** 2)); w[13380:] = 0; d += w[:, None] * [s * 0.004, 0.0002, -0.0026]
    return d


class Faces:
    def __init__(s, body):
        """body: build.Body."""
        B = s.B = body.B; s.body = body; z = body.pack(np.zeros_like(B.V)); P = lambda d: body.pack(d) - z  # noqa: E731
        D = np.stack([P(np.zeros_like(B.V) + (wide(B) * w if k == "eyewide" else target(B, FACE[k][i]))) for k in FACE for i, w in ((0, 1), (1, -1))]).reshape(2 * len(FACE), -1, 3)
        E = np.stack([P(target(B, t)) for t in EXPR.values()]).reshape(len(EXPR), -1, 3); D[np.abs(D) < 2e-5] = 0
        s.ids = np.flatnonzero((np.abs(D).max((0, 2)) > 0) | (np.abs(E).max((0, 2)) > 1e-4)); s.D, s.E = D[:, s.ids], E[:, s.ids]; at = {int(v): i for i, v in enumerate(body.ids)}; s.at = at
        V = B.V; s.mirror = {}; body_v = body.ids; from_ = V[body_v]
        for v in RIM + INNER: s.mirror[v] = int(body_v[np.linalg.norm(from_ - V[v] * [-1, 1, 1], axis=1).argmin()])
        s.rim = [[at[v] for v in RIM], [at[s.mirror[v]] for v in RIM], [at[v] for v in INNER], [at[s.mirror[v]] for v in INNER]]
        s.regions()

    def regions(s):
        """Per point: how far inside the hairline (mm), lips, what reddens (cheeks, nose, ears, chin), what light shines through (ears, the nose's wings)."""
        import humans as HU
        B, V, ids = s.B, HU.skeleton()["V"], s.body.ids; r = HU.Dresser(V); on = r.inbody & (r.headw > 0.5); ey = V[B.eye_obj[1]][:, 1].mean(); zc = (V[on, 2].max() + V[on, 2].min()) / 2
        P = V[ids]; s.ph, s.y = np.degrees(np.arctan2(P[:, 0], P[:, 2] - zc)), (P[:, 1] - ey) * 1000; a = np.abs(s.ph); L = np.array(LINE, float); line = np.interp(a, *L.T)
        q = np.stack([a * 1.5, s.y], 1); t = np.concatenate([np.linspace(p, n, 12)[:-1] for p, n in zip(L * [1.5, 1], (L * [1.5, 1])[1:])] + [L[-1:] * [1.5, 1]]); d = np.linalg.norm(q[:, None] - t[None], axis=2).min(1)
        ear = B.ears[ids] > 0.02; back = np.linalg.norm(P[:, [0, 2]] - [0, zc], axis=1); s.ear = ear; pinna = B.ears[ids] * np.clip((9 - s.y) / 6, 0, 1)  # (what turns an ear reaches 40 mm up the scalp)
        s.scalp = np.where(s.y > line, d, -d); s.scalp[(r.headw[ids] < 0.35)] = -60; s.scalp = np.minimum(s.scalp, 60 - 74 * np.clip((pinna - 0.1) / 0.45, 0, 1)); s.scalp = np.clip(s.scalp, -60, 60)
        g = lambda ph, y, sp, sy: np.exp(-((a - ph) / sp) ** 2 - ((s.y - y) / sy) ** 2)  # noqa: E731
        s.lips = B.lips[ids]; s.red = np.clip(0.7 * g(30, -28, 15, 15) + 0.5 * np.maximum(B.nose[ids], g(0, -36, 9, 9)) + 0.35 * pinna ** 2 + 0.35 * g(0, -92, 14, 10) + 0.25 * g(0, 40, 30, 14), 0, 1)
        far = lambda t: np.abs(B.target(t)[ids]).sum(1); w = far("nose/nose-nostrils-width-incr"); s.wing = w > 0.85 * w.max(); s.corner = s.at[7183]; s.pinna = (B.ears[ids] > 0.45) & (a > 66) & (V[ids, 0] > 0)
        s.lips = np.zeros(len(ids)); near = {}  # the mouth's own rounds of points: all red within the edge of the lips
        for f in B.body_faces: [near.setdefault(int(f[i]), []).append(f) for i in range(4)]
        def round_(a, b):
            o = [a, b]
            while len(o) < 60:
                p, q = o[-2:]; side = {int(v) for f in near[q] if p in f for v in f}; n = [int(v) for f in near[q] for v, w in zip(f, np.roll(f, 1)) if int(w) == q and int(v) not in side] + [int(w) for f in near[q] for v, w in zip(f, np.roll(f, 1)) if int(v) == q and int(w) not in side]
                if not n or n[0] == a: break
                o.append(n[0])
            return o
        for a, b, w in ((455, 7214, 0.22), (466, 7222, 0.8), (467, 7223, 1), (468, 7224, 1), (474, 7229, 1), (520, 7267, 1), (537, 7282, 1)): s.lips[[s.at[v] for v in round_(a, b)]] = w
        s.thin = np.clip(2.5 * pinna - 1.5, 0, 1) + 0.35 * B.nose[ids]; s.jaw = np.clip(np.maximum(np.clip((-46 - s.y) / 10, 0, 1) * np.clip((62 - a) / 14, 0, 1), np.clip((a - 48) / 8, 0, 1) * np.clip((74 - a) / 6, 0, 1) * np.clip((-14 - s.y) / 12, 0, 1)) * np.clip((s.y + 128) / 14, 0, 1), 0, 1)

    def tape(s, V, E):
        """mm, of a head's points V and eyes E."""
        b, at, a, y = s.body, s.at, np.abs(s.ph), s.y; f = ~s.ear; w = lambda m: 2000 * np.abs(V[m, 0]).max(); dist = lambda p, q: 1000 * np.linalg.norm(V[p] - V[q])  # noqa: E731
        from measure import tape
        head = (y > -20) & (a < 181) & f & (s.body.W[:, s.hb] > 0.5); e = s.edges = getattr(s, "edges", None) if getattr(s, "edges", None) is not None else np.array([q for q in b.links()[0] if head[q[0]] and head[q[1]]])
        g, o = V[at[251]], V[(a > 150) & (y > -20) & (y < 40)]; back = o[o[:, 2].argmin()]; n = np.cross([1.0, 0, 0], g - back); n /= np.linalg.norm(n); up = (y > 25)
        i, o_ = s.rim[2][0], s.rim[2][13]; ears = V[s.pinna]
        return dict(circ=1000 * tape(V, e, g, n), breadth=w(up & f), length=1000 * np.linalg.norm(g - back), zy=w(f & (y < 0) & (y > -36) & (a < 72)), go=w(f & (y < -58) & (y > -74) & (a < 80)), eye=dist(i, o_), open=1000 * (V[s.rim[0][5], 1] - V[s.rim[0][20], 1]), en=2000 * V[i, 0], al=w(s.wing), ch=2000 * abs(V[s.corner, 0]), ngn=1000 * (V[at[N], 1] - V[at[GN], 1]), nsn=1000 * (V[at[N], 1] - V[at[SN], 1]), lipup=1000 * (V[at[SN], 1] - V[at[STO], 1]), chin=1000 * (V[at[STO], 1] - V[at[GN], 1]), ear=1000 * np.ptp(ears[:, 1]))

    def add(s, X, q):
        X = X.reshape(-1, 3).copy()
        for i, k in enumerate(FACE):
            v = q.get(k, 0)
            if v: X[s.ids] += abs(v) * s.D[2 * i + (v < 0)]
        return X

    def fit(s, sex, macro, own):
        from rig import BI
        s.hb = BI["head"]; b = s.body; V, E, J = b.shape(macro, own); X = np.concatenate([V, E, np.stack(list(J.values()))]); k = (169.05 if sex == "m" else 156.41) / 100 / np.ptp(V[:, 1]); X *= k; want = MEAN[sex]
        free = ["headwide", "headdeep", "headtall", "back", "eyebig", "eyeopen", "eyewide", "eyeapart", "nosewide", "noselong", "wings", "mouthwide", "mouthup", "chintall", "jaw", "chinwide", "cheekbone", "square", "jawout"]
        fix = {"m": dict(epicanthus=0.35, fold=0.25, foldfull=0.45, eyedeep=-0.35, browbone=0.05, bridge=-0.05, nosedeep=-0.05, tipwide=0.2, lipup=0.05, chinout=0.1, mouthout=-0.4, corners=0.3, cheekin=0.15, chinpoint=0.15),
               "f": dict(epicanthus=0.3, fold=0.1, foldfull=0.5, eyedeep=-0.5, bridge=-0.05, nosedeep=-0.05, tipwide=-0.1, lipup=0.3, liplow=0.2, chinout=0.1, browbone=-0.08, mouthout=-0.45, corners=0.3, cheekin=0.35, fat=0.2, chinpoint=0.2)}[sex]  # (chosen by eye: no measure of them)
        cap = np.array([{"headdeep": 1.1, "back": 0.9, "square": 0.8, "mouthup": 0.9}.get(k, 1.1) for k in free]); x = np.array([-0.6 * (k == "headdeep") for k in free]);  # (from the other side it ends in a flat back of the head)
        H = 0.232 if sex == "m" else 0.221  # (crown to chin: chosen, 1/7.3 of the height)
        def run(x):
            Y = s.add(X / k, {**fix, **dict(zip(free, x))}) * k; m = s.tape(Y[:b.nb], None); m["tall"] = 1000 * (Y[:b.nb, 1].max() - Y[s.at[GN], 1]); w = {**want, "tall": H * 1000}; del w["ear"]
            return m, w, np.concatenate([[(m[j] - w[j]) / {"circ": 4, "open": 0.5, "nsn": 2, "lipup": 3, "chin": 1.3, "go": 1.5, "length": 1.5, "breadth": 2, "tall": 3}.get(j, 1) for j in w], 1.1 * x])
        for _ in range(20):
            r = run(x)[2]; G = np.stack([(run(x + 0.05 * e)[2] - r) / 0.05 for e in np.eye(len(x))], 1); g = G.T @ r; use = ~((np.abs(x) >= cap - 1e-9) & (g * x < 0)); x[use] -= 0.8 * np.linalg.lstsq(G[:, use], r, rcond=None)[0]; x = np.clip(x, -cap, cap)  # (what stands at its limit and would go on stays out of the sum)
        m, w, _ = run(x); print("face", sex, "  ".join(f"{j} {m[j]:.0f}/{w[j]:.0f}" for j in w)); q = {**fix, **{a: round(float(v), 3) for a, v in zip(free, x)}}; print("  ", q); return q
