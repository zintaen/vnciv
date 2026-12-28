"""Getting up from the ground, for the game's older bones (chars.json rig), which lead whoever falls. Two people of the ACCAD recordings (licence and credits:
web/assets/game/LICENSES/people-motion.md) push up from lying on the face, one over a knee with a hand on it, one over a squat with the hands on the knees;
no recording begins on the back, so the roll onto the side, up on the elbow and over the hand onto all fours is ours, and joins the first one there.
Writes web/assets/game/people/rise.bin.gz: 20 pictures a second, each bone's turn seen from where the person ends (standing at 0, facing +z), and the hips.

  uv run --no-project --with numpy python tools/people/rise.py [sheet.png: stick figures to look at, also --with pillow]"""
import gzip
import json
import sys

import numpy as np
from motion import NAMES, OUT, RAW, ax, bvh, calib, frame, qi, qm, qn, rot, slerp, ss

FPS = 20; X, Y, Z = np.eye(3)
RIG = {"spine": ("hips", (0, .146, -.0148)), "head": ("spine", (0, .3702, .0154))}
for s, g in (("L", 1), ("R", -1)):
    RIG.update({f"upperarm_{s}": ("spine", (.16 * g, .2806, .029)), f"forearm_{s}": (f"upperarm_{s}", (0, -.2285, 0)), f"hand_{s}": (f"forearm_{s}", (0, -.2214, 0)),
                f"thigh_{s}": ("hips", (.095 * g, 0, 0)), f"shin_{s}": (f"thigh_{s}", (0, -.3733, 0)), f"foot_{s}": (f"shin_{s}", (0, -.3747, 0))})
BONES = ["hips", *RIG]; OF = {"spine": "spine2", **{b: b for b in BONES if b != "spine"}}; ARM, LEG = (.2285, .2214), (.3733, .3747)
SOLE, KNEE, HAND, ELBOW = .0647, .055, .055, .05  # m over the ground: ankle of a flat foot, knee, wrist of a flat hand, elbow
swap = lambda b: b[:-1] + {"L": "R", "R": "L"}[b[-1]] if b[-2:] in ("_L", "_R") else b  # noqa: E731


def fk(q, hip):
    P = {"hips": np.asarray(hip, float)}
    for b, (o, off) in RIG.items(): P[b] = P[o] + rot(q[o], np.array(off, float))
    return P


def reach(q, P, up, lo, end, t, pole, A):
    """The limb bent towards pole so that its end is at t: the turns of both bones (they keep their own way round)."""
    a, b = A; o = P[up]; d = t - o; l = np.clip(np.linalg.norm(d), .06, (a + b) * .998); d = d / np.linalg.norm(d); x = (a * a + l * l - b * b) / (2 * l); s = pole - d * (pole @ d); s /= max(1e-6, np.linalg.norm(s)); k = d * x + s * np.sqrt(max(0, a * a - x * x))
    g = np.cross(k, d * l - k) * (-1 if up[0] == "u" else 1); w = np.linalg.norm(g) / (a * b); g = g / max(1e-9, np.linalg.norm(g)); w = ss((w - .1) / .4)  # (the hinge's own axis: x)
    for n, v in ((up, k), (lo, d * l - k)): hint = rot(q[n], X) * (1 - w) + g * w; q[n] = qm(frame(-v, hint), qi(frame(Y, X)))


def record(file, a, b, back=False, mirror=False):
    """Frames a to b (at 60 a second; back: b to a) of a recording on our rig's size, the floor at 0."""
    file = "accad/" + file; M, off = bvh(RAW / file); S = NAMES["accad"]; C = calib(file, M, off); M = {n: (qm(w, C[n]) if n in C else w, p) for n, (w, p) in M.items()}; two = lambda n: (n, n) if isinstance(n, str) else n  # noqa: E731
    leg = np.linalg.norm(off[S["shin_L"]]) + np.linalg.norm(off[S["foot_L"]]); k = sum(LEG) / leg; i = np.arange(a, b, 3)[::-1 if back else 1]
    W = {n: slerp(M[two(S[OF[n]])[0]][0], M[two(S[OF[n]])[1]][0], .5)[i] for n in BONES}; hip = (M[S["thigh_L"]][1] + M[S["thigh_R"]][1])[i] / 2 * k
    for n in BONES:
        if n[:-2] in ("upperarm", "forearm", "hand"): W[n] = qm(W[n], ax(2, np.array((1 if n[-1] == "L" else -1) * np.pi / 2)))  # (the source stands with its arms out; ours hang)
    P = {n: M[S[n]][1][i] * k for n in BONES if n[:-2] in ("hand", "foot", "shin", "forearm")}; low = min(np.percentile(P[f"shin_{s}"][:, 1], 1) for s in "LR") - KNEE if min(P["shin_L"][:, 1].min(), P["shin_R"][:, 1].min()) < .2 else None
    if mirror:
        W = {n: W[swap(n)] * [1, -1, -1, 1] for n in BONES}; hip = hip * [-1, 1, 1]; P = {n: P[swap(n)] * [-1, 1, 1] for n in P}
    return W, hip, P, low


def turn(R, yaw, at):
    """The whole of R turned about the upright and moved."""
    W, hip, P = R; q = ax(1, np.array(yaw)); m = lambda p: rot(q, p) + at  # noqa: E731
    return {n: qm(q, w) for n, w in W.items()}, m(hip), {n: m(p) for n, p in P.items()}


def heading(q, v=Z): f = rot(q, v); return np.arctan2(f[..., 0], f[..., 2])


def join(A, B, n, foot):
    """B after A, over n pictures: B turned and moved so that this foot is the same step of both."""
    yaw = heading(A[0][foot][-n // 2]) - heading(B[0][foot][n // 2]); B = turn(B, yaw, np.zeros(3)); B = turn(B, 0, (A[2][foot][-n // 2] - B[2][foot][n // 2]) * [1, 0, 1]); w = ss((np.arange(n) + .5) / n)
    mix = lambda a, b: np.concatenate([a[:-n], a[-n:] * (1 - w[:, None]) + b[:n] * w[:, None], b[n:]]); return {k: np.concatenate([A[0][k][:-n], slerp(A[0][k][-n:], B[0][k][:n], w[:, None]), B[0][k][n:]]) for k in A[0]}, mix(A[1], B[1]), {k: mix(A[2][k], B[2][k]) for k in A[2]}  # noqa: E731


def near(c, low, S, r=sum(ARM) * .985):
    """The place on the ground nearest to c that all of S can reach."""
    c = c.copy(); c[1] = low
    for _ in range(80 * (S is not None)):
        d = c - S; h = np.linalg.norm(d[:, [0, 2]], axis=1); far = h - np.sqrt(np.maximum(.02, r * r - d[:, 1] ** 2)); i = int(far.argmax())
        if far[i] < 1e-4: break
        c = c - d[i] * [1, 0, 1] * far[i] / h[i]
    return c


def still(p, low, high, v=.18, S=None):
    """Where p rests on the ground it stays in one place; between, it is led there and away softly. S: the shoulder, in whose reach a hand's place must stay (a recorded
    arm was longer: ours hung over the ground). → p, on."""
    n = len(p); d = np.linalg.norm(np.gradient(p, axis=0), axis=1) * FPS; on = (d < v) & (p[:, 1] < high); off = np.zeros((n, 3)); known = np.zeros(n, bool); t = 0
    while t < n:
        if not on[t]: t += 1; continue
        u = t
        while u < n and on[u]: u += 1
        if u - t >= 3: c = np.median(p[t:u], 0); c = near(c, np.clip(c[1], 0, .045 * (c[1] > .02)) if low is None else low, S and np.array(S[t:u])); off[t:u] = c - p[t:u]; known[t:u] = True
        t = u
    if known.any(): off = np.stack([np.interp(np.arange(n), np.nonzero(known)[0], off[known, c]) for c in range(3)], 1)
    return p + off, known


FOOT = np.array([[0, -SOLE, .12], [0, -SOLE, -.05]])  # ball and heel, from the ankle


def palm(q, s, p, h=.16):
    """A hand near the ground lies flat on it, the fingers where the forearm points."""
    w = ss((h - p[1]) / .07); d = -rot(q[f"hand_{s}"], Y) * [1, 0, 1] - .3 * rot(q[f"forearm_{s}"], Y) * [1, 0, 1]; flat = qm(frame(-d, Y * (1 if s == "L" else -1)), qi(frame(Y, X))); q[f"hand_{s}"] = slerp(q[f"hand_{s}"], flat, np.array([w]))


KG = {"hips": (11, .02), "spine": (25, .18), "head": (5, .12), **{f"{b}_{s}": (k, -.15) for b, k in (("upperarm", 2), ("forearm", 1.6), ("thigh", 8), ("shin", 4.5)) for s in "LR"}}


def lean(q, p):
    """How the hips must move for the weight to be over what carries (feet, knees; not asked while a hand is on the ground)."""
    if min(p["hand_L"][1], p["hand_R"][1]) < .11: return np.zeros(3)
    c = sum(k * (p[b] + rot(q[b], np.array([0, y, 0]))) for b, (k, y) in KG.items()) / sum(k for k, _ in KG.values()); S = [p[f"foot_{s}"] + rot(q[f"foot_{s}"], np.array(v)) for s in "LR" for v in ((-.03, -SOLE, .11), (.03, -SOLE, .11), (0, -SOLE, -.04))]; S = [x for x in S if x[1] < .03] + [p[f"shin_{s}"] for s in "LR" if p[f"shin_{s}"][1] < .09]
    if not S: return np.zeros(3)
    S = np.array(S)[:, [0, 2]]; c = c[[0, 2]]; m = S.mean(0); w = np.ones(len(S)) / len(S)  # the nearest point of their hull (Frank-Wolfe)
    x = m
    for i in range(60): g = x - c; j = int((S @ g).argmin()); d = S[j] - x; a = np.clip(-(g @ d) / max(1e-9, d @ d), 0, 1); x = x + a * d
    d = (x - c) * 1.4; return np.array([d[0], 0, d[1]])  # (a trunk moved by d takes most of the weight along, not the legs')


def fit(R, name, prop=(), S=None, over=None):
    """Hands and feet where they rest, on our bones; nothing under the ground. prop: (side, from, to): the pictures through which this hand pushes on its own knee."""
    W, hip, P = R; n = len(hip); W = {k: qn(v.copy()) for k, v in W.items()}; T = {}
    for s in "LR": T[f"hand_{s}"], on = still(P[f"hand_{s}"], HAND, .13, S=S and S[s]); T[f"foot_{s}"], _ = still(P[f"foot_{s}"] + rot(W[f"foot_{s}"], FOOT[0]), None, .06); T[f"hand_{s}"][:, 1] = np.maximum(T[f"hand_{s}"][:, 1], HAND); S is None and print(f"  {name} hand {s} on the ground {on.mean():.2f}, foot {_.mean():.2f}")
    # (a foot turns over its ball: that is what stays.) The last step of each foot goes to where it stands at rest, the toes ahead
    yaw = heading(W["hips"][-1]); U = ax(1, np.array(yaw))
    for s, g in (("L", 1), ("R", -1)):
        p = T[f"foot_{s}"]; there = np.linalg.norm((p - p[-1])[:, [0, 2]], axis=1) < .03; a = n - int(np.argmin(there[::-1])); w = ss((np.arange(n) - a + 9) / 9)[:, None]; d = (hip[-1] + rot(U, np.array([.095 * g, 0, .12])) - p[-1]) * [1, 0, 1]
        turn_ = yaw - heading(W[f"foot_{s}"][-1]); turn_ = np.arctan2(np.sin(turn_), np.cos(turn_)); q_ = W[f"foot_{s}"] = qm(ax(1, turn_ * w[:, 0]), W[f"foot_{s}"]); p = T[f"foot_{s}"] = p + w * d - rot(q_, FOOT[0]); p[:, 1] = np.maximum(p[:, 1], np.max([-rot(q_, v)[:, 1] for v in FOOT], 0)); S is None and print(f"  {name} last step {s} at {a / FPS:.2f} s, moved {np.linalg.norm(d) * 100:.1f} cm, {np.degrees(turn_):.0f} deg")
    hip = hip.copy() + (0 if over is None else over); o = []
    for i in range(n):
        q = {k: v[i].copy() for k, v in W.items()}
        for _ in range(3):  # (thrice: the hips give way where a limb would not reach, or a knee is under the ground)
            p = fk(q, hip[i])
            for s in "LR":
                g = 1 if s == "L" else -1; bow = lambda a, b, c: P2[b] - (P2[a] + P2[c]) / 2; P2 = p  # noqa: E731, B023
                reach(q, p, f"thigh_{s}", f"shin_{s}", f"foot_{s}", T[f"foot_{s}"][i], bow(f"thigh_{s}", f"shin_{s}", f"foot_{s}") * 8 + rot(q["hips"], np.array([.1 * g, 0, 1.0])) * .3, LEG); reach(q, p, f"upperarm_{s}", f"forearm_{s}", f"hand_{s}", T[f"hand_{s}"][i], bow(f"upperarm_{s}", f"forearm_{s}", f"hand_{s}") * 8 + rot(q["spine"], np.array([.6 * g, -.2, -.6])) * .15, ARM)
            for s, a, b in prop:
                w = ss((i - a) / 13 + 1) * ss((b - i) / 6 + 1); p = fk(q, hip[i]); f = rot(q["hips"], Z) * [1, 0, 1]
                if w: reach(q, p, f"upperarm_{s}", f"forearm_{s}", f"hand_{s}", p[f"hand_{s}"] * (1 - w) + w * (p[f"shin_{s}"] - .03 * f + Y * .085), rot(q["spine"], np.array([.8 if s == "L" else -.8, -.1, -.5])), ARM); d = -rot(q[f"shin_{s}"], Y) * .5 + f; q[f"hand_{s}"] = slerp(q[f"hand_{s}"], qm(frame(-d, Y * (1 if s == "L" else -1) + f * (.5 if s == "L" else -.5)), qi(frame(Y, X))), np.array([w]))
            p = fk(q, hip[i]); up = max(0, *(KNEE - p[f"shin_{s}"][1] for s in "LR"), .10 - p["hips"][1]); hip[i, 1] += up
            for s in "LR":
                if _ == 2: palm(q, s, p[f"hand_{s}"])
                d = p[f"foot_{s}"] - T[f"foot_{s}"][i]; hip[i, 1] -= max(0, d[1]) * (up == 0)
        o.append((q, hip[i].copy()))
    if over is None: over = np.zeros((n, 3))
    if S is None or S["turn"] < 5:  # the hands' places in the shoulders' reach, and the weight over what carries: found in a few rounds
        P = [fk(q, h) for q, h in o]; d = np.array([lean(q, p) for (q, _), p in zip(o, P)]); k = np.exp(-(np.arange(-8, 9) / 4.0) ** 2 / 2); k /= k.sum(); d = np.stack([np.convolve(np.pad(d[:, c], 8, "edge"), k, "valid") for c in range(3)], 1); d[-1] = 0
        d *= ss((n - 1 - np.arange(n)) / 8)[:, None]; return fit(R, name, prop, {"turn": (S or {"turn": 0})["turn"] + 1, **{s: [p[f"upperarm_{s}"] for p in P] for s in "LR"}}, (over + d) * np.minimum(1, .12 / np.maximum(1e-6, np.linalg.norm(over + d, axis=1)))[:, None])
    print(f"  {name}: hips moved for balance by up to {np.linalg.norm(over, axis=1).max() * 100:.1f} cm")
    return o


def roll(end, T=1.7):
    """From the back over the right side, up on the elbow, the other hand across, to all fours as `end` (its picture) has it. In end's place, the head towards its own."""
    q1, h1 = end; p1 = fk(q1, h1); yaw = heading(q1["spine"], Y); U = ax(1, np.array(yaw)); W = lambda *r: qm(U, turnof(*r))  # noqa: E731
    def turnof(a, lift): return qm(ax(0, np.array(-lift)), qm(ax(2, np.array(np.pi - a)), ax(0, np.array(np.pi / 2))))
    # a: 0 on the back, pi/2 on the right side, pi on the face; lift: the chest off the ground. (front +y at a = 0, head +z)
    side = rot(U, X); keys = {}
    limb = lambda q, th, sh, ab=0.0: (qm(q, qm(ax(2, np.array(ab)), ax(0, np.array(-th)))), qm(q, qm(ax(2, np.array(ab)), ax(0, np.array(-th + sh)))))  # noqa: E731
    def key(a_h, a_s, lift, pos, tl, sl, tr, sr, head):
        q = {"hips": W(a_h, lift * .35), "spine": W(a_s, lift)}; q["head"] = qm(q["spine"], ax(0, np.array(head)))
        q["thigh_L"], q["shin_L"] = limb(q["hips"], tl, sl, .06); q["thigh_R"], q["shin_R"] = limb(q["hips"], tr, sr, -.06)
        for s in "LR": q[f"foot_{s}"] = qm(q[f"shin_{s}"], ax(0, np.array(.35)))
        for s, g in (("L", 1), ("R", -1)): q[f"upperarm_{s}"] = qm(q["spine"], ax(2, np.array(.35 * g))); q[f"forearm_{s}"] = qm(q["spine"], qm(ax(2, np.array(.35 * g)), ax(0, np.array(-.4)))); q[f"hand_{s}"] = q[f"forearm_{s}"]
        return q, np.array(pos, float)
    f = rot(U, Z); g0 = h1 * [1, 0, 1]
    K = [(0.0, key(0, 0, 0, g0 - side * .42 + f * .02 + Y * .11, .15, .3, .1, .2, .1)),
         (0.30, key(.45, .75, .12, g0 - side * .38 + f * .02 + Y * .13, .75, 1.3, .35, .8, .3)),
         (0.62, key(1.45, 1.75, .6, g0 - side * .24 + f * .0 + Y * .165, 1.0, 1.5, .8, 1.5, .1)),
         (0.84, key(2.35, 2.5, .3, g0 - side * .08 + Y * .30, 1.35, 1.55, 1.2, 1.6, -.1)),
         (1.0, (q1, h1))]
    n = round(T * FPS); out = []; gl, gr = p1["hand_L"], p1["hand_R"]
    for i in range(n):
        t = i / n; j = next(k for k in range(len(K) - 1) if t <= K[k + 1][0]); a, b = K[j], K[j + 1]; w = ss((t - a[0]) / (b[0] - a[0])) * .5 + .5 * (t - a[0]) / (b[0] - a[0]); q = {k: slerp(a[1][0][k], b[1][0][k], np.array([w]))for k in BONES}; h = a[1][1] * (1 - w) + b[1][1] * w
        d = fk(q, h)["upperarm_R"] - gr; back = max(0, d @ f + .21) * ss((t - .12) / .3) * (1 - ss((t - .66) / .3)); h = h - f * back  # (on the elbow the hand is a forearm ahead of the shoulder)
        for _ in range(4):
            p = fk(q, h); low = max(0, .10 - p["hips"][1], *(KNEE - p[f"shin_{s}"][1] for s in "LR"), *(.05 - p[f"foot_{s}"][1] for s in "LR"), *((.05 - p[f"upperarm_{s}"][1]) for s in "LR"), .1 - p["head"][1]); h = h + Y * low * .8
        p = fk(q, h); on = {"R": ss((t - .22) / .22), "L": ss((t - .42) / .3)}
        for s, goal in (("R", gr), ("L", gl)):
            free = p[f"hand_{s}"]; lift = np.sin(np.pi * on[s]) * .1; aim = free * (1 - on[s]) + goal * on[s] + Y * lift; aim[1] = max(aim[1], HAND); pole = (-Y * 1.2 - f * .4 - side * .1) if s == "R" else (-f * .5 + side * -.6 + Y * .3)
            last = ss((t - .8) / .2); pole = pole * (1 - last) + (p1[f"forearm_{s}"] - (p1[f"upperarm_{s}"] + p1[f"hand_{s}"]) / 2) * 6 * last
            for w in np.linspace(0, 1, 60):  # (an elbow on the ground, not in it)
                reach(q, p, f"upperarm_{s}", f"forearm_{s}", f"hand_{s}", aim, pole * (1 - w) + (-f + Y * .1) * w, ARM); el = p[f"upperarm_{s}"][1] - rot(q[f"upperarm_{s}"], Y)[1] * ARM[0]
                if el > ELBOW: break
            q[f"hand_{s}"] = slerp(q[f"forearm_{s}"], q1[f"hand_{s}"], np.array([ss(t / .3 if s == "R" else (t - .3) / .3)]))  # (flat well before it is down)
        out.append((q, h))
    return out


def done(o, lay=0):
    """Seen from where it ends: standing at 0 on the ground, facing +z."""
    q, h = o[-1]; y = ax(1, np.array(-heading(q["hips"]))); c = h * [1, 0, 1]; Q = np.array([[qm(y, a[b]) for b in BONES] for a, _ in o]); H = rot(y, np.array([h for _, h in o]) - c)
    for i in range(1, len(Q)): Q[i] = np.where((Q[i] * Q[i - 1]).sum(-1, keepdims=True) < 0, -Q[i], Q[i])
    # evened over five pictures: what the fitting moved from one to the next
    k = np.array([1, 3, 4, 3, 1]) / 12; pad = lambda a: np.concatenate([a[:1]] * 2 + [a] + [a[-1:]] * 2); sm = lambda a: sum(w * pad(a)[i:i + len(a)] for i, w in enumerate(k)); return qn(sm(Q)), sm(H)  # noqa: E731


def rests(Q, H):
    """When a hand or the ball of a foot carries: [limb, first picture, last, its one place (x, y, z), and how far that is from where the clip has it at the first and at the last]. rise.js keeps it there."""
    P = [fk(dict(zip(BONES, q)), h) for q, h in zip(Q, H)]; out = []
    for b in ("hand_L", "hand_R", "foot_L", "foot_R"):
        hand = b[0] == "h"; p = np.array([a[b] + (0 if hand else rot(Q[i][BONES.index(b)], FOOT[0])) for i, a in enumerate(P)]); v = np.linalg.norm(np.gradient(p, axis=0), axis=1) * FPS; on = (p[:, 1] < (.08 if hand else .05)) & (v < .3); t = 0
        while t < len(p):
            if not on[t]: t += 1; continue
            u = t
            while u + 1 < len(p) and on[u + 1] and np.linalg.norm(p[u + 1] - p[t]) < .07: u += 1
            if u - t >= 4: c = np.median(p[t:u + 1], 0); c[1] = HAND if hand else np.clip(c[1], 0, .045 * (c[1] > .02)); out.append([b, t, u, *(round(float(x), 4) for x in (*c, *(c - p[t]), *(c - p[u])))])
            t = u + 1
    return out


REST = {"knee": 2.35, "squat": 2.8, "back": 3.15}  # s: where one shaken by the fall stays a while


if __name__ == "__main__":
    def both(a, b, n, foot):
        A, B = record(*a), record(*b); low = lambda R: R[3] if R[3] is not None else np.percentile(np.minimum(R[2]["foot_L"][:, 1], R[2]["foot_R"][:, 1]), 5) - SOLE; A, B = [turn(R[:3], 0, np.array([0, -low(R), 0])) for R in (A, B)]; return join(A, B, n, foot)  # noqa: E731
    knee = fit(both(("Male2_A10_LieToCrouch.bvh", 57, 192), ("Male2_A7_Crouch.bvh", 57, 174, True, True), 8, "foot_L"), "knee", [("L", 42, 62)]); squat = fit(both(("Male1_A10_LieToCrouch.bvh", 114, 288), ("Male1_A7_Crouch.bvh", 201, 288), 8, "foot_L"), "squat")
    J = 17; back = roll(knee[J]) + knee[J:]; C = {"knee": done(knee), "squat": done(squat), "back": done(back)}; metas, blobs, o = [], [], 0
    for name, (Q, H) in C.items():
        slip = {}
        for b in ("hand_L", "hand_R", "foot_L", "foot_R"): p = np.array([fk(dict(zip(BONES, q)), h)[b] for q, h in zip(Q, H)]); d = np.linalg.norm(np.diff(p, axis=0)[:, [0, 2]], axis=1); lo = p[1:, 1] < (.075 if b[0] == "h" else .08); slip[b] = (round(float(d[lo].max(initial=0) * 100), 1), round(float(p[:, 1].min()), 3))
        v = np.degrees(2 * np.arccos(np.clip(np.abs((Q[1:] * Q[:-1]).sum(-1)), 0, 1))) * FPS; print(name, len(Q) / FPS, "s, hips from", H[0].round(2), "fastest bone", BONES[int(v.max(0).argmax())], round(float(v.max())), "deg/s; slip cm a picture, lowest m", slip)
        m = dict(name=name, n=len(Q), head=round(float(heading(Q[0][1], Y)), 4), rest=REST[name], on=rests(Q, H)); print("  rests:", *(f"{o[0]} {o[1] / FPS:.2f}-{o[2] / FPS:.2f} s" for o in m["on"]), sep="  ")
        for k, a in (("q", np.round(Q * 32767).astype("<i2")), ("p", H.astype("<f4"))): b = a.tobytes(); b += b"\0" * (-len(b) % 4); m[k] = o; blobs.append(b); o += len(b)
        metas.append(m)
    h = json.dumps(dict(fps=FPS, bones=BONES, clips=metas, side=round(.62 * 1.7, 2)), separators=(",", ":")).encode(); h += b" " * (-len(h) % 4); z = gzip.compress(np.array([len(h)], "<u4").tobytes() + h + b"".join(blobs), 9, mtime=0); (OUT / "rise.bin.gz").write_bytes(z); print("bytes", len(z))
    if len(sys.argv) > 1:
        from PIL import Image, ImageDraw
        im = Image.new("RGB", (1960, 1500), "white"); d = ImageDraw.Draw(im); y = 0
        for name, (Q, H) in C.items():
            for view in (0, 1):
                for c in range(14):
                    i = round(c * (len(Q) - 1) / 13); q = dict(zip(BONES, Q[i])); P = fk(q, H[i]); P["top"] = P["head"] + rot(q["head"], Y * .2); P["nose"] = P["head"] + rot(q["head"], np.array([0, .1, .14]))
                    for s in "LR": P[f"toe_{s}"] = P[f"foot_{s}"] + rot(q[f"foot_{s}"], np.array([0, -.05, .14])); P[f"tip_{s}"] = P[f"hand_{s}"] + rot(q[f"hand_{s}"], -Y * .14)
                    u = lambda p: (c * 140 + 70 + (p[2] if view == 0 else -p[0]) * 105 + (25 if view == 0 else 0), y + 225 - p[1] * 130)  # noqa: E731, B023
                    d.line([(c * 140, y + 225), (c * 140 + 138, y + 225)], "#bbb")
                    for a, b in [(o, k) for k, (o, _) in RIG.items()] + [("head", "top"), ("head", "nose"), ("foot_L", "toe_L"), ("foot_R", "toe_R"), ("hand_L", "tip_L"), ("hand_R", "tip_R")]: d.line([u(P[a]), u(P[b])], "#c33" if b.endswith("_L") else "#36c" if b.endswith("_R") else "#222", 4)
                    d.text((c * 140 + 4, y + 4), f"{name} {i / FPS:.2f}", "black")
                y += 250
        im.save(sys.argv[1])
