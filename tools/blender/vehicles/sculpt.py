"""Vehicle bodies by recipe: numbers in, a smooth solid out. No scan, no generated shape, no picture is read.

A part is a distance function over points (metres; x to the vehicle's left, y up, z to the front, 0 = the middle of the wheelbase): negative
inside. It is put together from a few forms, each drawn as an outline in one view with a thickness that varies over it:
    out(view, points)             a drawn outline; (a, b, 1) is a corner, any other point is passed smoothly
    height(view, [(a, b, h)])     a smooth height over a view through a few given numbers
    slab(outline, high, low, r)   what lies within the outline and between the heights, edges rounded by r (low None: the same on both sides of x = 0)
    tube(points, radius)          joint(a, b, r): one body with a hollow of radius r between; less(a, b, r): a without b; both(a, b, r)
    sink(f, outline, deep, soft)  the surface pushed in within an outline: lamps, grilles; fold: from a crease along it
    strip(line, wide)             a panel gap: an outline for the material "gap"
`mesh` gives the triangles; `view` draws a picture straight from the numbers (no Blender), for the eye:
    python tools/blender/vehicles/bodies.py honda_vision out.png
"""
from __future__ import annotations
import math, sys
import numpy as np
A3 = np.array
VIEW = {"side": (2, 1), "front": (0, 1), "top": (2, 0)}
STEP = .004  # of the tables the outlines and heights are read from

def sdf(P, poly):
    """Distance to a drawn outline, negative inside."""
    p = np.asarray(poly, float); a, b = p, np.roll(p, -1, 0); best = np.full(len(P), 9.0); inside = np.zeros(len(P), bool)
    for (ax, ay), (bx, by) in zip(a, b):
        e = A3([bx - ax, by - ay]); w = P - [ax, ay]; t = np.clip(w @ e / max(e @ e, 1e-12), 0, 1); best = np.minimum(best, np.linalg.norm(w - t[:, None] * e, axis=1))
        c = (ay > P[:, 1]) != (by > P[:, 1])
        with np.errstate(divide="ignore", invalid="ignore"): inside ^= c & (P[:, 0] < (bx - ax) * (P[:, 1] - ay) / ((by - ay) or 1e-12) + ax)
    return np.where(inside, -best, best)

def field(v, n, r):
    """How far each point is from inside region r {on, poly, mirror, grow, x, y, z, ax: [from, to], n: [axis, least]}; or {fn}: the distance itself."""
    if "fn" in r: return r["fn"](v)
    a, b = VIEW[r["on"]]; P = v[:, [a, b]].copy(); d = sdf(P, r["poly"])
    if r.get("mirror"): P[:, 0 if a == 0 else 1] *= -1; d = np.minimum(d, sdf(P, r["poly"]))
    d = d - r.get("grow", 0); no = np.zeros(len(v), bool)
    for k, c in (("x", 0), ("y", 1), ("z", 2)):
        if k in r: no |= (v[:, c] < r[k][0]) | (v[:, c] > r[k][1])
    if "ax" in r: no |= (np.abs(v[:, 0]) < r["ax"][0]) | (np.abs(v[:, 0]) > r["ax"][1])
    if "n" in r: no |= n[:, r["n"][0]] * np.sign(r["n"][1]) < abs(r["n"][1])
    return np.where(no, np.maximum(d, 0.02), d)

def curve(pts, closed=True, n=7):
    """The drawn points joined smoothly (Catmull-Rom, chord length to the half), straight into and out of the ones marked as corners."""
    p = A3([q[:2] for q in pts], float); c = [len(q) > 2 and bool(q[2]) for q in pts]; N = len(p); out = []
    for i in range(N if closed else N - 1):
        a, b = p[i], p[(i + 1) % N]; o = a if c[i] or not closed and not i else p[i - 1]; e = b if c[(i + 1) % N] or not closed and i == N - 2 else p[(i + 2) % N]
        if (o == a).all() and (e == b).all(): out.append(a); continue
        L = [max(np.linalg.norm(y - x), 1e-9) ** .5 for x, y in ((o, a), (a, b), (b, e))]; m0 = (b - a) if (o == a).all() else ((a - o) / L[0] - (b - o) / (L[0] + L[1]) + (b - a) / L[1]) * L[1]; m1 = (b - a) if (e == b).all() else ((b - a) / L[1] - (e - a) / (L[1] + L[2]) + (e - b) / L[2]) * L[1]
        for k in range(n): t = k / n; out.append((2 * t**3 - 3 * t**2 + 1) * a + (t**3 - 2 * t**2 + t) * m0 + (3 * t**2 - 2 * t**3) * b + (t**3 - t**2) * m1)
    return A3(out if closed else [*out, p[-1]])

class Table:
    """A function of one view, read from a grid."""
    def __init__(self, view, f, box):
        self.ax, (a0, a1, b0, b1) = VIEW[view], box; self.o = A3([a0, b0]); self.n = A3([int((a1 - a0) / STEP) + 2, int((b1 - b0) / STEP) + 2]); g = np.stack(np.meshgrid(*[o + STEP * np.arange(n) for o, n in zip(self.o, self.n)], indexing="ij"), -1).reshape(-1, 2); self.v = f(g).reshape(self.n).astype(np.float32)
        s = np.gradient(self.v, STEP); self.s = (1 / np.sqrt(1 + s[0] ** 2 + s[1] ** 2)).astype(np.float32)
    def __call__(self, P, what="v"):
        q = (P[:, list(self.ax)] - self.o) / STEP; c = np.clip(q, 0, self.n - 1.001); i = c.astype(int); t = c - i; T = getattr(self, what); u, w = t[:, 0], t[:, 1]; i, j = i[:, 0], i[:, 1]
        r = (T[i, j] * (1 - w) + T[i, j + 1] * w) * (1 - u) + (T[i + 1, j] * (1 - w) + T[i + 1, j + 1] * w) * u
        return r if what != "v" else r + np.linalg.norm((q - c) * STEP, axis=1)
BOX = {"side": (-1.15, 1.05, -.02, 1.35), "front": (-.5, .5, -.02, 1.35), "top": (-1.15, 1.05, -.5, .5)}
CAR = {"side": (-2.6, 2.6, -.02, 1.8), "front": (-1.1, 1.1, -.02, 1.8), "top": (-2.6, 2.6, -1.1, 1.1)}

def out(view, pts, box=None): p = curve(pts); return Table(view, lambda g: sdf(g, p), box or BOX[view])

def height(view, ctl, box=None, even=False):
    """Thin plate through the given heights (even: the same at -a, for views where a is x)."""
    c = A3(ctl, float); c = np.concatenate([c, c[c[:, 0] > 1e-6] * [-1, 1, 1]]) if even else c; k = lambda d: np.where(d > 0, d * d * np.log(np.maximum(d, 1e-9)), 0)
    D = np.linalg.norm(c[:, None, :2] - c[None, :, :2], axis=2); n = len(c); Q = np.concatenate([np.ones((n, 1)), c[:, :2]], 1); M = np.block([[k(D) + 1e-5 * np.eye(n), Q], [Q.T, np.zeros((3, 3))]]); w = np.linalg.solve(M, np.append(c[:, 2], [0, 0, 0]))
    def f(g):
        r = w[n] + g @ w[n + 1:]
        for i in range(n): r = r + w[i] * k(np.linalg.norm(g - c[i, :2], axis=1))
        return r
    return Table(view, f, box or BOX[view])

both = lambda a, b, r=1e-6: np.minimum(-r, np.maximum(a, b)) + np.hypot(np.maximum(r + a, 0), np.maximum(r + b, 0))
joint = lambda a, b, r=1e-6: np.maximum(r, np.minimum(a, b)) - np.hypot(np.maximum(r - a, 0), np.maximum(r - b, 0))
less = lambda a, b, r=1e-6: both(a, -b, r)

def slab(P, o, high, low=None, r=.01):
    k = 3 - sum(o.ax); c = P[:, k]; d = (np.abs(c) if low is None else c) - (high(P) if callable(high) else high); d = d * (high(P, "s") if callable(high) else 1)
    if low is not None: e = (low(P) if callable(low) else low) - c; d = np.maximum(d, e * (low(P, "s") if callable(low) else 1))
    return both(o(P), d, r)

def tube(P, pts, r, squash=None):
    """Capsules along points; r: one radius or one a point; squash: (axis, factor), thinner that way."""
    p = A3(pts, float); r = np.broadcast_to(r, len(p)).astype(float); Q = P
    if squash: s = np.ones(3); s[squash[0]] = 1 / squash[1]; Q, p = P * s, p * s
    d = np.full(len(P), 9.)
    for a, b, x, y in zip(p, p[1:], r, r[1:]): e = b - a; w = Q - a; t = np.clip(w @ e / max(e @ e, 1e-12), 0, 1); d = np.minimum(d, np.linalg.norm(w - t[:, None] * e, axis=1) - x - (y - x) * t)
    return d * (min(squash[1], 1) if squash else 1)

def disc(P, at, R, half, r=.004): return both(np.hypot(P[:, 1] - at[1], P[:, 2] - at[2]) - R, np.abs(P[:, 0] - at[0]) - half, r)
def ball(P, at, size): q = (P - at) / size; k = np.linalg.norm(q, axis=1); return (k - 1) * min(size)
def box(P, at, half, r=.006): q = np.abs(P - at) - A3(half) + r; return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - r
def sink(f, d, deep, soft=.003): t = np.clip(.5 - d / soft, 0, 1); return f + deep * t * t * (3 - 2 * t)
def fold(f, d, deep, soft=.05): t = np.clip((np.sqrt(d * d + 1.4e-4) - d) / 2 / soft, 0, 1); return f + deep * t * (2 - t)  # (a crease along the outline, the surface behind it `deep` lower)
def strip(pts, w, n=4):
    """The outline of a drawn line w wide: a panel gap, drawn dark (4 mm are too narrow for the grid)."""
    p = curve(pts, False, n); d = unit(np.gradient(p, axis=0)); s = np.stack([-d[:, 1], d[:, 0]], 1) * w / 2; return np.concatenate([p + s, (p - s)[::-1]])
mir = lambda P: np.concatenate([np.abs(P[:, :1]), P[:, 1:]], 1)

def grad(f, P, h=.0008): return np.stack([f(P + e) - f(P - e) for e in np.eye(3) * h], 1) / (2 * h)
def unit(v): return v / np.maximum(np.linalg.norm(v, axis=1), 1e-9)[:, None]

def mesh(f, lo, hi, h=.005):
    """Surface nets on a grid h wide, each point then moved onto the surface itself -> v, f."""
    n = np.ceil((A3(hi) - lo) / h).astype(int) + 1; lo = A3(lo, float); B = 4; m = n // B + 2; grid = lambda o, s, k: o + s * np.stack(np.meshgrid(*[np.arange(x) for x in k], indexing="ij"), -1).reshape(-1, 3)
    c = f(grid(lo, h * B, m)).reshape(m); near = np.abs(c) < h * B * 1.6; cell = np.zeros(m - 1, bool)  # (only where the surface is near is the fine grid worked out)
    for d in np.ndindex(2, 2, 2): cell |= near[tuple(slice(x, x + k - 1) for x, k in zip(d, m))]
    k = np.argwhere(cell); i, j = np.maximum(k.min(0) - 1, 0), np.minimum(k.max(0) + 3, m); lo = lo + i * h * B; c = c[tuple(map(slice, i, j))]; cell = cell[tuple(map(slice, i, j - 1))]; m = A3(c.shape)  # (the rest of the box is empty)
    F = np.repeat(np.repeat(np.repeat(np.sign(c), B, 0), B, 1), B, 2)[tuple(slice(0, (k - 1) * B + 1) for k in m)].astype(np.float32); M = np.zeros(F.shape, bool); r = np.repeat(np.repeat(np.repeat(cell, B, 0), B, 1), B, 2)
    for d in np.ndindex(2, 2, 2): M[tuple(slice(x, x + k) for x, k in zip(d, r.shape))] |= r
    at = np.argwhere(M)
    for i in range(0, len(at), 400000): q = at[i:i + 400000]; F[tuple(q.T)] = f(lo + q * h)
    s = F < 0; S = [F.shape[k] - 1 for k in range(3)]; count = np.zeros(S, np.int8); summ = np.zeros((*S, 3), np.float32); hit = np.zeros(S, np.int8)
    for ax in range(3):
        for d in np.ndindex(2, 2):
            i = [0, 0, 0]; i[(ax + 1) % 3], i[(ax + 2) % 3] = d; j = i.copy(); j[ax] = 1; a = F[tuple(slice(x, x + k) for x, k in zip(i, S))]; b = F[tuple(slice(x, x + k) for x, k in zip(j, S))]; k = (a < 0) != (b < 0); t = np.where(k, a / np.where(k, a - b, 1), 0); hit += k
            for q in range(3): summ[..., q] += k * (t if q == ax else i[q])
    ix = np.full(S, -1); k = hit > 0; ix[k] = np.arange(k.sum()); v = lo + h * (np.argwhere(k) + summ[k] / hit[k][:, None]); Q = []
    for ax in range(3):
        e = np.argwhere(np.diff(s, axis=ax)); b, c = (ax + 1) % 3, (ax + 2) % 3; e = e[(e[:, b] > 0) & (e[:, c] > 0) & (e[:, b] < S[b]) & (e[:, c] < S[c])]; w = []
        for x, y in ((1, 1), (0, 1), (0, 0), (1, 0)): g = e.copy(); g[:, b] -= x; g[:, c] -= y; w.append(ix[tuple(g.T)])
        q = np.stack(w, 1); flip = ~s[tuple(e.T)]; q[flip] = q[flip][:, ::-1]; Q.append(q)
    for _ in range(4): d = f(v); g = grad(f, v); v = v - np.clip(d / np.maximum((g * g).sum(1), .3), -h, h)[:, None] * g * .8
    q = np.concatenate(Q); short = np.linalg.norm(v[q[:, 0]] - v[q[:, 2]], axis=1) < np.linalg.norm(v[q[:, 1]] - v[q[:, 3]], axis=1)
    return v, np.concatenate([q[short][:, [0, 1, 2]], q[short][:, [0, 2, 3]], q[~short][:, [0, 1, 3]], q[~short][:, [1, 2, 3]]])

# materials: sRGB colour, roughness, metal, tint (1: takes the owner's paint), lamp (1 head, 2 tail, 3 indicator)
MAT = {
    "paint": ((255, 255, 255), .26, 0, 1, 0), "plastic": ((33, 34, 37), .58, 0, 0, 0), "gloss": ((20, 21, 23), .22, 0, 0, 0), "seat": ((104, 73, 60), .62, 0, 0, 0), "vinyl": ((38, 34, 33), .6, 0, 0, 0), "tyre": ((27, 27, 28), .88, 0, 0, 0),
    "rim": ((36, 37, 40), .38, .55, 0, 0), "rim_silver": ((176, 178, 182), .3, .6, 0, 0), "alu": ((168, 171, 176), .38, .85, 0, 0), "steel_dark": ((52, 54, 58), .45, .6, 0, 0), "alu_dark": ((78, 80, 84), .45, .7, 0, 0), "satin": ((186, 188, 192), .34, .75, 0, 0), "steel": ((176, 178, 182), .28, .95, 0, 0), "exhaust": ((30, 31, 33), .42, .5, 0, 0),
    "lens": ((206, 214, 222), .1, .35, 0, 1), "amber": ((226, 128, 52), .16, 0, 0, 3), "clear": ((196, 202, 208), .12, .3, 0, 0), "red": ((150, 14, 18), .16, 0, 0, 2), "glass": ((34, 42, 48), .06, .1, 0, 0), "mirror": ((214, 222, 230), .05, 1, 0, 0), "dash": ((24, 28, 34), .12, 0, 0, 0), "gap": ((12, 12, 13), .9, 0, 0, 0),
}

ZONES = {"body": 1, "second": 2, "rims": 3, "seat": 4}  # what a workshop paints: by the material it is made of
zone = lambda m: 1 if m == "paint" else 2 if m == "paint2" else 3 if m.startswith("rim") else 4 if m == "seat" else 0

# --- a look at it ---------------------------------------------------------------------------------------------------------------------
def view(parts, colours, cams, lo, hi, h=.004, size=(960, 720), fov=21, paint=(.86, .87, .88)):
    """The parts {name: (f, [(material, region)…], material)} from each camera (from, at): their surface as a cloud of small tiles, in flat daylight with a sky and a ground in the gloss."""
    V, N, C = [], [], []
    for n, (f, R, base, *_r) in parts.items():
        v, q = mesh(f, lo, hi, h); g = unit(grad(f, v)); v = np.concatenate([v, v[q].mean(1)]); g = np.concatenate([g, unit(g[q].sum(1))]); m = np.full(len(v), base, dtype="U12")
        for a, r in R: m[field(v, g, r) < 0] = a
        k, ix = np.unique(m, return_inverse=True); c = A3([paint if a == "paint" else A3(colours[a][0]) / 255 for a in k], float)[ix] ** 2.2; V.append(v); N.append(g); C.append(np.concatenate([c, A3([colours[a][1:3] for a in k], float)[ix]], 1))
    V, N, C = (np.concatenate(x) for x in (V, N, C)); W, H = size; S = 2; sun = unit(A3([[.45, .8, .4]]))[0]; pics = []
    for cam, look in cams:
        cam, look = A3(cam, float), A3(look, float); z = unit((look - cam)[None])[0]; x = unit(np.cross(z, [0, 1, 0])[None])[0]; y = np.cross(x, z); p = V - cam; d = p @ z; k = S * H / 2 / math.tan(math.radians(fov / 2)); see = (N * p).sum(1) < 0; r = int(math.ceil(k * h / d.min() / 2)); i = np.flatnonzero(see); u = np.round(S * W / 2 + k * (p[i] @ x) / d[i]).astype(int); w = np.round(S * H / 2 - k * (p[i] @ y) / d[i]).astype(int); Z = np.full((S * H, S * W), 1e9); I = np.full((S * H, S * W), -1); o = np.argsort(-d[i])
        i, u, w = i[o], u[o], w[o]
        for a in range(-r, r + 1):
            for b in range(-r, r + 1): X, Y = np.clip(u + a, 0, S * W - 1), np.clip(w + b, 0, S * H - 1); T = np.full_like(I, -1); T[Y, X] = i; g = (T >= 0) & (d[T] + .0015 * (a * a + b * b) < Z); Z[g] = (d[T] + .0015 * (a * a + b * b))[g]; I[g] = T[g]
        g = I >= 0; q = I[g]; e = unit(p[q]); n = N[q]; rf = e - 2 * (e * n).sum(1)[:, None] * n; c, ro, me = C[q, :3], C[q, 3], C[q, 4]; env = np.where(rf[:, 1] > 0, .55 + .45 * rf[:, 1], .16)[:, None] * [.93, .97, 1.]; fr = .04 + .96 * (1 - np.clip(-(e * n).sum(1), 0, 1)) ** 5; lam = 1.25 * np.maximum(n @ sun, 0) + .40 + .28 * n[:, 1]
        img = np.tile(A3([.72, .76, .80]), (S * H, S * W, 1)); img[g] = np.clip(c * (lam * (1 - .8 * me))[:, None] + env * ((fr * (1 - ro))[:, None] + c * me[:, None]) + (np.maximum(rf @ sun, 0) ** (2 / np.maximum(ro, .1) ** 2.2) * (1.2 - ro) * .5)[:, None], 0, 1) ** (1 / 2.2); pics.append((img.reshape(H, S, W, S, 3).mean((1, 3)) * 255).astype(np.uint8))
    return np.concatenate(pics, 1)
