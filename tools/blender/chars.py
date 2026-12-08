"""G5a / humans: rigged, near-realistic people with skeletal animation and drivable vehicles for the role-play mode.

    python3 tools/blender/mh.py fetch                                  # once: MakeHuman data (CC0) → data/raw/big
    blender -b --factory-startup -P tools/blender/chars.py          # → web/assets/game/chars/

Writes the people (one shared skeleton; per character a skinned LOD0, LOD1 and LOD2 mesh; swappable hair meshes for
the player's bodies; props and hats; every animation clip) split by tools/chars_split.py into chars/people-*.glb.gz
(base, lod1, one LOD0 per character, hair per body: each <= 200 kB gz, streamed as needed), chars/vehicles.glb.gz (5 drivable vehicles: body, wheel
pivots, steering pivot, seat anchors, glass) and chars/chars.json (the manifest web/js/ext/game/chars.js reads),
refreshes the table in chars/CHARS.md and saves tools/blender/chars.blend.

People: MakeHuman 1.x bodies (CC0; tools/blender/humans.py: macro body → our 18 bones → arms down / legs straight →
fitted onto the shared skeleton → dressed → decimated). Clothes, hair, hats, props, vehicles and every clip are made
here in code (no third-party motion data, no Mixamo).

Conventions (as the kit, web/assets/game/ASSETS.md): metres, three.js space (x right, y up, +z = the model's front;
the character's left hand is +x). People: COLOR_0 rgb = sRGB colour, alpha = tint / 4 (0 keep, 1 paint A, 2 paint B,
3 skin tone); props and vehicles: alpha = tint / 2 as the kit. Bones keep identity rest orientation (bind pose = the
standing figure, arms down), so a rotation track is the bone's rotation relative to its parent in character space.
Smooth skinning (up to 4 bones per vertex).

Feet: walking clips are made in place from foot paths (stance: the ankle slides back at exactly the clip's speed, the
heel lifts over the toes before toe-off; swing: an arc) solved with two-bone IK, and the hips are lowered whenever a
foot would be out of reach, so a character moved at `speed` × timeScale with `timeScale = v / speed` keeps its stance
foot fixed on the ground. Seated clips put the feet on the floorboard / pegs / car floor and the hands on the grips /
steering wheel of the vehicles below, which are built around the same numbers (BIKE, CAR). chars.test.mjs checks both.
"""
import gzip
import json
import os
import sys
from math import pi, sin, cos, atan2, acos, sqrt, exp

import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vnkit_lib import Asset, M, lathe, cyl, cone, sphere, capsule, box, loft, sweep, xf  # noqa: E402
from chars_glb import GLB  # noqa: E402
import humans as HU  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "web", "assets", "game", "chars")

W = "#ffffff"
HAIR, DARK, TYRE, METAL, GLASS = "#1b1714", "#2a2622", "#22201e", "#9a9ea3", "#22303c"
SKINS = ["#f1c9a5", "#dcae84", "#b98460", "#8d5a3b"]  # = logic.js LOOK.skin (the player's choices)

# ================================================= skeleton ==========================================================
SK = HU.skeleton()
BONES = [(b, HU.PARENTS[b], SK["rest"][b]) for b in HU.BONES]  # name, parent, rest position (the bind pose)
BI = {b[0]: i for i, b in enumerate(BONES)}
PARENT = {b[0]: b[1] for b in BONES}
REST = {b[0]: Vector(b[2]) for b in BONES}
LEG, ARM, ANKLE = SK["leg"], SK["arm"], SK["ankle"]
HIP = REST["hips"].y
HEEL = 0.065  # ankle → back of the heel (the foot lands on it)
GRIP = 0.075  # wrist joint → centre of the closed hand
_hv = SK["V"][HU.base().body][HU.base().W18[HU.base().body, HU.BI["head"]] > 0.5]
HEAD_TOP = float(_hv[:, 1].max())  # the reference head (hats are made for it)


def E(x=0.0, y=0.0, z=0.0):
    return Euler((x, y, z), 'XYZ').to_quaternion()


# ================================================= bodies and outfits ================================================
# MakeHuman macro settings (race asian). m1/f1 are the player's bodies (swappable hair); the others are locals only.
BODIES = {
    "m1": dict(gender=1.0, age=0.5, muscle=0.55, weight=0.5, height=0.51),
    "f1": dict(gender=0.0, age=0.5, muscle=0.45, weight=0.45, height=0.545),
    "m2": dict(gender=1.0, age=0.62, muscle=0.5, weight=0.66, height=0.45),
    "f2": dict(gender=0.0, age=0.66, muscle=0.45, weight=0.6, height=0.5),
    "el": dict(gender=0.0, age=0.9, muscle=0.35, weight=0.45, height=0.48),
    "ch": dict(gender=0.5, age=0.17, muscle=0.5, weight=0.45, height=0.6),
}
HAIRS = ["short", "long", "bun", "curly", "shaved"]  # = logic.js LOOK.hair
SWAP = ("m1", "f1")
_fits = {}


def body(bid):
    if bid not in _fits:
        _fits[bid] = HU.fit(dict(HU.REF, **BODIES[bid]))
    return _fits[bid]


def _toe():
    """Ankle → tip of the longest (rigid) foot among the bodies: the heel lifts about it, so no toe dips below ground."""
    B = HU.base()
    out = 0.0
    for bid in BODIES:
        V, _ = body(bid)
        f = B.body[B.W18[B.body, HU.BI["foot_L"]] > 0.5]
        out = max(out, float(V[f, 2].max() - REST["foot_L"].z))
    return round(out + 0.004, 4)


TOE = _toe()


def P(part, m):
    """A vnkit primitive placed by M(): (V, F) as numpy-friendly lists."""
    V, F = xf(part, m)
    return [tuple(v) for v in V], F


def two_sided(V, F, N=None, back=0.003):
    """A sheet seen from both sides: the faces again, reversed, pushed `back` along -normal."""
    V = np.asarray(V, float)
    if N is None:
        N = HU.vnormals(V, F)
    n = len(V)
    return np.vstack([V, V - N * back]), list(F) + [tuple(i + n for i in reversed(f)) for f in F]


def drape(D, y0, y1, th0, th1, off, back=False, rows=14, cols=14, widen=0.0, below=None, ys=None):
    """A sheet hanging around the body from y0 down to y1 over the angles th0..th1 (radians, 0 = straight ahead,
    or straight back when back=True): each row sits `off` outside the body at its height, never closer to the axis
    than the row above (so it hangs from the hips / head instead of following the legs or neck).
    `below`: ignore body vertices of these bones (e.g. arms). Returns V (rows × cols), F."""
    Vb = D.V[D.B.body]
    keep = np.ones(len(Vb), bool)
    if below is not None:
        keep &= below[D.B.body] < 0.5
    Vb = Vb[keep]
    ys = np.linspace(y0, y1, rows) if ys is None else np.asarray(ys)
    rows = len(ys)
    V, prev = [], None
    for k, y in enumerate(ys):
        band = Vb[np.abs(Vb[:, 1] - y) < 0.012]
        if len(band) < 8:
            band = Vb[np.argsort(np.abs(Vb[:, 1] - y))[:40]]
        c = np.array([0.0, band[:, 2].mean()])
        f = 1 + widen * k / (rows - 1)
        th = np.linspace(th0 * f, th1 * f, cols)
        phi = np.arctan2(band[:, 0], band[:, 2] - c[1]) if not back else np.arctan2(band[:, 0], -(band[:, 2] - c[1]))
        rho = np.hypot(band[:, 0], band[:, 2] - c[1])
        r = np.array([rho[np.abs(phi - t) < 0.22].max() if (np.abs(phi - t) < 0.22).any() else 0.0 for t in th])
        for i in range(cols):  # fill gaps from the neighbours
            if r[i] == 0:
                r[i] = r[r > 0].min() if (r > 0).any() else 0.1
        for _ in range(3):  # smooth across the columns (no ragged edges or shards)
            r = np.concatenate([[r[0]], (r[:-2] + 2 * r[1:-1] + r[2:]) / 4, [r[-1]]])
        r = r + off
        if prev is not None:
            r = np.maximum(r, prev)
        prev = r
        sz = -1 if back else 1
        V += [(r[i] * sin(th[i]), y, c[1] + sz * r[i] * cos(th[i])) for i in range(cols)]
    F = [(k * cols + i, k * cols + i + 1, (k + 1) * cols + i + 1, (k + 1) * cols + i) for k in range(rows - 1) for i in range(cols - 1)]
    if back:
        F = [tuple(reversed(f)) for f in F]
    return np.array(V), F


def neck_w(D, P_):
    """Weights blending head → spine down the neck (hair hanging on the back)."""
    W = np.zeros((len(P_), HU.NB))
    t = np.clip((P_[:, 1] - (D.y["neck"] - 0.06)) / 0.1, 0, 1)
    W[:, HU.BI["head"]] = t
    W[:, HU.BI["spine"]] = 1 - t
    return W


def hair(D, style, col=HAIR, cover=False, long_to=None, female=False):
    """One hair style on the body of D (pieces named hair*)."""
    if style == "shaved":
        mask, *_ = D.scalp(front=0.012, nape=0.0, sides=0.03)
        D.shell("hair", mask, "#4a423c", 0.004, cover=cover, ratio=0.5)
        return
    front = (0.0 if style != "bun" else 0.01) + (0.012 if female else 0.0)  # (a woman's hairline clears the brows)
    mask, top, zf, zb = D.scalp(front=front, nape=(-0.05 if female or style == "long" else 0.0), sides=(0.0 if female else 0.03))
    off = {"short": 0.01, "long": 0.012, "bun": 0.01, "curly": 0.013}[style]
    D.shell("hair", mask, col, off, cover=cover, bump=(0.012 if style == "curly" else 0.0), ratio=0.35)
    if style == "long":  # straight hair to below the shoulder blades, behind the shoulders
        y1 = long_to or (D.y["shoulder"] - 0.16)
        V, F = drape(D, top - 0.07, y1, -1.75, 1.75, 0.012, back=True, rows=16, cols=16, below=D.arm)
        V, F = two_sided(V, F)
        D.add_mesh("hair_long", V, F, col, neck_w(D, V), ratio=0.6, mat=3)
    if style == "bun":  # búi tóc: a knot low on the back of the head
        V, F = P(sphere(0.048, 10, 8), M(0, top - 0.075, zb - 0.025, 0, 0, 0, 1.15, 0.9, 0.9))
        D.add_mesh("hair_bun", V, F, col, "head", mat=3)
    if style == "short" and female:  # a bob: a short curtain to the jaw
        V, F = drape(D, top - 0.06, D.y["neck"] + 0.01, -2.3, 2.3, 0.012, back=True, rows=8, cols=18, below=D.arm)
        V, F = two_sided(V, F)
        D.add_mesh("hair_bob", V, F, col, "head", ratio=0.6, mat=3)


CARD_LEN = {"short": 0.055, "long": 0.16, "bun": 0.06, "curly": 0.045}


def hair_cards(bid, style, col, n=120, seed=5):
    n = int(n * 1.3) if BODIES[bid]["age"] >= 0.6 else n  # (older hair: finer and more cards)
    """Hair cards for a body and style (near figures, "real" tier): alpha-tested strips (UV v along the strand, u a
    random slice of the strand atlas) rooted on the scalp shell and combed down and back from the crown, kept just
    outside the shell. Returns a mesh dict (humans.merge) or None (shaved)."""
    if style not in CARD_LEN:
        return None
    V, _ = body(bid)
    D = HU.Dresser(V)
    hair(D, style, col, female=BODIES[bid]["gender"] < 0.5)
    sh = next(p for p in D.pieces if p.name == "hair")
    P, N = sh.V, HU.vnormals(sh.V, sh.F)
    r = np.random.default_rng(seed)
    ring = HU.border_rings(len(P), sh.F, 3)
    roots = []
    for i in r.permutation(len(P)):
        if ring[i] < 2:
            continue  # (no roots on the hairline itself: a clean edge)
        if all(np.linalg.norm(P[i] - P[j]) > 0.016 for j in roots):
            roots.append(i)
        if len(roots) >= n:
            break
    crown = P[np.argmax(P[:, 1] - 0.3 * np.abs(P[:, 2] - P[:, 2].mean()))]
    L, seg = CARD_LEN[style], 3
    Vs, Fs, UVs, Cs = [], [], [], []
    base_c = HU.hexc(col)
    for i in roots:
        p, nrm = P[i] + N[i] * 0.003, N[i]
        pts, nrms = [p], [nrm]
        front = P[i][2] > crown[2] + 0.04  # the fringe: short, combed down over the forehead edge only
        Lr = L * (0.35 if front else 1.0)
        for k in range(seg):
            h = pts[-1] - crown
            h[1] = 0
            g = np.array([0.0, -1.0, -0.35]) + 1.2 * h / max(np.linalg.norm(h), 1e-3)
            t = g - nrm * (g @ nrm)
            t /= max(np.linalg.norm(t), 1e-6)
            nxt = pts[-1] + t * Lr / seg
            j = np.argmin(((P - nxt) ** 2).sum(1))
            nxt = P[j] + N[j] * (0.004 + 0.002 * k) + (nxt - P[j]) - N[j] * ((nxt - P[j]) @ N[j])  # on the shell, just above
            nrm = N[j]
            pts.append(nxt); nrms.append(nrm)
        span = sum(np.linalg.norm(pts[k + 1] - pts[k]) for k in range(seg))
        if span < 0.4 * Lr or span > 1.6 * Lr or max(np.linalg.norm(pts[k + 1] - pts[k]) for k in range(seg)) > 0.8 * Lr:
            continue  # (pinned at the shell's edge or jumped across it: no card)
        if max(np.sqrt(((P - q) ** 2).sum(1)).min() for q in pts) > 0.012:
            continue  # (left the scalp: it would stick out)
        u0 = r.uniform(0, 0.75)
        shade = r.uniform(0.7, 0.92)
        o = len(Vs)
        for k, (q, nn) in enumerate(zip(pts, nrms)):
            tdir = pts[min(k + 1, seg)] - pts[max(k - 1, 0)]
            side = np.cross(nn, tdir)
            side = side / np.linalg.norm(side) if np.linalg.norm(side) > 1e-4 else np.cross(nn, [0.0, 1.0, 0.0]) / max(np.linalg.norm(np.cross(nn, [0.0, 1.0, 0.0])), 1e-6)
            w = (0.008 if BODIES[bid]["age"] >= 0.6 else 0.01) * (1 - 0.55 * k / seg)
            Vs += [q - side * w, q + side * w]
            Cs += [base_c * shade] * 2
        for k in range(seg):
            a_ = o + 2 * k
            Fs.append((a_, a_ + 1, a_ + 3, a_ + 2))
            UVs.append(((u0, 1 - k / seg), (u0 + 0.25, 1 - k / seg), (u0 + 0.25, 1 - (k + 1) / seg), (u0, 1 - (k + 1) / seg)))
    Vs = np.array(Vs)
    Wt = neck_w(D, Vs) if style == "long" else "head"
    if isinstance(Wt, str):
        Wt = np.zeros((len(Vs), HU.NB)); Wt[:, HU.BI["head"]] = 1
    if style == "long":  # cards down the curtain (it stays under them as the dark underlayer): 2 layers × its columns
        sheet = next(p for p in D.pieces if p.name == "hair_long")
        rows_, cols_ = 16, 16
        S = sheet.V[: rows_ * cols_].reshape(rows_, cols_, 3)
        for layer in (0, 1):
            for c in range(2, cols_ - 2):  # (not the outermost columns: they run out sideways at the ears)
                cc = min(cols_ - 1, c + 0.5 * layer)
                col_pts = S[:, int(cc)] if layer == 0 else (S[:, int(cc)] + S[:, min(cols_ - 1, int(cc) + 1)]) / 2
                z0 = 1 if layer == 0 else 3
                pts = [col_pts[k] for k in range(z0, rows_, 2)]
                if len(pts) < 3:
                    continue
                ctr = np.array([0.0, 0.0, pts[0][2] + 0.1])
                o = len(Vs)
                u0 = r.uniform(0, 0.75)
                shade = r.uniform(0.85, 1.1)
                for k, q in enumerate(pts):
                    out = q - ctr; out[1] = 0; out /= max(np.linalg.norm(out), 1e-6)
                    q = q + out * (0.004 + 0.004 * layer)
                    tdir = pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]
                    side = np.cross(out, tdir); side /= max(np.linalg.norm(side), 1e-6)
                    w = 0.03 * (1 - 0.5 * k / (len(pts) - 1))
                    Vs = list(Vs) + [q - side * w, q + side * w]
                    Cs += [base_c * shade] * 2
                for k in range(len(pts) - 1):
                    a_ = o + 2 * k
                    Fs.append((a_, a_ + 1, a_ + 3, a_ + 2))
                    v0, v1 = 1 - k / (len(pts) - 1), 1 - (k + 1) / (len(pts) - 1)
                    UVs.append(((u0, v0), (u0 + 0.25, v0), (u0 + 0.25, v1), (u0, v1)))
        Vs = np.array(Vs)
        Wt = neck_w(D, Vs)
    pc = HU.Piece("cards", Vs, Fs, np.array(Cs), np.zeros(len(Vs)), Wt, ratio=1.0, mat=3, FU=UVs)
    return HU.merge([HU.decimate(pc, 1.0)])


# --- outfits (each a function of a Dresser; paint A / B as noted) -----------------------------------------------------
def shoes(D, col=DARK):
    D.garment("shoes", D.feet(ANKLE + 0.035), col, off=0.007, ratio=0.1, floor=0.0, fab="leather")


def sandals(D, col="#3b2f28"):
    m = D.feet(0.012)
    D.garment("sandals", m, col, off=0.006, cover=False, ratio=0.15, floor=-0.001, fab="leather")
    strap = D.feet(0.05) & (D.V[:, 1] > 0.035) & (D.V[:, 2] > REST["foot_L"].z + 0.02)
    if strap.sum() > 6:
        D.garment("strap", strap, col, off=0.004, cover=False, ratio=0.5, fab="leather")


def trousers(D, tint=2, col=W, cuff=None, loose=False, waist=None, fab="khaki"):
    D.garment("trousers", D.bottom(waist or D.y["waist"] - 0.01, cuff or ANKLE + 0.045), col, tint=tint,
              off=0.012 if loose else 0.009, flare=0.03 if loose else 0.0, ratio=0.17, smooth=8 if loose else 4, fab=fab)


def shirt(D, sleeve="short", tint=1, col=W, hem=None, tucked=False, neck=0.035, front_drop=0.05, off=None, smooth=5, fab="cotton", binding=False):
    sl = {"short": D.y["elbow"] + 0.07, "long": D.y["wrist"] + 0.025, "none": D.y["shoulder"] + 0.2}[sleeve]
    hem = hem if hem is not None else (D.y["waist"] - 0.06 if tucked else D.y["hip"] - 0.03)
    D.garment("top", D.top(hem, sl, neck, front_drop), col, tint=tint, off=off or (0.006 if tucked else 0.016), ratio=0.17, smooth=smooth, fab=fab)
    if binding and not tucked:  # the neckline's binding (a narrow bias strip): a clean edge
        ring_tube(D, neck_loop(D), 0.0045, col, tint=tint, fab=fab)


def ring_tube(D, pts, radius, col, tint=0, fab="cotton", seg=6, name="binding"):
    """A closed tube along a loop of points (bindings, scarves): smooth, one colour, skinned like the nearest body."""
    pts = np.asarray(pts)
    n = len(pts)
    V, F = [], []
    for i in range(n):
        t = pts[(i + 1) % n] - pts[i - 1]
        t /= max(np.linalg.norm(t), 1e-9)
        up = np.array([0.0, 1.0, 0.0])
        a = np.cross(t, up); a /= max(np.linalg.norm(a), 1e-9)
        b = np.cross(a, t)
        for k in range(seg):
            ang = 2 * pi * k / seg
            V.append(pts[i] + (a * cos(ang) + b * sin(ang)) * radius)
    for i in range(n):
        for k in range(seg):
            i2, k2 = (i + 1) % n, (k + 1) % seg
            F.append((i * seg + k, i * seg + k2, i2 * seg + k2, i2 * seg + k))
    V = np.array(V)
    D.add_mesh(name, V, F, col, D.nearest_w(V), tint=tint, fab=fab)


def neck_loop(D, piece_name="top", lift=0.0, out=0.004, bins=28):
    """The neck edge of a garment as a smooth loop: its border vertices near the neck, averaged per angle round the neck,
    gaps filled, smoothed (hides the edge's zigzag under a binding)."""
    p = next(q for q in reversed(D.pieces) if q.name == piece_name)
    ring = HU.border_rings(len(p.V), p.F, 1)
    E = p.V[(ring == 0) & (p.V[:, 1] > D.y["shoulder"] - 0.1)]
    ang = np.arctan2(E[:, 0], E[:, 2] - D.neck_z)
    k = ((ang + pi) / (2 * pi) * bins).astype(int) % bins
    pts = np.full((bins, 3), np.nan)
    for b in range(bins):
        if (k == b).any():
            pts[b] = E[k == b].mean(0)
    ok = ~np.isnan(pts[:, 0])
    for c in range(3):
        idx = np.arange(bins)
        pts[:, c] = np.interp(idx, idx[ok], pts[ok, c], period=bins)
    for _ in range(3):
        pts = (np.roll(pts, 1, 0) + 2 * pts + np.roll(pts, -1, 0)) / 4
    ctr = np.array([0.0, pts[:, 1].mean(), D.neck_z])
    d = pts - ctr; d[:, 1] = 0
    pts = pts + d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9) * out + [0, lift, 0]
    return pts


def collar(D, col=W, tint=1, h=0.035, off=0.008, fab="cotton"):
    D.garment("collar", D.neck_band(D.y["neck"] - 0.035, D.y["neck"] - 0.035 + h), col, tint=tint, off=off, cover=False, ratio=0.85, fab=fab, smooth=8)


def buttons(D, n=5, col="#e9e2d2", y0=None):
    y0 = y0 or (D.y["neck"] - 0.07)
    for k in range(n):
        y = y0 - k * 0.075
        band = D.V[D.B.body][np.abs(D.V[D.B.body, 1] - y) < 0.01]
        z = band[np.abs(band[:, 0]) < 0.02, 2].max() + 0.016
        V, F = P(sphere(0.006, 6, 4), M(0, y, z, 0, 0, 0, 1, 1, 0.5))
        D.add_mesh("button", V, F, col, "spine", mat=0)


def khan_ran(D):
    """khăn rằn: a black-and-white checked scarf knotted round the neck, the two tails hanging in front."""
    y = D.y["neck"] - 0.025
    R, r, n, m = D.neck_r + 0.03, 0.02, 36, 4
    zc = D.neck_z
    V, F = [], []
    for i in range(n):
        a = 2 * pi * i / n
        for j in range(m):
            b = 2 * pi * j / m
            rr = R + r * cos(b)
            V.append((rr * sin(a), y + r * sin(b) - 0.012 * cos(a), zc + rr * cos(a) * 1.05))
    for i in range(n):
        for j in range(m):
            i2, j2 = (i + 1) % n, (j + 1) % m
            F.append((i * m + j, i2 * m + j, i2 * m + j2, i * m + j2))
    V2, F2, C = [], [], []
    for k, f in enumerate(F):  # checks: alternate by ring segment and around the tube
        c = HU.hexc("#1c1b1a" if ((k // m) + (k % m)) % 2 == 0 else "#ece8df")
        o = len(V2)
        V2 += [V[i] for i in f]
        F2.append(tuple(range(o, o + 4)))
        C += [c] * 4
    D.add_mesh("scarf", V2, F2, W, "spine", colors=C)
    zf = zc + R * 1.05 + 0.01
    for sx in (1, -1):  # the knot's two tails: 5 × 2 checks each
        V, F = [], []
        for k in range(5):
            yy = y - 0.01 - k * 0.026
            for t in (-1, 1):
                V.append((sx * 0.02 + t * 0.022 + sx * k * 0.006, yy, zf + 0.004 * k))
        F = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(4)]
        V3, F3, C3 = [], [], []
        for k, f in enumerate(F):
            for t in range(2):  # split each row in two checks
                a, b_, c_, d = (V[i] for i in f)
                mid1 = tuple((np_ + nq) / 2 for np_, nq in zip(a, b_))
                mid2 = tuple((np_ + nq) / 2 for np_, nq in zip(d, c_))
                q = (a, mid1, mid2, d) if t == 0 else (mid1, b_, c_, mid2)
                o = len(V3)
                V3 += list(q)
                F3.append((o, o + 1, o + 2, o + 3))
                C3 += [HU.hexc("#1c1b1a" if (k + t) % 2 == 0 else "#ece8df")] * 4
        V3, F3 = np.array(V3), F3
        n3 = len(V3)
        V3 = np.vstack([V3, V3 - [0, 0, 0.003]])
        F3 = F3 + [tuple(i + n3 for i in reversed(f)) for f in F3]
        D.add_mesh("scarf_tail", V3, F3, W, "spine", colors=C3 + C3)


def aodai(D):
    """áo dài: a fitted long-sleeved top to the waist with a mandarin collar; front and back panels from the waist
    (side slits) to mid-calf on the flap bones; paint A."""
    shirt(D, "long", hem=D.y["waist"] - 0.06, neck=-0.005, front_drop=0.0, off=0.005, fab="silk", binding=False)
    collar(D, h=0.045, off=0.007, fab="silk")
    y0 = REST["flap_F"].y
    for nm, bk, bone in (("panel_f", False, "flap_F"), ("panel_b", True, "flap_B")):
        V, F = drape(D, y0, 0.3, -0.95, 0.95, 0.014, back=bk, rows=14, cols=12, widen=0.25, below=D.arm)
        V, F = two_sided(V, F, back=0.004)
        Wp = np.zeros((len(V), HU.NB))  # upper half on the hinge bone, the lower half on its spring bone
        t = np.clip((REST[bone].y - 0.22 - V[:, 1]) / 0.16, 0, 1)
        Wp[:, HU.BI[bone]] = 1 - t
        Wp[:, HU.BI[bone + "2"]] = t
        D.add_mesh(nm, V, F, W, Wp, tint=1, fab="silk")


def ao_ba_ba(D, tint=1, col=W):
    """áo bà ba: a loose long-sleeved top to below the hip, round neck, buttoned down the front."""
    shirt(D, "long", hem=D.y["hip"] - 0.1, neck=0.03, front_drop=0.035, off=0.018, tint=tint, col=col, smooth=14)
    buttons(D)


def hi_vis(D):
    """A hi-vis vest (orange, two reflective bands) over the shirt."""
    hem = D.y["hip"] - 0.02
    D.garment("vest", D.top(hem, 9.0, 0.06, 0.09), "#f2711c", off=0.024, cover=False, ratio=0.25, smooth=10, fab="hivis")
    for y in (D.y["waist"] + 0.02, D.y["waist"] + 0.14):
        m = D.top(y - 0.02, 9.0, 0.06, 0.09) & (D.V[:, 1] <= y + 0.02)
        D.garment("band", m, "#d7dde2", off=0.028, cover=False, ratio=0.4, smooth=10, fab="plastic")


def tie(D, col="#7a2a2a"):
    yt, yb = D.y["neck"] - 0.05, D.y["waist"] + 0.02
    zs = []
    for y in np.linspace(yt, yb, 7):
        band = D.V[D.B.body][np.abs(D.V[D.B.body, 1] - y) < 0.01]
        zs.append(band[np.abs(band[:, 0]) < 0.03, 2].max() + 0.012)
    V, F = [], []
    for k, (y, z) in enumerate(zip(np.linspace(yt, yb, 7), zs)):
        w = 0.018 + 0.022 * k / 6
        V += [(-w, y, z), (w, y, z)]
    F = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(6)]
    V, F = two_sided(V, F, back=0.003)
    D.add_mesh("tie", V, F, col, "spine")


def belt(D, col="#2d221b"):
    y = D.y["waist"] - 0.035
    m = D.bottom(y + 0.018, y - 0.018)
    D.garment("belt", m, col, off=0.012, cover=False, ratio=0.5, fab="leather")


def red_scarf(D):
    """khăn quàng đỏ: the red scarf of the Young Pioneers, round the collar and knotted in front."""
    pts = neck_loop(D, lift=0.004, out=0.012)
    ring_tube(D, pts, 0.008, "#c8262a", name="scarf_red")
    front = pts[np.argmax(pts[:, 2])]
    V, F = P(cone(0.03, 0.11, 3), M(front[0], front[1] - 0.065, front[2] + 0.01, pi, 0, 0, 1, 1, 0.3))
    D.add_mesh("scarf_tails", V, F, "#c8262a", "spine")


def backpack(D):
    zb = D.V[D.B.body][np.abs(D.V[D.B.body, 1] - D.y["shoulder"] + 0.15) < 0.02, 2].min()
    V, F = P(box(0.26, 0.32, 0.12), M(0, D.y["shoulder"] - 0.17, zb - 0.065))
    D.add_mesh("backpack", V, F, W, "spine", tint=1)


# --- skirts, bands, wraps (everyday sets and the ethnic dress of CHARS.md "Ethnic dress references") ------------------
def skirt_w(D, V, top_y):
    """Weights for cloth hanging round the hips (skirts, aprons, coat tails): the nearest body part's (no arms, no feet),
    half mirrored onto the other leg so the tube stays whole between the legs, the waist on the hips; smoothed."""
    B = D.B
    ok = B.body[(D.arm[B.body] < 0.5)]
    Vb = D.V[ok]
    mir = [HU.BI[b.replace("_L", "_X").replace("_R", "_L").replace("_X", "_R")] for b in HU.BONES]
    Wt = np.zeros((len(V), HU.NB))
    for i, p in enumerate(V):
        w = B.W18[ok[np.argmin(((Vb - p) ** 2).sum(1))]].copy()
        w = 0.6 * w + 0.4 * w[mir]
        t = np.clip((top_y - p[1]) / 0.12, 0, 1)
        own = np.zeros(HU.NB); own[HU.BI["hips"]] = 1
        Wt[i] = t * w + (1 - t) * own
    for b in ("foot_L", "foot_R"):
        Wt[:, HU.BI[b]] = 0
    Wt /= Wt.sum(1, keepdims=True)
    return Wt


def skirt(D, y0, y1, col=W, tint=0, off=0.02, flare=0.04, pleats=0, bands=(), th=(-pi, pi), back=False, name="skirt", fab="cotton", rows=12, cols=28):
    """A tube (or, with th, a panel such as an apron) hanging from y0 to y1 round the hips; flare (m) grows to the hem;
    pleats: that many folds round it; bands: [(y_lo, y_hi, colour)] woven / embroidered stripes (fixed colours)."""
    ys = list(np.linspace(y0, y1, rows))  # (rows on each band edge, 2 mm apart: crisp stripes)
    for lo, hi, _ in bands:
        ys += [e for e in (lo - 0.001, lo + 0.001, hi - 0.001, hi + 0.001) if y1 < e < y0]
    ys = sorted(set(np.round(ys, 4)), reverse=True)
    rows = len(ys)
    V, F = drape(D, y0, y1, th[0], th[1], off, back=back, cols=cols, below=D.arm, ys=ys)
    full = th[1] - th[0] > 6
    for k in range(rows):
        R = V[k * cols:(k + 1) * cols]
        c = np.array([0.0, R[:, 2].mean()])
        d = R[:, [0, 2]] - c
        n = d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
        a = flare * (y0 - ys[k]) / (y0 - y1) + (0.006 * (1 + np.cos(np.linspace(0, 2 * pi * pleats, cols))) if pleats else 0)
        R[:, [0, 2]] += n * np.asarray(a).reshape(-1, 1)
        if full:
            R[-1] = R[0]
    C = np.tile(HU.hexc(col), (len(V), 1))
    for lo, hi, bc in bands:
        C[(V[:, 1] >= lo) & (V[:, 1] <= hi)] = HU.hexc(bc)
    Wt = skirt_w(D, V, y0)
    V2, F2 = two_sided(V, F, back=0.004)
    D.add_mesh(name, V2, F2, col, np.vstack([Wt, Wt]), tint=tint, colors=np.vstack([C, C]), ratio=1.0 if bands else 0.7, fab=fab)  # (stripes: not decimated, they would smear)


def band(D, col, lo, hi, where=None):
    """Recolour the last garment between heights lo..hi (and where(V) if given): embroidered / woven bands, its folds kept."""
    p = D.pieces[-1]
    m = (p.V[:, 1] >= lo) & (p.V[:, 1] <= hi)
    if where is not None:
        m &= where(p.V)
    s = p.C.sum(1)
    p.C[m] = HU.hexc(col) * (s[m] / max(s.max(), 1e-6))[:, None]


def sleeve(V):
    return np.abs(V[:, 0]) > 0.19


def headwrap(D, col, off=0.035, tint=0, nape=0.0, front=0.0, sides=0.0):
    """A cloth wound or tied over the head (khăn): a shell over the scalp, the hair beneath it."""
    mask, *_ = D.scalp(front=front, nape=nape, sides=sides)
    D.shell("headwrap", mask, col, off, tint=tint, cover=False, ratio=0.35)
    D.pieces[-1].tint = np.full(len(D.pieces[-1].V), tint % 4 + 8)  # (cloth, not hair)


def silver_ring(D, r=0.006):
    ring_tube(D, neck_loop(D, lift=-0.01, out=0.014), r, "#d4d6da", name="necklace")


CHARS = []  # (id, body, fn, meta)


def char(cid, bid, note, paints, skin=1, hair_style="short", hat=None, props=(), alias=None, role="adult", hair_col=HAIR, life=None):
    """life: where the living layers place this character (schema of vnkit_d.py's LIFE: regions, where, months, hours,
    weather, group, share; ethnic dress also `people` and `source`), written to chars.json characters[id].life."""
    def deco(fn):
        CHARS.append((cid, bid, fn, dict(note=note, paints=list(paints), skin=SKINS[skin], hair=hair_style, hair_col=hair_col,
                                         hat=hat, props=list(props), alias=alias or {}, role=role, body=bid,
                                         life=dict(dict(cls="people", regions=None, months=None, hours=None, weather=None, group=[1, 2]), **(life or {})))))
        return fn
    return deco


@char("man", "m1", "man: T-shirt (paint A), trousers (paint B), shoes", ("#3f7cc0", "#2b2a33"))
def c_man(D):
    shirt(D, "short", neck=0.03, front_drop=0.04)
    trousers(D, fab="denim")
    shoes(D)


@char("woman", "f1", "woman: blouse (paint A), trousers (paint B), sandals, long hair", ("#d9667a", "#3b4f74"), skin=0, hair_style="long")
def c_woman(D):
    shirt(D, "short", neck=0.035, front_drop=0.05)
    trousers(D)
    sandals(D)


@char("aodai", "f1", "áo dài (paint A) with front and back panels on their own bones, white trousers, sandals", ("#c23b4e", "#f7f3ea"), skin=0, hair_style="long")
def c_aodai(D):
    aodai(D)
    trousers(D, tint=0, col="#f7f3ea", loose=True, waist=REST["flap_F"].y + 0.02, fab="silk")
    sandals(D, "#d9c7a8")


@char("farmer", "m1", "farmer: áo bà ba (paint A), khăn rằn, loose trousers rolled to the calf (paint B), sandals, nón lá", ("#4a4038", "#2a2622"), skin=2, hat="hat_nonla")
def c_farmer(D):
    ao_ba_ba(D)
    trousers(D, cuff=REST["shin_L"].y - 0.17, loose=True)
    sandals(D)
    khan_ran(D)


@char("vendor", "f2", "street vendor: áo bà ba (paint A), black trousers (paint B), bun, nón lá; plays `vendor` with a shoulder pole", ("#6d8f6a", "#2a2622"), skin=1, hair_style="bun", hat="hat_nonla")
def c_vendor(D):
    ao_ba_ba(D)
    trousers(D, loose=True)
    sandals(D)


@char("office", "m1", "office worker: long-sleeved shirt (paint A) tucked in, tie, belt, trousers (paint B), shoes", ("#f3f1ec", "#2f3542"))
def c_office(D):
    shirt(D, "long", tucked=True, neck=-0.012, front_drop=0.0)  # (its edge stays under the collar)
    collar(D, h=0.034)
    trousers(D)
    belt(D)
    tie(D)
    shoes(D)


@char("worker", "m2", "worker: shirt (paint A), hi-vis vest, trousers (paint B), boots, hard hat", ("#3b5a7a", "#3a3d46"), skin=2, hat="hat_hard")
def c_worker(D):
    shirt(D, "long", neck=0.03)
    hi_vis(D)
    trousers(D)
    D.garment("boots", D.feet(ANKLE + 0.09), "#3a3029", off=0.009, ratio=0.3, floor=0.0, fab="leather")


@char("elder", "el", "elderly woman: áo bà ba (paint A), trousers (paint B), grey bun, walking stick (prop_cane); stoops through `idle_old`/`walk_old`",
      ("#4a3b4f", "#2e2a28"), skin=1, hair_style="bun", props=["prop_cane"], alias={"idle": "idle_old", "walk": "walk_old", "run": "walk_old", "sprint": "walk_old"},
      role="elderly", hair_col="#b9b6ae")
def c_elder(D):
    ao_ba_ba(D)
    trousers(D, loose=True)
    sandals(D)


@char("farmer_f", "f1", "farmer (woman): áo bà ba (paint A), khăn rằn, loose trousers rolled to the calf (paint B), sandals, nón lá", ("#3d4a5c", "#2a2622"), skin=2, hair_style="bun", hat="hat_nonla")
def c_farmer_f(D):
    c_farmer(D)


@char("office_f", "f1", "office worker (woman): long-sleeved blouse (paint A) tucked in, belt, trousers (paint B), shoes", ("#f1ece4", "#2f3542"), skin=0, hair_style="long")
def c_office_f(D):
    shirt(D, "long", tucked=True, neck=0.02, front_drop=0.04)
    trousers(D)
    belt(D)
    shoes(D)


def poncho(D):
    """áo mưa: a rain poncho falling from the neck over the shoulders and arms to above the knee (paint A). Built as
    widening elliptical rows, then draped: every vertex is pushed out of the body (shoulders, arms, chest) and skinned
    like the body part it rests on (smoothed over the sheet), so the arms carry its sides and never cut through it."""
    yn, ys, yh = D.y["neck"] - 0.02, D.y["shoulder"] + 0.02, D.y["knee"] + 0.1
    rows = [(yn, D.neck_r + 0.025, D.neck_r + 0.025), (yn - 0.04, 0.15, 0.11)] + \
           [(ys + (yh - ys) * k / 9, 0.24 + 0.1 * k / 9, 0.15 + 0.12 * k / 9) for k in range(10)]
    n = 40
    V = np.array([(a * sin(2 * pi * i / n), y, D.neck_z + b * cos(2 * pi * i / n)) for y, a, b in rows for i in range(n)])
    F = [(k * n + i, (k + 1) * n + i, (k + 1) * n + (i + 1) % n, k * n + (i + 1) % n) for k in range(len(rows) - 1) for i in range(n)]
    B = D.B
    Vb, Nb = D.V[B.body], D.N[B.body]
    Wt = np.zeros((len(V), HU.NB))
    for it in range(3):  # drape: out of the body by `off`, then let the rows hang (no closer to the axis than above)
        for i, p in enumerate(V):
            j = np.argmin(((Vb - p) ** 2).sum(1))
            d = (p - Vb[j]) @ Nb[j]
            if d < 0.025:
                V[i] = p + Nb[j] * (0.025 - d)
            if it == 2:
                dist = np.linalg.norm(p - Vb[j])
                t = np.clip((p[1] - yh) / (ys - yh), 0, 1)
                own = np.zeros(HU.NB); own[HU.BI["spine"]] = t; own[HU.BI["hips"]] = 1 - t
                k = np.clip((0.12 - dist) / 0.08, 0, 1)
                Wt[i] = k * B.W18[B.body[j]] + (1 - k) * own
    nb = [set() for _ in range(len(V))]
    for f in F:
        for a_, b_ in zip(f, f[1:] + f[:1]):
            nb[a_].add(b_); nb[b_].add(a_)
    for _ in range(4):
        Wt = np.array([(Wt[i] + Wt[list(nb[i])].mean(0)) / 2 for i in range(len(V))])
    Wt /= Wt.sum(1, keepdims=True)
    V2, F2 = two_sided([tuple(v) for v in V], F, back=0.004)
    D.add_mesh("poncho", V2, F2, W, np.vstack([Wt, Wt]), tint=1, ratio=1.0, fab="plastic")


@char("rider", "m2", "motorbike rider in a rain poncho (paint A) over shirt and trousers (paint B), helmet", ("#3f7cc0", "#3a3d46"), skin=1, hat="hat_helmet")
def c_rider(D):
    shirt(D, "long", neck=0.03)
    trousers(D)
    shoes(D)
    poncho(D)


@char("child", "ch", "school child: white shirt, navy trousers, red scarf, backpack (paint A); own walk, run and `play` (hops)", ("#e05a3a", "#24304f"),
      role="child", alias={"walk": "walk_child", "run": "run_child", "sprint": "run_child"})
def c_child(D):
    shirt(D, "short", tint=0, col="#f7f5ef", neck=0.0, front_drop=0.02)
    trousers(D, tint=0, col="#24304f")
    shoes(D, "#e9e6e0")
    red_scarf(D)
    backpack(D)


# --- everyday sets (variety for the crowds) ---------------------------------------------------------------------------
def floral(V):
    """A small flower print as a colour multiplier (bộ đồ bộ): light blossoms on a slightly darker ground."""
    a = np.sin(V[:, 0] * 45 + 1.3) * np.sin(V[:, 1] * 40) * np.sin(V[:, 2] * 45 + 0.7)
    return np.where(a > 0.25, 1.0, np.where(a < -0.45, 0.5, 0.72))


@char("pyjama_f", "f1", "woman in a bộ đồ bộ: matching flower-print short-sleeved top and loose trousers (paint A), flip-flops", ("#d77a8c", "#d77a8c"), skin=1, hair_style="long",
      life=dict(where=["city", "town", "market", "village"], hours=[5, 22], group=[1, 3], share=0.12))
def c_pyjama_f(D):
    shirt(D, "short", neck=0.035, front_drop=0.04)
    D.pieces[-1].C *= floral(D.pieces[-1].V)[:, None]
    trousers(D, tint=1, loose=True, fab="cotton")
    D.pieces[-1].C *= floral(D.pieces[-1].V)[:, None]
    sandals(D, "#3d4a5c")


@char("sunjacket_f", "f1", "woman in an áo chống nắng: long-sleeved hooded sun jacket (paint A), cloth face mask, wrap skirt to the ankle (paint B), sandals",
      ("#e7a9b8", "#4b5a78"), skin=1, hair_style="shaved",
      life=dict(where=["city", "town", "highway", "market"], hours=[7, 17], weather="dry", group=[1, 2], share=0.12))
def c_sunjacket_f(D):
    shirt(D, "long", hem=D.y["hip"] - 0.06, neck=0.0, front_drop=0.0, off=0.02, smooth=10)
    trousers(D, loose=True)
    skirt(D, D.y["waist"] - 0.01, ANKLE + 0.09, tint=2, off=0.022, flare=0.05)
    headwrap(D, W, off=0.03, tint=1, nape=-0.08, sides=0.12)
    V = D.V
    face = D.inbody & (D.headw > 0.5) & (V[:, 2] > D.neck_z + 0.03) & (V[:, 1] < D.y["neck"] + 0.115) & (V[:, 1] > D.y["neck"] + 0.01)
    D.garment("mask", face, "#e9e6e0", off=0.006, ratio=0.4, smooth=6)
    sandals(D)


@char("shorts_m", "m1", "man in a T-shirt (paint A) and knee-length shorts (paint B), flip-flops", ("#e4a33a", "#4a5a6a"), skin=2,
      life=dict(where=["city", "town", "village", "coast", "market"], months=[4, 5, 6, 7, 8, 9, 10], weather="dry", group=[1, 3], share=0.15))
def c_shorts_m(D):
    shirt(D, "short", neck=0.03, front_drop=0.04)
    trousers(D, cuff=D.y["knee"] + 0.07, loose=True)
    sandals(D, "#2b2a33")


@char("elder_m", "m2", "older man: white short-sleeved shirt (paint A) with buttons, dark trousers (paint B), cap, sandals", ("#f2f0ea", "#3a3631"), skin=2, hat="hat_cap",
      hair_col="#9c978f", life=dict(where=["city", "town", "village", "market"], hours=[5, 20], group=[1, 3], share=0.1))
def c_elder_m(D):
    shirt(D, "short", neck=0.0, front_drop=0.03)
    collar(D, h=0.03)
    buttons(D, 4, "#dcd6c8")
    trousers(D, loose=True)
    sandals(D)


def quilt(V):
    """Horizontal quilting of a padded jacket: darker stitch lines every ~7 cm."""
    return np.where(np.abs(np.sin(V[:, 1] * 45)) < 0.3, 0.6, 1.0)


@char("winter_m", "m1", "man in a padded winter jacket (paint A, quilted) with a stand collar, trousers (paint B), shoes", ("#2f4a3a", "#2b2a33"), skin=1,
      life=dict(regions=["red_river", "north_mountains"], where=["city", "town", "village", "market", "highland"], months=[11, 12, 1, 2, 3], weather="cold", group=[1, 3], share=0.3))
def c_winter_m(D):
    shirt(D, "long", hem=D.y["hip"] - 0.04, neck=0.0, front_drop=0.0, off=0.032, smooth=14, fab="plastic")
    D.pieces[-1].C *= quilt(D.pieces[-1].V)[:, None]
    collar(D, col=W, tint=1, h=0.06, off=0.02)
    trousers(D)
    shoes(D)


# --- ethnic minority everyday / market-day dress (only what CHARS.md "Ethnic dress references" sources describe) -----
INDIGO, NAVY_BLACK, SILVER = "#262c48", "#1b1c26", "#d4d6da"
NM = dict(regions=["north_mountains"], where=["village", "market", "highland", "field"], hours=[5, 19], group=[1, 3])


@char("hmong_f", "f1", "H'Mông Hoa woman (Bắc Hà): indigo jacket with embroidered sleeve bands, pleated calf-length skirt with batik and embroidered bands, front apron, red belt, embroidered headcloth, black leg wraps, silver neck ring",
      ("#ffffff", "#ffffff"), skin=1, hair_style="shaved",
      life=dict(NM, share=0.3, people="H'Mông Hoa", source=["https://vietnamnet.vn/en/young-mong-stylist-reconstructs-ethnic-costume-2160973.html",
                                                            "https://vietnamtourism.com/vi/van-hoa-h-mong-tai-viet-nam-cho-vai-thu-cong-va-homestay-o-v"]))
def c_hmong_f(D):
    shirt(D, "long", tint=0, col=INDIGO, hem=D.y["waist"] - 0.03, neck=0.02, front_drop=0.03, off=0.012)
    for lo, c in ((0.0, "#c8263a"), (0.035, "#2f8a4a"), (0.07, "#e2b623")):
        band(D, c, D.y["wrist"] + 0.04 + lo, D.y["wrist"] + 0.07 + lo, sleeve)
    silver_ring(D)
    trousers(D, tint=0, col=INDIGO, cuff=D.y["knee"] - 0.05)
    D.garment("legwrap", D.bottom(D.y["knee"] - 0.03, ANKLE + 0.04) & (D.leg >= 0.5), "#17171d", off=0.012, ratio=0.25, smooth=6)
    y0, y1 = D.y["waist"] - 0.02, D.y["knee"] - 0.1
    h = y0 - y1
    skirt(D, y0, y1, INDIGO, off=0.02, flare=0.06, pleats=24,
          bands=((y1 - 0.01, y1 + 0.08 * h, "#c8263a"), (y1 + 0.1 * h, y1 + 0.2 * h, "#e2b623"), (y1 + 0.22 * h, y1 + 0.38 * h, "#d0558f"), (y1 + 0.4 * h, y1 + 0.46 * h, "#2f8a4a")))
    skirt(D, y0 + 0.01, y1 + 0.04, NAVY_BLACK, off=0.045, flare=0.07, th=(-0.6, 0.6), cols=8, rows=8, name="apron", bands=((y1, y1 + 0.06, "#d0558f"),))
    D.garment("belt", D.bottom(D.y["waist"] + 0.03, D.y["waist"] - 0.05), "#c8263a", off=0.03, cover=False, ratio=0.4, smooth=8)
    headwrap(D, "#d0558f", off=0.04, nape=-0.03, sides=0.05)
    band(D, "#c8263a", 0, D.y["neck"] + 0.16)
    shoes(D, "#17171d")


@char("thai_f", "f1", "Thái woman: snug dark blouse (xửa cóm) with silver buttons at the shoulder, long black tube skirt (xỉn), indigo khăn piêu with embroidered ends, sandals",
      ("#ffffff", "#ffffff"), skin=1, hair_style="shaved",
      life=dict(NM, share=0.3, people="Thái", source=["https://baovanhoa.vn/dan-toc-ton-giao/trang-phuc-phu-nu-thai-net-dep-van-hoa-doc-dao-cua-xu-thanh-209757.html",
                                                       "https://en.vietnamplus.vn/thai-ethnic-group-dresses-to-impress-post55974.vnp"]))
def c_thai_f(D):
    shirt(D, "long", tint=0, col=NAVY_BLACK, hem=D.y["waist"] - 0.06, neck=0.01, front_drop=0.02, off=0.006, smooth=4)
    for k in range(4):  # silver buttons from the neck along the left shoulder
        y = D.y["neck"] - 0.03 - 0.012 * k
        V, F = P(sphere(0.008, 6, 4), M(0.045 + 0.022 * k, y, D.neck_z + 0.045 - 0.008 * k, 0, 0, 0, 1, 1, 0.6))
        D.add_mesh("button", V, F, SILVER, "spine", mat=0)
    trousers(D, tint=0, col="#121216", cuff=ANKLE + 0.1)
    skirt(D, D.y["waist"] - 0.02, ANKLE + 0.07, "#121216", off=0.014, flare=0.025)
    headwrap(D, INDIGO, off=0.03, nape=-0.02, sides=0.06)
    zb = D.V[D.inbody & (D.headw > 0.5), 2].min()
    for k, c in enumerate(("#c8263a", "#e2b623", "#2f8a4a")):  # the piêu's embroidered ends hanging at the nape
        V, F = P(box(0.05, 0.11, 0.008), M(-0.055 + 0.055 * k, D.y["neck"] + 0.02, zb - 0.03, 0.15))
        D.add_mesh("pieu_end", V, F, c, "head")
    sandals(D)


@char("dao_f", "f2", "Dao Đỏ woman: red headscarf with tassels, long indigo tunic with a red embroidered collar and placket and red pom-poms, belt, black trousers embroidered on the lower legs, leg wraps",
      ("#ffffff", "#ffffff"), skin=2, hair_style="bun",
      life=dict(NM, share=0.2, people="Dao Đỏ", source=["https://special.nhandan.vn/trang-phuc-truyen-thong-cua-nguoi-Dao-Do/index.html",
                                                         "https://vnexpress.net/ve-ruc-ro-cua-trang-phuc-phu-nu-dao-do-2932135.html"]))
def c_dao_f(D):
    shirt(D, "long", tint=0, col=NAVY_BLACK, hem=D.y["hip"] - 0.06, neck=0.02, front_drop=0.04, off=0.014, smooth=8)
    band(D, "#c8263a", D.y["waist"], 9.0, lambda V: (np.abs(V[:, 0]) < 0.03) & (V[:, 2] > D.neck_z))  # placket
    band(D, "#c8263a", D.y["neck"] - 0.08, 9.0, lambda V: (np.abs(V[:, 0]) < 0.12) & (V[:, 2] > D.neck_z))  # collar
    for k in range(5):
        y = D.y["neck"] - 0.1 - 0.06 * k
        z = D.V[D.B.body][np.abs(D.V[D.B.body, 1] - y) < 0.01][:, 2].max() + 0.03
        V, F = P(sphere(0.016, 6, 4), M(-0.04, y, z))
        D.add_mesh("pompom", V, F, "#e0303a", "spine")
    trousers(D, tint=0, col="#141418")
    for k, c in enumerate(("#c8263a", "#e2b623", "#f0ede4", "#c8263a")):
        band(D, c, ANKLE + 0.06 + 0.03 * k, ANKLE + 0.085 + 0.03 * k)
    skirt(D, D.y["waist"] - 0.02, D.y["knee"] - 0.02, NAVY_BLACK, off=0.024, flare=0.04)
    D.garment("belt", D.bottom(D.y["waist"] + 0.02, D.y["waist"] - 0.04), "#c8263a", off=0.03, cover=False, ratio=0.4, smooth=8)
    headwrap(D, "#d02a2a", off=0.05, nape=-0.03, sides=0.08)
    _, top, _, zb = D.scalp()
    V, F = P(sphere(0.064, 10, 8), M(0, top - 0.075, zb - 0.025, 0, 0, 0, 1.15, 0.9, 0.9))  # over the bun
    D.add_mesh("headwrap_bun", V, F, "#d02a2a", "head")
    for k in range(5):
        a = -0.9 + 0.45 * k
        V, F = P(sphere(0.02, 6, 4), M(0.1 * sin(a), D.y["neck"] + 0.06, zb - 0.01 + 0.04 * (1 - cos(a))))
        D.add_mesh("tassel", V, F, "#e8343a", "head")
    shoes(D, "#17171d")


@char("ede_f", "f1", "Ê Đê woman: indigo pullover short-sleeved top with red / white / yellow stripe bands at the collar, sleeves and hem, wrapped skirt to the heel with the same bands",
      ("#ffffff", "#ffffff"), skin=2, hair_style="bun",
      life=dict(regions=["highlands"], where=["village", "market", "highland", "field"], hours=[5, 19], group=[1, 3], share=0.3, people="Ê Đê",
                source=["https://vietnam.vnanet.vn/english/tin-tuc/traditional-costumes-of-the-ede-316190.html"]))
def c_ede_f(D):
    hem = D.y["waist"] - 0.05
    shirt(D, "short", tint=0, col=NAVY_BLACK, hem=hem, neck=0.025, front_drop=0.03, off=0.012)
    for lo, c in ((0.0, "#c8263a"), (0.018, "#f0ede4"), (0.036, "#e2b623")):
        band(D, c, hem + lo, hem + lo + 0.016)
        band(D, c, D.y["elbow"] + 0.07 + lo, D.y["elbow"] + 0.086 + lo, sleeve)
    band(D, "#c8263a", D.y["neck"] - 0.06, 9.0, lambda V: np.abs(V[:, 0]) < 0.13)
    trousers(D, tint=0, col=NAVY_BLACK, cuff=ANKLE + 0.06)
    y1 = ANKLE + 0.03
    skirt(D, D.y["waist"] - 0.01, y1, NAVY_BLACK, off=0.016, flare=0.03,
          bands=((y1 - 0.01, y1 + 0.02, "#c8263a"), (y1 + 0.025, y1 + 0.04, "#f0ede4"), (y1 + 0.045, y1 + 0.06, "#e2b623"), (y1 + 0.3, y1 + 0.32, "#c8263a")))
    sandals(D)


# where the first characters live (the later ones say it in @char(life=...)); illustrative shares
for _cid, _l in dict(man=dict(where=["city", "town", "village", "market"], share=0.2), woman=dict(where=["city", "town", "village", "market"], share=0.2),
                     aodai=dict(where=["city", "town"], hours=[6, 20], share=0.05),
                     farmer=dict(regions=["red_river", "central_coast", "south_east", "mekong"], where=["field", "village"], hours=[5, 18], share=0.3),
                     farmer_f=dict(regions=["red_river", "central_coast", "south_east", "mekong"], where=["field", "village"], hours=[5, 18], share=0.3),
                     vendor=dict(where=["city", "town", "market"], hours=[4, 20], share=0.1),
                     office=dict(where=["city"], hours=[7, 19], share=0.1), office_f=dict(where=["city"], hours=[7, 19], share=0.1),
                     worker=dict(where=["city", "town", "highway", "port"], hours=[6, 18], share=0.08),
                     elder=dict(where=["village", "town", "city", "market"], hours=[5, 19], share=0.08),
                     rider=dict(where=["city", "town", "highway"], weather="rain", share=0.3),
                     child=dict(where=["city", "town", "village"], months=[9, 10, 11, 12, 1, 2, 3, 4, 5], hours=[6, 18], group=[1, 4], share=0.1)).items():
    next(m for c, _, _, m in CHARS if c == _cid)["life"].update(_l)


def dress(cid, bid, fn, meta):
    """The pieces of one character (hair included unless the body's hair is swappable)."""
    V, scale = body(bid)
    D = HU.Dresser(V)
    D.morphs = HU.morph_deltas(1.0 / scale)
    D.beard = 0.22 if BODIES[bid]["gender"] > 0.5 and BODIES[bid]["age"] >= 0.5 else 0
    D.aged = BODIES[bid]["age"] >= 0.8
    fn(D)
    if bid not in SWAP:
        hair(D, meta["hair"], meta["hair_col"], cover=True, female=BODIES[bid]["gender"] < 0.5)
    # no skin deep under the hair (every swappable style covers the shaved scalp): decimated skin cannot poke through
    mask, *_ = D.scalp(front=0.012, nape=0.0, sides=0.03)
    D.covered |= HU.erode(mask, D.B.nbr, 4)
    D.skin()
    D.eyes()
    return D, scale


def head_fit(bid):
    """Hat placement for a body: (dy, s) = head top offset and head-width ratio against the reference head."""
    V, _ = body(bid)
    B = HU.base()
    hv = V[B.body][B.W18[B.body, HU.BI["head"]] > 0.5]
    hr = SK["V"][B.body][B.W18[B.body, HU.BI["head"]] > 0.5]
    w = (hv[:, 0].max() - hv[:, 0].min()) / (hr[:, 0].max() - hr[:, 0].min())
    return float(hv[:, 1].max() - HEAD_TOP), float(w)


# --- props: plain meshes made in the bind pose and hung on a bone (extras.bone) --------------------------------------
FUN = "people-fun"  # the lazy part (tools/chars_split.py) with fun mode's clips, the dash and the glider: fetched at first need


PROPS = []


def prop(name, bone, note, file=None):
    """file: a lazy part (tools/chars_split.py) that carries it instead of people-base."""
    def deco(fn):
        PROPS.append((name, bone, fn, note, file))
        return fn
    return deco


CANE = 0.8  # the stick's length below the hand


def hand_at(side="R"):
    h = REST["hand_" + side]
    return h.x, h.y - GRIP, h.z


@prop("prop_cane", "hand_R", f"walking stick held in the right hand; its tip touches the ground when the wrist is {CANE + GRIP:.3f} m up")
def p_cane(A):
    x, y, z = hand_at()
    A.add(cyl(0.012, 0.012, CANE, 6), "#6b4f35", M(x, y - CANE / 2 + 0.005, z))
    A.add(sweep([(x, y + 0.01, z), (x, y + 0.05, z + 0.03), (x, y + 0.045, z + 0.09)], 0.014, 6), "#6b4f35")


HOE_L = 1.2


@prop("prop_hoe", "hand_R", "cuốc (hoe): the handle runs along the hand's +z, the blade hangs at its end")
def p_hoe(A):
    x, y, z = hand_at()
    A.add(cyl(0.018, 0.018, HOE_L + 0.15, 6), "#8a6a45", M(x, y, z + HOE_L / 2 - 0.075, pi / 2, 0, 0))
    A.add(box(0.18, 0.22, 0.02), "#5b5f63", M(x, y - 0.1, z + HOE_L - 0.02), bev=0.006)
    A.add(box(0.05, 0.06, 0.06), "#4a4e52", M(x, y - 0.01, z + HOE_L - 0.02))


SHOULDER_TOP = (-0.11, REST["head"].y + 0.0, 0.0)  # where the pole rests (right trapezius), bind pose


@prop("prop_ganh", "spine", "đòn gánh: a bamboo pole on the right shoulder with two baskets of fruit")
def p_ganh(A):
    x, y, z0 = SHOULDER_TOP
    y += 0.025
    A.add(cyl(0.022, 0.018, 1.6, 6), "#c9a65a", M(x, y, z0, pi / 2, 0, 0))
    for z in (-0.7, 0.7):
        for a in range(3):
            t = a * 2 * pi / 3
            A.add(cyl(0.004, 0.004, 0.62, 4), "#7a6a4a", M(x + sin(t) * 0.1, y - 0.33, z + cos(t) * 0.1, cos(t) * 0.16, 0, -sin(t) * 0.16))
        A.add(lathe([(0.12, 0), (0.22, 0.06), (0.25, 0.17), (0.23, 0.17), (0, 0.02)], 14), "#b88f4e", M(x, y - 0.82, z))
        for k in range(6):
            t = k * 1.1
            A.add(sphere(0.045, 7, 5), ("#e2a02b", "#7fb24a", "#d9472b")[k % 3], M(x + sin(t) * 0.1, y - 0.64 + (k % 2) * 0.03, z + cos(t) * 0.1))


@prop("hat_nonla", "head", "nón lá: conical palm-leaf hat with its chin ribbon")
def p_nonla(A):
    t = HEAD_TOP
    yb = t - 0.085  # the brim, around the head
    A.add(lathe([(0.205, yb), (0.0, yb + 0.175)], 24), "#e6d3a0")
    A.add(lathe([(0.0, yb + 0.165), (0.2, yb - 0.005)], 24), "#d8c48c")  # underside (the palm leaves seen from below)
    for k in range(32):  # the palm leaves' overlapping edges: fine ribs from the tip to the brim (the woven look)
        a = 2 * pi * (k + 0.5) / 32
        L = sqrt(0.205 ** 2 + 0.175 ** 2)
        tilt = atan2(0.205, 0.175)
        A.add(box(0.005, L, 0.002), "#c9b277" if k % 2 else "#d9c590", M(sin(a) * 0.1035, yb + 0.0885, cos(a) * 0.1035, 0, a, 0) @ M(0, 0, 0.0012, -tilt, 0, 0))
    for k in range(1, 6):  # the rings that hold the leaves
        r = 0.205 * (1 - k / 6)
        A.add(lathe([(r + 0.002, yb + 0.175 * k / 6 - 0.003), (r - 0.003, yb + 0.175 * k / 6 + 0.003)], 24), "#cdb67c")
    for sx in (1, -1):
        A.add(sweep([(sx * 0.072, yb + 0.01, -0.005), (sx * 0.068, t - 0.15, 0.03), (sx * 0.045, t - 0.212, 0.066), (0, t - 0.226, 0.074)], 0.003, 4), "#8a2f3a")


@prop("hat_helmet", "head", "mũ bảo hiểm: half-shell motorbike helmet with a short visor and chin strap")
def p_helmet(A):
    t = HEAD_TOP
    A.add(sphere(0.148, 16, 10, y0=-0.1), W, M(0, t - 0.1, -0.01, -0.12, 0, 0, 1, 0.95, 1.1))
    A.add(cyl(0.1, 0.1, 0.008, 14), "#2a2622", M(0, t - 0.112, 0.15, 0.2, 0, 0, 1, 1, 0.45))
    for sx in (1, -1):
        A.add(cyl(0.004, 0.004, 0.13, 4), "#1c1c1c", M(sx * 0.07, t - 0.19, 0.02))


@prop("hat_cap", "head", "cap with a peak")
def p_cap(A):
    t = HEAD_TOP
    A.add(sphere(0.105, 14, 8, y0=0.0), W, M(0, t - 0.07, -0.005, -0.1, 0, 0, 1, 0.9, 1.08))
    A.add(cyl(0.09, 0.09, 0.008, 12), W, M(0, t - 0.072, 0.1, 0.18, 0, 0, 1, 1, 0.75))


@prop("hat_hard", "head", "hard hat (worker): dome with a brim")
def p_hard(A):
    t = HEAD_TOP
    A.add(sphere(0.12, 16, 9, y0=0.0), "#f2c230", M(0, t - 0.075, -0.005, 0, 0, 0, 1, 0.95, 1.1))
    A.add(cyl(0.135, 0.14, 0.012, 16), "#e0b020", M(0, t - 0.07, 0.0, 0, 0, 0, 1, 1, 1.15))
    A.add(box(0.02, 0.05, 0.25), "#e0b020", M(0, t + 0.04, -0.005))


HATS = ["hat_nonla", "hat_helmet", "hat_cap"]  # = logic.js LOOK.hat (1..3; 0 none)

# the glider's bar (bind pose, character space): the hands of the glide clip hold it overhead, a little ahead
BAR_Y, BAR_Z, BAR_W = 1.70, 0.1, 0.62


@prop("glider", "spine", "fun mode's glider (people-fun): a kite-wing in the colours of the national flag (red, one large "
      "yellow five-pointed star on top and under it, its point forward) on bamboo ribs, arched over the head on four "
      "cords to a bamboo bar held in both hands", file=FUN)
def p_glider(A):
    span, chord, up, arch = 3.4, 1.05, 1.25, 0.32  # m: across, front to back, the bar to the wing's middle, the arch's rise
    pitch = 0.35  # rad: the nose up, the trailing edge down (a wing's angle of attack): the chase camera behind and a
    cv = Vector((0, -chord * sin(pitch), -chord * cos(pitch)))  # little below sees its top, the star upright
    n = 8  # panels across
    top = BAR_Y + up
    def edge(t):  # the wing's leading-edge point across t ∈ [-1, 1]: an arch, the tips lower and a little back
        return Vector((t * span / 2, top + arch * (1 - t * t) - arch, BAR_Z + 0.12 - 0.18 * t * t))
    for k in range(n):
        t0, t1 = -1 + 2 * k / n, -1 + 2 * (k + 1) / n
        a, b = edge(t0), edge(t1)
        c, d = b + cv, a + cv
        dn = Vector((0, -0.012, 0))  # (a thin closed slab: seen from above and from below)
        A.add(loft([[tuple(a), tuple(b), tuple(b + dn), tuple(a + dn)], [tuple(d), tuple(c), tuple(c + dn), tuple(d + dn)]]), "#da251d")
    def surf(x, z):  # the canopy's top at (x, z): the arch across, the pitch front to back
        e = edge(x / (span / 2))
        return e.y + (e.z - z) * cv.y / -cv.z
    R, z0 = 0.46, BAR_Z + 0.12 - chord * cos(pitch) / 2 - 0.02  # the star: outer radius, centre mid-chord; a point forward
    ring = [(sin(k * pi / 5) * (R if k % 2 == 0 else R * 0.382), z0 + cos(k * pi / 5) * cos(pitch) * (R if k % 2 == 0 else R * 0.382))
            for k in range(10)]  # (+z), so it reads upright from behind, above and below (a regular star has no handedness);
    # its plan squeezed by cos(pitch) front to back, so on the pitched wing it is regular
    for off in (0.008, -0.012 - 0.016):  # a thin slab on the top surface, and one under the bottom (faces wound outward)
        dz = 0.004
        lay = lambda h: [(x, surf(x, z) + off + h, z) for x, z in ring]  # noqa: E731
        c0, c1 = (0.0, surf(0, z0) + off, z0), (0.0, surf(0, z0) + off + dz, z0)
        lo, hi = lay(0), lay(dz)
        V = [c0, *lo, c1, *hi]
        F = [(0, 1 + (i + 1) % 10, 1 + i) for i in range(10)] + [(11, 12 + i, 12 + (i + 1) % 10) for i in range(10)]
        F += [(1 + i, 1 + (i + 1) % 10, 12 + (i + 1) % 10, 12 + i) for i in range(10)]
        A.add((V, F), "#ffff00")
    for t in (-1, -0.5, 0.5, 1):  # bamboo ribs front to back (none down the middle: the star), the spar along the front
        p = edge(t)
        A.add(sweep([tuple(p + Vector((0, 0.012, 0.02))), tuple(p + cv * 1.02 + Vector((0, 0.012, 0)))], 0.012, 5), "#b98f4a")
    A.add(sweep([tuple(edge(-1 + 2 * i / 16) + Vector((0, 0.015, 0.01))) for i in range(17)], 0.016, 5), "#a87d3c")
    A.add(cyl(0.017, 0.017, BAR_W + 0.12, 6), "#c9a65a", M(0, BAR_Y, BAR_Z, 0, 0, pi / 2))  # the bar
    for sx in (1, -1):  # the cords: each bar end to the wing, two a side (front and back of the chord)
        e = Vector((sx * BAR_W / 2, BAR_Y, BAR_Z))
        for t, f in ((sx * 0.75, 0.15), (sx * 0.3, 0.6)):
            w = edge(t) + cv * f + Vector((0, -0.04, 0))
            A.add(sweep([tuple(e), tuple(w)], 0.006, 4), "#3a2f28")


# ================================================= poses and IK ======================================================
class Pose:
    def __init__(self):
        self.q = {b: Quaternion() for b in BI}
        self.hip = REST["hips"].copy()
        self.wp, self.wr = {}, {}
        self.curl(0.22)  # relaxed hands

    def curl(self, g, sides="LR", thumb=None):
        """Close the fingers: g 0 open … 1 a fist round a handle (the thumb `thumb`, default g). Fingers flex about the
        hand's z (the palm faces the body's midline in the bind pose), the thumb across the palm."""
        t = g if thumb is None else thumb
        for s in sides:
            sx = 1 if s == "L" else -1
            for k, f in enumerate(HU.FINGERS[1:]):
                spread = (k - 1.5) * 0.04 * (1 - g)
                self.q[f"{f}_1_{s}"] = E(spread, 0, -sx * 1.35 * g)
                self.q[f"{f}_2_{s}"] = E(0, 0, -sx * 1.6 * g)
            self.q[f"thumb_1_{s}"] = E(0, -sx * 0.7 * t, -sx * 0.35 * t)
            self.q[f"thumb_2_{s}"] = E(0, 0, -sx * 0.8 * t)

    def fk(self):
        for b, p, _ in BONES:
            if p is None:
                self.wp[b], self.wr[b] = Vector((0, 0, 0)), self.q[b].copy()
                continue
            off = self.hip if b == "hips" else REST[b] - REST[p]
            self.wp[b] = self.wp[p] + self.wr[p] @ off
            self.wr[b] = self.wr[p] @ self.q[b]
        return self

    def world_rot(self, b, qw):
        self.fk()
        self.q[b] = self.wr[PARENT[b]].inverted() @ qw

    def point(self, b, rest_point):
        """Where a point of bone b's bind pose is now."""
        self.fk()
        return self.wp[b] + self.wr[b] @ (Vector(rest_point) - REST[b])

    def limb(self, upper, lower, end, target, lens, pole, front_sign, end_rot=None, clamp=False, soft=0.0):
        self.fk()
        P = self.wp[upper]
        a, b = lens
        d = Vector(target) - P
        L = d.length
        if soft and L > a + b - soft:  # (a soft reach: near full stretch the elbow's angle runs away with the distance)
            target = P + d * ((a + b - soft * exp(-(L - (a + b - soft)) / soft)) / L)
            d = Vector(target) - P
            L = d.length
        if clamp and L > a + b - 2e-3:  # rest the hand as far along as it reaches
            target = P + d * ((a + b - 2e-3) / L)
            d = Vector(target) - P
            L = d.length
        if L > a + b - 1e-3:
            raise ValueError(f"{upper}: target {tuple(round(c, 3) for c in target)} out of reach ({L:.3f} > {a + b:.3f})")
        L = max(L, abs(a - b) + 1e-3)
        dn = d / L
        A_ = acos(max(-1.0, min(1.0, (a * a + L * L - b * b) / (2 * a * L))))
        pn = (pole - dn * pole.dot(dn)).normalized()
        up = dn * cos(A_) + pn * sin(A_)
        lo = (Vector(target) - (P + up * a)).normalized()
        # both bones keep the limb plane's normal as their x axis (the knee / elbow a hinge about it), so their twist is
        # continuous: the front projected on each bone flipped it 180° in one key whenever the bone crossed the front
        # axis (a sprint's heel kicked up behind, a hand brought up to the mouth)
        x = (dn.cross(pn) * -front_sign).normalized()
        self.world_rot(upper, frame(up, x.cross(-up)))
        self.world_rot(lower, frame(lo, x.cross(-lo)))
        if end_rot is not None:
            self.world_rot(end, end_rot)

    def leg(self, side, ankle, pitch=0.0, clamp=False):
        self.fk()
        pole = self.wr["hips"] @ Vector((0, 0, 1))
        self.limb("thigh_" + side, "shin_" + side, "foot_" + side, ankle, LEG, pole, 1, E(pitch), clamp)

    def arm(self, side, hand, pole=None, hand_rot=None, clamp=False, soft=0.0):
        sx = 1 if side == "L" else -1
        self.fk()
        pole = self.wr["spine"] @ (pole or Vector((sx * 0.5, -0.1, -1)).normalized())
        self.limb("upperarm_" + side, "forearm_" + side, "hand_" + side, hand, ARM, pole, -1, hand_rot, clamp, soft)

    def flaps(self):
        """The áo dài panels follow the thighs (every figure carries the bones; only áo dài has panels on them)."""
        self.fk()
        ang, h = [], self.wr["hips"]
        for s in "LR":
            d = (h.inverted() @ self.wr["thigh_" + s]) @ Vector((0, -1, 0))  # (in the hips' frame: a roll turns them over)
            ang.append(atan2(d.z, -d.y))
        self.world_rot("flap_F", h @ E(-max(max(ang), 0) * 0.85 - 0.02))
        self.world_rot("flap_B", h @ E(max(-min(ang), 0) * 0.7 + 0.03))


def frame(direction, front):
    """World rotation of a limb bone pointing along `direction` (its rest points down -y, front +z)."""
    y = -direction.normalized()
    z = (front - y * front.dot(y)).normalized()
    x = y.cross(z)
    return Matrix((x, y, z)).transposed().to_quaternion()


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def foot_path(u, D, sigma, lift, z0=0.0, heel=0.0, strike=0.0, path=()):
    """Ankle (z, y, pitch) at gait phase u. Stance (u < sigma): the foot is fixed on the ground while the body passes
    over it at a constant speed (D per stance): it lands on the heel (toes up by `strike`, rolling down about the heel),
    stands flat, then lifts the heel about the ball of the foot (pitch `heel`) before toe-off. Swing returns in an
    arc. Positive pitch = heel up. path (a sprint): the swing instead runs a smooth curve through these (w, z, y) ankle
    points, w = share of the swing (the heel kicked up behind, the knee driven forward, the shin reaching down)."""
    u %= 1.0

    def stance(w):
        z = z0 + D / 2 - D * w
        if w < 0.15 and strike:
            p = -strike * (1 - smooth(w / 0.15))
            return z - HEEL + HEEL * cos(p) + ANKLE * sin(p), ANKLE * cos(p) - HEEL * sin(p), p
        p = heel * smooth((w - 0.6) / 0.4)
        return z + TOE + ANKLE * sin(p) - TOE * cos(p), ANKLE * cos(p) + TOE * sin(p), p
    if u < sigma:
        return stance(u / sigma)
    w = (u - sigma) / (1 - sigma)
    za, ya, pa = stance(1.0)
    zb, yb, pb = stance(0.0)
    p = pa + (pb - pa) * smooth(w / 0.8)
    if path:
        k = [(0.0, za, ya)] + list(path) + [(1.0, zb, yb)]
        i = max(j for j in range(len(k) - 1) if k[j][0] <= w)
        (w0, *a), (w1, *b) = k[i], k[i + 1]
        t = (w - w0) / (w1 - w0)
        def tan(j, c):  # Catmull-Rom slope per unit w at knot j
            lo, hi = k[max(j - 1, 0)], k[min(j + 1, len(k) - 1)]
            return (hi[c] - lo[c]) / (hi[0] - lo[0])
        h = [2 * t ** 3 - 3 * t * t + 1, t ** 3 - 2 * t * t + t, -2 * t ** 3 + 3 * t * t, t ** 3 - t * t]
        z, y = (h[0] * a[c - 1] + h[1] * (w1 - w0) * tan(i, c) + h[2] * b[c - 1] + h[3] * (w1 - w0) * tan(i + 1, c) for c in (1, 2))
        return z, y, p
    k = 0.5 - 0.5 * cos(pi * w)
    return za + (zb - za) * k, ya + (yb - ya) * w + lift * sin(pi * w) ** 0.6, p


def place_legs(s, feet, reach_margin=0.004, swing=()):
    """feet: {side: (ankle Vector, pitch)}; lowers the hips until every ankle is in reach, then solves both legs. Sides
    in `swing` (in the air) never lower the hips: past reach, that leg straightens toward its target."""
    R = LEG[0] + LEG[1] - reach_margin
    for _ in range(3):
        s.fk()
        drop = 0.0
        for side, (an, _) in feet.items():
            if side in swing:
                continue
            P = s.wp["thigh_" + side]
            dx, dz = an.x - P.x, an.z - P.z
            ymax = an.y + sqrt(max(R * R - dx * dx - dz * dz, 0.0))
            drop = max(drop, P.y - ymax)
        if drop <= 1e-6:
            break
        s.hip.y -= drop + 1e-4
    for side, (an, pitch) in feet.items():
        s.leg(side, an, pitch, clamp=side in swing)


# --- the vehicle layouts the seated clips are made for (the vehicles below are built around them) --------------------
KB = 1.18  # bikes are modelled at 0.85 × and exported at real size (× KB)
BIKE0 = dict(seat=(0, 0.66, -0.15), foot_y=0.32, foot=(0.14, 0.3), grip=(0.25, 0.9, 0.16), lean=0.18)  # model units
BIKE = dict(seat=tuple(round(c * KB, 4) for c in BIKE0["seat"]), foot_y=round(BIKE0["foot_y"] * KB, 4),
            foot=tuple(round(c * KB, 4) for c in BIKE0["foot"]), grip=tuple(round(c * KB, 4) for c in BIKE0["grip"]), lean=BIKE0["lean"])
CAR = dict(seat_h=0.3, floor=0.05, foot=(0.13, 0.6), grip=(0.15, 0.42, 0.33), recline=-0.2, wheel_c=(0.0, 0.42, 0.33))  # rel. seat
SEAT_HIP = 0.09  # hip joint above the seat surface
CLIPS = []


def clip(name, T, fps=24, n=None, **meta):
    """n: key count per cycle instead of fps (gaits: a multiple that lands keys on every foot's stance start and end)."""
    def deco(fn):
        CLIPS.append((name, T, n / T if n else fps, fn, meta))
        return fn
    return deco


def gait(u, stride, sigma, lift, hip_y, bob, peak, lean=0.05, twist=0.08, arm=0.35, elbow=0.25, width=0.09, z0=0.0, heel=0.4, strike=0.25, path=(), arm0=0.0, pump=0.3):
    s = Pose()
    D = stride * sigma
    s.hip = Vector((0, hip_y + bob * cos(4 * pi * (u - peak)), 0))
    c = cos(2 * pi * u)
    s.q["hips"] = E(0, -twist * c, 0)
    s.q["spine"] = E(lean, 2 * twist * c, 0)
    s.q["head"] = E(-lean * 0.6, -twist * c, 0)
    feet, swing = {}, set()
    for side, ph, sx in (("L", 0.0, 1), ("R", 0.5, -1)):
        z, y, p = foot_path(u + ph, D, sigma, lift, z0, heel, strike, path)
        feet[side] = (Vector((sx * width, y, z)), p)
        if path and (u + ph) % 1.0 >= sigma:
            swing.add(side)
    place_legs(s, feet, swing=swing)
    s.q["upperarm_L"] = E(arm0 + arm * c, 0, 0.13)  # + = back; arm0: swing biased back (hands stay by the chest)
    s.q["upperarm_R"] = E(arm0 - arm * c, 0, -0.13)
    s.q["forearm_L"] = E(-elbow - pump * arm * max(0, -c), 0, 0)  # pump: the elbow bends more as the arm comes forward
    s.q["forearm_R"] = E(-elbow - pump * arm * max(0, c), 0, 0)
    return s


def stand(u, drop=0.008, sway=0.01, stoop=0.0, back=0.0, width=0.1):
    s = Pose()
    s.hip = Vector((sway * sin(2 * pi * u), HIP - drop + 0.003 * sin(4 * pi * u), -back))
    s.q["hips"] = E(0, 0, -0.025 * sin(2 * pi * u))
    s.q["spine"] = E(0.02 + stoop + 0.01 * sin(4 * pi * u), 0, 0.025 * sin(2 * pi * u))
    s.q["head"] = E(-stoop * 0.7 + 0.03 * sin(4 * pi * u + 1), 0.3 * sin(2 * pi * u) * smooth(abs(sin(2 * pi * u)) * 2), 0)
    place_legs(s, {"L": (Vector((width, ANKLE, 0.0)), 0.0), "R": (Vector((-width, ANKLE, 0.0)), 0.0)})
    for side, sx in (("L", 1), ("R", -1)):
        s.q["upperarm_" + side] = E(0.04 * sin(2 * pi * u + sx), 0, sx * (0.13 + 0.015 * sin(4 * pi * u)))
        s.q["forearm_" + side] = E(-0.15, 0, 0)
    return s


@clip("idle", 4.0, keepProps=True, ground="feet")
def k_idle(u):
    return stand(u)


@clip("walk", 1.0, n=80, speed=1.4, stride=1.4, keepProps=True, ground="feet")
def k_walk(u):
    return gait(u, 1.4, 0.6, 0.06, HIP - 0.025, 0.015, 0.3, z0=-0.04, heel=0.75, strike=0.3)


@clip("run", 0.7, n=100, speed=3.8, stride=2.66, keepProps=True, ground="feet", flight=True)
def k_run(u):
    return gait(u, 2.66, 0.34, 0.2, HIP - 0.06, 0.03, (0.34 + 0.5) / 2, lean=0.16, twist=0.12, arm=0.6, elbow=1.35, z0=-0.12, heel=0.75, strike=0.15)


@clip("sprint", 0.6, n=100, speed=9.3, stride=5.58, keepProps=True, ground="feet", flight=True)
def k_sprint(u):
    """The player's fast run (9.3 m/s): the cadence stays near a run's (3.3 steps/s), the stride grows instead. The
    trunk stays tall (a slight lean), the knees stay bent: each foot lands a little ahead of the hips with the shin
    near vertical, the leg extends behind to toe-off (~30°), the heel kicks up behind, the knee drives forward (thigh
    ~55-60° at most) and the shin reaches down to land, the foot coming down steeply (no skim over the ground). Elbows
    bent ~75-100°, pumping close to the body (arm0: the swing biased back; pump: the elbow bends as the arm comes
    forward). Our own numbers on gait() (path: ankle points of the swing); chars.js blends run → sprint by speed."""
    return gait(u, 5.58, 0.125, 0.0, HIP - 0.05, 0.035, (0.125 + 0.5) / 2, lean=0.11, twist=0.15, arm=0.55, elbow=1.4,
                z0=-0.09, heel=0.8, strike=0.08, path=((0.3, -0.55, 0.5), (0.6, 0.11, 0.23), (0.85, 0.29, 0.17)), arm0=0.25, pump=0.8)


@clip("dash", 6.8 / 12, n=100, speed=12.0, stride=6.8, keepProps=True, ground="feet", flight=True, file=FUN)
def k_dash(u):
    """Fun mode's run key (12 m/s, the reference's): its 3.5 steps a second of 3.4 m (measured on the reference's own
    feet), so past the sprint the stride grows on and the cadence stays a runner's. As the sprint, longer: a shorter
    stance (sigma 0.1: each foot down ~0.06 s), a longer flight, the swing leg reaching further ahead and the heel
    kicked higher behind, a little more lean and arm drive. chars.js blends sprint → dash over 9.5–11.5 m/s."""
    return gait(u, 6.8, 0.1, 0.0, HIP - 0.055, 0.04, (0.1 + 0.5) / 2, lean=0.14, twist=0.16, arm=0.62, elbow=1.45,
                z0=-0.1, heel=0.85, strike=0.06, path=((0.3, -0.62, 0.56), (0.6, 0.14, 0.27), (0.85, 0.33, 0.18)), arm0=0.28, pump=0.85)


@clip("talk", 3.0, ground="feet")
def k_talk(u):
    s = stand(u, sway=0.005)
    w = 2 * pi * u
    s.q["head"] = E(0.06 * sin(3 * w), 0.12 * sin(w), 0.035 * sin(w + 1))
    s.q["spine"] = E(0.03, 0.07 * sin(w), 0)
    s.q["upperarm_R"] = E(-0.55 - 0.2 * sin(2 * w), 0.15, -0.25 - 0.08 * sin(w))
    s.q["forearm_R"] = E(-1.0 + 0.3 * sin(2 * w + 1), 0, 0)
    s.q["hand_R"] = E(0, -0.6, 0.25 * sin(2 * w))
    s.curl(0.12, "R")
    s.q["jaw"] = E(0.03 + 0.07 * max(0.0, sin(17 * w)) * max(0.0, sin(w * 3 + 0.5)) ** 0.3)  # speaking
    s.q["upperarm_L"] = E(-0.2 - 0.15 * smooth(sin(w + 2)), -0.08, 0.2)
    s.q["forearm_L"] = E(-0.9 - 0.25 * smooth(sin(w + 2)), 0, 0)
    return s


STOOL = 0.30  # kit stool_plastic height


@clip("sit", 5.0, ground="feet", seat="stool_plastic", seat_h=STOOL)
def k_sit(u):
    """On a low plastic stool: knees up, forearms on the knees, a sip of tea now and then."""
    s = Pose()
    w = 2 * pi * u
    s.hip = Vector((0, STOOL + SEAT_HIP, -0.03))
    s.q["spine"] = E(0.22 + 0.012 * sin(2 * w), 0.05 * sin(w), 0)
    s.q["head"] = E(-0.18 + 0.04 * sin(2 * w + 1), 0.3 * sin(w) * smooth(abs(sin(w)) * 2), 0)
    place_legs(s, {"L": (Vector((0.15, ANKLE, 0.36)), 0.0), "R": (Vector((-0.15, ANKLE, 0.36)), 0.0)})
    s.fk()
    for side, sx in (("L", 1), ("R", -1)):
        tgt, pole = s.wp["shin_" + side] + Vector((sx * 0.01, 0.04, -0.06)), None
        if side == "R":
            k = smooth((u - 0.45) / 0.1) * (1 - smooth((u - 0.75) / 0.1))
            tgt = tgt.lerp(s.point("head", REST["head"] + Vector((-0.04, 0.1, 0.16))), k)
            # (the elbow down and out as the cup comes up: the default pole, back and out, lay along the reach then)
            pole = Vector((-0.5, -0.1, -1)).normalized().lerp(Vector((-0.5, -1, 0.1)).normalized(), k).normalized()
        s.arm(side, tgt, pole, clamp=True)
    s.curl(max(0.22, 0.6 * k), "R", max(0.22, 0.4 * k))
    return s


def reach(s, side, palm, pole=None, clamp=False, soft=0.0):
    """Put the centre of the hand (GRIP along the hand from the wrist) on `palm` (or as near as it reaches: clamp;
    soft: m of a soft reach, the arm straightening smoothly instead of snapping straight at its full length)."""
    s.arm(side, palm, pole, clamp=True, soft=soft)
    for _ in range(3):
        s.fk()
        d = s.wr["hand_" + side] @ Vector((0, -GRIP, 0))
        s.arm(side, Vector(palm) - d, pole, clamp=clamp, soft=soft)


def seated(s, hip_up, lean, feet, grips):
    s.hip = Vector((0, hip_up, 0))
    s.q["spine"] = E(lean, 0, 0)
    place_legs(s, feet, reach_margin=0.002)
    if abs(s.hip.y - hip_up) > 1e-3:
        raise ValueError(f"seated: feet out of reach (hips dropped to {s.hip.y:.3f})")
    for side, g in grips.items():
        reach(s, side, g)


def bike_feet(seat):
    S = Vector(BIKE["seat"]) if seat == "seat" else Vector(BIKE["seat"]) + Vector((0, 0, -0.42 * KB))
    fx, fz = BIKE["foot"]
    fy = BIKE["foot_y"] + ANKLE - S.y
    return {"L": (Vector((fx, fy, fz)), 0.0), "R": (Vector((-fx, fy, fz)), 0.0)}


@clip("ride", 2.0, ground="seat", seat="motorbike")
def k_ride(u):
    s = Pose()
    w = 2 * pi * u
    S = Vector(BIKE["seat"])
    gx, gy, gz = BIKE["grip"]
    grips = {"L": Vector((gx, gy - S.y, gz - S.z)), "R": Vector((-gx, gy - S.y, gz - S.z))}
    seated(s, SEAT_HIP, BIKE["lean"] + 0.01 * sin(w), bike_feet("seat"), grips)
    s.q["head"] = E(-0.1 + 0.02 * sin(2 * w), 0.15 * sin(w), 0)
    s.curl(1.0)
    return s


@clip("pillion", 3.0, ground="seat", seat="motorbike")
def k_pillion(u):
    """The bike passenger (seat2): feet on the pegs, hands resting on the thighs, looking around."""
    s = Pose()
    w = 2 * pi * u
    s.hip = Vector((0, SEAT_HIP, 0))
    s.q["spine"] = E(0.05 + 0.01 * sin(2 * w), 0, 0)
    place_legs(s, bike_feet("seat2"), reach_margin=0.002)
    s.q["head"] = E(0.02, 0.45 * sin(w) * smooth(abs(sin(w)) * 2), 0)
    s.fk()
    for side, sx in (("L", 1), ("R", -1)):
        s.arm(side, s.wp["thigh_" + side].lerp(s.wp["shin_" + side], 0.6) + Vector((sx * 0.07, 0.06, 0.0)), clamp=True)
    s.curl(0.35)
    return s


@clip("drive", 3.0, ground="seat", seat="car")
def k_drive(u):
    s = Pose()
    w = 2 * pi * u
    fx, fz = CAR["foot"]
    gx, gy, gz = CAR["grip"]
    fy = ANKLE + CAR["floor"] - CAR["seat_h"]
    feet = {"L": (Vector((fx, fy, fz)), 0.0), "R": (Vector((-fx, fy, fz)), 0.0)}
    a = 0.12 * sin(w)  # a little steering
    grips = {side: Vector((CAR["wheel_c"][0] + sx * gx * cos(a), gy - sx * gx * sin(a) * 0.94, gz)) for side, sx in (("L", 1), ("R", -1))}
    seated(s, SEAT_HIP, CAR["recline"], feet, grips)
    s.q["head"] = E(0.1, 0.12 * sin(w + 0.5), 0)
    s.curl(0.95)
    return s


@clip("passenger", 3.0, ground="seat", seat="car")
def k_passenger(u):
    """A car passenger: feet on the floor as `drive`, hands resting on the thighs, looking around."""
    s = Pose()
    w = 2 * pi * u
    fx, fz = CAR["foot"]
    fy = ANKLE + CAR["floor"] - CAR["seat_h"]
    s.hip = Vector((0, SEAT_HIP, 0))
    s.q["spine"] = E(CAR["recline"] + 0.01 * sin(2 * w), 0, 0)
    place_legs(s, {"L": (Vector((fx, fy, fz - 0.05)), 0.0), "R": (Vector((-fx, fy, fz - 0.05)), 0.0)}, reach_margin=0.002)
    s.q["head"] = E(0.05, 0.4 * sin(w) * smooth(abs(sin(w)) * 2), 0)
    s.fk()
    for side, sx in (("L", 1), ("R", -1)):
        s.arm(side, s.wp["thigh_" + side].lerp(s.wp["shin_" + side], 0.55) + Vector((sx * 0.06, 0.07, 0.0)), clamp=True)
    return s


@clip("farm", 1.6, ground="feet", props=["prop_hoe"])
def k_farm(u):
    """Hoeing: raise the hoe (0–0.55), strike (0.55–0.78), pull back (0.78–1). The blade meets the ground at the strike."""
    s = Pose()
    raise_k = smooth(u / 0.55) * (1 - smooth((u - 0.55) / 0.23))  # (a 0.37 s strike: at 0.21 s an arm turned 46° in one key)
    s.hip = Vector((0, HIP - 0.06 - 0.03 * (1 - raise_k), -0.05))
    s.q["hips"] = E(0, 0.15, 0)
    s.q["spine"] = E(0.45 - 0.3 * raise_k, -0.1, 0)
    s.q["head"] = E(-0.25 + 0.15 * raise_k, 0.05, 0)
    place_legs(s, {"L": (Vector((0.16, ANKLE, 0.22)), 0.0), "R": (Vector((-0.13, ANKLE, -0.2)), 0.0)})
    # handle angle (down from horizontal, positive = blade down): strike 0.75 → raised -1.0
    ang = 0.75 - 1.75 * raise_k
    pull = (smooth((u - 0.78) / 0.2) if u >= 0.55 else 1 - smooth(u / 0.3)) * 0.1  # (back in as the hoe rises: the loop meets itself)
    sh = s.point("upperarm_R", REST["upperarm_R"])
    grip = sh + Vector((0.2, -0.3, 0.22)).lerp(Vector((0.2, 0.05, 0.24)), raise_k) - Vector((0, 0, pull))
    dh = Vector((0, -sin(ang), cos(ang)))
    side = Vector((1, 0, 0))
    up = side.cross(dh)  # the hand's +y: perpendicular to the handle, the blade hangs on -y
    rot = Matrix((side, up, dh)).transposed().to_quaternion()
    s.arm("R", grip - rot @ Vector((0, -GRIP, 0)), Vector((-0.5, -1, -0.2)).normalized(), hand_rot=rot)  # (the elbow down and out: the default pole, back, lay along the reach)
    # the left hand slides along the handle: low on it at the strike, up near the right hand when raised (in reach)
    reach(s, "L", grip + dh * (0.36 - 0.2 * raise_k), pole=Vector((0.6, -0.3, -0.7)).normalized(), clamp=True, soft=0.04)
    s.curl(1.0)
    return s


@clip("vendor", 0.75, n=100, speed=1.2, stride=0.9, ground="feet", props=["prop_ganh"])
def k_vendor(u):
    """Carrying the đòn gánh: quick short steps, the right hand steadying the pole in front of the shoulder."""
    s = gait(u, 0.9, 0.58, 0.06, HIP - 0.035, 0.018, 0.29, lean=0.08, twist=0.04, arm=0.3, heel=0.3)
    s.q["spine"] = s.q["spine"] @ E(0, 0, 0.04)
    s.fk()
    x, y, z = SHOULDER_TOP
    s.arm("R", s.point("spine", (x, y + 0.03, z + 0.3)) + Vector((0, 0, 0)), pole=Vector((-0.6, -0.5, -0.6)).normalized(), clamp=True)
    s.curl(0.9, "R")
    return s


@clip("walk_child", 0.85, n=85, speed=1.45, stride=1.2325, keepProps=True, ground="feet")
def k_walk_child(u):
    """A child's walk (made at the reference size, drawn at the child's scale): quicker steps, more bounce and arm swing."""
    s = gait(u, 1.2325, 0.58, 0.07, HIP - 0.03, 0.02, 0.29, lean=0.03, twist=0.1, arm=0.5, elbow=0.35, z0=-0.03, heel=0.6, strike=0.25)
    s.q["head"] = s.q["head"] @ E(0, 0, 0.04 * sin(2 * pi * u))
    return s


@clip("run_child", 0.6, n=100, speed=3.6, stride=2.16, keepProps=True, ground="feet", flight=True)
def k_run_child(u):
    return gait(u, 2.16, 0.36, 0.22, HIP - 0.06, 0.04, (0.36 + 0.5) / 2, lean=0.12, twist=0.14, arm=0.75, elbow=1.25, z0=-0.1, heel=0.7, strike=0.1)


@clip("play", 1.6, n=96, ground="feet", flight=True)
def k_play(u):
    """Children's play: two hops in place (crouch, jump, land), arms thrown up, then a little turn of the head."""
    s = Pose()
    p = (u * 2) % 1.0  # two hops per cycle
    crouch = smooth(p / 0.25) * (1 - smooth((p - 0.25) / 0.1)) + smooth((p - 0.75) / 0.15) * (1 - smooth((p - 0.9) / 0.1))
    air = max(0.0, sin(pi * (p - 0.4) / 0.3)) if 0.4 <= p <= 0.7 else 0.0
    lift = 0.12 * air
    s.hip = Vector((0, HIP - 0.13 * crouch - 0.01, 0))
    s.q["spine"] = E(0.25 * crouch - 0.05 * air, 0, 0)
    s.q["head"] = E(-0.15 * crouch, 0.3 * sin(2 * pi * u), 0)
    feet = {"L": (Vector((0.1, ANKLE + lift, 0.0)), 0.3 * air), "R": (Vector((-0.1, ANKLE + lift, 0.0)), 0.3 * air)}
    s.hip.y += lift
    place_legs(s, feet)
    for side, sx in (("L", 1), ("R", -1)):
        s.q["upperarm_" + side] = E(0.5 * crouch - 2.2 * air, 0, sx * (0.2 + 0.3 * air))
        s.q["forearm_" + side] = E(-0.4 - 0.3 * crouch, 0, 0)
    s.curl(0.15)
    return s


@clip("sell", 4.0, ground="feet")
def k_sell(u):
    """A seller at a stall: leaning a little over the goods, the right hand picks something up and hands it across,
    the left rests on the counter edge; a nod."""
    s = stand(u, drop=0.012, sway=0.004, stoop=0.14)
    w = 2 * pi * u
    s.q["head"] = E(0.12 + 0.08 * smooth(sin(2 * w)), 0.15 * sin(w), 0)
    s.fk()
    k = smooth((u - 0.15) / 0.15) * (1 - smooth((u - 0.6) / 0.15))  # reach out and back
    pick = Vector((-0.16, 0.9, 0.32)).lerp(Vector((-0.08, 1.02, 0.45)), smooth((u - 0.3) / 0.2))
    reach(s, "R", Vector((-0.2, 0.86, 0.12)).lerp(pick, k), clamp=True)
    reach(s, "L", Vector((0.2, 0.88, 0.3)), clamp=True)
    s.curl(0.55, "R", 0.4)
    return s


@clip("idle_old", 4.0, keepProps=True, ground="feet")
def k_idle_old(u):
    s = stand(u, drop=0.03, sway=0.005, stoop=0.32, back=0.03)
    s.arm("R", Vector((-0.22, CANE + GRIP, 0.24)), hand_rot=Quaternion())
    s.q["upperarm_L"], s.q["forearm_L"] = E(0.3 + 0.05 * sin(2 * pi * u), 0, 0.14), E(-0.5, 0, 0)  # the free hand hangs a little behind
    s.curl(1.0, "R")
    return s


@clip("walk_old", 1.3, n=100, speed=0.7, stride=0.91, keepProps=True, ground="feet")
def k_walk_old(u):
    s = gait(u, 0.91, 0.66, 0.06, HIP - 0.05, 0.006, 0.33, lean=0.32, twist=0.04, arm=0.1, heel=0.4, strike=0.15)
    s.q["head"] = E(-0.28, 0, 0)
    # the stick moves with the left foot (planted while it is), the hand keeps it upright
    z, y, _ = foot_path(u, 0.91 * 0.66, 0.66, 0.05, 0.1)
    s.arm("R", Vector((-0.22, CANE + GRIP + (y - ANKLE), z)), hand_rot=Quaternion(), clamp=True)
    s.q["upperarm_L"], s.q["forearm_L"] = E(0.3 + 0.05 * sin(2 * pi * u), 0, 0.14), E(-0.5, 0, 0)
    s.curl(1.0, "R")
    return s


# --- fun mode's poses (owner 2026-12-08; people-fun, fetched at first need): our own, made here from the reference's
# measured shape (its glide holds the bar 0.4 m over the head, the body hanging upright; its swim keeps the head just over
# the water, the body ~45° on the water with the legs trailing). fun.js poseOf picks one per state; ground "air": the
# origin at the body's height as fun.js moves it, no foot on the ground; "water": mode.js puts it SWIM_D under the surface.
def bar_hands(s, dy=0.0):
    """Both hands on the glider's bar (it rides the spine: the prop's bone), knuckles forward."""
    for side, sx in (("L", 1), ("R", -1)):
        reach(s, side, s.point("spine", (sx * (BAR_W / 2 - 0.08), BAR_Y + dy, BAR_Z)), pole=Vector((sx * 0.6, 0.0, -1)).normalized(), clamp=True)
    s.curl(0.95)


def dangle(s, bend=0.3, spread=0.06, ahead=0.0, w=0.0):
    """Legs hanging from the hips (no ground): knees a little bent, feet together or apart, swinging with w."""
    for side, sx in (("L", 1), ("R", -1)):
        s.q["thigh_" + side] = E(-0.15 - bend * 0.5 - ahead + 0.06 * sin(w + (sx > 0) * pi), 0, sx * spread)
        s.q["shin_" + side] = E(bend, 0, 0)
        s.q["foot_" + side] = E(0.35, 0, 0)


@clip("glide", 2.0, fps=8, ground="air", props=["glider"], file=FUN)
def k_glide(u):
    """Under the glider: arms up on the bar, the body hanging straight from it, legs together, swaying a little."""
    s = Pose()
    w = 2 * pi * u
    s.q["spine"] = E(-0.04, 0.02 * sin(w), 0.03 * sin(w))
    s.q["head"] = E(0.12, 0.1 * sin(w + 1), 0)
    dangle(s, bend=0.25, spread=0.03, w=w)
    bar_hands(s)
    return s


@clip("jump", 1.0, fps=6, ground="air", file=FUN)
def k_jump(u):
    """Rising: knees drawn up, arms thrown up and forward."""
    s = Pose()
    w = 2 * pi * u
    s.q["spine"] = E(0.08, 0, 0)
    s.q["head"] = E(-0.1, 0, 0)
    for side, sx in (("L", 1), ("R", -1)):
        s.q["thigh_" + side] = E(-0.9 + (0.35 if sx > 0 else 0) + 0.04 * sin(w), 0, sx * 0.08)
        s.q["shin_" + side] = E(1.3 - (0.3 if sx > 0 else 0), 0, 0)
        s.q["foot_" + side] = E(0.4, 0, 0)
        s.q["upperarm_" + side] = E(-2.2 + 0.05 * sin(w), 0, sx * 0.35)
        s.q["forearm_" + side] = E(-0.5, 0, 0)
    s.curl(0.4)
    return s


@clip("fall", 1.2, fps=10, ground="air", file=FUN)
def k_fall(u):
    """Falling: arms out and up for balance, circling a little; legs apart, one knee bent more."""
    s = Pose()
    w = 2 * pi * u
    s.q["spine"] = E(-0.06, 0, 0.04 * sin(w))
    s.q["head"] = E(0.15, 0, 0)
    for side, sx in (("L", 1), ("R", -1)):
        ph = w + (0 if sx > 0 else pi)
        s.q["thigh_" + side] = E(-0.35 + 0.25 * sin(ph), 0, sx * 0.14)
        s.q["shin_" + side] = E(0.55 + 0.25 * sin(ph + 1), 0, 0)
        s.q["foot_" + side] = E(0.3, 0, 0)
        s.q["upperarm_" + side] = E(-0.25 + 0.3 * sin(ph), 0, sx * (2.25 + 0.2 * cos(ph)))  # (out and up, over the shoulders)
        s.q["forearm_" + side] = E(-0.45, 0, 0)
    s.curl(0.3)
    return s


HANG_PALM = 1.78  # the hands on a ledge (bind pose): fun.js HANDS (1.9 m) at the player's scale ~1.07


@clip("hang", 2.0, fps=8, ground="air", file=FUN)
def k_hang(u):
    """Hanging from a ledge: both hands on the edge overhead (the wall ahead), arms straight, the body still, feet
    dangling a little toward the wall."""
    s = Pose()
    w = 2 * pi * u
    s.q["spine"] = E(-0.05, 0, 0.02 * sin(w))
    s.q["head"] = E(-0.25, 0, 0)
    dangle(s, bend=0.35, spread=0.05, ahead=-0.1, w=w)
    for side, sx in (("L", 1), ("R", -1)):
        reach(s, side, Vector((sx * 0.24, HANG_PALM, 0.22)), pole=Vector((sx * 0.8, 0, -1)).normalized(), clamp=True)
    s.curl(1.0)
    return s


CLIMB_S = 0.55  # fun.js CLIMB_S: the pull up over the edge (once)


@clip("climb", CLIMB_S, fps=48, ground="air", loop=False, file=FUN)
def k_climb(u):
    """Over the edge (fun.js lifts the body HANDS in the first half, then in over the roof): a pull with bent arms, the
    hands pressing on the roof at the chest then the hips, the right knee onto the edge, standing at the end."""
    s = Pose()
    up = smooth(u / 0.5)  # the body risen
    over = smooth((u - 0.45) / 0.55)  # in over the roof
    s.hip = Vector((0, HIP - 0.18 * sin(pi * min(1.0, u / 0.9)), 0))
    s.q["spine"] = E(0.55 * sin(pi * min(1.0, u / 0.85)), 0, 0)
    s.q["head"] = E(-0.3 * (1 - over), 0, 0)
    for side, sx in (("L", 1), ("R", -1)):
        palm = Vector((sx * 0.24, HANG_PALM - 0.95 * up, 0.22 + 0.1 * up)).lerp(Vector((sx * 0.2, 0.86, 0.1)), over)
        reach(s, side, palm, pole=Vector((sx * 0.8, -0.3, -1)).normalized(), clamp=True, soft=0.06)
    knee = sin(pi * min(1.0, max(0.0, (u - 0.2) / 0.7)))  # the right knee up onto the edge and back down
    s.q["thigh_R"], s.q["shin_R"] = E(-1.5 * knee - 0.1, 0, -0.08), E(1.9 * knee + 0.1, 0, 0)
    s.q["thigh_L"], s.q["shin_L"] = E(-0.15 * (1 - over), 0, 0.06), E(0.4 * (1 - over), 0, 0)
    s.curl(0.9 * (1 - over) + 0.2)
    return s


ROLL_S = 0.6  # fun.js ROLL_S: a web flight's landing roll


@clip("roll", ROLL_S, fps=48, ground="air", loop=False, file=FUN)
def k_roll(u):
    """A web flight's landing (the reference's, 0.55–0.62 s): a tucked forward roll in place (fun.js moves the body on):
    down into a crouch, knees to the chest and the head tucked, once over (the hips turning 360° about their x, a little
    over the right shoulder), and up again into the run. The hips' height keeps the tucked ball on the ground."""
    s = Pose()
    t = smooth((u - 0.02) / 0.36) * (1 - smooth((u - 0.7) / 0.3))  # tucked (≥0.36: no bone over 30° per key at 48 fps)
    r = 2 * pi * smooth((u - 0.12) / 0.7)  # once over
    s.hip = Vector((0, HIP - (HIP - 0.42) * t, 0))
    s.q["hips"] = E(r, 0, 0.25 * sin(r / 2))  # (over the right shoulder)
    s.q["spine"] = E(0.15 + 0.55 * t, 0, 0)
    s.q["head"] = E(0.1 + 0.5 * t, 0, 0)
    for side, sx in (("L", 1), ("R", -1)):
        s.q["thigh_" + side] = E(-0.3 - 1.9 * t, 0, sx * 0.08)
        s.q["shin_" + side] = E(0.5 + 1.85 * t, 0, 0)
        s.q["foot_" + side] = E(0.2 + 0.3 * t, 0, 0)
        s.q["upperarm_" + side] = E(-0.3 - 0.9 * t, 0, sx * 0.25)  # (arms round the shins)
        s.q["forearm_" + side] = E(-0.5 - 1.1 * t, 0, 0)
    s.curl(0.3 + 0.6 * t)
    return s


SWIM_D = 1.25  # mode.js SWIM_D: the feet under the water's surface (the reference's)


@clip("swim", 1.3, fps=24, speed=1.5, ground="water", file=FUN)
def k_swim(u):
    """A crawl with the head up (the reference's: 1.5 m/s, a stroke cycle in 1.3 s): the body ~45° on the water, the
    hips 0.3 m under it, the legs trailing in a flutter kick, the arms in turn reaching ahead, pulling under the body to
    the hip and coming round over the water with the elbow high."""
    s = Pose()
    w = 2 * pi * u
    s.hip = Vector((0, SWIM_D / 1.067 - 0.3, 0))  # (the player's scale ~1.07: the waterline at ~1.17 in the clip)
    s.q["hips"] = E(1.15, 0.12 * sin(w), 0)
    s.q["spine"] = E(-0.4, -0.2 * sin(w), 0)
    s.q["head"] = E(-0.55, 0.15 * sin(w), 0)
    for side, sx in (("L", 1), ("R", -1)):
        k = 3 * w + (0 if sx > 0 else pi)  # three kicks a stroke
        s.q["thigh_" + side] = E(0.2 + 0.22 * sin(k), 0, sx * 0.05)
        s.q["shin_" + side] = E(0.25 + 0.2 * max(0.0, sin(k + 1)), 0, 0)
        s.q["foot_" + side] = E(0.9, 0, 0)  # (toes pointed)
        p = (u + (0 if sx > 0 else 0.5)) % 1.0  # this arm's stroke: 0–0.6 the pull, 0.6–1 the recovery over the water
        if p < 0.6:
            a = -2.75 + 3.05 * smooth(p / 0.6)  # from reaching ahead to the hip
            s.q["upperarm_" + side] = E(a, 0, sx * 0.2)
            s.q["forearm_" + side] = E(-0.5 * sin(pi * p / 0.6), 0, 0)
        else:
            r = (p - 0.6) / 0.4
            s.q["upperarm_" + side] = E(0.3 - 3.05 * smooth(r), 0, sx * (0.2 + 0.9 * sin(pi * r)))
            s.q["forearm_" + side] = E(-1.3 * sin(pi * r), 0, 0)
    s.curl(0.15)
    return s


def sample(name, T, fps, fn, once=False):
    n = max(2, round(T * fps))
    poses = []
    for i in range(n + (1 if once else 0)):
        try:
            s = fn(i / n)
        except ValueError as e:
            raise SystemExit(f"clip {name} at u={i / n:.3f}: {e}")
        s.flaps()
        poses.append(s)
    if not once:  # (a loop ends where it starts; a one-shot clip on its own last pose)
        poses.append(poses[0])
    return [T * i / n for i in range(n + 1)], poses

# ================================================= vehicles ==========================================================
def wheel_parts(A, r, w, rim="#b9bdc2", spokes=5, spoke_c="#7a7e83", thin=False, ring=False):
    """A wheel at the origin, axle along x, with spokes so that a spin shows (ring: a bicycle's, an open tyre and rim
    on wire spokes)."""
    if ring:
        n = 20
        for k in range(n):
            a = 2 * pi * (k + 0.5) / n
            seg = 2 * pi * r / n * 1.08
            A.add(box(w, w * 1.1, seg), TYRE, M(0, sin(a) * r, cos(a) * r, -a, 0, 0))
            A.add(box(w * 0.7, w * 0.5, seg * 0.92), rim, M(0, sin(a) * (r - w * 0.7), cos(a) * (r - w * 0.7), -a, 0, 0))
        A.add(cyl(0.03, 0.03, w + 0.06, 8), "#55595e", M(0, 0, 0, 0, 0, pi / 2))
        for k in range(spokes):
            a = 2 * pi * k / spokes
            A.add(box(0.006, r * 0.96, 0.006), spoke_c, M((k % 2 - 0.5) * 0.02, sin(a) * r * 0.48, cos(a) * r * 0.48, -a + pi / 2, 0, 0))
        return
    A.add(cyl(r, r, w, 14), TYRE, M(0, 0, 0, 0, 0, pi / 2))
    A.add(cyl(r * 0.66, r * 0.66, w + 0.01, 12), rim, M(0, 0, 0, 0, 0, pi / 2))
    A.add(cyl(r * 0.16, r * 0.16, w + 0.04, 8), "#55595e", M(0, 0, 0, 0, 0, pi / 2))
    for k in range(spokes):
        a = 2 * pi * k / spokes
        for sx in (1, -1):
            A.add(box(0.012, r * 0.56, r * (0.06 if thin else 0.16)), spoke_c, M(sx * (w / 2 + 0.008), sin(a) * r * 0.36, cos(a) * r * 0.36, a, 0, 0))


VEHICLES = []


def vehicle(vid, note, paint, kind, clip_name):
    def deco(fn):
        VEHICLES.append((vid, fn, dict(note=note, paint=paint, kind=kind, clip=clip_name)))
        return fn
    return deco


class VB:
    """Collects a vehicle: named mesh parts (Asset), pivots (wheels, steering) and anchors (seats)."""
    def __init__(self, vid):
        self.vid, self.parts, self.wheels, self.anchors, self.steer, self.steering = vid, {}, [], {}, None, None

    def part(self, name, ground=False):
        if name not in self.parts:
            self.parts[name] = Asset(f"{self.vid}_{name}", self.vid, ground=ground)
        return self.parts[name]

    def wheel(self, name, pos, r, w, steer=False, under=None, **kw):
        A = Asset(f"{self.vid}_{name}", self.vid, ground=False)
        wheel_parts(A, r, w, **kw)
        self.wheels.append(dict(name=name, pos=pos, r=r, steer=steer, asset=A, under=under))

    def scale(self, k):
        """Uniform scale of everything (bikes are modelled at 0.85 × real size)."""
        for A in list(self.parts.values()) + [w["asset"] for w in self.wheels]:
            A.V = [tuple(c * k for c in v) for v in A.V]
        for w in self.wheels:
            w["pos"], w["r"] = tuple(c * k for c in w["pos"]), w["r"] * k
        self.anchors = {a: tuple(c * k for c in p) for a, p in self.anchors.items()}
        if self.steer:
            self.steer["pos"] = tuple(c * k for c in self.steer["pos"])


def bike_common(B, rw, wb_f, wb_r, tw, pegs=True, **wk):
    S = BIKE0["seat"]
    head_pt = (0, 0.95, wb_f - 0.27)
    rake = atan2(head_pt[2] - wb_f, head_pt[1] - rw)  # negative: the axis leans back
    B.steer = dict(pos=(0, rw, wb_f), rake=rake)
    wk = {"spokes": 5, **wk}
    B.wheel("wheel_f", (0, rw, wb_f), rw, tw, under="steer", **wk)
    B.wheel("wheel_r", (0, rw, wb_r), rw, tw * 1.1, **wk)
    B.anchors["seat"] = (S[0], S[1], S[2])
    B.anchors["seat2"] = (0, S[1], S[2] - 0.42)
    fx, fz = BIKE0["foot"]
    for sx in (1, -1) if pegs else ():  # passenger pegs under seat2's feet
        B.part("body", ground=True).add(cyl(0.018, 0.018, 0.14, 5), DARK, M(sx * (fx + 0.02), BIKE0["foot_y"] - 0.02, S[2] - 0.42 + fz, 0, 0, pi / 2))
    # handlebar on the steering pivot: grips where the ride clip puts the hands
    st = B.part("steer")
    gx, gy, gz = BIKE0["grip"]
    st.add(cyl(0.022, 0.022, 2 * gx + 0.08, 6), DARK, M(0, gy, gz + 0.01, 0, 0, pi / 2))
    for sx in (1, -1):
        st.add(cyl(0.03, 0.03, 0.1, 6), "#1b1b1b", M(sx * gx, gy, gz + 0.01, 0, 0, pi / 2))
        st.add(cyl(0.008, 0.008, 0.2, 4), DARK, M(sx * 0.2, gy + 0.1, gz + 0.06, 0, 0, -sx * 0.4))
        st.add(sphere(0.04, 6, 4), DARK, M(sx * 0.26, gy + 0.19, gz + 0.06, 0, 0, 0, 1, 0.7, 0.4))
    # fork from the bars down to the front hub along the steering axis
    for sx in (1, -1):
        st.add(sweep([(sx * 0.07, rw, wb_f), (sx * 0.07, gy - 0.05, gz + 0.12)], 0.022, 6), "#b9bdc2")
    return st


@vehicle("scooter", "xe tay ga (scooter), drivable: steering pivot (raked) with the front wheel, floorboard where the ride clip puts the feet; paint A = body", "#c8d4dc", "bike", "ride")
def v_scooter(B):
    rw, wf, wr = 0.22, 0.47, -0.52
    S = BIKE0["seat"]
    st = bike_common(B, rw, wf, wr, 0.11)
    b = B.part("body", ground=True)
    fy = BIKE0["foot_y"]
    b.add(box(0.36, 0.06, 0.42), "#3a3d42", M(0, fy - 0.03, 0.12), bev=0.02)                         # floorboard
    b.add(box(0.3, 0.2, 0.42), W, M(0, fy - 0.15, 0.12), tint=1, bev=0.05)                            # under the floor
    b.add(box(0.42, 0.62, 0.12), W, M(0, fy + 0.22, 0.4, -0.3), tint=1, bev=0.05)                      # front apron
    b.add(capsule(0.2, 0.5, 10, 6), W, M(0, S[1] - 0.16, S[2] - 0.18, pi / 2, 0, 0, 1, 1, 0.82), tint=1)  # rear body
    b.add(box(0.29, 0.08, 0.64), DARK, M(0, S[1] - 0.04, S[2] - 0.17), bev=0.035)                     # seat (top = seat anchor)
    b.add(box(0.14, 0.05, 0.04), "#b8322a", M(0, S[1] - 0.18, wr - 0.2))
    b.add(cyl(0.035, 0.035, 0.45, 6), "#8a8e93", M(-0.15, 0.27, wr + 0.02, pi / 2 - 0.15, 0, 0))
    gx, gy, gz = BIKE0["grip"]
    st.add(box(0.44, 0.1, 0.16), W, M(0, gy + 0.02, gz + 0.05, -0.2), tint=1, bev=0.04)                # handlebar cover
    st.add(sphere(0.065, 8, 5), "#fff3c4", M(0, gy - 0.06, gz + 0.14, 0, 0, 0, 1, 0.8, 0.6))
    st.add(box(0.18, 0.1, 0.36), W, M(0, rw + 0.12, wf + 0.02, 0.2), tint=1, bev=0.04)                # front fender


@vehicle("underbone", "xe số (underbone), drivable: steering pivot with the front wheel, foot pegs where the ride clip puts the feet; paint A = body", "#b23a3a", "bike", "ride")
def v_underbone(B):
    rw, wf, wr = 0.25, 0.49, -0.52
    S = BIKE0["seat"]
    st = bike_common(B, rw, wf, wr, 0.08)
    b = B.part("body", ground=True)
    fy = BIKE0["foot_y"]
    fx, fz = BIKE0["foot"]
    b.add(sweep([(0, 0.88, wf - 0.27), (0, 0.55, 0.2), (0, 0.4, -0.02), (0, 0.52, S[2] - 0.2), (0, S[1] - 0.06, wr + 0.05)], 0.045, 6), W, tint=1)
    b.add(box(0.32, 0.42, 0.09), W, M(0, 0.6, 0.28, -0.4), tint=1, bev=0.04)                           # leg shield
    b.add(capsule(0.15, 0.36, 8, 4), W, M(0, S[1] - 0.14, S[2] - 0.22, pi / 2, 0, 0, 1, 1.1, 0.8), tint=1)
    b.add(box(0.24, 0.22, 0.3), "#6a6e73", M(0, 0.3, S[2] + fz - 0.12), bev=0.03)                       # engine
    b.add(cyl(0.032, 0.032, 0.66, 6), "#b9bdc2", M(-0.14, 0.27, wr + 0.1, pi / 2 - 0.1, 0, 0))
    b.add(box(0.26, 0.08, 0.6), DARK, M(0, S[1] - 0.04, S[2] - 0.15), bev=0.03)                        # seat
    b.add(box(0.26, 0.03, 0.28), "#3a3d42", M(0, S[1] + 0.02, S[2] - 0.6))                             # rack
    for sx in (1, -1):
        b.add(cyl(0.02, 0.02, 0.16, 5), DARK, M(sx * (fx - 0.02), fy - 0.02, S[2] + fz, 0, 0, pi / 2))   # foot pegs (top = foot_y)
    gx, gy, gz = BIKE0["grip"]
    st.add(box(0.22, 0.14, 0.16), W, M(0, gy + 0.02, gz + 0.06, -0.2), tint=1, bev=0.04)
    st.add(sphere(0.06, 8, 5), "#fff3c4", M(0, gy - 0.02, gz + 0.15, 0, 0, 0, 1, 0.8, 0.6))
    st.add(box(0.16, 0.07, 0.42), W, M(0, rw + 0.14, wf + 0.04, 0.3), tint=1, bev=0.03)


@vehicle("bicycle", "xe đạp (a town bicycle with a front basket and a rear rack), ridable: steering pivot with the front wheel, pedals where the ride clip puts the feet, the saddle at the seat anchor; paint A = frame", "#2f6a58", "bike", "ride")
def v_bicycle(B):
    rw, wf, wr = 0.3, 0.5, -0.5
    S = BIKE0["seat"]
    st = bike_common(B, rw, wf, wr, 0.03, pegs=False, ring=True, spokes=12)
    B.anchors.pop("seat2", None)
    b = B.part("body", ground=True)
    fy = BIKE0["foot_y"]
    fx, fz = BIKE0["foot"]
    head, bb, top = (0, 0.84, wf - 0.24), (0, 0.27, S[2] + fz - 0.12), (0, S[1] - 0.1, S[2] + 0.04)
    for p, q in ((top, head), ((0, 0.78, wf - 0.23), bb), (bb, top)):
        b.add(sweep([p, q], 0.022, 6), W, tint=1)                                                        # the diamond frame
    for sx in (1, -1):
        b.add(sweep([(sx * 0.05, bb[1], bb[2]), (sx * 0.055, rw, wr)], 0.014, 5), W, tint=1)             # chain stays
        b.add(sweep([(sx * 0.03, top[1] + 0.02, top[2] - 0.02), (sx * 0.055, rw, wr)], 0.013, 5), W, tint=1)  # seat stays
    b.add(cyl(0.016, 0.016, 0.1, 6), "#b9bdc2", M(0, S[1] - 0.06, S[2] + 0.02))                         # seat post
    b.add(box(0.15, 0.06, 0.26), DARK, M(0, S[1] - 0.03, S[2]), bev=0.025)                               # saddle (top = seat anchor)
    b.add(cyl(0.07, 0.07, 0.02, 12), "#8a8e93", M(0.06, bb[1], bb[2], 0, 0, pi / 2))                     # chainring
    b.add(cyl(0.02, 0.02, 2 * fx + 0.02, 6), "#55595e", M(0, bb[1], bb[2], 0, 0, pi / 2))                # crank axle
    for sx in (1, -1):  # cranks up to the pedals, the pedals where the ride clip's feet rest
        b.add(sweep([(sx * fx, bb[1], bb[2]), (sx * fx, fy - 0.03, S[2] + fz)], 0.012, 5), "#55595e")
        b.add(box(0.09, 0.02, 0.1), "#2a2622", M(sx * (fx + 0.02), fy - 0.02, S[2] + fz))
    b.add(box(0.012, 0.012, 0.6), "#55595e", M(0.07, 0.29, (bb[2] + wr) / 2, 0.03))                      # chain
    b.add(box(0.2, 0.02, 0.36), "#3a3d42", M(0, rw * 2 + 0.06, wr + 0.04))                                # rear rack
    for sx in (1, -1):
        b.add(sweep([(sx * 0.09, rw * 2 + 0.05, wr + 0.18), (sx * 0.06, rw, wr)], 0.008, 4), "#3a3d42")
    b.add(box(0.06, 0.012, 0.5), "#3a3d42", M(0, rw * 2 + 0.01, wr - 0.04, 0.5))                          # rear fender
    gx, gy, gz = BIKE0["grip"]
    st.add(box(0.32, 0.22, 0.24), "#9a7440", M(0, gy - 0.16, gz + 0.2), bev=0.02)                         # a rattan basket on the bars
    st.add(box(0.28, 0.04, 0.2), "#6e5230", M(0, gy - 0.05, gz + 0.2))
    st.add(box(0.05, 0.012, 0.42), "#3a3d42", M(0, rw * 2 + 0.01, wf + 0.02, -0.45))                      # front fender
    st.add(sphere(0.035, 6, 4), "#fff3c4", M(0, gy - 0.3, gz + 0.34))                                     # lamp


def rsec(w, y0, y1, z, c=0.12):
    x = w / 2
    c = min(c, x * 0.9, (y1 - y0) * 0.45)
    return [(x, y0 + c, z), (x, y1 - c, z), (x - c, y1, z), (-x + c, y1, z), (-x, y1 - c, z), (-x, y0 + c, z), (-x + c, y0, z), (x - c, y0, z)]


def car_common(B, L, Wd, h0, body, ch, cab, rw, seat_z, seat2=True):
    """A drivable car: body loft (paint A), glass cabin (its own node, drawn see-through), seats, dashboard, a steering
    wheel pivot and four wheel pivots. The driver sits on the left (+x; traffic drives on the right)."""
    z = lambda f: -L / 2 + L * f  # noqa: E731
    y1 = h0 + body
    b = B.part("body", ground=True)
    b.add(loft([rsec(Wd * 0.9, h0 + 0.05, y1 - 0.12, z(0)), rsec(Wd, h0, y1, z(0.04)), rsec(Wd, h0, y1 + 0.02, z(0.5)), rsec(Wd, h0, y1, z(0.95)), rsec(Wd * 0.92, h0 + 0.08, y1 - 0.15, z(1))]), W, tint=1)
    r0, r1, r2, r3 = cab
    g = B.part("glass")
    g.add(loft([rsec(Wd * 0.9, y1 - 0.02, y1 + 0.05, z(r0)), rsec(Wd * 0.84, y1, y1 + ch, z(r1)), rsec(Wd * 0.84, y1, y1 + ch, z(r2)), rsec(Wd * 0.9, y1 - 0.02, y1 + 0.05, z(r3))]), GLASS)
    b.add(loft([rsec(Wd * 0.86, y1 + ch - 0.02, y1 + ch + 0.07, z(r1 + 0.01), 0.04), rsec(Wd * 0.86, y1 + ch - 0.02, y1 + ch + 0.07, z(r2 - 0.01), 0.04)]), W, tint=1)
    for f in (r1 + 0.02, (r1 + r2) / 2, r2 - 0.02):
        for sx in (1, -1):
            b.add(box(0.05, ch, 0.1), W, M(sx * Wd * 0.425, y1 + ch / 2, z(f)), tint=1)
    for sx in (1, -1):
        b.add(box(0.3, 0.12, 0.05), "#fff3c4", M(sx * Wd * 0.33, y1 - 0.15, L / 2 - 0.02), bev=0.02)
        b.add(box(0.3, 0.1, 0.05), "#b8322a", M(sx * Wd * 0.34, y1 - 0.12, -L / 2 + 0.02), bev=0.02)
    b.add(box(Wd * 0.5, 0.14, 0.04), "#2c2f33", M(0, h0 + 0.22, L / 2))
    b.add(box(0.5, 0.12, 0.03), "#f4f1e8", M(0, h0 + 0.14, L / 2 + 0.03))
    b.add(box(0.5, 0.12, 0.03), "#f4f1e8", M(0, h0 + 0.2, -L / 2 - 0.03))
    b.add(box(Wd * 1.01, 0.1, L * 0.98), "#3a3d42", M(0, h0 + 0.05, 0))
    # interior: seats (top of the cushion = the seat anchor), dashboard
    sx_d = Wd * 0.22
    sh = CAR["seat_h"]
    seats = [(sx_d, seat_z), (-sx_d, seat_z)] + ([(sx_d, seat_z - 0.85), (-sx_d, seat_z - 0.85)] if seat2 else [])
    for x, zz in seats:
        b.add(box(0.46, 0.1, 0.46), "#4a4038", M(x, h0 + sh - 0.05, zz - 0.04), bev=0.03)
        b.add(box(0.46, 0.62, 0.1), "#4a4038", M(x, h0 + sh + 0.3, zz - 0.3, -0.12), bev=0.03)
    gx, gy, gz = CAR["grip"]
    b.add(box(Wd * 0.86, 0.2, 0.3), "#2c2f33", M(0, h0 + sh + gy - 0.12, seat_z + gz + 0.26), bev=0.04)
    B.anchors["seat"] = (sx_d, h0 + sh, seat_z)
    B.anchors["seat2"] = (-sx_d, h0 + sh, seat_z)
    head_top = h0 + sh + SEAT_HIP + (HEAD_TOP - HIP) * 1.06
    assert head_top + 0.03 < y1 + ch, f"{B.vid}: the driver's head ({head_top:.2f} m) does not fit under the roof ({y1 + ch:.2f} m)"
    sw = B.part("steering")
    sw.add(sweep([(0.15 * cos(t * pi / 6), 0.15 * sin(t * pi / 6), 0) for t in range(13)], 0.018, 6), "#1b1b1b")
    sw.add(cyl(0.035, 0.035, 0.06, 8), "#1b1b1b", M(0, 0, 0, pi / 2, 0, 0))
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(0.13, 0.025, 0.02), "#1b1b1b", M(cos(t) * 0.075, sin(t) * 0.075, 0, 0, 0, t))
    wc = CAR["wheel_c"]
    B.steering = dict(pos=(sx_d + wc[0], h0 + sh + wc[1], seat_z + wc[2]), tilt=-0.35)
    zf, zr = 0.33 * L, -0.31 * L
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (Wd / 2 - 0.13), rw, zf), rw, 0.22, steer=True)
        B.wheel("wheel_r" + nm, (sx * (Wd / 2 - 0.13), rw, zr), rw, 0.22)
    return b


@vehicle("sedan", "sedan, drivable: four wheel pivots (front ones steer), steering-wheel pivot, see-through glass node, driver seat on the left; paint A = body", "#d8dde2", "car", "drive")
def v_sedan(B):
    car_common(B, 4.3, 1.76, 0.28, 0.56, 0.84, (0.12, 0.24, 0.66, 0.76), 0.32, 0.12)


@vehicle("suv", "SUV, drivable (as sedan, taller, roof rails); paint A = body", "#2f4f6f", "car", "drive")
def v_suv(B):
    b = car_common(B, 4.6, 1.86, 0.42, 0.62, 0.8, (0.04, 0.1, 0.66, 0.77), 0.37, 0.15)
    for sx in (1, -1):
        b.add(box(0.05, 0.05, 2.3), DARK, M(sx * 0.7, 0.42 + 0.62 + 0.8 + 0.11, -0.35))


@vehicle("bus", "city bus, drivable: driver seat front left, steering pivot, glass node, doors on the right (-x); paint A = body", "#2f8f5b", "bus", "drive")
def v_bus(B):
    L, Wd, H, h0, rw = 10.5, 2.5, 3.0, 0.35, 0.5
    b = B.part("body", ground=True)
    b.add(loft([rsec(Wd * 0.96, 0.4, H - 0.1, -L / 2, 0.25), rsec(Wd, h0, H, -L / 2 + 0.2, 0.3), rsec(Wd, h0, H, L / 2 - 0.25, 0.3), rsec(Wd * 0.97, 0.4, H - 0.05, L / 2, 0.25)]), W, tint=1)
    g = B.part("glass")
    g.add(box(Wd + 0.02, 0.95, L * 0.84), GLASS, M(0, H - 0.85, -L * 0.04))
    g.add(box(Wd * 0.88, 1.25, 0.06), GLASS, M(0, H - 1.0, L / 2 + 0.01))
    for z in (L * 0.38, -L * 0.05):
        b.add(box(0.04, 2.1, 1.1), "#3a4650", M(-Wd / 2 - 0.01, 1.4, z))
    b.add(box(Wd * 0.7, 0.28, 0.06), "#2a2a2c", M(0, H - 0.22, L / 2 + 0.02))
    b.add(box(Wd * 0.6, 0.2, 0.07), "#ffb347", M(0, H - 0.22, L / 2 + 0.03))
    b.add(box(Wd + 0.03, 0.18, L * 0.95), "#f4f1e8", M(0, 0.9, 0))
    b.add(box(1.4, 0.3, 2.2), "#d9dcdf", M(0, H + 0.15, -L * 0.1), bev=0.08)
    for sx in (1, -1):
        b.add(box(0.3, 0.12, 0.05), "#fff3c4", M(sx * 0.9, 0.75, L / 2 + 0.02))
    floor = 0.75
    b.add(box(Wd - 0.1, 0.06, L - 0.4), "#5a5a5a", M(0, floor - 0.03, 0))
    seat_z, sx_d, sh = L / 2 - 1.35, 0.75, CAR["seat_h"]
    b.add(box(0.5, 0.1, 0.46), "#3a3530", M(sx_d, floor + sh - 0.05, seat_z - 0.04), bev=0.03)
    b.add(box(0.5, 0.66, 0.1), "#3a3530", M(sx_d, floor + sh + 0.3, seat_z - 0.3, -0.12), bev=0.03)
    gx, gy, gz = CAR["grip"]
    b.add(box(Wd * 0.9, 0.5, 0.4), "#2c2f33", M(0, floor + sh + gy - 0.3, seat_z + gz + 0.36), bev=0.04)
    for k in range(6):  # passenger rows
        for sx in (1, -1):
            b.add(box(0.85, 0.42, 0.42), "#7a3b3b", M(sx * 0.62, floor + 0.21, L / 2 - 3.2 - k * 1.1), bev=0.03)
    B.anchors["seat"] = (sx_d, floor + sh, seat_z)
    sw = B.part("steering")
    sw.add(sweep([(0.2 * cos(t * pi / 6), 0.2 * sin(t * pi / 6), 0) for t in range(13)], 0.02, 6), "#1b1b1b")
    for t in (0.0, pi, 1.5 * pi):
        sw.add(box(0.18, 0.025, 0.02), "#1b1b1b", M(cos(t) * 0.1, sin(t) * 0.1, 0, 0, 0, t))
    wc = CAR["wheel_c"]
    B.steering = dict(pos=(sx_d + wc[0], floor + sh + wc[1], seat_z + wc[2]), tilt=-0.6)
    zf, zr = L * 0.33, -L * 0.3
    for sx, nm in ((1, "l"), (-1, "r")):
        B.wheel("wheel_f" + nm, (sx * (Wd / 2 - 0.22), rw, zf), rw, 0.32, steer=True)
        B.wheel("wheel_r" + nm, (sx * (Wd / 2 - 0.22), rw, zr), rw, 0.32)


# ================================================= export ============================================================
def col_m(m):
    return [m[r][c] for c in range(4) for r in range(4)]


def offset(rec, d):
    rec["loops"] = [((p[0] - d[0], p[1] - d[1], p[2] - d[2]), n, c) for p, n, c in rec["loops"]]
    return rec


def quat_track(vals):
    out, prev = [], None
    for q in vals:
        q = q.normalized()
        if prev is not None and prev.dot(q) < 0:
            q = -q
        out.append(q)
        prev = q
    return out


LOD = {0: 1.0, 1: 0.13, 2: 0.035}  # LOD1 keeps ~a sixth of LOD0 (far crowds), LOD2 a few hundred triangles (very far)


def lod_mesh(D, lod, col, name):
    """Decimate every piece of a Dresser for a LOD; returns the merged mesh dict."""
    sub = bpy.data.collections.new(name)
    col.children.link(sub)
    parts = []
    for p in D.pieces:
        base = p.ratio if p.ratio is not None else 0.3
        r = base * LOD[lod] if lod else base
        if lod and p.name == "skin":
            r = 0.03 if lod == 1 else 0.008
        if lod and p.name == "lashes" or lod == 2 and (len(p.V) < 400 or p.name in ("eyes", "collar", "band", "strap")):
            continue
        if lod and len(p.V) < 400:  # small parts: keep a little more of them, or drop the tiny ones
            r = min(1.0, base * 0.5)
            if p.name in ("button", "strap", "scarf_tail", "scarf_tails", "binding"):
                continue
        parts.append(HU.decimate(p, min(1.0, r), sub, keep=not lod, uv=not lod))
    return HU.merge(parts, getattr(D, "morphs", None) if lod == 0 else None)


def build_people(col_root):
    g = GLB()
    col = bpy.data.collections.new("people"); col_root.children.link(col)
    nodes = {}
    for b, p, pos in BONES:
        rel = Vector(pos) - (REST[p] if p else Vector((0, 0, 0)))
        nodes[b] = g.node(b, nodes[p] if p else None, translation=list(rel) if rel.length > 0 else None)
    meshes, chars_meta = [], {}
    for cid, bid, fn, meta in CHARS:
        D, scale = dress(cid, bid, fn, meta)
        m0 = lod_mesh(D, 0, col, cid)
        if bid in SWAP:  # LOD1 carries the default hair (far crowds use the defaults)
            hair(D, meta["hair"], meta["hair_col"], cover=False, female=BODIES[bid]["gender"] < 0.5)
        m1 = lod_mesh(D, 1, col, cid + "_lod1")
        m2 = lod_mesh(D, 2, col, cid + "_lod2")
        meshes += [(cid, "char", m0), (cid, "lod1", m1), (cid, "lod2", m2)]
        dy, hs = head_fit(bid)
        chars_meta[cid] = dict({k: v for k, v in meta.items() if k != "hair_col"}, scale=round(scale, 4), hat_fit=[round(dy, 4), round(hs, 4)],
                               swap_hair=bid in SWAP)
        print(f"  {cid}: body {bid}, scale {scale:.3f}, LOD0 {len(m0['T'])} tris, LOD1 {len(m1['T'])}, LOD2 {len(m2['T'])}")
    hair_meta = {}
    for bid in SWAP:
        V, _ = body(bid)
        for st in HAIRS:
            D = HU.Dresser(V)
            hair(D, st, HAIR, female=BODIES[bid]["gender"] < 0.5)
            hid = f"hair_{st}_{bid}"
            m = lod_mesh(D, 0, col, hid)
            meshes.append((hid, "hair", m))
            hair_meta[hid] = dict(body=bid, style=st, tris=int(len(m["T"])))
    cards_meta = {}
    want = {(bid, st) for bid in SWAP for st in HAIRS} | {(bid, meta["hair"]) for _, bid, _, meta in CHARS if bid not in SWAP}
    cols = {bid: meta["hair_col"] for _, bid, _, meta in CHARS}
    for bid, st in sorted(want):
        m = hair_cards(bid, st, cols.get(bid, HAIR) if bid not in SWAP else HAIR)
        if m is None:
            continue
        cid = f"cards_{st}_{bid}"
        meshes.append((cid, "cards", m))
        cards_meta[cid] = dict(body=bid, style=st, tris=int(len(m["T"])))
    hair_meta.update(cards_meta)
    # the face tier (loaded only near the eye in "real"): a denser head per body, with lids and head UVs
    faces = []
    for bid in BODIES:
        V, scale = body(bid)
        D = HU.Dresser(V)
        D.beard = 0.22 if BODIES[bid]["gender"] > 0.5 and BODIES[bid]["age"] >= 0.5 else 0
        D.aged = BODIES[bid]["age"] >= 0.8
        sub = bpy.data.collections.new("face_" + bid); col.children.link(sub)
        parts = [HU.decimate(p, p.ratio, sub) for p in D.face()]
        m = HU.merge(parts, HU.morph_deltas(1.0 / scale))
        faces.append((f"face_{bid}", m))
        print(f"  face_{bid}: {len(m['T'])} tris")
    # one skin for every figure: IBM' = T(centre - bone rest) · S(half) folds the dequantization in
    lo = np.min([m["V"].min(0) for _, _, m in meshes], 0)  # (the face tier's heads lie inside this box)
    hi = np.max([m["V"].max(0) for _, _, m in meshes], 0)
    ctr = [float(c) for c in (lo + hi) / 2]
    half = float((hi - lo).max() / 2 * 1.001)
    skin = g.skin([nodes[b] for b, _, _ in BONES],
                  [col_m(Matrix.Translation(Vector(ctr) - REST[b]) @ Matrix.Diagonal((half, half, half, 1))) for b, _, _ in BONES])
    for mid, kind, m in meshes:
        mi, verts, tris = g.skinned(mid, m, ctr, half)
        g.node(f"{mid}_{kind}" if kind.startswith("lod") else mid + "_mesh", None, mesh=mi, skin=skin, extras={"kind": kind, "id": mid})
        if kind == "char":
            chars_meta[mid].update(verts=verts, tris=tris)
        elif kind in ("lod1", "lod2"):
            chars_meta[mid][kind + "_tris"] = tris
    gf = GLB()  # faces.glb.gz: meshes only, quantized in the same box: chars.js binds them to a character's skeleton
    faces_meta = {}
    for fid, m in faces:
        mi, verts, tris = gf.skinned(fid, m, ctr, half)
        gf.node(fid, None, mesh=mi, extras={"kind": "face", "id": fid})
        faces_meta[fid] = dict(verts=verts, tris=tris)
    props_meta = {}
    for name, bone, fn, note, file in PROPS:
        A = Asset(name, "people", ground=False)
        fn(A)
        rec = offset(A.build(col), REST[bone])
        g.leaf(rec, None, name, extras={"kind": "prop", "id": name, "bone": bone})
        props_meta[name] = dict(bone=bone, note=note, verts=rec["verts"], tris=rec["tri_count"], **({"file": file} if file else {}))
    clips_meta = {}
    for name, T, fps, fn, meta in CLIPS:
        times, poses = sample(name, T, fps, fn, once=meta.get("loop") is False)
        tracks = []
        for b, p, _ in BONES:
            if p is None:
                continue
            qs = quat_track([s.q[b] for s in poses])
            const = all(abs(q.dot(qs[0])) > 0.999999 for q in qs)
            tt, qq = ([0.0, T], [qs[0], qs[0]]) if const else (times, qs)
            tracks.append((nodes[b], "rotation", tt, [(q.x, q.y, q.z, q.w) for q in qq]))
        tracks.append((nodes["hips"], "translation", times, [tuple(s.hip) for s in poses]))
        g.animation(name, tracks)
        clips_meta[name] = {"duration": T, "loop": True, **meta}
        print(f"  clip {name}: {len(times)} keys, hips y {min(s.hip.y for s in poses):.3f}..{max(s.hip.y for s in poses):.3f}")
    return g, chars_meta, props_meta, clips_meta, hair_meta, gf, faces_meta


def build_vehicles(col_root):
    g = GLB()
    col = bpy.data.collections.new("vehicles"); col_root.children.link(col)
    meta_all = {}
    for vid, fn, meta in VEHICLES:
        B = VB(vid)
        fn(B)
        if meta["kind"] == "bike":
            B.scale(KB)
        root = g.node(vid, None, extras={"kind": "vehicle", "id": vid})
        tris = verts = 0
        piv = {}
        if B.steer:  # bikes: a raked steering pivot at the front hub carrying bars, fork, fender, lamp and the wheel
            sp, rake = Vector(B.steer["pos"]), B.steer["rake"]
            piv["steer"] = g.node(f"{vid}_steer", root, translation=list(sp), rotation=list_q(E(rake)), extras={"joint": "steer", "rake": rake})
            inv = (Matrix.Translation(sp) @ E(rake).to_matrix().to_4x4()).inverted()
        for name, A in B.parts.items():
            rec = A.build(col)
            if name == "steer":
                rec["loops"] = [(tuple(inv @ Vector(p)), tuple(inv.to_3x3() @ Vector(n)), c) for p, n, c in rec["loops"]]
                g.leaf(rec, piv["steer"], f"{vid}_steer_mesh")
            elif name == "steering":
                st = B.steering
                piv["steering"] = g.node(f"{vid}_steering", root, translation=list(st["pos"]), rotation=list_q(E(st["tilt"])), extras={"joint": "steering"})
                g.leaf(rec, piv["steering"], f"{vid}_steering_mesh")
            else:
                g.leaf(rec, root, f"{vid}_{name}", extras={"part": name, "tint": rec["tint"]})
            tris += rec["tri_count"]; verts += rec["verts"]
        wheels = []
        for w in B.wheels:
            rec = w["asset"].build(col)
            pos = Vector(w["pos"])
            if w["under"] == "steer":
                parent, local = piv["steer"], inv @ pos
            else:
                parent, local = root, pos
            n = g.node(f"{vid}_{w['name']}", parent, translation=list(local), extras={"joint": "wheel", "r": w["r"], "steer": w["steer"]})
            g.leaf(rec, n, f"{vid}_{w['name']}_mesh")
            wheels.append(dict(node=w["name"], r=w["r"], steer=w["steer"] or w["under"] == "steer", pos=[round(c, 3) for c in pos]))
            tris += rec["tri_count"]; verts += rec["verts"]
        anchors = {}
        for k, p in B.anchors.items():
            g.node(f"{vid}_{k}", root, translation=list(p), extras={"anchor": k})
            anchors[k] = [round(c, 3) for c in p]
        pts = [Vector(v) for A in B.parts.values() for v in A.V] + [Vector(w["pos"]) + Vector((0, s * w["r"], 0)) for w in B.wheels for s in (1, -1)]
        lo = [min(p[i] for p in pts) for i in range(3)]
        hi = [max(p[i] for p in pts) for i in range(3)]
        zs = [w["pos"][2] for w in B.wheels]
        seats = {k: (meta["clip"] if k == "seat" else "pillion" if meta["kind"] == "bike" else "passenger") for k in anchors}
        meta_all[vid] = dict(meta, id=vid, seats=seats, wheels=wheels, anchors=anchors, steer=("steer" if B.steer else None),
                             steering=("steering" if B.steering else None), glass=("glass" in B.parts),
                             size=[round(hi[i] - lo[i], 2) for i in range(3)], wheelbase=round(max(zs) - min(zs), 3),
                             verts=verts, tris=tris)
    return g, meta_all


def list_q(q):
    return [q.x, q.y, q.z, q.w]


def write_table(man):
    path = os.path.join(OUT, "CHARS.md")
    head_txt = open(path).read().split("## Contents")[0] if os.path.exists(path) else "# Characters and drivable vehicles\n\n"
    out = [f"## Contents (mirrors chars.json; total {man['total_bytes'] / 1024:.0f} kB)\n",
           "\n### Characters\n\n| id | body | role | scale | tris LOD0 / LOD1 / LOD2 | hair | hat | default props | note |\n|---|---|---|---|---|---|---|---|---|"]
    for k, c in man["characters"].items():
        out.append(f"| `{k}` | {c['body']} | {c['role']} | {c['scale']} | {c['tris']} / {c['lod1_tris']} / {c['lod2_tris']} | {c['hair']}{' (swappable)' if c['swap_hair'] else ''} | {c['hat'] or '—'} | {', '.join(c['props']) or '—'} | {c['note']} |")
    out.append("\n### Clips\n\n| clip | s | loop | speed m/s | props | ground |\n|---|---|---|---|---|---|")
    for k, c in man["clips"].items():
        out.append(f"| `{k}` | {c['duration']} | yes | {c.get('speed', '—')} | {', '.join(c.get('props', [])) or '—'} | {c['ground']} |")
    out.append("\n### Vehicles\n\n| id | kind | size x×y×z m | wheelbase | wheels | seats | tris | note |\n|---|---|---|---|---|---|---|---|")
    for k, v in man["vehicles"].items():
        out.append(f"| `{k}` | {v['kind']} | {'×'.join(f'{x:.2f}' for x in v['size'])} | {v['wheelbase']} | {len(v['wheels'])} | {', '.join(v['anchors'])} | {v['tris']} | {v['note']} |")
    out.append("\n### Hair (swappable, per player body)\n\n| id | body | style | tris |\n|---|---|---|---|")
    for k, h in man["hair"].items():
        out.append(f"| `{k}` | {h['body']} | {h['style']} | {h['tris']} |")
    out.append("\n### Props\n\n| id | bone | tris | note |\n|---|---|---|---|")
    for k, p in man["props"].items():
        out.append(f"| `{k}` | {p['bone']} | {p['tris']} | {p['note']} |")
    with open(path, "w") as f:
        f.write(head_txt + "\n".join(out) + "\n")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    os.makedirs(OUT, exist_ok=True)
    root = bpy.context.scene.collection
    gp, chars_meta, props_meta, clips_meta, hair_meta, gf, faces_meta = build_people(root)
    gv, veh_meta = build_vehicles(root)
    files = {}
    sys.path.insert(0, os.path.join(ROOT, "tools"))
    from chars_split import split, lazy_of  # the people stream in parts (per character, per LOD), each <= 200 kB gz
    files.update(split(gp.write(None), lazy=lazy_of({"clips": clips_meta, "props": props_meta})))
    for name, g in (("vehicles", gv), ("faces", gf)):
        raw = g.write(None)
        gz = gzip.compress(raw, 9, mtime=0)
        with open(os.path.join(OUT, f"{name}.glb.gz"), "wb") as f:
            f.write(gz)
        files[name] = {"file": f"{name}.glb.gz", "bytes": len(gz), "glb_bytes": len(raw)}
        print(f"{name}: glb {len(raw)} B, gz {len(gz)} B")
    man = {
        "version": 2,
        "source": "tools/blender/chars.py + humans.py: bodies from MakeHuman 1.x (CC0, commit " + HU.mh.PIN[:10] + "); clothes, hair, props, vehicles and motion made in code (no third-party motion data)",
        "format": "gzip of a GLB (KHR_mesh_quantization); people (tools/chars_split.py: people-base = skeleton, clips, props, LOD2; people-lod1; people-<id> = one LOD0; people-hair-<body>; each with its own copy of the skeleton): one skeleton, skinned figures (LOD0 + LOD1, up to 4 bones per vertex, COLOR_0 alpha = tint / 4), swappable hair meshes, props and hats, clips; vehicles: pivots + anchors",
        "files": files,
        "total_bytes": sum(f["bytes"] for k, f in files.items() if k != "faces"),  # (faces: the "f" tier, counted with it)
        "faces": faces_meta,
        "bones": [b for b, _, _ in BONES],
        "bones_rest": {b: list(p) for b, _, p in BONES},
        "rig": {"leg": list(LEG), "arm": list(ARM), "ankle": ANKLE, "hip": REST["hips"].y, "grip": GRIP, "seat_hip": SEAT_HIP, "head_top": round(HEAD_TOP, 4)},
        "skins": SKINS, "hairs": HAIRS, "hats": HATS, "hair": hair_meta,
        "layouts": {"bike": BIKE, "car": CAR, "stool": STOOL},
        "characters": chars_meta, "clips": clips_meta, "props": props_meta, "vehicles": veh_meta,
    }
    with open(os.path.join(OUT, "chars.json"), "w") as f:
        json.dump(man, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_table(man)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "tools", "blender", "chars.blend"), compress=True)
    print("total gz bytes", man["total_bytes"])


main()
