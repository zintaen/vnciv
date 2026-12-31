"""The four-legged skeleton and its motions, by formula. No recording is used: paws are put where they stand, legs are solved to them.

Space: glTF's (x to the animal's left, y up, z the way it looks), metres. Every bone's rest frame is the world's, so a turn means the same in every
animal of this body plan; what differs is only where the joints sit (per animal) and the numbers of its gaits and poses.

A pose is a dict (Animal.rest); a clip is time -> pose; solve(pose) gives every bone's turn and place.
"""
import math

import numpy as np

X, Y, Z = np.eye(3)
PARENT = {"root": None, "pelvis": "root", "spine1": "pelvis", "spine2": "spine1", "chest": "spine2", "belly": "spine2", "neck1": "chest", "neck2": "neck1", "head": "neck2", "jaw": "head",
          **{f"ear_{s}": "head" for s in "LR"}, **{f"lid_{s}": "head" for s in "LR"},
          "tail1": "pelvis", "tail2": "tail1", "tail3": "tail2", "tail4": "tail3", "tail5": "tail4",
          **{f"{b}_{s}": p if p in ("chest", "pelvis") else f"{p}_{s}" for s in "LR" for b, p in
             (("scapula", "chest"), ("humerus", "scapula"), ("radius", "humerus"), ("fpaw", "radius"), ("ftoe", "fpaw"), ("femur", "pelvis"), ("tibia", "femur"), ("hpaw", "tibia"), ("htoe", "hpaw"))}}
BONES = list(PARENT)
FEET = ("fL", "fR", "hL", "hR")
SHUT, LID = 22., 90.  # degrees: the jaw is built open by the first, the lids up by the second
D = math.radians
unit = lambda v: v / np.linalg.norm(v)  # noqa: E731
ease = lambda t: (lambda u: u * u * (3 - 2 * u))(min(1, max(0, t)))  # noqa: E731
blip = lambda t, a, w: math.exp(-((t - a) / w) ** 2)  # noqa: E731
rx = lambda a: np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])  # noqa: E731
ry = lambda a: np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])  # noqa: E731
rz = lambda a: np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])  # noqa: E731


def turn(p, y=0., r=0.):
    """Pitch (front up), yaw (to the left), roll (left side up), in degrees."""
    return ry(D(y)) @ rx(-D(p)) @ rz(D(r))


def about(a, d):
    """The turn about an axis, degrees."""
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + math.sin(D(d)) * K + (1 - math.cos(D(d))) * K @ K


class Animal:
    def __init__(self, joints):
        """joints: {bone: (x, y, z)} of the left side and the middle; the right side is mirrored."""
        self.at = {b: np.array(joints[b[:-1] + "L" if b.endswith("_R") else b], float) * ([-1, 1, 1] if b.endswith("_R") else 1) for b in BONES}
        self.ball = {k: self.at[f"{k[0]}toe_{k[1]}"] for k in FEET}
        self.sole, self.wrist = (.018, .026), (.028, .022)  # the least height of a ball (and what lies on its edge adds), of a wrist lying and standing
        self.shut, self.hangs = 0., False  # degrees the jaw is built open; a tail that hangs down swings by rolling, not by turning
        self.hoof = None  # a hoof (half its width, how far ahead of its joint it ends, how far behind the sole does): stiff and long, it is lifted until no corner is in the ground
        self.lid = X  # what a left lid turns about (rig.py sets it)
        self.missed = 0.  # how far a standing paw stayed from where it should be (a leg too short), the worst; the same of the fore and the hind legs
        self.short = dict(f=0., h=0.)

    def rest(self):
        """Standing as it was built. A paw: the ball's place (3), how far its shaft leans back (at landing the heel is behind the ball, when it leaves ahead of it), the toes' pitch, the knee outward (degrees),
        and whether the place belongs to the ground (0) or to the body (1: it is told in the body's rest frame)."""
        P = dict(at=np.zeros(3), pel=np.zeros(3), sp=np.zeros((3, 3)), nk=np.zeros((2, 3)), hd=np.zeros(3), jaw=0., chew=0., ear=np.zeros((2, 3)), lid=0., tail=np.zeros((5, 2)), belly=0.)
        for k in FEET:
            w, b = self.at[f"{k[0]}paw_{k[1]}"], self.ball[k]
            P[k] = np.array([*b, math.degrees(math.atan2(b[2] - w[2], w[1] - b[1])), 0., 0., 0.])
        return P

    def solve(self, P):
        """{bone: turn in the world}, {bone: place}"""
        R, at, A = {"root": np.eye(3)}, {"root": np.zeros(3)}, self.at

        def go(b, r=None):
            p = PARENT[b]
            at[b] = at[p] + R[p] @ (A[b] - A[p])
            if r is not None:
                R[b] = R[p] @ r
        at["pelvis"], R["pelvis"] = A["pelvis"] + P["at"], turn(*P["pel"])
        for b, v in zip(("spine1", "spine2", "chest", "neck1", "neck2", "head"), [*P["sp"], *P["nk"], P["hd"]]):
            go(b, turn(*v))
        go("belly", np.eye(3))
        at["belly"] = at["belly"] + R["spine2"] @ np.array([0, -P["belly"], 0])
        go("jaw", turn(self.shut - SHUT * P["jaw"], P["chew"]))
        for i, s in enumerate("LR"):
            p, y, r = P["ear"][i]
            go(f"ear_{s}", turn(p, y * (1 - 2 * i), r * (1 - 2 * i)))
            go(f"lid_{s}", about(self.lid * ([1, 1, 1] if i == 0 else [1, -1, -1]), LID * P["lid"]))
        for i in range(5):  # (the tail points back: its tip goes up when the bone's front goes down)
            go(f"tail{i + 1}", turn(-P["tail"][i][0], *((0, P["tail"][i][1]) if self.hangs else (P["tail"][i][1],))))
        self._own = {b: R[PARENT[b]].T @ R[b] for b in R if PARENT[b]} | {"sag": np.array([0, -P["belly"], 0])}
        for k in FEET:
            self._leg(k, P[k], R, at, go)
        return self._roll(P, R, at) if "roll" in P else (R, at)

    def _roll(self, P, R, at):
        """While a hoofed body rolls from its side onto its belly or falls onto its side its legs go from joint to joint, not along the ground
        (there an elbow would turn over): P["roll"] = (one pose, the other, how far). Lifted until no hoof and no joint is in the ground."""
        own = self._own
        Q, w = [self.solve(p)[0] for p in P["roll"][:2]], P["roll"][2]
        for b in BONES[1:]:
            p = PARENT[b]
            if not b.startswith(("tail", "ear", "lid", "jaw", "belly")):
                a, c = (q[p].T @ q[b] for q in Q)
                R[b] = R[p] @ a @ part(a.T @ c, w)
            elif p:
                R[b] = R[p] @ own[b]
            if b != "pelvis":
                at[b] = at[p] + R[p] @ (self.at[b] - self.at[p] + (own["sag"] if b == "belly" else 0))
        (x, far, near), low = self.hoof, 0.
        for k in FEET:
            b, j = f"{k[0]}toe_{k[1]}", f"{k[0]}paw_{k[1]}"
            h = self.at[b][1]
            low = min(low, at[j][1] - self.wrist[1], *(at[b][1] + (R[b] @ np.array([x * i, y, z]))[1] for i in (-1, 1) for y, z in ((-h, far), (-h, near), (-.6 * h, -.15 * far))))
        for b in BONES[1:]:
            at[b] = at[b] - [0, low, 0]
        return R, at

    def _leg(self, k, F, R, at, go):
        front, s, A = k[0] == "f", k[1], self.at
        up, lo, paw, toe = (f"{b}_{s}" for b in (("humerus", "radius", "fpaw", "ftoe") if front else ("femur", "tibia", "hpaw", "htoe")))
        body, w = "chest" if front else "pelvis", F[6]
        Rb = R[body]
        B = F[:3] * (1 - w) + (at[body] + Rb @ (F[:3] - A[body])) * w
        fw = Rb @ Z  # the frame the leg swings in: the body's when it lies, else upright and looking where the body looks
        f = unit(np.array([fw[0], 0, fw[2]]) * (1 - w) + fw * w)
        u = Y * (1 - w) + (Rb @ Y) * w
        u = unit(u - f * (u @ f))
        fp = unit(Z * (1 - w) + fw * w)  # (a paw on the ground points ahead, whatever way the body turns over it)
        fp = unit(fp - u * (fp @ u))
        Rt = np.stack([unit(np.cross(u, fp)), u, fp], 1) @ turn(F[4])
        if self.hoof:
            (x, far, near), h = self.hoof, A[toe][1]
            B[1] = max(B[1], max(-(Rt @ np.array([x * i, y, z]))[1] for i in (-1, 1) for y, z in ((-h, far), (-h, near), (-.6 * h, -.15 * far), (-.2 * h, -.4 * far))))
        B[1] = max(B[1], self.sole[0] + self.sole[1] * math.sqrt(max(0, 1 - u[1] ** 2)))  # (between two poses a paw may not dip into the ground; one on its edge is as wide as it was low)
        if front:  # the shoulder blade follows the paw
            go(f"scapula_{s}")
            v, v0 = B - at[f"scapula_{s}"], A[toe] - A[f"scapula_{s}"]
            lean = math.degrees(math.atan2(v @ f, -(v @ u)) - math.atan2(v0[2], -v0[1]))
            R[f"scapula_{s}"] = Rb @ turn(max(-26, min(26, .5 * lean)))
        go(up)
        L1, L2, L3 = (np.linalg.norm(A[q] - A[p]) for p, q in ((up, lo), (lo, paw), (paw, toe)))
        a = D(F[3])
        W = B + (u * math.cos(a) - f * math.sin(a)) * L3  # wrist or hock
        W[1] = max(W[1], self.wrist[0 if w or abs(u[1]) < .98 else 1])
        d = W - at[up]
        n = np.linalg.norm(d)
        m = min(max(n, abs(L1 - L2) * 1.02 + 1e-4), (L1 + L2) * .9985)
        if F[1] < A[toe][1] + .001:
            self.missed, self.short[k[0]] = max(self.missed, abs(m - n)), max(self.short[k[0]], abs(m - n))
        d = d / n
        side = Rb @ (X if s == "L" else -X)
        hint = (-f if front else f) + .3 * u + side * math.tan(D(F[5]))  # an elbow points back, a stifle forward, both a little up (else a folded leg's plane is undecided)
        q = unit(hint - d * (hint @ d))
        c = (L1 * L1 + m * m - L2 * L2) / (2 * L1 * m)
        knee = at[up] + d * (L1 * c) + q * (L1 * math.sqrt(max(0, 1 - c * c)))
        W = at[up] + d * m
        nrm = unit(np.cross(d, q))
        nrm = nrm if front else -nrm  # (to the body's left; asked of the body itself it could turn over half way through a motion)

        def aim(b, c_, v):
            v0 = unit(A[c_] - A[b])
            n0, v = unit(X - v0 * (v0 @ X)), unit(v)
            n1 = unit(nrm - v * (v @ nrm))
            return np.stack([n1, v, np.cross(n1, v)], 1) @ np.stack([n0, v0, np.cross(n0, v0)], 1).T
        R[up] = aim(up, lo, knee - at[up])
        go(lo)
        R[lo] = aim(lo, paw, W - at[lo])
        go(paw)
        R[paw] = aim(paw, toe, B - W)
        go(toe)
        R[toe] = Rt


def part(M, w):
    """The turn M, w of it"""
    v = np.array([M[2, 1] - M[1, 2], M[0, 2] - M[2, 0], M[1, 0] - M[0, 1]])
    n = np.linalg.norm(v)
    return np.eye(3) if n < 1e-9 else about(v / n, w * math.degrees(math.atan2(n, np.trace(M) - 1)))


def mix(a, b, w):
    return {k: a[k] * (1 - w) + b[k] * w for k in a}


def keys(t, K):
    """The pose at t between key poses [(time, pose)], soft at every key."""
    for (t0, a), (t1, b) in zip(K, K[1:]):
        if t <= t1:
            return mix(a, b, ease((t - t0) / (t1 - t0)))
    return mix(K[-1][1], K[-1][1], 0)


def foot(ph, duty, reach, lift, lean, toes, over=0.):
    """One paw through its stride, ph 0 = it lands: (forward of the middle, up, shaft's lean added, toes' pitch). While it stands the ground carries
    it back at the animal's own speed, so it cannot slide. over: degrees a hoof has tipped onto its toe when it leaves."""
    ph %= 1
    if ph < duty:
        q = ph / duty
        return reach * (.5 - q), 0., lean[0] * (1 - q) + lean[1] * ease((q - .62) / .38), -over * ease((q - .72) / .28)
    q = (ph - duty) / (1 - duty)
    v = -.4 * reach / duty * (1 - duty)  # it leaves and lands moving back, slower than the ground: at full speed it would overshoot by a hand's breadth
    z = (2 * q**3 - 3 * q**2 + 1) * -reach / 2 + (q**3 - 2 * q**2 + q) * v + (-2 * q**3 + 3 * q**2) * reach / 2 + (q**3 - q**2) * v
    fold = math.sin(math.pi * q * 1.25) ** 1.2 if 0 < q < .8 else 0.
    return z, lift * max(0, math.sin(math.pi * q)) ** 1.5, lean[1] * (1 - ease(q / .35)) + lean[2] * fold + lean[0] * ease((q - .6) / .4), toes * math.sin(math.pi * q) ** 2 - over * (1 - ease(q / .4))


class Clips:
    """The motions of one animal. G: its gaits, {name: numbers}; K: the numbers of its other poses."""

    def __init__(self, a, G, K):
        self.a, self.G, self.K = a, {k: dict(g) for k, g in G.items()}, K
        self.stand = a.rest()
        self.stand["tail"] = np.array([[v, 0.] for v in K["tail"]])
        self.len = {"idle": 4., "sit": 4., "lie": 4., "sleep": 4., "rise": 2.6, "struck": 1.6, "poo": 4.4, "pee": 3.6, "pee_squat": 3.4, "scrape": 2.4, "pant": 4., "swish": 4., "wallow": 6., "rear": 5., "sniff": 3.2, "scratch": 2., "bark": 1.6} | {k: g["T"] for k, g in G.items()}
        self.len = {k: v for k, v in (self.len | {"graze": 6., "ruminate": 4.} | K.get("len", {})).items() if k in K.get("clips", self.len)}
        if "graze" in self.len:  # the neck goes down until the mouth is at the grass
            q = K["graze"] = dict(K["graze"])
            for d in range(0, 100):
                q["neck"] = (-d * q["share"], -d * (1 - q["share"]), q["face"] + d)
                P = self.pose("graze", 1.)
                R, at = a.solve(P)
                y = (at["head"] + R["head"] @ (np.array(K["muzzle"]) - a.at["head"]))[1]
                if y < q["mouth"]:
                    break
            print(f"graze: the neck goes {d} degrees down, the mouth is {y * 100:.0f} cm over the ground")
        self.loop = set(self.len) - {"rise", "struck", "poo", "pee", "pee_squat", "scrape", "rear"}
        self.K = K = {k: dict(v) if isinstance(v, dict) else v for k, v in K.items()}

        def tried(pose, n, T):
            a.missed, a.short = 0., dict(f=0., h=0.)
            for t in np.linspace(0, T, n):
                a.solve(pose(t))
            return dict(a.short)
        for k, g in self.G.items():  # where the paws stand under the body is shifted, then the body goes down, until every standing paw is in reach
            was, f = dict(g["mid"]), lambda t: self.gait(k, t)  # noqa: B023
            for _ in range(24):
                best = dict(f=(9, 0), h=(9, 0))
                for d in (0, -.01, .01, -.02, .02, -.03, .03, -.045, .045):
                    g["mid"] = {q: was[q] + d for q in "fh"}
                    s = tried(f, 24, g["T"])
                    best = {q: min(best[q], (round(s[q], 4), abs(d), was[q] + d)) for q in "fh"}
                g["mid"] = {q: best[q][2] for q in "fh"}
                tried(f, 60, g["T"])
                if a.missed < .0008:
                    break
                g["drop"] -= .003
            print(f"{k}: the body stands {-g['drop'] * 100:.1f} cm lower than at rest, a paw is short by {a.missed * 1000:.1f} mm")
        while "sit" in K and tried(lambda t: self.sit(), 1, 0)["f"] > .0005 and K["sit"]["pitch"] > 5:  # the back slopes as far as the forelegs reach
            K["sit"]["pitch"] -= 1
        if "sit" in K:
            print(f"sit: the hip slopes {K['sit']['pitch']} degrees; short: {a.short}")

    def _copy(self):
        return mix(self.stand, self.stand, 0)

    def _place(self, P, q):
        """The hip's place (up, forward), the back and the neck of a pose from its numbers."""
        a = self.a.at["pelvis"]
        P["at"] = np.array([0, q["hip"][0] - a[1], q["hip"][1] - a[2]])
        P["pel"], P["sp"][:, 0] = np.array([q["pitch"], 0, 0.]), q["spine"]
        P["nk"][:, 0], P["hd"][0] = q["neck"][:2], q["neck"][2]
        P["tail"][:, 0], P["tail"][:, 1] = q["tail"], q.get("tailside", 0)
        return P

    def gait(self, name, t):
        g, P, p = self.G[name], self._copy(), t / self.G[name]["T"]
        S = lambda k, o=0.: math.sin(2 * math.pi * (k * p + o))  # noqa: E731
        lift, roll, n = g["flex"][0] * S(1, g["flex"][1]), g.get("roll", 2.) * S(1), g["neck"]
        P["at"] = np.array([g.get("sway", 0) * S(1), g["drop"] + g["bob"] * S(g["beat"], g["bobat"]), 0.])
        P["pel"] = np.array([g["pitch"][0] * S(g.get("pbeat", 1), g["pitch"][1]), g["twist"] * S(1, .25), roll])
        P["sp"] = np.array([[lift / 3 - P["pel"][0] * (.3 if g.get("pbeat", 1) == 1 else 0), -g["twist"] * .7 * S(1, .25), -roll * .6]] * 3)
        P["nk"] = np.array([[n[0] - lift * .35, 0, 0], [n[1] - lift * .25, 0, 0]])
        P["hd"] = np.array([n[2] - lift * .2 + n[3] * S(g["beat"], n[4]), 0, 0])
        P["tail"][:, 0] += np.array(g["tail"])
        P["tail"][:, 1] = [g["wag"] * S(1, -.08 * i) for i in range(5)]
        P["ear"][:] = [g.get("ears", 0) + g.get("flop", 0) * S(g["beat"], .3), 0, 0]  # (hanging ears flap with every step)
        P["jaw"] = g.get("pant", 0.)
        if "bow" in g:  # the head goes up and down against the trunk, the face stays as it is
            b = g["bow"][0] * S(2, g["bow"][1])
            P["nk"][0][0] += b
            P["nk"][1][0] += .5 * b
            P["hd"][0] -= 1.2 * b
        for k in FEET:
            side, duty = k[0], g.get("duties", {}).get(k, g["duty"])
            z, y, lean, toes = foot(p - g["phase"][k], duty, g["v"] * g["T"] * duty, g["lift"][side] * g.get("lame", {}).get(k, 1), g["lean"][side], g["toes"][side], g.get("over", 0.))
            P[k] = P[k] + np.array([P[k][0] * (g.get("narrow", 1.) - 1) + (1 if k[1] == "L" else -1) * g.get("out", 0) * y / g["lift"][side], y, z + g["mid"][side], lean, toes, 0, 0])
        if "nod" in g:  # a lame leg: the head goes up as it lands
            P["nk"][0][0] += g["nod"] * S(1, g["nodat"])
        return P

    def sit(self):
        q, P = self.K["sit"], self._copy()
        self._place(P, q)
        for s in "LR":
            P[f"h{s}"] = np.array([self.a.ball[f"h{s}"][0] * q["wide"], *q["ball"], q["lean"], 0, q["out"], 0.])
            P[f"f{s}"] = P[f"f{s}"] + np.array([0, 0, q["front"], q["wrist"], 0, 0, 0])
        return P

    def lie(self):
        q, P = self.K["lie"], self._copy()
        self._place(P, q)
        for s in "LR":
            P[f"h{s}"] = np.array([self.a.ball[f"h{s}"][0] * q["wide"], *q["ball"], q["lean"], 0, q["out"], 0.])
            P[f"f{s}"] = np.array([self.a.ball[f"f{s}"][0] * q["fwide"], *q["fball"], q["flean"], 0, q["fout"], 0.])
        return P

    def _drape(self, P):
        """A long tail that would hang into the ground lies on it."""
        for i in range(5):
            for _ in range(40):
                R, at = self.a.solve(P)
                b = f"tail{i + 1}"
                end = at[b] + R[b] @ ((self.a.at[f"tail{i + 2}"] if i < 4 else self.K["tail_tip"]) - self.a.at[b])
                if end[1] > self.K.get("tail_r", .02):
                    break
                P["tail"][i, 0] += 5
        return P

    def side(self):
        """On its right side, the legs half stretched, the head on the ground."""
        q, P = self.K["side"], self._copy()
        P["at"] = np.array([q["x"], q["h"] - self.a.at["pelvis"][1], 0])
        P["pel"] = np.array([0, 0, 90.])
        P["sp"][:, 0], P["sp"][:, 1] = q["spine"], q["bend"]
        P["nk"], P["hd"] = np.array(q["neck"], float), np.array(q["head"], float)
        for k in FEET:
            P[k] = np.array([*q[k], 1.])
        P["tail"][:, 0], P["tail"][:, 1] = q["tail"], q["tailside"]
        P["ear"][1] = q.get("ear", (0, 0, 0))  # (the ear it lies on is folded back)
        return P

    def pose(self, name, t):
        if name in self.G:
            return self.gait(name, t)
        W = lambda n, o=0.: math.sin(2 * math.pi * (n * t / self.len[name] + o))  # noqa: E731
        go = lambda *L: sum((1 if w > 0 else -1) * ease((t - a) / abs(w)) for a, w in L)  # noqa: E731
        wag = lambda P, a, n: P["tail"].__setitem__((slice(None), 1), P["tail"][:, 1] + [a * W(n, -.06 * i) for i in range(5)])  # noqa: E731

        def breathe(P, n, a):
            P["belly"], P["at"] = a * (.5 + .5 * W(n)), P["at"] + [0, a * .12 * W(n), 0]
            return P
        if name == "idle":
            P, look, f = breathe(self._copy(), 2, .004), go((.7, .5), (2.3, -.6)), blip(t, 3.1, .07)
            P["nk"][:, 1], P["hd"] = 9 * look, np.array([1.5 * W(1), 14 * look, 3 * look])
            wag(P, 7, 2)
            P["ear"][0] = [-14 * f, 10 * f, 0]
            P["lid"] = max(blip(t, 1.6, .06), blip(t, 3.5, .06))
        elif name == "sit":
            P, look = breathe(self.sit(), 2, .004), go((.6, .6), (1.9, -.5))
            P["nk"][:, 1], P["hd"][1] = 8 * look, 16 * look
            wag(P, 9, 3)
            P["lid"] = blip(t, 2.2, .06)
        elif name == "lie":
            P, look, f = breathe(self.lie(), 2, .004), go((.8, .6), (2.4, -.7)), blip(t, 2.9, .07)
            P["nk"][:, 1], P["hd"][1] = 7 * look, 14 * look
            P["ear"][1] = [-14 * f, 10 * f, 0]
            P["lid"] = max(blip(t, 1.1, .06), .15)
        elif name == "sleep":
            P, w = breathe(self.side(), 1, .007), blip(t, 2.6, .09) + .6 * blip(t, 2.85, .07)
            P["fL"] = P["fL"] + np.array([0, 0, .006 * w, 8 * w, 0, 0, 0])
            P["ear"][0] = [-9 * w, 0, 0]
            P["lid"] = 1.
        elif name == "graze":  # head down, tearing at the grass, once up to look
            q, P = self.K["graze"], breathe(self._copy(), 2, .004)
            up = go((3.6, .7), (4.9, -.8))
            down = mix(self.stand, self.stand, 0)
            down["at"], down["pel"], down["sp"][:, 0] = np.array([0, q["drop"], q.get("fwd", 0.)]), np.array([q["pitch"], 0, 0.]), q["spine"]
            tear = max(0., W(6))
            down["nk"] = np.array([[q["neck"][0], 6 * W(1), 0], [q["neck"][1] + 2 * tear, 7 * W(1, -.04), 0]])
            down["hd"] = np.array([q["neck"][2] + 5 * tear, 5 * W(1, -.08), 3 * W(2)])
            for s, v in (("L", q["step"]), ("R", -q["step"])):
                down[f"f{s}"] = down[f"f{s}"] + np.array([0, 0, v, 0, 0, 0, 0])
            keep, P = P, mix(down, P, .62 * up)
            for k in FEET:
                P[k] = down[k]
            P["belly"], P["jaw"], P["chew"] = keep["belly"], .16 * max(0., W(6, .3)) * (1 - up) + .12 * max(0., W(6)) * up, 3.5 * W(6, .25) * up
            wag(P, 9, 2)
            P["ear"][0] = [-16 * blip(t, 1.4, .07) - 16 * blip(t, 4.4, .07), 0, 0]
            P["lid"] = max(.18 * (1 - up), blip(t, 4.2, .06))
        elif name == "ruminate":  # lying, chewing the cud: the jaw goes round, the ears hang
            P = breathe(self.lie(), 1, .006)
            P["nk"][:, 1], P["hd"][1] = 4 * W(1), 5 * W(1, -.1)
            P["jaw"], P["chew"] = .09 + .09 * W(5), 4.5 * W(5, .25)
            P["ear"][:] = [-6, 0, 0]
            P["ear"][1] = P["ear"][1] + [-16 * blip(t, 2.2, .07), 0, 0]
            P["lid"] = max(.4, blip(t, 3., .1))
        elif name == "rise" and self.K["rise"].get("first") == "h":  # as cattle do: onto the belly, the hind end up while it kneels, then one foreleg and the other
            q, low, side = self.K["rise"], self.lie(), self.side()
            kneel = self._place(self._copy(), q)
            for s in "LR":
                kneel[f"f{s}"] = low[f"f{s}"].copy()
                kneel[f"f{s}"][2] = q["knee"]
            P = keys(t, [(0, side), (.25, side), (1.1, low), (2., kneel), (2.8, self.stand), (3.2, self.stand)])
            u = lambda a, b: math.sin(math.pi * min(1, max(0, (t - a) / (b - a))))  # noqa: E731
            if t > 1.1:
                for k, a, b, was, to in (("hL", 1.2, 1.55, low, kneel), ("hR", 1.45, 1.8, low, kneel), ("fL", 1.1, 1.9, low, kneel), ("fR", 1.1, 1.9, low, kneel), ("fL", 2., 2.4, kneel, self.stand), ("fR", 2.3, 2.7, kneel, self.stand)):
                    if a >= 2. and t < a:
                        continue
                    P[k] = was[k] + (to[k] - was[k]) * ease((t - a) / (b - a))
                    P[k][1] += q["lift"] * u(a, b) * (k[0] == "h" or a >= 2.)
            P["lid"] = 1 - ease(t / .3)
            P["at"][1] += q["roll"] * u(.25, 1.1)
            if self.a.hoof and .25 < t < 1.1:
                P["roll"] = (side, low, ease((t - .25) / .85))
        elif name == "rise":  # from its side onto the belly (1.1 s: here one begins that lies on its belly), the front end up, then the hind end
            q, low, side = self.K["rise"], self.lie(), self.side()
            half = self._place(self.lie(), q | {"neck": (4, 4, 0)})
            for s in "LR":
                half[f"f{s}"] = self.stand[f"f{s}"].copy()
                half[f"h{s}"] = low[f"h{s}"] * .4 + self.stand[f"h{s}"] * .6
                half[f"h{s}"][1] = self.stand[f"h{s}"][1]
            P = keys(t, [(0, side), (.25, side), (1.1, low), (1.75, half), (2.3, self.stand), (2.6, self.stand)])
            u = lambda a, b: math.sin(math.pi * min(1, max(0, (t - a) / (b - a))))  # noqa: E731
            if t > 1.1:  # a paw stays where it is until its turn, then it is lifted to its new place, not pushed there
                for k, a, b, to in (("fL", 1.12, 1.42, half), ("fR", 1.34, 1.64, half), ("hL", 1.42, 1.7, half), ("hR", 1.56, 1.84, half), ("hL", 1.86, 2.12, self.stand), ("hR", 2.04, 2.3, self.stand)):
                    if a > 1.8 and t < a:
                        continue
                    was = half[k] if a > 1.8 else low[k]
                    P[k] = was + (to[k] - was) * ease((t - a) / (b - a))
                    P[k][1] += q["lift"] * u(a, b)
            P["lid"] = 1 - ease(t / .3)
            P["at"][1] += q["roll"] * u(.25, 1.1)
            if self.a.hoof and .25 < t < 1.1:
                P["roll"] = (side, low, ease((t - .25) / .85))
            elif self.a.hoof and 1.1 <= t < 1.75:
                P["roll"] = (low, half, ease((t - 1.1) / .65))
        elif name == "struck":  # pushed from its left: a step, then it goes down on its right side and lies
            q, side, low = self.K["struck"], self.side(), self._copy()
            low["at"], low["pel"] = np.array([q["x"], q["low"], 0]), np.array([0, 0, q["roll"]])
            for s, v in (("R", [q["step"], 0, .01, 10, 0, 8, 0]), ("L", [q["step"] * .6, .05, .02, 25, -20, 5, 0])):
                low[f"f{s}"], low[f"h{s}"] = self.stand[f"f{s}"] + np.array(v), self.stand[f"h{s}"] + np.array(v)
            low["nk"], low["hd"] = np.array([[8., 10, 0], [6, 8, 0]]), np.array([5., 8, -8])
            P = keys(t, [(0, self.stand), (.28, low), (.72, side), (1.6, side)])
            up = math.sin(math.pi * min(1, max(0, (t - .28) / .44)))
            P["at"][1] += q["roll_lift"] * up
            if self.a.hoof and .28 < t < .72:
                P["roll"] = (low, side, ease((t - .28) / .44))
            P["lid"] = max(blip(t, .2, .07), .35 * ease((t - .8) / .4))
            P["ear"][:] = [-20 * ease(t / .15) * (1 - .6 * ease((t - .9) / .5)), 0, 0]
            P["tail"][:, 0] -= 14 * (ease(t / .2) - ease((t - .5) / .4))
        elif name == "swish":  # against the flies: the tail strikes over one flank and the other, the ears flap, the skin of the shoulder twitches with the head
            P = breathe(self._copy(), 1, .004)
            sw = W(3) * (.75 + .25 * W(1))
            P["tail"][:, 1] = [q * W(3, -.05 * i) * (.75 + .25 * W(1)) for i, q in enumerate((26, 22, 20, 16, 12))]
            P["tail"][:, 0] = P["tail"][:, 0] + np.array([6, 5, 3, 0, 0]) * abs(sw)
            toss = blip(t, 1.5, .22)
            P["nk"][:, 1], P["hd"] = 5 * W(1), np.array([-7 * toss, 14 * toss * math.sin(18 * t), 0])
            P["ear"][:, 0] = -18 * max(0., W(6)) * (.4 + toss)
            P["ear"][1, 0] = -18 * max(0., W(6, .5))
            P["lid"] = max(blip(t, 1.5, .1), blip(t, 2.6, .06))
        elif name == "wallow":  # lying in mud or water, only its back and head out: it rolls to one side and the other and swings its head over its back
            P = breathe(self.lie(), 2, .004)
            P["pel"][2] += 7 * W(1)
            P["at"][1] += .012 * abs(W(1))
            P["nk"][:, 1], P["nk"][:, 0], P["hd"][1] = 13 * W(1, .1), P["nk"][:, 0] + 3 * W(2), 12 * W(1, .05)
            P["ear"][:, 0] = -16 * max(0., W(5))
            P["lid"] = max(.25, blip(t, 1.1, .1), blip(t, 3.1, .1))
        elif name == "rear":  # up on its hind legs to reach leaves
            q, P, T = self.K[name], breathe(self._copy(), 2, .003), self.len[name]
            k = ease((t - .15) / .75) * (1 - ease((t - T + .95) / .75))
            nib = max(0., W(9)) * (k > .95)
            P["at"] = P["at"] + np.array([0, q["drop"] * k - .035 * blip(t, .2, .15) - .02 * blip(t, T - .15, .15), q["fwd"] * k])
            P["pel"][0], P["sp"][:, 0] = q["pitch"] * k, np.array(q["spine"]) * k
            P["nk"][:, 0], P["hd"][0], P["hd"][1] = np.array(q["neck"][:2]) * k + 2 * nib, q["neck"][2] * k - 3 * nib, 6 * k * W(1)
            for s, v in (("L", 0.), ("R", 1.)):
                f = P[f"f{s}"]
                hang = np.array([f[0] * .8, q["paw"][0] + .015 * v, q["paw"][1] - .02 * v, q["lean"], -35, 6, 1.])
                P[f"f{s}"] = f + (hang - f) * k
            P["jaw"], P["ear"][:, 0] = .15 * nib, 6 * k
            P["tail"][:, 0] += 8 * k
        elif name == "pant":  # hot, or it has run: mouth open, quick breath
            P = breathe(self._copy(), 12, .006)
            P["jaw"], P["hd"] = .55 + .10 * W(12, .2), np.array([2 + .6 * W(12), 7 * W(1), 0])
            P["nk"][0, 0] = .5 * W(12)
            wag(P, 9, 4)
            P["ear"][:] = [-8, 0, 0]
            P["lid"] = max(.15, blip(t, 1.4, .06))
        elif name in ("poo", "pee_squat"):  # the hind end goes down over feet set apart, the tail is held away; for the one the back is round and it strains
            q, P, T = self.K[name], breathe(self._copy(), 2, .003), self.len[name]
            k = ease(t / .9) * (1 - ease((t - T + .8) / .8))
            push = sum(blip(t, 1.5 + .95 * i, .26) for i in range(3)) if name == "poo" else 0.
            P["at"] = P["at"] + np.array([0, k * q["drop"] - push * .12 * abs(q["drop"]), k * q.get("fwd", 0.)])
            P["pel"], P["sp"][:, 0] = np.array([k * q["pitch"] + 2 * push, 0, 0]), k * np.array(q["spine"])
            P["nk"][:, 0], P["hd"][0], P["hd"][1] = k * np.array(q["neck"][:2]), k * q["neck"][2], 9 * k * W(1)
            for s in "LR":
                f = P[f"h{s}"] = P[f"h{s}"].copy()
                w = ease((t - (.1 if s == "L" else .4)) / .35) * (1 - ease((t - T + (.65 if s == "L" else .35)) / .33))
                f[0] *= 1 + (q["wide"] - 1) * w
                f[1] += .03 * 4 * w * (1 - w)
                f[2] += q["feet"] * w
                f[3] += k * q.get("lean", 0)
                f[5] = k * q.get("out", 6)
            P["tail"][:, 0] += k * np.array(q["tail"])
            P["ear"][:] = [-10 * k, 0, 0]
            P["lid"] = max(.3 * k, blip(t, 2.6, .07))
        elif name == "pee":  # it leans away from the post on its left and lifts that hind leg, knee out
            q, P, T = self.K[name], breathe(self._copy(), 2, .003), self.len[name]
            lean, k = ease(t / .5) * (1 - ease((t - T + .5) / .5)), ease((t - .3) / .55) * (1 - ease((t - T + .95) / .6))
            P["at"] = P["at"] + np.array([q["x"] * lean, q["drop"] * lean, 0])
            P["pel"], P["sp"][:, 2], P["sp"][:, 1] = np.array([0, 0, q["roll"] * k]), -q["roll"] * k * .3, q["bend"] * k
            P["nk"][:, 0], P["hd"] = 3 * k, np.array([2 * k, 14 * k * W(1), 0])
            to = np.array([*q["paw"], q["lean"], -20, q["out"], 0.])
            P["hL"] = P["hL"] + (to - P["hL"]) * k
            P["hL"][1] += .003 * k * W(9)
            P["tail"][:, 0] += 10 * k
            P["ear"][:] = [-8 * k, 0, 0]
            P["lid"] = blip(t, 2.2, .07)
        elif name == "scrape":  # after it: the hind feet scratch the ground backwards by turns
            q, P, T = self.K[name], breathe(self._copy(), 2, .003), self.len[name]
            k = ease(t / .3) * (1 - ease((t - T + .35) / .35))
            P["at"] = P["at"] + np.array([0, q["drop"] * k, .02 * k])
            P["pel"], P["sp"][:, 0] = np.array([-3 * k + 2 * k * W(8), 3 * k * W(4), 0]), 1 * k
            P["nk"][:, 0], P["hd"] = 4 * k, np.array([4 * k, 6 * k * W(1), 0])
            for s, o in (("L", 0.), ("R", .5)):
                z, y, lean, toes = foot(4 * t / T + o, .45, q["reach"], q["lift"], (16, -58, 10), -30)
                P[f"h{s}"] = P[f"h{s}"] + k * np.array([0, y, z, lean, toes, 4, 0])
            P["tail"][:, 0] += 12 * k
        elif name == "sniff":
            q, P = self.K["sniff"], breathe(self._copy(), 8, .003)
            P["at"] = P["at"] + np.array([0, q["drop"], q["fwd"]])
            P["pel"], P["sp"][:, 0] = np.array([q["pitch"], 2 * W(1), 0]), q["spine"]
            P["nk"] = np.array([[q["neck"][0] + 1.5 * W(2), 5 * W(1), 0], [q["neck"][1], 7 * W(1), 0]])
            P["hd"] = np.array([q["neck"][2] + 1.5 * W(8), 9 * W(1, -.05), 4 * W(1)])
            P["tail"][:, 0] += np.array(q["tail"])
            wag(P, 6, 3)
            P["lid"] = .2
        elif name == "scratch":
            q, P = self.K["scratch"], self.sit()
            a, b = W(round(q["hz"] * self.len[name])), W(round(q["hz"] * self.len[name]), .25)
            for k in ("at", "pel", "sp", "nk", "hd"):
                P[k] = P[k] + np.array(q[k], float)
            P["hd"] = P["hd"] + [1.5 * a, 0, 1.5 * a]
            x = q["paw"]
            P["hL"] = np.array([x[0], x[1] + q["amp"] * a, x[2] + q["amp"] * .5 * b, q["lean"] + 9 * a, -25 + 12 * a, q["out"], 0.])
            P["ear"][0] = [-12 + 5 * a, 0, 0]
            P["lid"], P["jaw"] = .55, .06
        elif name == "bark":
            q, P = self.K["bark"], breathe(self._copy(), 2, .003)
            hit, draw = (sum(blip(t, o + c, w) for c in (0, .5)) for o, w in ((.35, .075), (.17, .09)))
            P["at"] = P["at"] + np.array([0, .006 * (hit - draw), .012 * hit - .006 * draw])
            P["nk"] = np.array([[3 + q["neck"] * hit - 4 * draw, 0, 0], [2 + q["neck"] * hit, 0, 0]])
            P["hd"], P["jaw"], P["belly"] = np.array([q["head"] * hit - 5 * draw, 0, 0]), min(1., 1.05 * hit), .005 * draw - .006 * hit
            P["ear"][:] = [6 * hit, 0, 0]
            P["tail"][:, 0] += 6
            wag(P, 8, 4)
        else:
            raise KeyError(name)
        return self._drape(P) if "tail_tip" in self.K else P


def quat(M):
    """3 x 3 → (x, y, z, w)"""
    w = math.sqrt(max(0, 1 + np.trace(M))) / 2
    if w > .1:
        return np.array([M[2, 1] - M[1, 2], M[0, 2] - M[2, 0], M[1, 0] - M[0, 1], 4 * w * w]) / (4 * w)
    i = int(np.argmax(np.diag(M)))
    j, k = (i + 1) % 3, (i + 2) % 3
    s = math.sqrt(max(1e-12, 1 + M[i, i] - M[j, j] - M[k, k])) * 2
    q = np.zeros(4)
    q[i], q[j], q[k], q[3] = s / 4, (M[j, i] + M[i, j]) / s, (M[k, i] + M[i, k]) / s, (M[k, j] - M[j, k]) / s
    return q


def bake(c, name, fps):
    """A clip → times, {bone: turns relative to its parent}, {bone: places relative to its parent} of those that also move (pelvis, belly)"""
    n = max(2, round(c.len[name] * fps)) + 1
    t = np.linspace(0, c.len[name], n)
    Q, at = {b: [] for b in BONES}, {"pelvis": [], "belly": []}
    for i, x in enumerate(t):
        R, p = c.a.solve(c.pose(name, 0. if name in c.loop and i == n - 1 else x))  # (a loop ends exactly where it begins)
        for b in BONES:
            q = quat(R[b] if PARENT[b] is None else R[PARENT[b]].T @ R[b])
            Q[b].append(-q if Q[b] and q @ Q[b][-1] < 0 else q)
        at["pelvis"].append(p["pelvis"])
        at["belly"].append(R["spine2"].T @ (p["belly"] - p["spine2"]))
    return t, {b: np.array(q) for b, q in Q.items()}, {b: np.array(v) for b, v in at.items()}
