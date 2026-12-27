"""The one body of the game: MakeHuman's CC0 shapes brought together into one mesh, one skeleton and a set of shape changes, for
web/js/ext/game/people/body.js, which makes any figure of it (sex, age, height, build, muscle, widths, leg length) once, when the
figure is created. Data: tools/blender/mh.py. Output: web/assets/game/people/body.0-3.gz (a JSON head and typed arrays, one gzip in four pieces: no file over 1 MB).

  MH_DATA=… uv run --no-project --with numpy python tools/people/build.py [--check]"""
import gzip
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "tools/blender"), str(ROOT / "tools/people")]
import humans as HU  # noqa: E402
from measure import SIZES, Tape, sized  # noqa: E402
import face as FA  # noqa: E402
from rig import BONES, HEADS, PARENT, weights  # noqa: E402

OUT = ROOT / "web/assets/game/people"
AXES = dict(sex=[0, 1], age=[0, 0.1875, 0.5, 1], muscle=[0, 0.5, 1], weight=[0, 0.5, 1], height=[0, 0.5, 1])
M, T = "measure/measure-", "female-young-averagemuscle-averageweight-"
PAIRS = {"shoulder": M + "shoulder-dist", "bust": M + "bust-circ", "underbust": M + "underbust-circ", "waist": M + "waist-circ", "hip": M + "hips-circ", "neck": M + "neck-circ",
         "biceps": M + "upperarm-circ", "wrist": M + "wrist-circ", "thigh": M + "thigh-circ", "knee": M + "knee-circ", "calf": M + "calf-circ", "ankle": M + "ankle-circ",
         "upperleg": M + "upperleg-height", "lowerleg": M + "lowerleg-height", "upperarm": M + "upperarm-length", "lowerarm": M + "lowerarm-length",
         "nape": M + "napetowaist-dist", "torso": "torso/torso-scale-vert", "chestdeep": "torso/torso-scale-depth", "hand": ("armslegs/l-hand-scale", "armslegs/r-hand-scale"),
         "cheek": ("cheek/l-cheek-volume", "cheek/r-cheek-volume"), "chins": "neck/neck-double", "armfat": None, "bones": None,
         "pec": "torso/torso-muscle-pectoral", "dorsi": "torso/torso-muscle-dorsi", "vee": "torso/torso-vshape", "tone": "stomach/stomach-tone", "belly": "stomach/stomach-pregnant", "seat": "buttocks/buttocks-volume", "hipdeep": "hip/hip-scale-depth", "hipwide": "hip/hip-scale-horiz", "chestwide": "torso/torso-scale-horiz",
         **{k: (f"armslegs/l-{t}", f"armslegs/r-{t}") for k, t in dict(delt="upperarm-shoulder-muscle", arm="upperarm-muscle", fore="lowerarm-muscle", thighm="upperleg-muscle", calfm="lowerleg-muscle", forefat="lowerarm-fat", thighfat="upperleg-fat", calffat="lowerleg-fat").items()}}  # (armfat: Body.layer)
NEW = ["bones", "pec", "dorsi", "vee", "tone", "belly", "seat", "hipdeep", "hipwide", "chestwide", "delt", "arm", "fore", "thighm", "calfm", "forefat", "thighfat", "calffat"]
CALM = {"breast/nipple-point-decr": 1.0, "breast/nipple-size-decr": 1.0, **HU.LIP_CLOSURE}

# what gives a grown body its form beside its girths: muscle where a healthy person who does no sport has it
FORM = {"m": dict(pec=0.5, dorsi=0.5, vee=0.15, tone=0.4, delt=0.6, arm=0.5, fore=0.5, thighm=0.5, calfm=0.6, bones=1.5), "f": dict(dorsi=0.1, tone=0.25, delt=0.2, arm=0.15, fore=0.1, thighm=0.15, calfm=0.3, bones=1.2)}
WEIGHTS = [15, 17, 18.5, 20, 22, 24, 26, 29, 32, 35]  # kg/m²: a body is fitted at each, body.js goes between them
# our tape's names of ANSUR's: girths move with it from the young mean, breadths and depths too
SAME = dict(bust="chest", underbust="chest", waist="waist", hip="buttock", thigh="thigh", calf="calf", biceps="bicepsflexed", forearm="forearmflexed", wrist="wrist", neck="neck", ankle="ankle", lowerthigh="lowerthigh", **{k: k for k in ("chestbreadth", "chestdepth", "waistbreadth", "waistdepth", "buttockdepth", "hipbreadth")})


class Body:
    def __init__(s):
        B = s.B = HU.base(); s.ids = np.array(B.body); s.eye = np.array(B.eye_obj[1]); s.nb, s.ne = len(s.ids), len(s.eye)
        at = {int(v): i for i, v in enumerate(s.ids)}; s.F = [tuple(at[int(i)] for i in f) for f in B.body_faces]
        x, W = [], []; s.W, s.part = weights(B, s.ids); s.even()
        for a in AXES["sex"]:
            for b in AXES["age"]:
                for c in AXES["muscle"]:
                    for d in AXES["weight"]:
                        for e in AXES["height"]:
                            x.append(s.pack(B.macro(gender=a, age=b, muscle=c, weight=d, height=e, extra=CALM)))
        X = np.stack(x); Z = X[:, :s.nb * 3].reshape(8, 3, 3, 3, s.nb, 3)  # (sex and age, muscle, weight, height)
        # what weight adds to an arm is one soft layer: the heaviest arm is modelled with an oblique fold behind the armpit that stands out as a ridge when it is raised
        own = (Z[:, :, 2] - Z[:, :, 1]).transpose(3, 0, 1, 2, 4).reshape(s.nb, -1); d = s.soft(own)
        Z[:, :, 2] += (d - own).reshape(s.nb, 8, 3, 3, 3).transpose(1, 2, 3, 0, 4); s.mean = X.mean(0); U, S, Vt = np.linalg.svd(X - s.mean, full_matrices=False)
        k = next(k for k in range(1, len(S)) if np.abs(((U[:, :k] * S[:k]) @ Vt[:k]) - (X - s.mean)).max() < 2.5e-3)
        s.coef, s.basis = U[:, :k] * S[:k], Vt[:k]; print("shapes", X.shape, "kept", k)
        z = s.pack(np.zeros_like(B.V)); s.local = np.stack([(s.bones(z) if k == "bones" else s.layer(z)) if t is None else s.pack(sum(B.target(u + w) for u in ([t] if isinstance(t, str) else t))) - z for k, t in PAIRS.items() for w in ("-incr", "-decr")]); L = s.local[:, :s.nb * 3]; keep = 2 * list(PAIRS).index("bones"); own = L[keep:keep + 2].copy(); L[:] = s.soft(L.T.reshape(s.nb, -1)).reshape(s.nb * 3, -1).T; L[keep:keep + 2] = own
        s.tape = Tape(s.F, s.part)

    def soft(s, d, rounds=25):
        """Displacements d (points first) without their small folds, on the upper arms and round the armpits."""
        e, n = s.links(); arm = s.W[:, [i for i, b in enumerate(BONES) if b.startswith(("shoulder", "upperarm", "elbow"))]].sum(1)[:, None]
        mean = lambda x: np.stack([np.bincount(e[:, 0], x[e[:, 1], c], s.nb) + np.bincount(e[:, 1], x[e[:, 0], c], s.nb) for c in range(x.shape[1])], 1) / n  # noqa: E731
        for _ in range(4): arm = np.maximum(arm, mean(arm))
        k = 0.7 * np.clip(arm * 3, 0, 1)
        for _ in range(rounds): d = d * (1 - k) + mean(d) * k
        return d

    def layer(s, z):
        """One centimetre of fat round the arms, as it lies on a stout arm: even from the shoulder's cap to over the elbow, more behind and below, little on the forearm, none at the wrist."""
        B, d = s.B, np.zeros_like(z); P = B.V[s.ids]; ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1)); D = d[:s.nb * 3].reshape(-1, 3)  # noqa: E731
        for q in "LR":
            S, E, H = (B.bone_head(B.V, HEADS[f"{b}_{q}"]) for b in ("upperarm", "forearm", "hand")); on = s.W[:, [i for i, b in enumerate(BONES) if b[-2:] == "_" + q and b.startswith(("shoulder", "upperarm", "elbow", "forearm"))]].sum(1); a, f = E - S, H - E; t, u = (P - S) @ a / (a @ a), (P - E) @ f / (f @ f); up = (u <= 0)
            r = np.where(up[:, None], P - S - t[:, None] * a, P - E - u[:, None] * f); r /= np.maximum(np.linalg.norm(r, axis=1, keepdims=True), 1e-6); amt = np.where(up, ss(t, -0.12, 0.3) * (1 - 0.35 * ss(t, 0.65, 1.0)), 0.65 * (1 - ss(u, 0.05, 0.95)))
            D += r * (0.01 * amt * np.clip(on, 0, 1) * (1 + 0.3 * r @ np.array([0, -0.8, -0.6])))[:, None]
        return d

    def bones(s, z):
        """What lies close under the skin and MakeHuman's mean leaves out: collar bones with the hollows over them, shoulder blades, the furrow of the spine, kneecap, point of the elbow, the neck's two cords."""
        B, d = s.B, np.zeros_like(z); P = B.V[s.ids]; D = d[:s.nb * 3].reshape(-1, 3); h = lambda b: B.bone_head(B.V, b); ss = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1)); N = np.zeros_like(P)  # noqa: E731
        for f in s.F: n = np.cross(P[f[2]] - P[f[0]], P[f[3]] - P[f[1]]); N[list(f)] += n
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9); trunk = np.clip(1.4 - 2 * s.W[:, [i for i, b in enumerate(BONES) if b.startswith(("upperarm_mid", "forearm", "hand", "head", "jaw"))]].sum(1), 0, 1)
        def line(a, b, side, r):  # a ridge from a to b as seen from the side (its two other axes), r wide
            ax = [i for i in range(3) if i != side]; p, a, b = P[:, ax], a[ax], b[ax]; t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1); q = p - a - t[:, None] * (b - a); return np.exp(-(q ** 2).sum(1) / (2 * r * r)), t, q[:, -1] if side == 2 else q[:, 0]
        amt = np.zeros(s.nb); S = np.ptp(P[:, 1]) / 1.6; front, back = np.clip(N[:, 2] * 1.6 + 0.5, 0, 1), np.clip(-N[:, 2] * 1.6 + 0.4, 0, 1); neck = h("neck01")
        for q, sg in (("L", 1), ("R", -1)):
            sh, st, el, kn = h(f"upperarm01.{q}"), h(f"clavicle.{q}"), h(f"lowerarm01.{q}"), h(f"lowerleg01.{q}"); a = st + [sg * 0.008, 0.002, 0]; b = sh + [-sg * 0.012, 0.034 * S, 0]; up = lambda y: (P + [0, -y * S, 0])  # noqa: E731
            r, t, y = line(a, b, 2, 0.0125 * S); amt += 0.014 * r * front * trunk; r, t, y = line(a + [sg * 0.03, 0.024 * S, 0], b + [-sg * 0.03, 0.022 * S, 0], 2, 0.013 * S); amt -= 0.012 * r * front * trunk; r, t, y = line(a + [sg * 0.05, -0.026 * S, 0], b + [-sg * 0.015, -0.03 * S, 0], 2, 0.015 * S); amt -= 0.0055 * r * front * trunk
            tip = np.array([sg * 0.075 * S, sh[1] - 0.16 * S, 0]); root = np.array([sg * 0.062 * S, sh[1] - 0.022 * S, 0]); top = sh + [-sg * 0.01, 0.022 * S, 0]
            for u, v, k, w in ((top, root, 0.006, 0.013), (root, tip, 0.011, 0.013), (tip, sh + [-sg * 0.015, -0.07 * S, 0], 0.0035, 0.014)): amt += k * line(u, v, 2, w * S)[0] * back * trunk  # spine of the blade, its inner and outer edge
            amt -= 0.0035 * line(root + [-sg * 0.026 * S, 0.02 * S, 0], tip + [-sg * 0.02 * S, -0.02 * S, 0], 2, 0.011 * S)[0] * back * trunk
            low = np.array([sg * 0.032 * S, h("spine04")[1], 0]); amt += 0.0035 * line(low, np.array([sg * 0.03 * S, sh[1] - 0.12 * S, 0]), 2, 0.014 * S)[0] * back * trunk  # the long muscles beside the spine
            cap = np.exp(-(((P - kn - [0, 0.012 * S, 0]) * [1, 0.85, 0])[:, :2] ** 2).sum(1) / (2 * (0.017 * S) ** 2)) * np.clip(N[:, 2] * 2, 0, 1); near = np.linalg.norm(P - kn, axis=1) < 0.12 * S; amt += 0.0055 * cap * near
            for dx, dy, k in ((0.034, 0.0, -0.003), (-0.034, 0.0, -0.0035), (0, -0.05, 0.003), (0.03, 0.055, 0.0015), (-0.032, 0.045, 0.004)): amt += k * np.exp(-((P[:, 0] - kn[0] - sg * dx * S) ** 2 + (P[:, 1] - kn[1] - dy * S) ** 2) / (2 * (0.014 * S) ** 2)) * front * near  # hollows beside it, the shin's knob, the inner thigh muscle over it
            f = el - sh; f /= np.linalg.norm(f); g = h(f"wrist.{q}") - el; g /= np.linalg.norm(g); o = el - 0.03 * S * (g - f) / np.linalg.norm(g - f); amt += 0.007 * np.exp(-((P - o) ** 2).sum(1) / (2 * (0.015 * S) ** 2))
            m = np.array([sg * 0.058 * S, h("head")[1] + 0.045 * S, 0]); r, t, y = line(st + [-sg * 0.004, 0.006, 0], m, 2, 0.0095 * S); amt += 0.0045 * r * np.clip(N[:, 2] + 0.5, 0, 1) * ss((h("head")[1] - 0.05 * S - P[:, 1]) / (0.03 * S)) * ss(4 * t + 0.4)
        groove = np.exp(-(P[:, 0] / (0.0095 * S)) ** 2 / 2) * back * ss((P[:, 1] - h("spine05")[1] + 0.02) / 0.06) * ss((neck[1] - 0.01 - P[:, 1]) / 0.06); amt -= 0.0045 * groove; pit = np.exp(-((P[:, 0]) ** 2 + (P[:, 1] - h("clavicle.L")[1] - 0.012 * S) ** 2) / (2 * (0.011 * S) ** 2)) * front; amt -= 0.008 * pit
        D += N * amt[:, None]; e, n = s.links(); D[:] = 0.75 * D + 0.25 * np.stack([np.bincount(e[:, 0], D[e[:, 1], c], s.nb) + np.bincount(e[:, 1], D[e[:, 0], c], s.nb) for c in range(3)], 1) / n; return d

    def links(s):
        e = np.array([(a, b) for f in s.F for a, b in zip(f, f[1:] + f[:1])]); return e, np.bincount(e.ravel(), minlength=s.nb)[:, None]

    def even(s, rounds=6):
        """Round shoulder and armpit a point moves nearly as its neighbours do: a step in the weights stands as an oblique ridge on a raised arm.
        Four bones a point are kept in every round, so that no weight is cut off at the end."""
        e, n = s.links(); at = [i for i, b in enumerate(BONES) if b.startswith(("shoulder", "upperarm"))]
        for _ in range(rounds):
            m = np.zeros_like(s.W); np.add.at(m, e[:, 0], s.W[e[:, 1]]); np.add.at(m, e[:, 1], s.W[e[:, 0]]); k = np.clip(s.W[:, at].sum(1, keepdims=True) * 3, 0, 1) * 0.6
            W = s.W * (1 - k) + m / n * k; W[W < np.sort(W, 1)[:, -4:-3]] = 0; s.W = W / W.sum(1, keepdims=True)

    def pack(s, V):
        return np.concatenate([V[s.ids], V[s.eye], [s.B.bone_head(V, h) if isinstance(h, str) else np.mean([s.B.bone_head(V, q) for q in h], 0) for h in HEADS.values()]]).ravel()

    def shape(s, macro, local):
        """The same sum as body.js: the corners' coefficients blended along each axis, then the local changes."""
        w = np.ones(1)
        for k, ax in AXES.items():
            v = np.clip(macro[k], ax[0] - 0.3 * (k == "weight"), ax[-1] + 1.2 * (k == "weight")); i = int(np.clip(np.searchsorted(ax, v, "right") - 1, 0, len(ax) - 2)); t = (v - ax[i]) / (ax[i + 1] - ax[i]); u = np.zeros(len(ax)); u[i], u[i + 1] = 1 - t, t; w = np.outer(w, u).ravel()
        x = s.mean + (w @ s.coef) @ s.basis
        for i, k in enumerate(PAIRS):
            v = local.get(k, 0); x = x + abs(v) * s.local[2 * i + (v < 0)]
        P = x.reshape(-1, 3); V, E, J = P[:s.nb], P[s.nb:s.nb + s.ne], P[s.nb + s.ne:]; J = dict(zip(HEADS, J))
        return V, E, J

    def fit(s, sex):
        """The young adult with the mean sizes: macro height, weight and the local changes that bring the tape to SIZES."""
        want = SIZES[sex]; form = FORM[sex]; free = ["height", "weight"] + [k for k in PAIRS if k not in ("ankle", "chestdeep", "cheek", "chins", "armfat", "forefat", *NEW) and (sex == "f" or k not in ("underbust", "nape", "knee"))]
        x = np.array([0.5, 0.45] + [0.0] * (len(free) - 2)); base = dict(sex=1.0 if sex == "m" else 0.0, age=0.5, muscle=0.55 if sex == "m" else 0.5)
        def run(x):
            q = {**form, **dict(zip(free, x))}; V, _, J = s.shape({**base, "height": q.pop("height"), "weight": q.pop("weight")}, q); m = s.tape(V, J)
            return m, np.array([(m[k] - v) / (0.5 if k == "height" else 1.0) for k, v in want.items()] + list(0.6 * (x - [0.5, 0.45] + 0 * x if len(x) == 2 else 0.6 * np.concatenate([(x[:2] - [0.5, 0.45]) * 2, x[2:]]))))
        for _ in range(14):
            _, r = run(x); G = np.stack([(run(x + 0.04 * np.eye(len(x))[i])[1] - r) / 0.04 for i in range(len(x))], 1)
            x = np.clip(x - 0.8 * np.linalg.lstsq(G, r, rcond=None)[0], [0.02, 0.02] + [-1.3] * (len(x) - 2), [0.98, 0.98] + [1.3] * (len(x) - 2))
        m, _ = run(x); q = {**form, **{k: round(float(v), 4) for k, v in zip(free, x)}}
        print(sex, q); print("  " + "  ".join(f"{k} {m[k]:.1f}/{v:.1f}" for k, v in want.items()))
        return q, {k: round(m[k], 2) for k in m}

    def bmi(s, V):
        """kg/m² of a body at 1010 kg/m³."""
        T = s.T = getattr(s, "T", None) if getattr(s, "T", None) is not None else np.array([t for f in s.F for t in ((f[0], f[1], f[2]), (f[0], f[2], f[3]))]); return abs((V[T[:, 0]] * np.cross(V[T[:, 1]], V[T[:, 2]])).sum()) / 6 * 1010 / np.ptp(V[:, 1]) ** 2

    def grow(s, sex, own, young):
        """The same person lighter and heavier: the young mean's sizes changed as ANSUR's people change with their weight for height."""
        base = dict(sex=1.0 if sex == "m" else 0.0, age=0.5, muscle=0.55 if sex == "m" else 0.5, height=own["height"]); start = {k: v for k, v in own.items() if k not in ("height", "weight")}; V0, _, J0 = s.shape({**base, "weight": own["weight"]}, start); b0 = s.bmi(V0); m0 = s.tape(V0, J0); H = m0["height"]
        free = ["weight", "neck", "bust", "waist", "hip", "thigh", "calf", "ankle", "biceps", "wrist", "forefat", "chestdeep", "chestwide", "hipdeep", "hipwide", "seat", "tone", "armfat"] + (["underbust"] if sex == "f" else ["pec"]); lo, hi = {"weight": -0.25, "armfat": 0}, {"weight": 2.1, "waist": 2, "hip": 2, "underbust": 1.4, "bust": 1.4, "thigh": 2, "armfat": 1.6, "tone": 0.8, "pec": 0.8}; out = {}
        rate = lambda k, b: sized(sex, SAME[k], b, H) / sized(sex, SAME[k], b0, H)  # noqa: E731
        for run_ in ([b for b in WEIGHTS if b < b0][::-1], [b for b in WEIGHTS if b >= b0]):
            x = np.array([own["weight"]] + [start.get(k, 0.0) for k in free[1:]])
            x1 = x.copy()
            for b in run_:
                x0 = x.copy(); want = {k: m0[k] * rate(k, b) for k in SAME}; fade = float(np.clip((36 - b) / 12, 0.25, 1)); q0 = {**start, "bones": start["bones"] * (1.25 if b < 18.6 else fade), "tone": start["tone"] * fade, "cheek": float(np.clip((b - b0) * 0.05, -0.8, 0.6)), "belly": float(np.clip((b - 22) * (0.06 if sex == "m" else 0.012), 0, 0.65)), "chins": float(np.clip((b - 25) * 0.07, 0, 0.7))}
                def run(x):
                    q = {**q0, **dict(zip(free[1:], x[1:]))}; V, _, J = s.shape({**base, "weight": x[0]}, q); m = s.tape(V, J); return V, m, q, np.array([(m[k] - v) / v * 60 * (0.6 if k.endswith(("depth", "breadth")) else 1) for k, v in want.items() if k in m0] + [(s.bmi(V) - b) * 3] + list(0.5 * (x - x0) * np.where(np.array(free) == "weight", 2, 1)) + list(0.7 * (x - x1)[1:]))
                a, z = np.array([lo.get(k, -1.4) for k in free]), np.array([hi.get(k, 1.4) for k in free]); best = None
                for push in (0, 0.2, 0.4):  # (a tape's level can jump from one fold to the next: more than one start)
                    x = np.clip(x0 + (push * np.sign(b - b0)) * (np.array(free) == "weight"), a, z); r = run(x)[3]
                    for _ in range(12):
                        G = np.stack([(run(x + 0.03 * e)[3] - run(x - 0.03 * e)[3]) / 0.06 for e in np.eye(len(x))], 1); t, on = 1.0, np.ones(len(x), bool)
                        for _ in range(4): d = np.linalg.lstsq(np.concatenate([G * on, 0.4 * np.eye(len(x))]), np.concatenate([r, 0 * x]), rcond=None)[0] * on; on &= ~(((x <= a + 1e-6) & (d > 0)) | ((x >= z - 1e-6) & (d < 0)))  # (what stands at its limit stays there)
                        while t > 0.05 and (n := run(y := np.clip(x - t * d, a, z))[3]) @ n >= r @ r: t /= 2
                        if t <= 0.05 or r @ r - n @ n < 0.02: break
                        x, r = y, n
                    if best is None or r @ r < best[0]: best = (r @ r, x)
                    if best[0] < 3: break
                x = best[1]
                V, m, q, _ = run(x); out[b] = {"weight": round(float(x[0]), 4), **{k: round(float(v), 4) for k, v in q.items() if abs(v) > 1e-3}}
                print(sex, b, f"has {s.bmi(V):.1f} ", "  ".join(f"{k} {m[k]:.1f}/{v:.1f}" for k, v in want.items()), flush=True)
        return [[b, out[b]] for b in WEIGHTS] + [[round(float(b0), 2), {k: v for k, v in own.items() if k != "height"}]]


def head_uv(s):
    """The face textures' own layout (chars_tex.py face_maps): laid out on the reference body, once for all."""
    B, V = s.B, HU.skeleton()["V"]; D = HU.Dresser(V); r = D.inbody & (D.headw > 0.5); eye = V[B.eye_obj[1]]; zc = (V[r, 2].max() + V[r, 2].min()) / 2
    P = V[s.ids]; return np.stack([np.clip(0.5 + np.arctan2(P[:, 0], P[:, 2] - zc) / 3.8, 0, 1), np.clip(0.55 + (P[:, 1] - eye[:, 1].mean()) / 0.3, 0, 1)], 1), np.clip(D.headw[s.ids], 0, 1)


def main():
    s = Body(); fits = {k: s.fit(k) for k in "fm"}; uvh, headw = head_uv(s); H = FA.Faces(s)
    young = {k: H.fit(k, dict(sex=float(k == "m"), age=0.5, muscle=0.55 if k == "m" else 0.5, height=f[0]["height"], weight=f[0]["weight"]), {a: b for a, b in f[0].items() if a not in ("height", "weight")}) for k, f in fits.items()}
    # corners by their place in MakeHuman's body layout: a point on a seam becomes two
    key, src, uv, F = {}, [], [], []
    for f, g in zip(s.F, s.B.body_faces):
        o = []
        for i, t in zip(f, s.B.fuv[tuple(int(v) for v in g)]):
            k = (i, round(t[0], 5), round(t[1], 5))
            if k not in key:
                key[k] = len(src); src.append(i); uv.append(t)
            o.append(key[k])
        F += [(o[0], o[1], o[2]), (o[0], o[2], o[3])]
    j = np.argsort(-s.W, 1)[:, :4]; w = np.take_along_axis(s.W, j, 1); w = w / w.sum(1, keepdims=True); q = np.floor(w * 255 + 0.5); q[:, 0] += 255 - q.sum(1)
    arrs, head = [], {}
    def put(n, a, t):
        a = np.ascontiguousarray(a).astype(t); off = sum(len(b) for b in arrs); head[n] = [off, int(a.size), t]; b = a.tobytes(); arrs.append(b + b"\0" * (-len(b) % 4))
    put("mean", s.mean, "<f4"); bs = np.maximum(np.abs(s.basis).max(1) / 32767, 4e-5 / np.abs(s.coef).max(0)); put("basis", np.round(s.basis / bs[:, None]), "<i2"); put("bscale", bs, "<f4"); put("coef", s.coef, "<f4")
    ls = np.maximum(np.abs(s.local).max(1) / 32767, 4e-5);  # (steps of 0.04 mm: finer than anyone sees, and it packs well)
    put("local", np.round(s.local / ls[:, None]), "<i2"); put("lscale", ls, "<f4")
    put("src", src, "<u2"); put("index", np.array(F).ravel(), "<u2"); put("uv", uv, "<f4"); put("uvh", uvh, "<f4"); put("headw", headw * 255, "u1"); put("ji", j, "u1"); put("jw", q, "u1"); put("part", s.part, "i1")
    c = np.load(ROOT / "tools/people/correct.npz"); c = dict(c); c["shape"][2:, (c["joint"] & 1) == 1] = 0; put("fix", c["shape"].transpose(1, 0, 2), "<i2"); put("fixj", c["joint"], "u1"); put("fixb", c["bone"], "u1")  # (skinfit.py)
    put("faceat", H.ids, "<u2"); put("face", np.round(H.D / 1e-4), "<i2"); put("expr", np.round(H.E / 1e-4), "<i2"); put("rim", H.rim, "<u2"); put("scalp", np.round(H.scalp), "i1")
    for k in ("lips", "red", "thin", "jaw"): put("on." + k, np.clip(getattr(H, k), 0, 1) * 255, "u1")
    ef = [t for f in s.B.eye_obj[0] for t in ((f[0], f[1], f[2]), (f[0], f[2], f[3]))[: len(f) - 2]]; put("eye", np.array(ef).ravel(), "<u2")
    old = {}  # where the present hair pieces sit: the head of the bodies they were made on
    for b, m in (("m1", dict(gender=1.0, age=0.5, muscle=0.55, weight=0.5, height=0.525)), ("f1", dict(gender=0.0, age=0.5, muscle=0.45, weight=0.45, height=0.56))):
        O = HU.fit(m)[0][s.ids][headw > 0.98]; old[b] = [O.min(0).round(4).tolist(), O.max(0).round(4).tolist()]
    meta = dict(faces=list(FA.FACE), mean_face=young, hairhead=old, axes=AXES, locals=list(PAIRS), bones=[[b, PARENT[b]] for b in BONES], heads=list(HEADS), nb=s.nb, ne=s.ne, k=len(s.basis), young={k: v[0] for k, v in fits.items()}, grow={k: sorted(s.grow(k, *v), key=lambda x: x[0]) for k, v in fits.items()}, sizes={k: v[1] for k, v in fits.items()}, a=head)
    h = json.dumps(meta, separators=(",", ":")).encode(); h += b" " * (-len(h) % 4); OUT.mkdir(exist_ok=True)
    b = np.array([len(h)], "<u4").tobytes() + h + b"".join(arrs); z = gzip.compress(b, 9, mtime=0); [(OUT / f"body.{i}.gz").write_bytes(z[i * len(z) // 4:(i + 1) * len(z) // 4]) for i in range(4)]; assert len(z) < 4e6; print("points", len(src), "faces", len(F), "bones", len(BONES), "bytes", len(b), "gz", len(z))
    np.savez(ROOT / "data/interim/people_check.npz", **{k: s.shape({**dict(sex=1.0 if k == "m" else 0.0, age=0.5, muscle=0.55 if k == "m" else 0.5), "height": f[0]["height"], "weight": f[0]["weight"]}, {a: b for a, b in f[0].items() if a not in ("height", "weight")})[0] for k, f in fits.items()})


if __name__ == "__main__":
    main()
