"""The yellow dog's shape: python dog.py SOURCE.glb OUT.blend  (Blender's python module bpy, scipy, scikit-image)

The body is the measured one of our own sheet model (dog_skin.glb), one half of it mirrored, at 48 cm to the withers. The head and neck are built
here from measures: that model's eyes were painted smears, its ears had holes and its lip was torn. Everything is one distance field, so the skin is
closed by construction. Metres, z up, the muzzle to -y, as Blender's glTF export wants it.

The mouth is OPEN in the rest shape and the lids are up: the motions close them (a jaw modelled shut cannot be opened later).
"""
import math
import sys

import numpy as np

K, FLOOR = .765, -.447  # source units to metres (withers at 0.627 units = 0.48 m), the source's floor
HALF = 1  # which half of the source is used: 1 = x > 0
H0, PITCH = np.array([0, -.300, .553]), math.radians(14)  # the head's origin, between the eyes; how far the skull looks down
VOX = .002
MUZ, CHIN = ((.0325, .0310), (.0205, .0225)), ((.0285, .0165), (.0158, .0112))  # the muzzle's and the lower jaw's (half width, half height), behind and in front
GAP = ((0, -.012, -.0385), (0, .080, -.0625), (.0215, .0045), (.034, .0205))  # the hollow of the open mouth
JAW, OPEN = np.array([-.052, -.026]), math.radians(20)  # the jaw's hinge (forward, up) in the head's frame, how far it stands open
SLIT = (.70, -.70, -.40)  # the way a lid's slit runs, to the outer corner
EYE, REYE = np.array([.0295, .0015, .0115]), .0105  # one eye in the head's frame (x, forward, up); its radius


def smin(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def ell(P, c, r):
    """Roughly the distance to an ellipsoid."""
    r = np.asarray(r, np.float32)
    q = (P - np.asarray(c, np.float32)) / r
    n = np.sqrt((q * q).sum(-1))
    return n * (n - 1) / np.maximum(np.sqrt(((q / r) ** 2).sum(-1)), 1e-6)


def cone(P, a, b, ra, rb):
    """A limb between a and b whose section is an ellipse: ra, rb = (half width in x, half depth) at the ends; round ends."""
    a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
    L = np.linalg.norm(b - a)
    d = (b - a) / L
    t = np.clip(((P - a) @ d) / L, 0, 1)
    q = P - a - t[..., None] * (d * L)
    rx, rz = ra[0] + (rb[0] - ra[0]) * t, ra[1] + (rb[1] - ra[1]) * t
    n = np.sqrt((q[..., 0] / rx) ** 2 + (q[..., 1] ** 2 + q[..., 2] ** 2) / rz ** 2)
    return (n - 1) * np.minimum(rx, rz)


def headframe(P, fold=True):
    """World to the head's frame: (|x|, forward, up)."""
    q = P - H0.astype(np.float32)
    c, s = math.cos(PITCH), math.sin(PITCH)
    f, z = -q[..., 1], q[..., 2]
    return np.stack([np.abs(q[..., 0]) if fold else q[..., 0], f * c - z * s, f * s + z * c], -1).astype(np.float32)


def world(h):
    """The head's frame to the world."""
    h = np.asarray(h, float)
    c, s = math.cos(PITCH), math.sin(PITCH)
    return np.stack([h[..., 0], -(h[..., 1] * c + h[..., 2] * s), -h[..., 1] * s + h[..., 2] * c], -1) + H0


def shut(h):
    """Where a point of the open jaw stands when the mouth is shut."""
    c, s = math.cos(OPEN), math.sin(OPEN)
    f, z = h[..., 1] - JAW[0], h[..., 2] - JAW[1]
    return np.stack([h[..., 0], JAW[0] + f * c - z * s, JAW[1] + f * s + z * c], -1)


def ear(h):
    """A pricked ear: a thin cup, 8 cm high, opening forward and a little out, rounded at the tip."""
    o, up, out = np.array([.031, -.050, .034]), np.array([.30, -.10, .95]), np.array([.45, .90, 0])
    up = up / np.linalg.norm(up)
    n = out - up * (out @ up)  # the way the cup looks
    n /= np.linalg.norm(n)
    a = np.cross(n, up)
    q = h - o.astype(np.float32)
    A, U, N = (q @ w.astype(np.float32) for w in (a, up, n))
    t = np.clip(U / .082, 0, 1)
    w = .0285 * np.sqrt(np.clip(1 - t ** 1.7, 0, 1)) * (1 + .12 * np.sin(np.pi * t)) + .001
    cup = -.020 * (1 - .6 * t) * (1 - np.clip(np.abs(A) / w, 0, 1) ** 2) - .006 * t * t
    sheet = np.abs(N - cup) * .8 - (.0037 - .0010 * t)
    return smax(smax(sheet, (np.abs(A) - w) * .8, .004), np.maximum(U - .082, -.012 - U), .003)


def eyeframe(h):
    """(along the lids to the outer corner, across them upward, outward), and the distance to the eye's middle"""
    e = h - EYE.astype(np.float32)
    d = np.array([.70, .70, .12])
    d /= np.linalg.norm(d)
    s = np.array(SLIT)
    s -= d * (s @ d)
    s /= np.linalg.norm(s)
    u = np.cross(d, s)
    u *= np.sign(u[2])
    return e @ s.astype(np.float32), e @ u.astype(np.float32), e @ d.astype(np.float32), np.sqrt((e * e).sum(-1))


def head(P):
    h = headframe(P)
    d = ell(h, (0, -.050, .010), (.047, .064, .043))  # the skull
    d = smin(d, ell(h, (.031, -.040, -.018), (.025, .043, .029)), .018)  # cheeks
    d = smin(d, ell(h, (.0225, -.012, .0265), (.012, .014, .0036)), .014)  # brows
    d = smin(d, cone(h, (0, -.012, -.013), (0, .060, -.0185), MUZ[0], MUZ[1]), .016)  # the muzzle
    d = smin(d, cone(h, (.011, .040, -.029), (.010, .066, -.030), (.0110, .0095), (.0100, .0085)), .009)  # the lips' pads
    d = smin(d, ell(h, (0, .076, -.0125), (.0115, .0085, .0088)), .005)  # the nose's leather
    d = smax(d, -ell(h, (.0062, .0838, -.0125), (.0024, .004, .0026)), .001)  # nostrils
    j = shut(h)
    jaw = smin(cone(j, (0, -.045, -.046), (0, .054, -.0465), *CHIN), ell(j, (.026, -.05, -.036), (.011, .022, .018)), .014)
    gap = smax(cone(h, *GAP), -.005 - h[..., 1], .003)  # what lies between the jaws
    d = smax(smin(d, jaw, .007), -gap, .0025)
    d = smin(d, np.maximum(jaw + .001, j[..., 2] + .0405), .003)  # the jaw's floor stays under the hollow
    d = np.minimum(d, ell(j, (0, .010, -.0395), (.0125, .036, .0042)))  # the tongue
    s, u, n, ball = eyeframe(h)
    d = smin(d, ball - (REYE + .0036), .011)  # lids lie on the ball
    alm = np.sqrt(s * s + (np.abs(u - .0001) + .0054) ** 2) - .0113  # an almond 20 mm by 12 mm
    d = smax(d, -np.maximum(alm, -n), .0016)
    d = np.maximum(d, -(ball - (REYE + .0006)))  # the socket
    return smin(d, ear(h), .009)


def neck(P):
    d = cone(P, (0, -.115, .405), (0, -.226, .550), (.056, .078), (.0385, .047))
    d = smin(d, cone(P, (.016, -.180, .400), (.031, -.243, .518), (.018, .018), (.013, .013)), .018)  # the strap of muscle from the breast to behind the jaw
    return smin(d, cone(P, (0, -.205, .400), (0, -.262, .505), (.017, .015), (.016, .0135)), .014)  # the windpipe


PAWS = ((.063, -.176, 1.), (.083, .238, .94))  # (middle, where the shank comes down, size) of a fore and a hind paw
TOES = ((-.0158, .049), (-.0056, .057), (.0056, .057), (.0158, .049))  # four toes: aside, how far ahead of the shank


def paw(P, c):
    """Four toes with their knuckles, the pads, the foot above them."""
    x0, y0, k = c
    q = (P - np.array([x0, y0, 0], np.float32)) * np.array([1, -1, 1], np.float32) / k  # ahead is +
    d = np.full(P.shape[:-1], 1., np.float32)
    for x, f in TOES:
        t = smin(cone(q, (x * .72, .020, .0300), (x * .98, .036, .0225), (.0078, .0095), (.0084, .0098)), cone(q, (x * .98, .036, .0225), (x * 1.06, f - .009, .0098), (.0084, .0098), (.0080, .0085)), .004)
        d = smin(d, t, .0016)
    foot = smin(cone(q, (0, .000, .060), (0, .020, .0285), (.0130, .0125), (.0165, .0105)), cone(q, (0, -.002, .105), (0, .000, .060), (.0095, .0095), (.0125, .0120)), .01)
    d = smin(d, foot, .008)
    d = smin(d, ell(q, (0, .021, .0115), (.0140, .0135, .0108)), .005)  # the big pad
    return d * k


def ridge(P, a, b, w):
    """1 on the line a b seen from the side (y, z), fading over w to nothing"""
    a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
    q, d = P[..., 1:] - a, b - a
    t = np.clip(q @ d / (d @ d), 0, 1)
    return np.exp(-((q - t[..., None] * d) ** 2).sum(-1) / w ** 2)


def lean(P, S):
    """What lies under the skin of a lean village dog: shoulder blade, ribs, hollow flank, hip, the thigh's edge; legs without fat."""
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    side = np.clip((x - .018) / .022, 0, 1)
    S = S - side * (.0050 * ridge(P, (-.100, .452), (-.172, .362), .012) - .0040 * ridge(P, (-.066, .430), (-.118, .325), .016) - .0030 * ridge(P, (-.128, .455), (-.178, .400), .010))  # the blade's spine and the grooves beside it
    S = S - side * .0032 * ridge(P, (-.176, .345), (-.150, .275), .018)  # the shoulder's point, the upper arm
    rib = np.sin((y * .93 - z * .37 + .012) * 2 * np.pi / .0215)
    S = S - side * .0005 * rib * np.exp(-((y - .000) / .062) ** 4 - ((z - .335) / .058) ** 4)
    S = S + side * .0095 * np.exp(-((y - .118) / .034) ** 2 - ((z - .345) / .045) ** 2)  # the flank behind the ribs
    S = S + .013 * np.exp(-((y + .225) / .035) ** 2 - ((z - .335) / .050) ** 2)  # the breast bone: no prow
    S = S - side * .0035 * ridge(P, (.150, .452), (.185, .440), .012)  # the hip
    S = S + side * .0030 * ridge(P, (.170, .330), (.245, .300), .013)  # between the thigh's two muscles
    low = np.clip((.235 - z) / .03, 0, 1) * np.clip((z - .035) / .02, 0, 1)
    S = S + low * .0032 * np.where((y > .2) & (z > .13), .3, 1)
    return smin(S, cone(P, (.069, .258, .150), (.063, .226, .240), (.0065, .0075), (.012, .010)), .012)  # the hock's tendon


def source(V, F):
    """The measured body's half x >= 0 as a distance field: (x, y, z, the grid's points, values)."""
    from scipy import ndimage
    from scipy.spatial import cKDTree
    V = V * K
    V[:, 2] -= FLOOR * K
    T = V[(V[:, 2] > .29) & (V[:, 2] < .37) & (np.abs(V[:, 1]) < .17)]  # the trunk's own middle, along its length
    c = np.array([(y, (q.min() + q.max()) / 2) for y in np.arange(-.15, .16, .03) for q in [T[np.abs(T[:, 1] - y) < .015, 0]] if len(q) > 9])
    k = np.polyfit(c[:, 0], c[:, 1], 1)
    print("the trunk's middle, mm:", (c[:, 1] * 1000).round(1))
    V[:, 0] -= np.polyval(k, np.clip(V[:, 1], -.17, .17))
    t = (V[:, 1] > .20) & (V[:, 2] > .40)  # the tail is held a little to one side: each bit of it goes to the middle
    a = np.arctan2(V[t, 2] - .52, V[t, 1] - .28)
    b = np.linspace(-np.pi, np.pi, 41)
    i = np.digitize(a, b)
    m = np.array([np.mean([V[t, 0][i == q].min(), V[t, 0][i == q].max()]) if (i == q).sum() > 20 else np.nan for q in range(42)])
    ok = ~np.isnan(m)
    V[t, 0] -= np.interp(a, np.append(b, 4)[ok] - .08, ndimage.gaussian_filter1d(m[ok], 1.)) * np.clip((V[t, 1] - .20) / .05, 0, 1)
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])  # the source is a dense skin (a point every 2 mm): its faces' middles and normals say near and inside
    ok = np.linalg.norm(n, axis=1) > 1e-10
    mid, n = V[F[ok]].mean(1), n[ok] / np.linalg.norm(n[ok], axis=1, keepdims=True)
    tree = cKDTree(mid)

    def far(p):
        d, i = tree.query(p, 6, workers=4)
        plane = np.einsum("nkj,nkj->nk", p[:, None] - mid[i], n[i])
        s = np.sign(plane.sum(1))
        return np.where(d[:, 0] < .004, plane.mean(1), s * d[:, 0])
    st = .003
    gx, gy, gz = np.arange(0, .15, st), np.arange(-.43, .42, st), np.arange(-.02, .72, st)
    G = np.stack(np.meshgrid(gx * HALF, gy, gz, indexing="ij"), -1).astype(np.float32)
    D = np.stack([far(g.reshape(-1, 3)).reshape(g.shape[:2]) for g in G]).astype(np.float32)
    D = ndimage.gaussian_filter(D, .7, mode="nearest")
    x, y, z = np.arange(0, .13, VOX), np.arange(-.42, .40, VOX), np.arange(-.012, .70, VOX)
    P = np.stack(np.meshgrid(x, y, z, indexing="ij"), -1).astype(np.float32)
    o0 = np.array([0, gy[0], gz[0]])
    S = np.stack([ndimage.map_coordinates(D, ((p - o0) / st).transpose(2, 0, 1), order=1, mode="nearest") for p in P]).astype(np.float32)
    return x, y, z, P, S


def field(x, y, z, P, S):
    """The whole dog's half from the body's."""
    from scipy import ndimage
    a, b = P[..., 1] / K, P[..., 2] / K + FLOOR  # under the belly the male's skin fold goes: a smooth belly line, in source units
    line = np.interp(a, [-.05, .03, .12, .20, .27], [-.105, -.076, -.042, -.014, .000])
    w = np.clip((np.where(a < .10, .085, .050) - P[..., 0]) / .022, 0, 1) * np.clip((.085 - np.abs(a - .135) * K) / .03, 0, 1)
    S = S * (1 - w) + smax(S, (line - b) * K, .02) * w
    n, c = np.array([-.43, .90]), np.array([-.2226 * K, (.110 - FLOOR) * K])  # past this plane the source's turned head and folded neck are cut off
    S = smax(S, (P[..., 1] - c[0]) * n[0] + (P[..., 2] - c[1]) * n[1] - .004, .07)
    S = lean(P, S)
    for y0, z0, r0, sg in ((-.148, .252, .042, 2.2), (-.163, .098, .035, 1.6), (.245, .137, .030, 1.2)):  # elbow, wrist and hock: no spikes
        q = np.exp(-(((P[..., 1] - y0) ** 2 + (P[..., 2] - z0) ** 2) / r0 ** 2) ** 2)
        S = S + (ndimage.gaussian_filter(S, sg, mode="nearest") - S) * q
    S = smin(S, neck(P), .040)
    for c in PAWS:
        n_ = np.abs(P[..., 1] - c[1]) < .11
        S[n_] = np.where(P[n_][:, 2] < .17, smin(S[n_] + .04 * np.clip((.066 - P[n_][:, 2]) / .036, 0, 1) ** 1.5, paw(P[n_], c), .012), S[n_])
    near = (P[..., 1] < -.10) & (P[..., 2] > .36)
    hd = np.full(S.shape, 1., np.float32)
    hd[near] = head(P[near])
    e = (P[..., 2] > .585) & near  # the ears' edges are finer than the grid
    hd = np.where(e, ndimage.gaussian_filter(hd, .8), hd)
    return x, y, z, np.where(near, smin(S, hd, .020), S)


def main(src, out):
    import bpy
    import bmesh  # (it comes with bpy, after it)
    from scipy import ndimage
    from skimage import measure
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    o = next(o for o in bpy.context.scene.objects if o.type == "MESH")
    V = np.array([o.matrix_world @ v.co for v in o.data.vertices])
    o.data.calc_loop_triangles()
    x, y, z, S = field(*source(V, np.array([t.vertices[:] for t in o.data.loop_triangles])))
    full = np.concatenate([S[:0:-1], S])  # the other half
    mid = np.abs(np.arange(full.shape[0]) - (len(x) - 1))[:, None, None] < 4
    full = np.where(mid, ndimage.gaussian_filter1d(full, 1.2, axis=0), full)
    v, f, _, _ = measure.marching_cubes(full, 0, spacing=(VOX,) * 3)
    v += [-x[-1], y[0], z[0]]
    bpy.data.objects.remove(o)
    m = bpy.data.meshes.new("skin")
    m.from_pydata(v.tolist(), [], f.tolist())
    ob = bpy.data.objects.new("skin", m)
    bpy.context.scene.collection.objects.link(ob)
    b = bmesh.new()
    b.from_mesh(m)
    parts, seen = [], set()
    for a in b.verts:
        if a in seen:
            continue
        todo, part = [a], []
        seen.add(a)
        while todo:
            w = todo.pop()
            part.append(w)
            for k in (e.other_vert(w) for e in w.link_edges):
                if k not in seen:
                    seen.add(k)
                    todo.append(k)
        parts.append(part)
    parts.sort(key=len)
    print("islands", [len(p) for p in parts])
    bmesh.ops.delete(b, geom=[w for p in parts[:-1] for w in p], context="VERTS")
    if b.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(b, faces=b.faces)
    b.to_mesh(m)
    print("open edges", sum(not e.is_manifold for e in b.edges), "volume l", round(b.calc_volume() * 1000, 2))
    m.shade_smooth()
    bpy.ops.wm.save_as_mainfile(filepath=out)
    c = np.array([w.co for w in m.vertices])
    for q, f in (("front", c[:, 1] < -.05), ("hind", c[:, 1] > .05)):
        for h in (.03, .06, .10, .14, .18, .22, .25, .28):
            L = c[f & (c[:, 0] > .012) & (np.abs(c[:, 2] - h) < .004)]
            print(q, h, "x %.3f..%.3f  forward %.3f..%.3f" % (L[:, 0].min(), L[:, 0].max(), -L[:, 1].max(), -L[:, 1].min()) if len(L) else "-")
    print("box", c.min(0).round(3), c.max(0).round(3), "tris", len(m.polygons))


if __name__ == "__main__":
    main(*sys.argv[1:3])
