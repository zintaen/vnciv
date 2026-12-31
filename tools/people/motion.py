"""Movements of real people (100STYLE, ACCAD: licences and credits in web/assets/game/LICENSES/people-motion.md) as the game keeps them: turns of
the skeleton's bones, the pelvis and the feet in leg lengths, so that one clip fits every body. Reads the .bvh files of
data/raw/big/mocap (not in git), writes web/assets/game/people/moves.bin.gz.

  python3 -I would do for the raw files; this only parses numbers:  uv run --no-project --with numpy python tools/people/motion.py"""
import gzip
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
RAW, OUT = ROOT / "data/raw/big/mocap", ROOT / "web/assets/game/people"
SRC = {"hips": "Hips", "spine": "Chest", "spine1": "Chest2", "spine2": "Chest3", "spine3": "Chest4", "neck": "Neck", "head": "Head"}
for s, w in (("L", "Left"), ("R", "Right")):
    SRC.update({f"{a}_{s}": w + b for a, b in (("clavicle", "Collar"), ("upperarm", "Shoulder"), ("forearm", "Elbow"), ("hand", "Wrist"), ("thigh", "Hip"), ("shin", "Knee"), ("foot", "Ankle"), ("toes", "Toe"))})
JOINTS = list(SRC); NAMES = {"100style": SRC, "accad": {"hips": "Hips", "spine": ("Hips", "Spine"), "spine1": "Spine", "spine2": ("Spine", "Spine1"), "spine3": "Spine1", "neck": "Neck", "head": "Head"}}  # (a pair: half-way)
for s, w in (("L", "Left"), ("R", "Right")):
    NAMES["accad"].update({f"{a}_{s}": w + b for a, b in (("clavicle", "Shoulder"), ("upperarm", "Arm"), ("forearm", "ForeArm"), ("hand", "Hand"), ("thigh", "UpLeg"), ("shin", "Leg"), ("foot", "Foot"), ("toes", "ToeBase"))})
from rig import PARENT  # noqa: E402

qn = lambda q: q / np.linalg.norm(q, axis=-1, keepdims=True)  # noqa: E731
def qm(a, b):
    a, b = np.broadcast_arrays(a, b)
    x, y, z, w = np.moveaxis(a, -1, 0); X, Y, Z, W = np.moveaxis(b, -1, 0)
    return np.stack([w * X + x * W + y * Z - z * Y, w * Y - x * Z + y * W + z * X, w * Z + x * Y - y * X + z * W, w * W - x * X - y * Y - z * Z], -1)
qi = lambda q: q * [-1, -1, -1, 1]  # noqa: E731
def rot(q, v):
    n = np.broadcast_shapes(q.shape[:-1], np.shape(v)[:-1]); v = np.concatenate([np.broadcast_to(v, n + (3,)), np.zeros(n + (1,))], -1); return qm(qm(np.broadcast_to(q, n + (4,)), v), qi(q))[..., :3]
def ax(i, a): o = np.zeros(np.shape(a) + (4,)); o[..., i] = np.sin(np.asarray(a) / 2); o[..., 3] = np.cos(np.asarray(a) / 2); return o
def slerp(a, b, t):
    d = (a * b).sum(-1, keepdims=True); b = np.where(d < 0, -b, b); return qn(a * (1 - t) + b * t)  # (small steps only)
def arc(a, b): a, b = np.broadcast_arrays(a, b); return qn(np.concatenate([np.cross(a, b), 1 + (a * b).sum(-1, keepdims=True)], -1))
ss = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))  # noqa: E731


def bvh(p):
    names, off, par, st, L, order = [], [], [], [], p.read_text().replace("\r", "").split("\n"), None; i = 0
    while not L[i].startswith("MOTION"):
        t = L[i].split()
        if t and t[0] in ("ROOT", "JOINT"): names.append(t[1]); par.append(st[-1] if st else -1); off.append(None); cur = len(names) - 1
        elif t and t[0] == "End": cur = -1
        elif t and t[0] == "{": st.append(cur if cur >= 0 else st[-1])
        elif t and t[0] == "}": st.pop()
        elif t and t[0] == "CHANNELS": order = [("XYZ".index(c[0])) for c in t[-3:]]
        elif t and t[0] == "OFFSET" and cur >= 0: off[cur] = [float(x) for x in t[1:]]
        i += 1
    D = np.array([x.split() for x in L[i + 3:] if x.strip()], float); a = np.radians(D[:, 3:].reshape(len(D), len(names), 3))
    q = qm(qm(ax(order[0], a[..., 0]), ax(order[1], a[..., 1])), ax(order[2], a[..., 2])); off = np.array(off) / 100; dt = float(L[i + 2].split()[-1]); W, P = np.zeros_like(q), np.zeros(q.shape[:2] + (3,))
    for j in range(len(names)):
        W[:, j] = q[:, j] if par[j] < 0 else qm(W[:, par[j]], q[:, j]); P[:, j] = D[:, :3] / 100 if par[j] < 0 else P[:, par[j]] + rot(W[:, par[j]], off[j])
    t = np.arange(0, (len(q) - 1) * dt, 1 / 60) / dt; i = np.minimum(t.astype(int), len(q) - 2); u = (t - i)[:, None]  # (at 60 a second, positions on a smooth curve)
    def at(p): a, b, c, d = p[np.maximum(i - 1, 0)], p[i], p[i + 1], p[np.minimum(i + 2, len(p) - 1)]; return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))
    for k in range(1, len(W)): W[k] = np.where((W[k] * W[k - 1]).sum(-1, keepdims=True) < 0, -W[k], W[k])
    return {n: (qn(at(W[:, j])), at(P[:, j])) for j, n in enumerate(names)}, {n: o for n, o in zip(names, off)}


def frame(a, b):
    """The turn that takes x to a, and y as near to b as it can."""
    a = a / np.linalg.norm(a); b = b - a * (a @ b); b /= np.linalg.norm(b); m = np.stack([a, b, np.cross(a, b)], 1); w = np.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    if w > 1e-3: return np.array([m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1], 4 * w * w]) / (4 * w)
    i = int(np.argmax(np.diag(m))); j, k = (i + 1) % 3, (i + 2) % 3; q = np.zeros(4); q[i] = 1 + m[i, i] - m[j, j] - m[k, k]; q[j] = m[j, i] + m[i, j]; q[k] = m[k, i] + m[i, k]; q[3] = m[k, j] - m[j, k]; return qn(q)


STAND = {"100style/": ("100style/Neutral_ID.bvh", 655, 1555), "accad/Female1": ("accad/Female1_A01_Stand.bvh", 20, 9999), "accad/Male1": ("accad/Male1_A1_Stand.bvh", 20, 9999), "accad/Male2": ("accad/Male2_A1_Stand.bvh", 20, 9999)}
CAL = {}


def calib(file, M, off):
    """How this person's bones lie against ours: trunk, head and feet by how he stands at ease, limbs by the bone and its hinge."""
    k = next(k for k in STAND if file.startswith(k))
    if k in CAL: return CAL[k]
    f, a, b = STAND[k]; St, off = bvh(RAW / f); St = {n: (w[a:b], p[a:b]) for n, (w, p) in St.items()}; mean = lambda w: qn((w * np.sign((w * w[0]).sum(-1, keepdims=True))).mean(0))  # noqa: E731
    S = NAMES[file.split("/")[0]]; lat = (St[S["thigh_L"]][1] - St[S["thigh_R"]][1]).mean(0) * [1, 0, 1]; lat /= np.linalg.norm(lat); Y = ax(1, np.arctan2(-lat[2], lat[0])); C = {}; up = np.array([0, 1.0, 0]); loc = lambda n, v: rot(qi(mean(St[n][0])), v)  # noqa: E731
    for n in {x for k_ in ("hips", "spine", "spine1", "spine2", "spine3", "neck", "head", "clavicle_L", "clavicle_R") for x in ([S[k_]] if isinstance(S[k_], str) else S[k_])}: C[n] = qm(qi(mean(St[n][0])), Y)
    for s, sg in (("L", 1), ("R", -1)):
        for p, c in (("thigh", "shin"), ("shin", "foot")): n = S[f"{p}_{s}"]; o = -off[S[f"{c}_{s}"]]; C[n] = qm(frame(o, loc(n, lat)), qi(frame(up, np.array([1.0, 0, 0]))))
        d = (St[S[f"toes_{s}"]][1] - St[S[f"foot_{s}"]][1]).mean(0); H = ax(1, np.arctan2(d[0], d[2]))
        for n in (S[f"foot_{s}"], S[f"toes_{s}"]): C[n] = qm(qi(mean(St[n][0])), H)
        U, E = S[f"upperarm_{s}"], S[f"forearm_{s}"]; canon = abs(off[E][0]) > 0.99 * np.linalg.norm(off[E]) and k != "accad/Male1" and k != "accad/Male2"
        if canon: C[U] = C[E] = C[S[f"hand_{s}"]] = ax(0, 0.0); continue
        a_, b_ = M[E][1] - M[U][1], M[S[f"hand_{s}"]][1] - M[E][1]; hinge = np.cross(a_, b_)  # (its length weighs the bent frames)
        for n, o in ((U, off[E]), (E, off[S[f"hand_{s}"]])): C[n] = qm(frame(o * sg, rot(qi(M[n][0]), hinge).mean(0) * -sg), qi(frame(np.array([1.0, 0, 0]), up)))
        C[S[f"hand_{s}"]] = C[E]
    CAL[k] = C; return C


def clip(name, file, a, b, kind, steps=2):
    M, off = bvh(RAW / file); S = NAMES[file.split("/")[0]]; C = calib(file, M, off); M = {n: (qm(w, C[n]) if n in C else w, p) for n, (w, p) in M.items()}; b = min(b, len(M["Hips"][0])); two = lambda n: (n, n) if isinstance(n, str) else n  # noqa: E731
    W = {k: slerp(M[two(v)[0]][0], M[two(v)[1]][0], 0.5)[a:b] for k, v in S.items()}; P = {k: M[two(v)[1]][1][a:b] for k, v in S.items()}; n = b - a; hip = (P["thigh_L"] + P["thigh_R"]) / 2
    leg = np.linalg.norm(off[S["shin_L"]]) + np.linalg.norm(off[S["foot_L"]]); TOE = rot(qi(C[S["foot_L"]]), off[S["toes_L"]]) * [0, 1, 1]
    # a foot is one hinge at the ankle's height and the toes one more: what the markers add in roll (up to 35 degrees) is taken down to a third
    for s in "LR":
        fo, to = f"foot_{s}", f"toes_{s}"; w0 = W[fo]; flex = -np.arcsin(np.clip(rot(qm(qi(w0), W[to]), np.array([0, 0, 1.0]))[:, 1], -1, 1)); both = []
        for R_ in (np.array([[0, 0, 0, 1.0]]), W[f"shin_{s}"]):  # seen from the world, and from the shin: a foot that points straight down has no heading in the world and was turned about
            F = qm(qi(R_), w0); z = rot(F, np.array([0, 0, 1.0])); yw, pt = np.arctan2(z[:, 0], z[:, 2]), -np.arcsin(np.clip(z[:, 1], -1, 1)); up_ = rot(qm(ax(0, -pt), qm(ax(1, -yw), F)), np.array([0, 1.0, 0])); ro = np.arctan2(-up_[:, 0], up_[:, 1]) * 0.3; both.append(qm(R_, qm(qm(ax(1, yw), ax(0, pt)), ax(2, ro))))
        W[fo] = slerp(*both, ss((-rot(w0, np.array([0, 0, 1.0]))[:, 1] - 0.45) / 0.35)[:, None]); W[to] = qm(W[fo], ax(0, np.clip(flex, -0.95, 0.25)))
    # the recording's floor is not level (up to 4 cm between two feet, and drifting): each step on it gives its own height
    fl = {}
    for s in "LR":
        T_ = P[f"toes_{s}"]; vt = np.linalg.norm(np.gradient(T_, axis=0), axis=1) * 60; ok = (vt < 0.12 * max(1, np.median(np.linalg.norm(np.gradient(hip, axis=0), axis=1)) * 60) + 0.12) & (T_[:, 1] < np.percentile(T_[:, 1], 5) + 0.06); at, y = [], []; t = 0
        while t < n:
            if not ok[t]: t += 1; continue
            u = t
            while u < n and ok[u]: u += 1
            if u - t >= 4: at += [t, u - 1]; y += [np.median(T_[t:u, 1])] * 2
            t = u
        fl[s] = np.interp(np.arange(n), at, y)
    low = np.mean(list(fl.values())); mid = (fl["L"] + fl["R"]) / 2; print(f"  floor: L {np.ptp(fl['L']) * 100:.1f} R {np.ptp(fl['R']) * 100:.1f} cm of drift, {np.mean(fl['L'] - fl['R']) * 100:.1f} apart")
    for k in P: P[k] = P[k] - np.stack([0 * mid, (fl[k[-1]] if k.startswith(("foot", "toes")) else mid) - low, 0 * mid], 1)
    hip = (P["thigh_L"] + P["thigh_R"]) / 2
    ank = np.percentile(np.minimum(P["foot_L"][:, 1], P["foot_R"][:, 1]), 8) - low; HEEL = np.array([0, TOE[1], -0.045])
    heel = {s: P[f"foot_{s}"] + rot(W[f"foot_{s}"], HEEL) for s in "LR"}; ball = {s: P[f"toes_{s}"] for s in "LR"}; TIP = np.array([0, 0, 0.055]); tips = {s: ball[s] + rot(W[f"toes_{s}"], TIP) for s in "LR"}
    if kind == "gait":
        v = np.gradient(hip, axis=0) * 60; v = np.stack([np.convolve(v[:, k], np.ones(41) / 41, "same") for k in (0, 2)], 1); sp = np.hypot(*v.T); med = np.median(sp[sp > 0.5 * sp.max()])
        fw = ((P["foot_L"] - hip)[:, [0, 2]] * (v / np.maximum(sp[:, None], 0.2))).sum(1); hs = [i for i in range(4, n - 4) if fw[i] == fw[max(0, i - 14):i + 15].max() and sp[i] > 0.6 * med]
        best = None
        for i, t0 in enumerate(hs):
            if i + steps >= len(hs) or hs[i + steps] - t0 > 1.35 * steps * max(np.median(np.diff(hs)), 25): continue
            t1 = hs[i + steps]; w = slice(t0, t1 + 1); d = v[w] / sp[w][:, None]; bend = np.arccos(np.clip((d @ (d.mean(0) / np.linalg.norm(d.mean(0)))).min(), -1, 1))
            c = sum(1 - (W[k][t0] * W[k][t1]).sum() ** 2 for k in W) * 4 + bend * 6 + np.ptp(sp[w]) / med + 2 * abs(sp[w].mean() / med - 1) + 3 * abs(hip[t0, 1] - hip[t1, 1])
            if best is None or c < best[0]: best = (c, t0, t1, bend)
        c, t0, t1, bend = best
    else:
        N = steps; c, t0 = min((sum(1 - (W[k][t] * W[k][t + N]).sum() ** 2 for k in W) + 30 * np.linalg.norm(hip[t] - hip[t + N]), t) for t in range(30, n - N - 30)); t1, bend = t0 + N, 0
    N = t1 - t0; line = hip[t1] - hip[t0]; f = rot(W["hips"][t0:t1], np.array([0, 0, 1.0])).mean(0); yaw = np.arctan2(line[0], line[2]) if kind == "gait" else np.arctan2(f[0], f[2]); Y = ax(1, -yaw)
    speed = np.hypot(line[0], line[2]) / (N / 60) if kind == "gait" else 0.0; r = np.arange(N); org = np.array([hip[t0:t1, 0].mean(), low, hip[t0:t1, 2].mean()]) if kind != "gait" else np.array([hip[t0, 0], low, hip[t0, 2]])
    # the loop is closed by sharing what its two ends differ by over its whole length; near the seam it fades into the frames that led
    # up to its start (or on from its end), so that speed goes on over it as well as place
    K = min(16, N // 3, max(t0, n - 1 - t1)); pre = t0 >= K; fade = (ss((r - (N - K)) / K) if pre else 1 - ss(r / K))[:, None]; sh = r - N if pre else r + N; sh = np.where(fade[:, 0] > 0, sh, 0); line_z = np.array([0, 0, speed / 60])
    def take(p):
        q = rot(Y, p - org); d = q[t1] - q[t0] - [0, 0, speed * N / 60]; at = lambda k: q[t0 + k] - k[:, None] * line_z - (k / N - 0.5)[:, None] * d  # noqa: E731
        return at(r) * (1 - fade) + at(sh) * fade
    def turn(q):
        q = qm(Y, q); e = qm(q[t0], qi(q[t1])); e = e * np.sign(e[3]); an = 2 * np.arccos(min(1, e[3])); x = e[:3] / max(1e-9, np.linalg.norm(e[:3])); at = lambda k: qm(np.concatenate([x * np.sin(an * k / N / 2)[:, None], np.cos(an * k / N / 2)[:, None]], 1), q[t0 + k])  # noqa: E731
        return slerp(at(r), at(sh), fade)
    Q = {j: turn(W[j]) for j in W}; hold(Q, name); H = take(hip); H[:, 0] -= H[:, 0].mean()
    if kind == "gait": H[:, 2] -= H[:, 2].mean()
    shift = take(hip).mean(0) - H.mean(0); out = {}; loop = lambda x: np.concatenate([x, x, x])  # noqa: E731
    for s in "LR":
        he, ba, tp = (take(x[s]) - [shift[0], 0, shift[2]] for x in (heel, ball, tips)); q = Q[f"foot_{s}"]
        up = rot(q, np.array([0, 1.0, 0])); tip = np.arctan2(rot(q, np.array([0, 0, 1.0]))[:, 1], 1)  # (toe up +)
        if kind != "gait":
            h, on = np.full(N, 0.5), np.ones(N, bool); flat = tz = np.ones(N)
        else:
            vel = lambda p: np.linalg.norm((np.roll(loop(p), -1, 0) - np.roll(loop(p), 1, 0))[N:2 * N] * 30 + [0, 0, speed], axis=1)  # noqa: E731
            fix = 2.0 * speed / N; vb, vh = vel(ba), vel(he); onb = (vb < 0.35 * speed + 0.1) & (ba[:, 1] < 0.045); onh = (vh < 0.2 * speed + 0.06) & (he[:, 1] < min(0.05, np.percentile(he[:, 1], 8) + 0.018))
            ont = (vel(tp) < 0.35 * speed + 0.1) & (tp[:, 1] < 0.03); on = tidy(onb | onh | ont); onb, onh = tidy(onb) & on, tidy(onh) & on; flat, tz = np.zeros(N), np.ones(N)
            # in each contact: on the heel until the foot is flat, on the ball from when the heel leaves
            h = np.zeros(N); e = np.nonzero(on & ~np.roll(on, 1))[0]
            for i, t in enumerate(e):
                m = 1
                while on[(t + m) % N]: m += 1
                nx = (e[(i + 1) % len(e)] - t - 1) % N + 1; ix = (t + np.arange(m)) % N; both = np.nonzero(onb[ix] & onh[ix])[0]
                if len(both) and np.ptp(both) > 4: u, w = both[0], both[-1]
                elif onh[ix].any(): u, w = m // 3, m // 3 + max(3, m // 6)
                else: u, w = -9, -8  # (lands on the ball of the foot)
                last = np.nonzero(onb[ix])[0].max(initial=0); h[ix] = 1 - ss((np.arange(m) - u) / max(w - u, 1)) - (ss((np.arange(m) - max(last - 6, w)) / 6) if last < m - 2 else 0)  # (the last to leave are the tips of the toes)
                tz[ix] = 1 - ss((np.arange(m) - (max(last - 6, w) + 5)) / 6)
                flat[ix] = np.minimum(ss((np.arange(m) - u + 5) / 5), ss((w + 5 - np.arange(m)) / 5))
                sw = (t + m + np.arange(nx - m)) % N; h0 = h[ix[-1]]; h1 = 1 - ss((0 - u) / max(w - u, 1)); h[sw] = h0 + (h1 - h0) * ss((np.arange(nx - m) + 1) / (nx - m + 1))
        flatq = qm(arc(up, np.array([0, 1.0, 0])), q); q = Q[f"foot_{s}"] = slerp(q, flatq, flat[:, None]); tq = Q[f"toes_{s}"]
        tu = rot(tq, np.array([0, 1.0, 0])); Q[f"toes_{s}"] = slerp(tq, qm(arc(tu, np.array([0, 1.0, 0])), tq), (on * np.minimum(1, flat + (1 - h)) * tz)[:, None])
        an = take(P[f"foot_{s}"]) - [shift[0], 0, shift[2]]; f = rot(q, np.array([0, 0, 1.0])); yaw_ = np.unwrap(np.arctan2(f[:, 0], f[:, 2])); yaw_ = np.interp(np.arange(N), np.nonzero(flat > 0.99)[0], yaw_[flat > 0.99], period=N) if (flat > 0.99).any() else yaw_
        # the point under the ball of the foot; while the heel carries (h → 1) where the ball will come down
        ref = an + np.maximum(h, 0)[:, None] * (rot(ax(1, yaw_), TOE - HEEL) + rot(q, HEEL)) + (1 - np.maximum(h, 0))[:, None] * rot(q, TOE) + np.maximum(-h, 0)[:, None] * (rot(Q[f"toes_{s}"], TIP) - rot(ax(1, yaw_), TIP)); d = np.zeros_like(ref); raw = ref.copy()
        if kind != "gait": ref = np.broadcast_to(ref.mean(0) * [1, 0, 1] + [(1 if s == "L" else -1) * 0.072 * leg - an.mean(0)[0], 0, 0], ref.shape).copy(); on[:] = True  # (ankles 12 cm apart)
        else:
            known = np.zeros(N, bool); DBG.append((name, s, raw, on.copy(), onh, onb, h.copy(), he, ba, speed))
            for t in e:
                m = 1
                while on[(t + m) % N]: m += 1
                ix = (t + np.arange(m)) % N; g = np.arange(m) * speed / 60; line_ = raw[ix] + np.stack([0 * g, 0 * g, g], 1); c0 = np.median(line_, 0) * [1, 0, 1]; d[ix] = c0 - np.stack([0 * g, 0 * g, g], 1) - raw[ix]; known[ix] = True
            kk = np.nonzero(loop(known))[0]; D3 = loop(d); tt = np.arange(3 * N)
            for c_ in range(3): d[:, c_] = np.interp(tt, kk, D3[kk, c_])[N:2 * N]
            # the correction fades into the swing softly, and the swinging foot keeps clear of the ground
            ref = raw + d; ref[:, 1] = np.where(on, 0, np.maximum(ref[:, 1], 0.004))
        out[s] = (ref / leg, h, on, np.linalg.norm(raw - ref, axis=1).max(), yaw_)
    L = {j: qm(qi(W0(Q, PARENT[j])), arms(j, Q[j])) if PARENT[j] in Q else arms(j, Q[j]) for j in JOINTS}
    seq = np.stack([L[j] for j in JOINTS], 1)
    for i in range(1, N): seq[i] = np.where((seq[i] * seq[i - 1]).sum(-1, keepdims=True) < 0, -seq[i], seq[i])
    seq = calm(seq, kind, speed)
    raw = {k: W[k][max(0, t0 - 4):t1 + 4] for k in W}; raw = np.stack([qm(qi(W0(raw, PARENT[j])), arms(j, raw[j])) if PARENT[j] in raw else arms(j, raw[j]) for j in JOINTS], 1); a_, b_ = hands(np.concatenate([seq, seq[:8]])), hands(raw)
    print(f"  jerk of the hands, loop against recording: {[round(float(x / y), 2) for x, y in zip(a_, b_)]}"); assert (a_ < 1.25 * b_).all(), "the loop's seam shows"
    H[:, 1] -= ank
    # his feet now stand on one floor: the pelvis comes down, softly, where a carrying leg would be too short for that
    need = np.zeros(N)
    for s, sg in (("L", 1), ("R", -1)):
        ref, h, on, _, yaw_ = out[s]; q = Q[f"foot_{s}"]; hipj = H + rot(Q["hips"], np.array([sg * np.linalg.norm((P["thigh_L"] - P["thigh_R"])[0]) / 2, 0, 0])); jt = np.array([0, TOE[1], 0])
        hh = np.maximum(h, 0)[:, None]; an = ref * leg - (1 - hh) * (rot(q, TOE) - jt) - hh * (rot(ax(1, yaw_), TOE - HEEL) + rot(q, HEEL)) - np.maximum(-h, 0)[:, None] * (rot(Q[f"toes_{s}"], TIP) - rot(ax(1, yaw_), TIP)); d = an - hipj - [0, ank + TOE[1], 0]; need = np.maximum(need, on * (-d[:, 1] - np.sqrt(np.maximum(0, (0.99 * leg) ** 2 - d[:, 0] ** 2 - d[:, 2] ** 2))))
    need = np.max([np.roll(need, i) for i in range(-5, 6)], 0); g = np.exp(-(np.arange(-12, 13) / 5.0) ** 2 / 2); need = sum(np.roll(need, i - 12) * g[i] for i in range(25)) / g.sum(); H[:, 1] -= need - (0.03 * leg if kind != "gait" else 0); print(f"  pelvis down {need.min() * 100:.1f}..{need.max() * 100:.1f} cm")
    print(f"{name}: {file} frames {a + t0}-{a + t1} ({N / 60:.2f} s) speed {speed:.2f} m/s = {speed / leg:.3f} legs/s, bend {np.degrees(bend):.1f} deg, contact {out['L'][2].mean():.2f} {out['R'][2].mean():.2f}, feet moved {out['L'][3] * 100:.1f} {out['R'][3] * 100:.1f} cm")
    foot = np.concatenate([np.column_stack([o[0], o[1], o[4]]) for o in out.values()], 1); on = np.stack([o[2] for o in out.values()], 1)
    return dict(name=name, fps=60, n=N, speed=speed / leg, leg=leg), seq, np.concatenate([H / leg, foot], 1), on


TILT = dict(hips=1.0, spine=1.0, spine1=1.0, spine2=1.0, spine3=1.0, neck=5.0, head=0.0)  # degrees forward on the mean: a pelvis upright, the head over the shoulders
def hold(Q, name):
    """The mean posture made that of a person at ease; the movement about it stays the recording's own (its markers tipped one pelvis 7 degrees back and held one arm behind the body all the way)."""
    pitch = lambda q, v: np.degrees(np.arctan2(rot(q, np.array(v))[:, 2], rot(q, np.array(v))[:, 1] * np.sign(v[1])))  # noqa: E731
    run, still = name.startswith("run"), name.startswith("idle")
    for j, t in TILT.items(): d = t + run * (0 if j == "head" else 6) - pitch(Q[j], [0, 1.0, 0]).mean(); Q[j] = qm(ax(0, np.radians(np.clip(d, -12, 12))), Q[j])
    for s, sg in (("L", 1), ("R", -1)):
        u = arms(f"upperarm_{s}", Q[f"upperarm_{s}"]); d = 0 if run else np.radians(2 * still - pitch(u, [0, -1.0, 0]).mean())  # (pitch of the hanging arm: forward +)
        for j in ("upperarm", "forearm", "hand"): Q[f"{j}_{s}"] = qm(ax(0, -d - np.radians(9) * (still and j != "upperarm")), Q[f"{j}_{s}"])
        f = rot(Q[f"foot_{s}"], np.array([0, 0, 1.0])); d = sg * np.radians(6.5) - np.median(np.arctan2(f[:, 0], f[:, 2]))
        for j in ("foot", "toes"): Q[f"{j}_{s}"] = qm(ax(1, d), Q[f"{j}_{s}"])


DBG = []


def hands(seq):
    """The greatest jerk (m/s3) of the two hands seen from the chest, on arms of common length."""
    o = []
    for s, x in (("L", 0.17), ("R", -0.17)):
        q, p = seq[:, JOINTS.index(f"clavicle_{s}")], np.array([x, 0, 0]); p = rot(q, p)
        for b, l in (("upperarm", 0.29), ("forearm", 0.24), ("hand", 0.09)): q = qm(q, seq[:, JOINTS.index(f"{b}_{s}")]); p = p + rot(q, np.array([0, -l, 0]))
        o.append(np.linalg.norm(np.diff(p, 3, axis=0), axis=1).max() * 216000)
    return np.array(o)


def calm(seq, kind, speed):
    """The markers' tremble out of the trunk and arms: what goes faster than 6 times a second (running 10), out of all their bones alike
    (one bone's alone made it worse: collar bone and upper arm tremble against each other). The clip is a loop, so nothing lags and no seam shows. Legs stay: the feet hold the ground."""
    if kind != "gait": return seq
    o, N = seq.copy(), len(seq); f = np.fft.rfftfreq(2 * N, 1 / 60); keep = 1 / (1 + (f / (10 if speed > 3 else 6)) ** 12)
    for j, n in enumerate(JOINTS):
        if n.startswith(("thigh", "shin", "foot", "toes", "hips")): continue
        q = seq[:, j]; s = np.sign((q[0] * q[-1]).sum()) or 1; two = np.concatenate([q, q * s]); o[:, j] = qn(np.fft.irfft(np.fft.rfft(two, axis=0) * keep[:, None], 2 * N, axis=0))[:N]  # (twice round: a turn may come back with its sign changed)
    return o


def tidy(m, g=5):
    """Holes and specks shorter than g frames go (the clip is a loop)."""
    m = m.copy(); n = len(m)
    for val in (False, True):
        e = np.nonzero((m == val) & (np.roll(m, 1) != val))[0]
        for t in e:
            k = 1
            while m[(t + k) % n] == val and k < n: k += 1
            if k < g: m[(t + np.arange(k)) % n] = not val
    return m


def arms(j, q):
    """The source stands with its arms out; ours hang."""
    if j.split("_")[0] in ("upperarm", "forearm", "hand"): return qm(q, ax(2, np.array((1 if j[-1] == "L" else -1) * np.pi / 2)) * np.ones_like(q))
    return q


def W0(Q, p): return arms(p, Q[p])


CLIPS = [("idle", "100style/Neutral_ID.bvh", 655, 1555, "stand", 420), ("walk_m", "accad/Male1_B3_Walk.bvh", 0, 9999, "gait", 1), ("walk_f", "accad/Female1_B03_Walk1.bvh", 0, 9999, "gait", 1),
         ("walk_m2", "accad/Male2_B3_Walk.bvh", 0, 9999, "gait", 1), ("run_m", "accad/Male1_C03_Run.bvh", 0, 9999, "gait", 1)]
if __name__ == "__main__":
    metas, blobs, o = [], [], 0
    for c in CLIPS:
        m, q, p, on = clip(*c)
        for k, a in (("q", np.round(q * 32767).astype("<i2")), ("p", p.astype("<f4")), ("on", on.astype("u1"))):
            b = a.tobytes(); b += b"\0" * (-len(b) % 4); m[k] = o; blobs.append(b); o += len(b)
        metas.append(m)
    h = json.dumps(dict(joints=JOINTS, clips=metas), separators=(",", ":")).encode(); h += b" " * (-len(h) % 4); z = gzip.compress(np.array([len(h)], "<u4").tobytes() + h + b"".join(blobs), 9, mtime=0)
    (OUT / "moves.bin.gz").write_bytes(z); print("bytes", len(z))
