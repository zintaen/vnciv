"""What the heroes' surfaces look like: per material a function Canvas → (height m, colour sRGB, roughness, metalness,
alpha). Everything is drawn here in code (own work): the Đông Sơn drum bands and Lạc birds follow the general style of
the bronze age drums, copied from no single drum or photograph."""
import numpy as np
from geo_const import BROW, LID, LIPS, brow_at
from PIL import Image, ImageDraw
from scipy import ndimage as nd

TAU = 2 * np.pi
hexc = lambda h: np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])  # noqa: E731


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(shape, cell, seed, octaves=3):
    """Smooth value noise 0..1, first octave `cell` px wide (or a (rows, cols) pair)."""
    cy, cx = (cell, cell) if np.isscalar(cell) else cell; out = np.zeros(shape); tot = 0
    for o in range(octaves):
        r = np.random.default_rng(seed + o).random((int(shape[0] / max(cy, 1)) + 4, int(shape[1] / max(cx, 1)) + 4)); y = np.arange(shape[0]) / max(cy, 1) + 1; x = np.arange(shape[1]) / max(cx, 1) + 1
        out += nd.map_coordinates(r, np.meshgrid(y, x, indexing="ij"), order=1 if max(cy, cx) < 3 else 3, mode="nearest") * 0.5 ** o; tot += 0.5 ** o; cy /= 2; cx /= 2
    return np.clip(out / tot, 0, 1)


def lay(base, col, k):
    return base * (1 - k[..., None]) + np.asarray(col) * k[..., None]


class Canvas:
    """The material's texels: P (rest place), N, ao, which part each belongs to, and masks the mesh carried."""
    def __init__(s, n, P, N, ao, pid, lab, masks, D, hid):
        s.n, s.P, s.N, s.occ, s.pid, s.lab, s.m, s.D, s.hid, s.ao = n, P, N, ao, pid, lab, masks, D, hid, None
        s.px = None

    def on(s, name):
        return np.isin(s.pid, np.nonzero(s.lab == name)[0])


class Sheet:
    """Supersampled line drawing: `with` coordinates in px of the finished sheet."""
    def __init__(s, w, h, k=4):
        s.k, s.w, s.h = k, w, h; s.im = Image.new("L", (w * k, h * k), 0); s.d = ImageDraw.Draw(s.im)

    def poly(s, p, v=255):
        s.d.polygon([(x * s.k, y * s.k) for x, y in p], fill=v)

    def line(s, p, w, v=255):
        s.d.line([(x * s.k, y * s.k) for x, y in p], fill=v, width=max(1, round(w * s.k)), joint="curve")

    def ring(s, x, y, r, w, v=255):
        k = s.k; s.d.ellipse([(x - r - w / 2) * k, (y - r - w / 2) * k, (x + r + w / 2) * k, (y + r + w / 2) * k], outline=v, width=max(1, round(w * k)))

    def dot(s, x, y, r, v=255):
        k = s.k; s.d.ellipse([(x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k], fill=v)

    def get(s):
        return np.asarray(s.im.resize((s.w, s.h), Image.LANCZOS), float) / 255


# ---------------------------------------------------------------------------------------------------- Đông Sơn motifs
LAC = [(1.0, .02), (.62, .085), (.55, .2), (.45, .25), (.44, .1), (.3, .07), (.16, .09), (.02, .36), (-.14, .6), (-.27, .58), (-.16, .32), (-.1, .08), (-.45, .1), (-1.0, .24), (-.94, .1), (-1.02, .03), (-.92, -.05),
       (-.5, -.04), (-.12, -.05), (-.22, -.24), (-.36, -.44), (-.24, -.48), (-.02, -.28), (.12, -.07), (.3, -.045), (.5, -.06), (.62, -.03)]


def lac(d, x, y, size, ang=0.0, flip=1):
    """A flying Lạc bird: long beak, crest, swept wings, long tail; eye and feathers cut back in."""
    ca, sa = np.cos(ang), np.sin(ang); at = lambda p: (x + size * (p[0] * flip * ca + p[1] * sa), y + size * (p[0] * flip * sa - p[1] * ca))  # noqa: E731
    d.poly([at(p) for p in LAC]); w = max(size * 0.035, 0.7)
    for a, b in (((-.02, .12), (-.2, .56)), ((.05, .12), (-.1, .5)), ((-.03, -.08), (-.3, -.44)), ((-.2, .03), (-.95, .06)), ((-.35, .06), (-.95, .16))):
        d.line([at(a), at(b)], w, 0)
    d.dot(*at((.5, .035)), size * 0.045, 0)


def drum(R, birds=8, fine=True):
    """The drum face, radius R px: (raised lines 0..1, star dome 0..1), size 2R+1."""
    n = 2 * int(R) + 1; d = Sheet(n, n, 4); c = n / 2; at = lambda r, a: (c + r * R * np.sin(a), c - r * R * np.cos(a))  # noqa: E731
    lw = max(R * 0.007, 1.0); ring = lambda r, w=1.0: d.ring(c, c, r * R, lw * w)  # noqa: E731
    k = 14
    for i in range(k):  # between the rays: nested chevrons and a dot
        a = (i + .5) * TAU / k
        for q in ((.20, .285), (.235, .295)) if fine else ():
            d.line([at(q[1], a - .13), at(q[0], a), at(q[1], a + .13)], lw)
    for r in (.315, .335, .40, .415, .465, .48, .735, .75, .80, .815, .875, .89):
        ring(r)
    m = 36 if fine else 24
    for i in range(m):  # circles with a dot, joined by slanting strokes
        a = i * TAU / m; d.ring(*at(.3675, a), R * .021, lw); d.dot(*at(.3675, a), R * .007)
        d.line([at(.3465, a + .35 * TAU / m), at(.3885, a + .65 * TAU / m)], lw)
    m = 52
    for i in range(m):
        a = i * TAU / m; d.ring(*at(.845, a), R * .02, lw); d.dot(*at(.845, a), R * .007); d.line([at(.826, a + .35 * TAU / m), at(.864, a + .65 * TAU / m)], lw)
    for lo, hi, m in ((.425, .455, 96), (.76, .79, 150)):
        for i in range(m):
            d.line([at(lo, i * TAU / m), at(hi, i * TAU / m)], lw * .9)
    for i in range(birds):
        a = i * TAU / birds; x, y = at(.605, a); lac(d, x, y, R * .175, a + np.pi, 1); q = a + .5 * TAU / birds; d.ring(*at(.69, q), R * .014, lw); d.ring(*at(.525, q), R * .014, lw)
    m = 72
    for i in range(m):  # saw teeth outside
        a = i * TAU / m; d.poly([at(.90, a - .45 * TAU / m), at(.90, a + .45 * TAU / m), at(.95, a)])
    lines = d.get()
    yy, xx = np.mgrid[0:n, 0:n] - (n - 1) / 2; r = np.hypot(xx, yy) / R; a = np.arctan2(xx, -yy); f = np.abs((a / TAU * k + .5) % 1 - .5) * 2  # 0 on a ray's axis
    edge = .105 + .195 * (1 - np.clip(f / .62, 0, 1)); star = np.where(f < .62, np.clip((edge - r) / .05, 0, 1), 0) * (0.65 + 0.35 * (1 - f)); star = np.maximum(star, np.clip((.11 - r) / .02, 0, 1) * (.75 + .6 * np.sqrt(np.clip(1 - (r / .11) ** 2, 0, 1))))
    return np.where(r < 1, lines, 0), np.where(r < .31, star, 0)


def boat(w, h):
    """A long boat with feathered rowers (the drums' sides carry them)."""
    d = Sheet(w, h, 4); X = lambda t: t * w; Y = lambda t: t * h  # noqa: E731
    t = np.linspace(0, 1, 40); top = .70 + .10 * np.sin(np.pi * t) - .34 * np.abs(2 * t - 1) ** 5; bot = top + .17 * np.sin(np.pi * t) ** .6 + .015
    d.poly([(X(a), Y(b)) for a, b in zip(t, top)] + [(X(a), Y(b)) for a, b in zip(t[::-1], bot[::-1])])
    for a, b in ((.03, .30), (.97, .30)):  # bird-headed stem and stern
        s = 1 if a > .5 else -1; d.line([(X(a), Y(.44)), (X(a - .012 * s), Y(b)), (X(a + .028 * s), Y(b + .06))], h * .035); d.dot(X(a - .006 * s), Y(b + .02), h * .04)
        d.line([(X(a - .01 * s), Y(b)), (X(a - .035 * s), Y(b - .16))], h * .025); d.line([(X(a - .004 * s), Y(b)), (X(a - .015 * s), Y(b - .19))], h * .025)
    for k in range(9):
        a = .13 + .74 * k / 8; q = h * .032
        d.line([(X(a - .004), Y(.76)), (X(a + .006), Y(.47))], q * 1.5); d.dot(X(a + .008), Y(.41), h * .05)
        for f in (-.014, .0, .014):
            d.line([(X(a + .008), Y(.38)), (X(a + .008 + f), Y(.12 + 6 * abs(f)))], q * .7)
        d.line([(X(a + .005), Y(.56)), (X(a + .028), Y(.62)), (X(a + .02), Y(.98))], q * .8)
    for k in range(26):
        a = .1 + .8 * k / 25; d.line([(X(a), Y(.80)), (X(a), Y(.86))], h * .012, 0)
    return d.get()


def band(s, e, kind, p, w, px):
    """Border ornament from the way along the edge s and the distance from it e (m): 0..1. p: period, w: band width."""
    aa = 1.2 / px; f = (s / p) % 1 - .5; b = e / w
    if kind == "saw":
        return np.clip(((1 - b) * .5 - np.abs(f)) * p / aa + .5, 0, 1) * (b > 0) * (b < 1)
    if kind == "comb":
        return np.clip((.22 - np.abs(f)) * p / aa + .5, 0, 1) * (b > .05) * (b < .95)
    if kind == "circle":
        r = np.hypot(f * p, e - w / 2); R = min(p, w) * .36; ln = np.clip((.00042 - np.abs(r - R)) / aa + .5, 0, 1); dt = np.clip((.0007 - r) / aa + .5, 0, 1)
        g = (s / p) % 1; sl = np.abs((g - (1 if False else 0)) * p - (b - .5) * w * .5 - (p if False else 0)); sl = np.minimum(sl, np.abs((g - 1) * p - (b - .5) * w * .5)); sl = np.clip((.0004 - sl) / aa + .5, 0, 1) * (np.abs(b - .5) < .36)
        return np.maximum(np.maximum(ln, dt), sl * (r > R * 1.15))
    if kind == "line":
        return np.clip((w / 2 - np.abs(e)) / aa + .5, 0, 1)
    raise KeyError(kind)


def ornament(s, e, px, k=1.0):
    """The three-band Đông Sơn border: line, circles, line, saw teeth, line; k scales it. Width ≈ 14 mm × k."""
    o = band(s, e - .0006 * k, "line", 1, .0009, px)
    o = np.maximum(o, band(s, e - .0014 * k, "circle", .0074 * k, .0058 * k, px)); o = np.maximum(o, band(s, e - .0079 * k, "line", 1, .0008, px))
    o = np.maximum(o, band(s, e - .0088 * k, "saw", .0046 * k, .0038 * k, px))
    return np.maximum(o, band(s, e - .0134 * k, "line", 1, .0009, px))


def stitch(s, e, px, ln=.0046, gap=.0022, r=.00062):
    """A sewn line along s at e = 0: (thread 0..1, height m)."""
    t = (s % (ln + gap)) - ln / 2; d = np.hypot(np.maximum(np.abs(t) - ln / 2 + r, 0), e); k = np.clip((r - d) * px + .5, 0, 1)
    return k, .0006 * np.sqrt(np.clip(1 - (d / r) ** 2, 0, 1)) - .0004 * np.exp(-(e / .0012) ** 2)


# ----------------------------------------------------------------------------------------------------------- metals
def bronze(h, occ, seed, patina=1.0, gold=False):
    """Aged bronze from its relief: brown skin, polish on what stands proud, verdigris and dirt in the hollows."""
    rel = (h - nd.gaussian_filter(h, 7)) / .0004 + .55 * (h - nd.gaussian_filter(h, 2.2)) / .0002; n1, n2, n3 = noise(h.shape, 90, seed), noise(h.shape, 14, seed + 9), noise(h.shape, 3, seed + 21, 2)
    wear = np.clip(.40 + .80 * rel + .16 * (n1 - .5) + .14 * (n2 - .5), 0, 1); hol = np.clip(-rel * 1.15 - .08 + .35 * (n2 - .5), 0, 1)
    if gold:
        c = lay(np.ones(h.shape + (3,)) * hexc("#b98a3c"), hexc("#f0cd86"), wear); c = lay(c, hexc("#4a3214"), hol * .65); c *= (1 + .05 * (n3 - .5))[..., None]
        return c, np.clip(.30 - .12 * wear + .14 * (n2 - .5) + .3 * hol, .14, .8), np.clip(1 - .35 * hol, 0, 1)
    c = lay(np.ones(h.shape + (3,)) * hexc("#7a5430"), hexc("#d9a866"), wear ** 1.3)
    c = lay(c, hexc("#2a1c10"), np.clip(hol * .85 + .5 * np.clip(.75 - occ, 0, 1), 0, .9))
    g = patina * np.clip(1.15 * hol * ss(.42, .66, n1 * .5 + n2 * .5) + .40 * ss(.68, .82, .6 * n1 + .4 * n2) * (1 - .9 * wear), 0, .8); c = lay(c, hexc("#5b8d7c") * (.85 + .3 * n3)[..., None], g)
    c *= (1 + .10 * (n3 - .5) + .10 * (n2 - .5))[..., None]
    return c, np.clip(.40 - .17 * wear + .22 * (n2 - .5) + .25 * hol + .42 * g, .17, .95), np.clip(1 - .92 * g - .35 * hol, 0, 1)


def leather(shape, col, seed, occ=None, h=None):
    n1, n2, n3 = noise(shape, 60, seed), noise(shape, 9, seed + 3), noise(shape, 2.2, seed + 7, 1)
    c = np.ones(shape + (3,)) * hexc(col) * (.78 + .34 * n1 + .16 * (n2 - .5) + .10 * (n3 - .5))[..., None]
    if h is not None:  # worn, lighter ridges
        rel = np.clip((h - nd.gaussian_filter(h, 5)) / .0006, 0, 1); c = lay(c, hexc(col) * 1.9 + .06, rel * .45)
    if occ is not None:
        c *= (.62 + .38 * occ)[..., None]
    return np.clip(c, 0, 1), np.clip(.50 + .22 * (n1 - .5) + .12 * (n2 - .5), .25, .9)


THREAD = hexc("#b58a4a")
ISL = dict(plate=(8, 8, 1180, 1000), boot=(1200, 8, 840, 820), belt=(8, 1050, 2032, 130), bracer=(8, 1196, 900, 520),
           clasp=(920, 1196, 300, 300), buckle=(1230, 1196, 360, 360), strap=(8, 1730, 2032, 90), edge=(8, 1830, 2032, 90), collar=(8, 1930, 2032, 100), welt=(1630, 836, 410, 200))


def put(a, isl, v):
    x, y, w, h = isl
    a[y:y + h, x:x + w] = v


def outline_field(out, w, h):
    """Per pixel: distance inside a closed outline (px) and the way along it (px)."""
    d = Sheet(w, h, 2); d.poly(out); ins = d.get() > .5; o = np.vstack([out, out[:1]]); L = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(o, axis=0).T))]); t = np.arange(0, L[-1], .5)
    q = np.stack([np.interp(t, L, o[:, 0]), np.interp(t, L, o[:, 1])], 1); from_ = np.ones((h, w), bool); S = np.zeros((h, w)); ix = np.clip(np.rint(q).astype(int), 0, [w - 1, h - 1]); from_[ix[:, 1], ix[:, 0]] = False; S[ix[:, 1], ix[:, 0]] = t
    e, k = nd.distance_transform_edt(from_, return_indices=True)
    return np.where(ins, e, -e), S[k[0], k[1]]


def armour(c):
    n = c.n; H = np.zeros((n, n)); C = np.ones((n, n, 3)) * .3; R = np.full((n, n), .6); M = np.zeros((n, n)); occ = nd.gaussian_filter(c.occ, 1.5)
    crop = lambda k: (slice(ISL[k][1], ISL[k][1] + ISL[k][3]), slice(ISL[k][0], ISL[k][0] + ISL[k][2]))  # noqa: E731
    import geo_const as K  # noqa: PLC0415

    # breastplate
    x, y, w, h = ISL["plate"]; x0, y0, x1, y1 = K.PLATE_BOX; px = w / (x1 - x0); to = lambda s, t: ((s - x0) * w / (x1 - x0), (y1 - t) * h / (y1 - y0))  # noqa: E731
    half = K.spline(K.PLATE, 80); out = np.vstack([half, (half * [-1, 1])[-2:0:-1]]); e, s = outline_field(np.array([to(*p) for p in out]), w, h); e, s = e / px, s / px
    yy, xx = np.mgrid[0:h, 0:w].astype(float); ph = h / (y1 - y0); cx, cy = to(*K.PC); rd = np.hypot((xx - cx) / px, (yy - cy) / ph); RD = .094
    hh = .0011 * np.sqrt(np.clip(1 - ((e - .0026) / .0030) ** 2, 0, 1)); hh -= .0004 * np.exp(-((e - .0062) / .0008) ** 2)
    orn = ornament(s, e - .0072, px, 1.0) * (rd > RD + .006); field = ss(.0215, .0225, e)
    L_, star = drum(RD * px); r0 = L_.shape[0] // 2; iy, ix = int(round(cy)) - r0, int(round(cx)) - r0; lines = np.zeros((h, w)); st = np.zeros((h, w)); lines[iy:iy + 2 * r0 + 1, ix:ix + 2 * r0 + 1] = L_; st[iy:iy + 2 * r0 + 1, ix:ix + 2 * r0 + 1] = star
    disc = ss(RD + .0045, RD + .0025, rd); hh = hh * (1 - disc) + .0016 * disc + .0009 * np.exp(-((rd - RD - .0002) / .0016) ** 2) - .0005 * np.exp(-((rd - RD - .0062) / .0011) ** 2)
    big = Sheet(w, h, 3)
    for sg in (1, -1):  # two birds flying up from the shoulders to the sun
        bx, by = to(sg * .1245, 1.098); lac(big, bx, by, .034 * px, sg * .55, -sg)
    b = boat(int(.165 * px), int(.031 * ph)); bx, by = to(-.0825, 1.031); bx, by = int(bx), int(by); bt = np.zeros((h, w)); bt[by:by + b.shape[0], bx:bx + b.shape[1]] = b
    fig = np.maximum(big.get(), bt) * field * (rd > RD + .007)
    ham = noise((h, w), 26, 5, 2); dents = noise((h, w), 200, 6, 1)
    hh += nd.gaussian_filter(np.maximum(orn, fig), .7) * .0006 + nd.gaussian_filter(lines, .55) * .00055 + nd.gaussian_filter(st, .8) * .0024 + (ham - .5) * .00035 * (1 - disc) + (dents - .5) * .0006
    rv = K.spline(np.vstack([out[::1], out[:1]]), 23)[:-1]; ctr = np.array(K.PC)
    for q in rv:
        q = q + (ctr - q) / np.linalg.norm(ctr - q) * .0112; qx, qy = to(*q); r = np.hypot((xx - qx) / px, (yy - qy) / ph); k = r < .0052; hh = np.where(k, np.minimum(hh, .0002), hh); hh = np.maximum(hh, .0019 * np.sqrt(np.clip(1 - (r / .0036) ** 2, 0, 1)) - .0 - 1 * (r > .0036))
    col, ro, me = bronze(hh, occ[crop("plate")], 11); g = crop("plate"); H[g], C[g], R[g], M[g] = hh, col, ro, me

    # bracers: a bronze cuff, bands at both ends, birds round the middle, laced leather inside the arm
    x, y, w, h = ISL["bracer"]; yy, xx = np.mgrid[0:h, 0:w].astype(float); ln, ci = .15, .215; px = h / ln; s = xx / w * ci; t = yy / h * ln; e = np.minimum(t, ln - t); th = (xx / w - .75 + .5) % 1 - .5  # (−x, the arm's inner side, faces the body)
    hh = .0009 * np.sqrt(np.clip(1 - ((e - .0045) / .0032) ** 2, 0, 1)); hh += nd.gaussian_filter(ornament(s * (.2146 / ci), e - .0095, px, 1.15), .7) * .0006
    d = Sheet(w, h, 3)
    for i in range(3):
        q = (i + .5) / 3; lac(d, q * w, .5 * h, .135 * w, -.12, 1); d.ring(i / 3 * w, .5 * h, .024 * w, .0011 * px); d.ring(i / 3 * w, .5 * h, .013 * w, .0011 * px); d.dot(i / 3 * w, .5 * h, .005 * w)
    fig = d.get(); hh += nd.gaussian_filter(fig, .7) * .0007 + (noise((h, w), 22, 15, 2) - .5) * .0003
    lace = ss(.115, .105, np.abs(th)); edge = np.exp(-((np.abs(th) - .112) / .006) ** 2)
    col, ro, me = bronze(hh + .0008 * edge, occ[crop("bracer")], 31); lh = -.0016 * lace; cr = np.minimum(np.abs((t * 62 + th * 26) % 1 - .5), np.abs((t * 62 - th * 26) % 1 - .5)); k = np.clip((.17 - cr) * 9, 0, 1) * (np.abs(th) < .075); lc, lr = leather((h, w), "#3a2415", 41)
    lc = lay(lc, hexc("#8a6238"), k); lh = lh + k * .0012 * lace; ho = np.exp(-(((np.abs(th) - .085) * ci / .002) ** 2 + ((((t * 31) % 1 - .5) / 31) / .002) ** 2)); lh -= ho * .001; lc *= (1 - .7 * ho)[..., None]
    g = crop("bracer"); H[g] = hh * (1 - lace) + lh + .0008 * edge; C[g] = lay(col, 0, lace) + lc * lace[..., None]; R[g] = ro * (1 - lace) + lr * lace; M[g] = me * (1 - lace)

    # belt: leather, two sewn lines, bronze plates with a small sun between bars
    x, y, w, h = ISL["belt"]; yy, xx = np.mgrid[0:h, 0:w].astype(float); ln, wd = .80, .062; px = w / ln; s = xx / px; t = yy / h * wd; e = np.minimum(t - .0075, wd - .0075 - t)
    hh = np.zeros((h, w)); lc, lr = leather((h, w), "#3b2414", 51); k, sh = stitch(s, e - .0042, px); hh += sh; lc = lay(lc, THREAD, k)
    f = (s / .05 + .5) % 1 - .5; pl = np.minimum((.0175 - np.abs(f * .05)), (.0175 - np.abs(t - wd / 2))); on = ss(0, .0009, pl) * (np.abs(((s / ln + .5) % 1) - .5) > .065)
    rr = np.hypot(f * .05, t - wd / 2); a = np.arctan2(f * .05, t - wd / 2); sun = np.clip((.0052 + .0052 * (1 - np.abs(((a / TAU * 8) % 1) - .5) * 2) - rr) * px * .7, 0, 1); rg = band(s, rr - .0126, "line", 1, .0011, px)
    ph_ = .0012 * ss(0, .0016, pl) + .0008 * sun + .0006 * rg - .0004 * np.exp(-((pl - .0026) / .0006) ** 2); bc, br, bm = bronze(ph_, occ[crop("belt")], 61); g = crop("belt")
    H[g] = hh * (1 - on) + (ph_ + .0008) * on; C[g] = lc * (1 - on)[..., None] + bc * on[..., None]; R[g] = lr * (1 - on) + br * on; M[g] = bm * on

    # buckle and clasps: small drums
    for nm, birds in (("buckle", 8), ("clasp", 0)):
        x, y, w, h = ISL[nm]; q = drum(w / 2 * .60, birds or 6, birds > 0); r0 = q[0].shape[0] // 2; hh = np.zeros((h, w)); i = w // 2 - r0; sl = slice(i, i + 2 * r0 + 1); hh[sl, sl] = nd.gaussian_filter(q[0], .5) * .0004 + nd.gaussian_filter(q[1], .8) * .0011
        yy, xx = np.mgrid[0:h, 0:w].astype(float); r = np.hypot(xx - w / 2, yy - h / 2) / (w / 2); a = np.arctan2(yy - h / 2, xx - w / 2); hh += .0005 * np.clip(np.cos(a * 40) * 1.5, -1, 1) * ss(.70, .74, r) * ss(.86, .82, r) * .6
        bc, br, bm = bronze(hh, occ[crop(nm)], 71 + birds); g = crop(nm); H[g], C[g], R[g], M[g] = hh, bc, br, bm

    # straps, the plate's backing, the collar
    for nm, wd, lnm, col in (("strap", .036, .6, "#4a2d18"), ("edge", .025, 1.05, "#2f1c10"), ("collar", .045, .33, "#33200f")):
        x, y, w, h = ISL[nm]; yy, xx = np.mgrid[0:h, 0:w].astype(float); px = w / lnm; s = xx / px; t = yy / h * wd; lc, lr = leather((h, w), col, 81 + len(nm)); hh = np.zeros((h, w))
        for e in ((t - .0075, wd - .0075 - t) if nm == "strap" else (t - .0215,) if nm == "edge" else (t - .0085,)):
            k, sh = stitch(s, e, min(px, h / wd), .0042, .002, .0007); hh += sh; lc = lay(lc, THREAD, k)
        if nm == "strap":
            hh += .0005 * np.exp(-((np.minimum(t, wd - t) - .0105) / .0007) ** 2)
        g = crop(nm); H[g], C[g], R[g] = hh, lc, lr
        if nm == "collar":  # a cast bronze trim along its top
            k = ss(.0075, .0068, t); q = band(s, t - .0012, "comb", .0036, .0046, px) * .0004; bc, br, bm = bronze(q, occ[g], 91); H[g] = hh * (1 - k) + k * (q + .0009); C[g] = C[g] * (1 - k)[..., None] + bc * k[..., None]; R[g] = R[g] * (1 - k) + br * k; M[g] = bm * k

    # boots, by place on the foot
    g = crop("boot"); P = c.P[g]; X, Yy, Z = np.abs(P[..., 0]) - .095, P[..., 1], P[..., 2]; h, w = X.shape; px = 1700.0; lc0, lr = leather((h, w), "#3c2414", 101); hh = (noise((h, w), 40, 111) - .5) * .0012
    foot = ss(.15, .11, Yy); n1 = noise((h, w), (18, 90), 121, 2); n2 = noise((h, w), 70, 122, 2); cre = np.sin((Yy * 300 + Z * 120 + 9 * n2) + 3 * n1) * .5 + .5; ank = np.exp(-((Yy - .125) / .042) ** 2) * ss(-.04, .06, Z + .25 * (Yy - .1)); hh -= .0016 * cre ** 2 * ank * (.4 + .9 * n1)
    vamp = np.sin(Z * 330 + 6 * n2) * .5 + .5; hh -= .0008 * vamp ** 3 * np.exp(-((Z - .088) / .016) ** 2) * foot * (.5 + n1)
    lines = [(Z - (.112 - 5.0 * X ** 2), foot, X), (Z + .012 + .55 * (Yy - .03), foot * (Yy < .1), Yy), (Yy - .309, 1 - foot, np.arctan2(X, Z) * .06), (np.where(Yy > .15, np.abs(X), 9.) * np.sign(X) , (Z < -.01) * (Yy < .30) * (Yy > .06), Yy)]
    lc = lc0; capm = ss(.0, .0012, lines[0][0]) * foot; cnt = ss(0, -.0012, lines[1][0]) * foot * (Yy < .1); top = ss(.3085, .3095, Yy); lc = lay(lc, lc0 * .62, np.clip(capm + cnt + top, 0, 1) * .75); hh += .0007 * np.clip(capm + cnt + top, 0, 1)
    for d, m, s in lines[:3]:
        for o in (.0026, .0056):
            dd = d + (o if d is lines[1][0] else -o); k, sh = stitch(s, dd, px, .004, .0018, .0006); k = k * (m > .5); hh += sh * (m > .5); lc = lay(lc, THREAD, k * .9)
    bs = np.arctan2(X, Z) * .062; q = ornament(bs, .331 - Yy, px, .95) * (Yy > .312) * 1.0; hh += nd.gaussian_filter(q, .7) * .0006; lc = lay(lc, hexc("#a47a42"), q * .55)
    lc *= (.5 + .5 * occ[g])[..., None]; dust = ss(.05, .0, Yy) * .35 * noise((h, w), 30, 131); lc = lay(lc, hexc("#8d7a62"), dust); H[g], C[g], R[g] = hh, lc, np.clip(lr - .10 + .25 * dust - .1 * capm, .2, 1)
    x, y, w, h = ISL["welt"]; yy, xx = np.mgrid[0:h, 0:w].astype(float); t = yy / h; lc, lr = leather((h, w), "#241509", 141); k, sh = stitch(xx / w * .62, (t - .09) * .055, w / .62, .005, .002, .0009); lc = lay(lc, THREAD, k); tr = ((xx / w * .62 * 90) % 1 > .5) * (t > .86); hh = sh + .0006 * np.sin(np.clip((t - .42) / .32, 0, 1) * np.pi * 5) * (t > .42) * (t < .74) * .5 + .0008 * tr
    g = crop("welt"); H[g], C[g], R[g] = hh, lc, lr + .15
    return H, C, R, M, None


# ------------------------------------------------------------------------------------------------------------ cloth
def limb_frame(P):
    """Way round the arm and leg (m) and which: helpers for bands and seams on the suit."""
    X, Y, Z = P[..., 0], P[..., 1], P[..., 2]; sg = np.where(X > 0, 1.0, -1.0)
    return X, Y, Z, sg, np.arctan2(Z - .0149, sg * X - .16), np.arctan2(sg * X - .095, Z - .001)


def suit(c):
    """Dark teal twill: raglan and side seams, a bronze-thread border on sleeves and skirt, ribbed knee panels."""
    n = c.n; X, Y, Z, sg, ta, tl = limb_frame(c.P); px = 1500.0; leg = c.lab[c.pid] == "suit"; names = [k[:-4] for k in c.D if k.endswith("|mat") and str(c.D[k]) == "suit"]; tro = c.pid == names.index("trousers") if "trousers" in names else np.zeros((n, n), bool)
    base = np.ones((n, n, 3)) * hexc("#17363c"); n1, n2 = noise((n, n), 160, 201), noise((n, n), 24, 202); hh = np.zeros((n, n)); me = np.zeros((n, n)); arm = ~tro & (np.abs(X) > .125) & (Y > 1.05); torso = ~tro & ~arm
    dark = hexc("#0f2529"); side = np.abs(np.arctan2(X, Z - .02)); th = np.arctan2(X, Z - .025)
    pan = np.where(tro, ss(.33, .30, np.abs(tl - np.pi / 2)) * (Y > .3), ss(.36, .33, np.abs(np.abs(th) - np.pi / 2)) * torso); base = lay(base, dark, pan)
    knee = tro * ss(.075, .068, np.abs(Y - .445)) * ss(.95, .9, np.abs(tl)); rib = np.sin((Y - .445) * TAU / .0125) * .5 + .5; hh += knee * (.0010 * np.sqrt(rib) - .0004); base = lay(base, dark * .85, knee * (.6 + .4 * (1 - rib)))
    # seams (a pressed ridge with top-stitching either side)
    seams = [(np.where(tro, (np.abs(tl - np.pi / 2) - .33) * .07, 9.), Y), (np.where(torso, (np.abs(np.abs(th) - np.pi / 2) - .36) * .12, 9.), Y), (np.where(tro, np.maximum(np.abs(Y - .445) - .0755, (np.abs(tl) - .95) * .07), 9.), Y + tl * .07),
             (np.where(~tro, (Y - 1.235) * .55 + (np.abs(X) - .118) * .8, 9.), Y - np.abs(X))]
    for d, s in seams:
        hh += .0009 * np.exp(-(d / .0011) ** 2) - .0005 * np.exp(-((np.abs(d) - .0022) / .0009) ** 2); k, sh = stitch(s, np.abs(d) - .0044, px, .0036, .0016, .0005); hh += sh * .8; base = lay(base, hexc("#4f7478"), k * .9)
    # borders in bronze thread
    for e, s, m in ((Y - 1.0985, ta * .062, arm), (Y - .8005, th * .155, torso & (Y < .86))):
        q = ornament(s, e - .0055, px, 1.35) * m; bd = m * ss(.0265, .0255, e); base = lay(base, dark * .8, bd); thr = np.sin((s + e) * TAU / .0011) * .5 + .5; hh += nd.gaussian_filter(q, .6) * (.0005 + .0002 * thr); base = lay(base, hexc("#b98a4c") * (.75 + .4 * thr)[..., None], q); me = np.maximum(me, q * .55); ed = m * np.exp(-((e - .0022) / .0012) ** 2); hh += .0007 * ed; base = lay(base, hexc("#8f6a3a"), ed * .8); me = np.maximum(me, ed * .4)
    base *= (.88 + .20 * n1 + .10 * (n2 - .5))[..., None] * (.72 + .28 * c.occ)[..., None]; wear = np.clip((hh - nd.gaussian_filter(hh, 5)) / .0005, 0, 1); base = lay(base, base * 1.35 + .02, wear * .4)
    return hh, np.clip(base, 0, 1), np.clip(.70 + .12 * (n1 - .5) - .25 * me, .3, 1), me, None


def cape(c):
    """The flag: red #da251d with a yellow #ffff00 star, flat and exact; the hem and weave are relief only."""
    n = c.n; d = Sheet(n, n, 4); cx, cy, r = .5 * n, .47 * n, .175 * n; d.poly([(cx + (r if i % 2 == 0 else r * .381966) * np.sin(i * np.pi / 5), cy - (r if i % 2 == 0 else r * .381966) * np.cos(i * np.pi / 5)) for i in range(10)]); k = d.get()
    col = lay(np.ones((n, n, 3)) * hexc("#da251d"), hexc("#ffff00"), k); yy, xx = np.mgrid[0:n, 0:n] / n; import geo_const as K
    hw = np.interp(yy - .0075, np.linspace(0, 1, 50) * K.CAPE["length"], (K.CAPE["top"] + (K.CAPE["bottom"] - K.CAPE["top"]) * np.linspace(0, 1, 50) ** .85) / 2); e = np.minimum(hw - np.abs(xx - .5), K.CAPE["length"] + .0075 - yy); hh = .0008 * ss(.021, .0195, e); q, sh = stitch(np.where(hw - np.abs(xx - .5) < K.CAPE["length"] - yy, yy, xx), e - .018, n, .005, .002, .0009); hh += sh
    hh += .0004 * nd.gaussian_filter(k, 1) + (noise((n, n), 60, 301, 3) - .5) * .0012; ed = np.abs(nd.gaussian_filter(k, 1.2) - nd.gaussian_filter(k, 3)); hh -= ed * .0006
    c.ao = np.ones((n, n))
    return hh, col, np.full((n, n), .62), np.zeros((n, n)), None


# -------------------------------------------------------------------------------------------------------------- hat
def hat(c):
    """Nón lá: overlapping palm leaves, fifteen hoops seen through them, rows of fine stitches; bamboo rim; the inside
    with its hoops and ribs; the silk strap along the bottom."""
    n = c.n; yy, xx = np.mgrid[0:n, 0:n] / n; v = yy / .93; u = (xx - .01) / .98; F = c.hid == "F"; hh = np.zeros((n, n)); base = np.ones((n, n, 3)) * hexc("#e3d3a4" if not F else "#eadfb9")
    out = v < .555; ins = (v > .618) & (v < 1.0); rimm = ~out & ~ins & (v < 1.0); q = np.where(out, v / .55, 1 - (v - .625) / .37); r = np.clip(q, .02, 1); arc = r * .198 * TAU / 4  # metres of a quarter turn here
    nl = 9; f = u * nl; seg = np.floor(f); g = f - seg; ov = np.abs(g - .5) * arc / nl * 2
    leaf = np.random.default_rng(5).random(64); shade = leaf[(seg.astype(int) * 7 + 3) % 64]; hh += .00055 * g * np.minimum(1, r * 3) * out; ln = np.exp(-(np.minimum(g, 1 - g) * arc / nl / .0011) ** 2)
    fib = noise((n, n), (120, 2.2), 401, 2); fib2 = noise((n, n), (300, 9), 402, 2); base *= (.86 + .16 * shade + .14 * (fib - .5) + .16 * (fib2 - .5))[..., None]; base = lay(base, hexc("#8d7440"), ln * .45 * out); hh += (fib - .5) * .00022
    veins = np.exp(-((g * 6 % 1 - .5) * arc / nl / 6 / .0005) ** 2); hh += .00012 * veins * (r > .25) * out; base *= (1 - .05 * veins * out)[..., None]
    k = q * 15; hp = np.abs(k - np.round(k)) * .25 / 15; hoop = np.sqrt(np.clip(1 - (hp / .0020) ** 2, 0, 1)); on = (np.round(k) > 0) & (k < 14.7)
    hh += (hoop * .0009) * on * out; base = lay(base, base * hexc("#d8b877") * 1.1, hoop * on * .35 * out)
    s = u * arc; t = (s / .0046) % 1; st = np.exp(-(((t - .5) * .0046 / .0011) ** 2)) * np.exp(-((hp - .0021) / .00042) ** 2) * on * out; hh -= st * .0005; base = lay(base, hexc("#fbf6e4") if not F else hexc("#fffaf0"), st * .75); base = lay(base, hexc("#7e6636"), np.exp(-((hp - .0021) / .0009) ** 2) * on * out * .22)
    sun = np.clip(1 - r * 2.2, 0, 1) * out; base = lay(base, hexc("#cfae68"), sun * .35); stain = noise((n, n), 200, 403); base *= (1 - .12 * ss(.55, .8, stain))[..., None]
    # inside: darker leaves, round hoops standing proud, sixteen ribs
    hp2 = np.abs(k - np.round(k)) * .25 / 15; h2 = np.sqrt(np.clip(1 - (hp2 / .0024) ** 2, 0, 1)) * (np.round(k) > 0); rb = np.abs((u * 4) % 1 - .5) * arc / 4; r2 = np.sqrt(np.clip(1 - (rb / .0021) ** 2, 0, 1))
    base = lay(base, base * hexc("#cdb27a") * .98, ins * .55); base = lay(base, hexc("#b98c4c"), np.maximum(h2 * .85, r2 * .9) * ins); hh += np.maximum(h2 * .0021, r2 * .0026) * ins
    bam = noise((n, n), (3, 160), 404); base = lay(base, hexc("#c39a55") * (.8 + .4 * bam)[..., None], rimm * 1.0); wrap = np.exp(-(((u * arc / .021) % 1 - .5) / .055) ** 2) * rimm; base = lay(base, hexc("#f2e8cc"), wrap); hh += wrap * .0006
    ro = np.where(out, .50 + .2 * (fib - .5), .68); silk = v >= 1.0; t = (yy - .945) / .045
    if silk.any():
        sc = hexc("#1c2426") if not F else hexc("#e9c9c4"); base[silk] = sc; e = np.minimum(t, 1 - t); hh += np.where(silk, .0002 * np.exp(-((e - .12) / .05) ** 2) + (noise((n, n), (2, 40), 405, 2) - .5) * .00003, 0); ro = np.where(silk, .38, ro)
    c.ao = np.where(silk, 1, c.occ * np.where(ins, 1 - .35 * (1 - np.maximum(h2, r2)) * np.exp(-((np.minimum(hp2, rb) - .003) / .002) ** 2), 1))
    return hh, np.clip(base, 0, 1), np.clip(ro, .2, 1), np.zeros((n, n)), None


# ------------------------------------------------------------------------------------------------------- face, skin
TONE = {"M": "#c89d7c", "F": "#e6c3a8"}


def head(c):
    """Skin with zones of colour, pores, lips, brows drawn hair by hair, lids and (his) shaven beard."""
    n = c.n; F = c.hid == "F"; face = str(c.D["meta|face"]); Xr, Yr = c.P[..., 0], c.P[..., 1]; X, Y, Z = c.m["cx"], c.m["cy"], c.m["cz"];  # (X, Y, Z: on the plain face, so that paint sits on the features)
    m = {k: nd.gaussian_filter(np.clip(v, 0, 1), 1.2) for k, v in c.m.items()}
    e = c.D["eye_L|lo|V"]; rx, ry = ((e.max(0) + e.min(0)) / 2)[:2]; ex, ey, ez = c.D["meta|c_eye"]; dx, dy = np.abs(X) - ex, Y - ey; front = ss(.02, .06, Z)
    n1, n2, n3, n4 = noise((n, n), 150, 501), noise((n, n), 34, 502), noise((n, n), 7, 503, 2), noise((n, n), 2.2, 504, 2)
    col = np.ones((n, n, 3)) * hexc(TONE[c.hid]); tint = lambda k, t: col * (1 + np.asarray(t) * np.clip(k, 0, 1)[..., None])  # noqa: E731
    col = tint(n1 * .8, (.035, -.01, -.03)); col = tint(n2, (.05, -.03, -.03)); col = tint(n3, (-.05, -.045, -.04)); red = (.02, -.045, -.045) if not F else (.03, -.060, -.048)
    cheek = np.exp(-(((np.abs(X) - .042) / .020) ** 2 + ((dy + .034) / .018) ** 2)) * front; nose = np.exp(-((X / .013) ** 2 + ((dy + .040) / .013) ** 2)) * front
    col = tint(cheek * (.9 if F else .55) * (.6 + .8 * n2), red); col = tint(nose * .8, red); col = tint(m["ears"] * .6, (.02, -.05, -.05)); col = tint(np.exp(-((X / .016) ** 2 + ((dy + .098) / .012) ** 2)) * front * .6, red)
    fore = ss(.03, .06, dy) * front; col = tint(fore, (.0, .012, .0)); neck = ss(-.105, -.13, dy); col = tint(neck, (-.07, -.08, -.09))
    # round the eyes
    r = np.hypot(dx / 1.35, dy); sock = np.exp(-(r / .0125) ** 2) * front; col = tint(sock, (-.10, -.16, -.16) if not F else (-.08, -.16, -.15)); lh, lk = LID[c.hid][face]; lv = dy - lh + 9.0 * dx ** 2 - .05 * dx; lidc = np.exp(-(np.where(lv > 0, lv / .0014, lv / .0006) ** 2)) * ss(.0175, .010, np.abs(dx)) * front * lk; col = tint(lidc, (-.42, -.48, -.48) if F else (-.36, -.42, -.42)); col = tint(ss(.0, .0022, -lv) * ss(.0165, .008, np.abs(dx)) * ss(-.001, .003, dy) * front * lk, (-.05, -.08, -.07) if not F else (-.07, -.13, -.11)); col = tint(np.exp(-((lv - .0045) / .0030) ** 2) * ss(.018, .008, np.abs(dx)) * front, (.05, .045, .035)); bag = np.exp(-(((dy + .0135 - 4 * dx ** 2) / .0016) ** 2)) * (np.abs(dx) < .014) * front; col = tint(bag, (-.025, -.04, -.035))
    root = c.D["lash_Lup|lo|V"][c.D["lash_Lup|lo|UV"][:, 1] < .10]; rt = root[np.argsort(root[:, 0])]; line = np.interp(np.abs(Xr), rt[:, 0], rt[:, 1]); inx = (np.abs(Xr) > rt[0, 0] - .001) & (np.abs(Xr) < rt[-1, 0] + (.005 if F else .001)) & (Z > ez - .025)
    lash = np.exp(-((Yr - line - .0003 - (np.clip(np.abs(Xr) - rt[-1, 0], 0, 1) * .5 if F else 0)) / (.0010 if F else .0007)) ** 2) * inx; col = lay(col, hexc("#1d1310"), lash * (.90 if F else .62))
    lo_ = c.D["lash_Llo|lo|V"][c.D["lash_Llo|lo|UV"][:, 1] < .37]; lo_ = lo_[np.argsort(lo_[:, 0])]; wl = np.interp(np.abs(Xr), lo_[:, 0], lo_[:, 1]); wet = np.exp(-((Yr - wl - .0005) / .0006) ** 2) * (np.abs(Xr) > lo_[0, 0]) * (np.abs(Xr) < lo_[-1, 0]) * (Z > ez - .025); col = lay(col, hexc("#d99c8e"), wet * .55)  # (the wet edge of the lower lid)
    # a face's own light and dark, a little stronger than it is (as make-up does): the bridge and the cheekbones catch light, the sides of the nose and the hollows below do not
    side_ = np.exp(-(((np.abs(X) - .0125) / .0035) ** 2 + ((dy + .012) / .020) ** 2)) * front; ridge = np.exp(-((X / .0036) ** 2 + ((dy + .016) / .020) ** 2)) * front; hol_ = np.exp(-(((np.abs(X) - .052) / .013) ** 2 + ((dy + .060 - .35 * (np.abs(X) - .052)) / .012) ** 2)) * front; bone = np.exp(-(((np.abs(X) - .046) / .012) ** 2 + ((dy + .021) / .008) ** 2)) * front
    col = tint(side_, (-.07, -.09, -.09)); col = tint(ridge + .8 * bone, (.045, .04, .03)); col = tint(hol_ * (1.0 if not F else .7), (-.07, -.09, -.085)); col = tint(np.exp(-(((dy + .0105) / .004) ** 2 + (dx / .013) ** 2)) * front, (.03, .03, .025))
    # lips
    ly, lx, lc_ = c.D["meta|c_mouth"]; u = np.clip(np.abs(X) / lx, 0, 1.2); lm = ly + (lc_ - ly) * u ** 2; hu, hl_ = LIPS[c.hid][face]; q = Y - lm
    hu = hu * np.clip(1 - u ** 1.7, 0, 1) ** .85 * (1 - .15 * np.exp(-(X / .0022) ** 2) + .05 * np.exp(-((np.abs(X) - .0042) / .002) ** 2)); hl_ = hl_ * np.clip(1 - u ** 2.4, 0, 1) ** .9
    lip = np.where(q > 0, ss(-.0007, .0007, hu - q), ss(-.0008, .0008, hl_ + q)) * front * (u < 1.02); part_ = np.exp(-(q / .0008) ** 2) * ss(1.04, .94, u) * front; crease = np.sin(X * 5200 + 5 * n2) * .5 + .5
    lc = (hexc("#a8685d") if not F else hexc("#b9605a")) * (.95 + .10 * n2)[..., None]; lc = lc * np.where(q > 0, .90, 1.05)[..., None]; col = lay(col, lc, lip * (.62 if not F else .80)); col = lay(col, hexc("#3d1c18"), part_ * .70); lp = lip > .3
    under = np.exp(-(((q + hl_.max() + .0035) / .0030) ** 2 + (X / .014) ** 2)) * front; col = tint(under, (-.10, -.12, -.12)); col = tint(np.exp(-(((np.abs(X) - lx - .0010) / .0022) ** 2 + ((Y - lc_) / .0028) ** 2)) * front, (-.16, -.20, -.20)); rim = np.exp(-((q - hu - .0009) / .0008) ** 2) * (u < .9) * (q > 0) * front; col = tint(rim, (.05, .05, .045))
    nl = np.exp(-(((np.abs(X) - .0215 - .30 * np.clip(ey - .047 - Y, 0, .03)) / .0022) ** 2)) * ss(ey - .078, ey - .066, Y) * ss(ey - .040, ey - .048, Y) * front; col = tint(nl, (-.05, -.07, -.07)); nst = np.exp(-(((np.abs(X) - .0068) / .0036) ** 2 + ((dy + .0495) / .0028) ** 2)) * front * (c.N[..., 1] < -.15); col = lay(col, hexc("#3a1a14"), np.clip(nst, 0, 1) * .75)
    # brows and beard, hair by hair
    pr = BROW[c.hid][face]; tin = (np.abs(Xr) - rx - pr[4]) / (pr[5] - pr[4]); t = np.clip(tin, 0, 1); _, my = brow_at(t, 0, pr); hw = np.abs(brow_at(t, 1, pr)[1] - my)
    br = np.exp(-(np.abs(Yr - ry - my) / hw) ** 2.6) * ss(-.03, .10, tin) * ss(1.06, .92, tin) * front; col = lay(col, hexc("#2a1c15"), br * (.38 if F else .46))  # (skin seen between the hairs; the hairs are geo.py's strip)
    beard = np.zeros((n, n)); hs = noise((n, n), (30, 1.6), 505, 2); hz = ss(-.005, .013, c.m["hl"] + .006 * (n2 - .5)) * (np.abs(X) < .2); col = lay(col, hexc("#15100d"), np.clip(hz * 1.25 - (1 - hz) * hs * 1.1, 0, 1) * .92)  # (the hair's roots on the skin: the hairline fades in)
    if not F:
        zone = front * ss(ey - .050, ey - .085, Y) * ss(ey - .15, ey - .120, Y) * (1 - lip) * np.clip(ss(.075, .045, np.abs(X)), 0, 1); col = tint(zone, (-.045, -.03, -.015)); beard = zone  # (shaved this morning)
    pore = noise((n, n), 3.0, 521, 2); mole = np.zeros((n, n)); hh = -(ss(.52, .80, pore)) * .00006 * (1 + 1.2 * np.clip(cheek + nose, 0, 1)) * (.6 if F else 1.0) + (n3 - .5) * .00005; hh -= lidc * .0011 + part_ * .0005 + bag * .0003 + nl * .0003; hh += -.00020 * crease ** 2 * lip + br * .00035 + lip * .0003 + rim * .0002
    sheen = np.clip(nose + .7 * fore * np.exp(-(X / .035) ** 2) + .5 * cheek, 0, 1); ro = .56 - .13 * sheen * (1 if not F else .7) + .10 * (pore - .5) + .06 * (n2 - .5); ro = np.where(lp, ro * (1 - lip) + lip * (.40 if not F else .30), ro); ro = np.clip(ro + .15 * br, .25, .9) * (1 - .75 * wet)
    occ = nd.gaussian_filter(c.occ, 3); occ = occ + (np.maximum(occ, .85) - occ) * ss(-.085, -.115, dy); c.ao = occ; col *= (.80 + .20 * occ)[..., None]  # (the collar's shade is not painted on the neck: before the change of clothes there is none)
    return hh, np.clip(col, 0, 1), ro, np.zeros((n, n)), None


def limb(c):
    n = c.n; F = c.hid == "F"; Y = c.P[..., 1]; n1, n2, n3 = noise((n, n), 90, 601), noise((n, n), 20, 602), noise((n, n), 3.5, 603, 2); m = {k: nd.gaussian_filter(np.clip(v, 0, 1), 1.0) for k, v in c.m.items()}
    col = np.ones((n, n, 3)) * hexc(TONE[c.hid]) * (np.array([1.0, .985, .97]) if F else np.array([.95, .93, .915])); tint = lambda k, t: col * (1 + np.asarray(t) * np.clip(k, 0, 1)[..., None])  # noqa: E731
    col = tint(n1, (.03, -.02, -.03)); col = tint(n2, (.04, -.04, -.04)); col = tint(m["palm"], (.06, -.02, .0)); col = tint(m["knuckle"], (.0, -.13, -.13)); col = tint(m["tip"], (.05, -.10, -.09))
    nail = ss(.35, .6, m["nail"]); col = lay(col, hexc("#dca294" if not F else "#d98f8d"), nail * .8); hh = (n3 - .5) * .00010 - m["knuckle"] * (np.sin(Y * 2600 + 4 * n2) * .5 + .5) * .00014 + nail * .0003 + (n2 - .5) * .0005 * (0 if F else 1)
    ro = .55 + .1 * (n2 - .5) + .08 * (n3 - .5); ro = ro * (1 - nail) + .28 * nail; occ = nd.gaussian_filter(c.occ, 2); col *= (.90 + .10 * occ)[..., None]; c.ao = .6 + .4 * occ  # (the resting hand lies against the clothes; elsewhere it is free)
    return hh, np.clip(col, 0, 1), np.clip(ro, .2, .9), np.zeros((n, n)), None


def eye(c):
    n = c.n; yy, xx = (np.mgrid[0:n, 0:n] + .5) / n - .5; a = np.hypot(xx, yy) / .49 * 1.25; t = np.arctan2(yy, xx); IR = .462
    rng = np.random.default_rng(11); f = np.zeros(720); f += nd.gaussian_filter1d(rng.normal(size=720), 1.2, mode="wrap") * 1.6 + nd.gaussian_filter1d(rng.normal(size=720), 4, mode="wrap") * 2; fib = nd.map_coordinates(f, [((t / TAU) % 1 * 720 + 14 * a)], order=1, mode="wrap")
    sc = np.ones((n, n, 3)) * hexc("#ddd5cc"); vein = ss(.60, .78, noise((n, n), (9, 26), 701, 3)) * ss(.6, 1.1, a); sc = lay(sc, hexc("#c98f86"), vein * .35); sc = lay(sc, hexc("#d8b5a8"), ss(.75, 1.2, a) * .55)
    ir = lay(np.ones((n, n, 3)) * hexc("#2c180c"), hexc("#5e391d"), np.clip(.40 + .28 * fib, 0, 1) * ss(.40, .22, a)); ir = lay(ir, hexc("#20120a"), ss(.37, .462, a) * .85); ir = lay(ir, hexc("#050303"), ss(.180, .165, a)); ir = lay(ir, hexc("#1a0f08"), ss(.05, -.25, -yy / .49 * -1) * 0)
    col = lay(sc, 0, ss(IR + .025, IR - .015, a)) + ir * ss(IR + .025, IR - .015, a)[..., None]; lid = ss(.04, -.15, yy); col *= (1 - .68 * lid)[..., None]; c.ao = 1 - .5 * ss(.8, 1.25, a)
    return None, col, np.full((n, n), .07) + .08 * ss(.5, .8, a), np.zeros((n, n)), None


def lash(c):
    n = c.n; d = Sheet(n, n, 4); rng = np.random.default_rng(21); F = c.hid == "F"
    for up, m in ((1, 74 if F else 56), (0, 38)):
        y0 = (.005 if up else .34) * n
        for i in range(m):
            x = (i + rng.uniform(.1, .9)) / m; ln = rng.uniform(.6, 1.0) * (.32 if up else .14) * n; cl = (round(x * 14) / 14 - x) * .5 + (x - .5) * .05; p = [((x + cl * t ** 1.5) * n, y0 + ln * t) for t in np.linspace(0, 1, 6)]
            for a, b, w in zip(p, p[1:], np.linspace(3.2 if up else 1.9, .7, 5)):
                d.line([a, b], w)
    # the brow, hair by hair: from the lower edge up and outward, from the upper edge down and outward, meeting on a ridge
    U = lambda t: (t + .05) / 1.10 * n; W = lambda b: (.52 + .47 * (b + 1.6) / 3.2) * n; pr = BROW[c.hid][str(c.D["meta|face"])]; kx, ky = n / 1.10 / (pr[5] - pr[4]), .47 * n / 3.2 / pr[1]  # noqa: E731
    for i in range(240 if F else 330):
        t = rng.random() ** 1.1; b = rng.uniform(-1, 1) * (1 - .25 * (t < .06)); wd = np.interp(t, [0, .10, .45, .8, 1], [.62, .95, 1, .62, .16]); an = (1.25 - 1.15 * min(1, t * 2.6) ** .6) * (1 if b < .35 else .25) - .55 * max(0, b) - .18 * t + rng.normal(0, .09); ln = rng.uniform(.0050, .0082) * (1 - .30 * t)
        q = [(U(t) + ln * s * np.cos(an - .45 * s) * kx, W(b * .92) + ln * s * np.sin(an - .45 * s) * ky / wd ** .5) for s in (0, .3, .6, 1)]
        for a, e, w in zip(q, q[1:], (2.3, 1.9, 1.1)):
            d.line([a, e], w * (.85 if F else 1.0))
    a = d.get(); yy = np.mgrid[0:n, 0:n][0] / n; base = np.where(yy < .33, ss(.035, .010, yy), 0); return None, np.ones((n, n, 3)) * hexc("#1a120f"), np.full((n, n), .6), np.zeros((n, n)), np.clip(np.maximum(np.where(yy > .5, nd.gaussian_filter(a, .7) * .95, a * 1.3), base), 0, 1)


def hair(c):
    """Short hair in four shells: each covers less, and near the hairline breaks into single strands. Hers: the shells
    take the upper 0.6 of the map; below, the tail's core (left) and eight cards of loose strands (right)."""
    n = c.n; yy, xx = np.mgrid[0:n, 0:n]; hl = c.m["hl"]; st, st2, fine = noise((n, n), (70, 1.5), 801, 2), noise((n, n), (90, 7), 802, 2), noise((n, n), (26, 1.6), 803, 1); lo = yy > .6 * n
    al = np.clip((.55 * st + .45 * fine - .72 * (1 - ss(.001, .017, hl))) * 6 + .5, 0, 1) * (hl > -.002); al = np.where(hl > .017, 1, al); val = st * .5 + fine * .3
    A, Bv = Sheet(n, n, 3), Sheet(n, n, 3); rng = np.random.default_rng(31); y0, y1 = .605 * n, .998 * n  # eight strips of single hairs: five full, three loose
    for t in range(8):
        x0, w = (.5 + t / 16) * n, n / 16
        for i in range(230 if t < 5 else 44):
            u = rng.beta(1.5, 1.5) if t < 5 else np.clip(rng.normal(.5, .20), .05, .95); a, b = (abs(rng.normal(0, .035)), 1 - abs(rng.normal(.16, .15))) if t < 5 else (abs(rng.normal(0, .12)), rng.uniform(.5, 1)); ph, am = rng.uniform(0, 6.3), rng.uniform(.004, .03); mv = (.5 - u) * (rng.uniform(.0, .55) if t < 5 else rng.uniform(.35, .95))
            q = [(x0 + w * np.clip(u + mv * s ** 2 + am * np.sin(ph + 5 * s), .03, .97), y0 + (y1 - y0) * s) for s in np.linspace(a, max(b, a + .2), 9)]; v = int(rng.uniform(90, 230))
            for (e, f), wd in zip(zip(q, q[1:]), np.linspace(1.15 if t < 5 else 1.9, .55, 8)):
                A.line([e, f], wd); Bv.line([e, f], wd, v)
    sa, sv = A.get(), Bv.get(); al = np.where(lo, np.where(xx < .5 * n, 1, np.clip(sa * 1.25, 0, 1)), al); val = np.where(lo & (xx >= .5 * n), np.where(sa > .05, sv / np.maximum(sa, .05), .4), val)
    col = np.ones((n, n, 3)) * hexc("#100c0a") + np.array([.055, .043, .036]) * (np.clip(val, 0, 1) ** 1.3)[..., None]; return (np.clip(val, 0, 1) - .5) * .0005 + (st2 - .5) * .0008, col, .60 + .14 * (st - .5), np.zeros((n, n)), al


# ------------------------------------------------------------------------------------------------------- áo dài
def petal(d, x, y, ln, w, a, v):
    """One embroidered petal from its foot (x, y): filled, outlined, with satin stitches running to the tip."""
    ca, sa = np.cos(a), np.sin(a); at = lambda s, t: (x + ln * s * sa + w * t * ca, y - ln * s * ca + w * t * sa)  # noqa: E731
    t = np.linspace(0, 1, 16); f = np.sin(np.pi * t ** .8) ** .8 * (1 - .35 * t); q = [at(s, k) for s, k in zip(t, f)] + [at(s, -k) for s, k in zip(t[::-1], f[::-1])]
    d.poly(q, v); d.line(q + q[:1], max(ln * .035, 1.0), 40)
    for k in np.linspace(-.7, .7, 5):
        d.line([at(s, k * g * .9) for s, g in zip(t[2:14], f[2:14])], max(ln * .014, .6), int(v * .62))


def lotus(d, x, y, r, open_=1.0):
    """A lotus seen from the side: back petals, side petals, front petals."""
    for a, ln, w, v in ((0, 1, .24, 170), (-.42, .98, .23, 180), (.42, .98, .23, 180), (-.85, .95, .21, 200), (.85, .95, .21, 200), (-1.25, .9, .17, 215), (1.25, .9, .17, 215), (-.22, .80, .22, 235), (.22, .80, .22, 235), (-.62, .74, .18, 245), (.62, .74, .18, 245), (0, .66, .2, 255)):
        petal(d, x, y, r * ln, r * w, a * open_, v)


def stem(d, p, w):
    import geo_const as K
    d.line([tuple(q) for q in K.spline(p, 40)], w, 190)


def leaf(d, x, y, r, tilt=.38, turn=0.0):
    """A lotus leaf lying over: an oval with waved rim and veins."""
    t = np.linspace(0, TAU, 60); e = r * (1 + .05 * np.sin(9 * t)); ca, sa = np.cos(turn), np.sin(turn); at = lambda u, v: (x + u * ca - v * sa, y + u * sa + v * ca)  # noqa: E731
    d.poly([at(a, b) for a, b in zip(e * np.cos(t), e * np.sin(t) * tilt)], 120); d.line([at(a, b) for a, b in zip(e * np.cos(t), e * np.sin(t) * tilt)], max(r * .05, 1), 220)
    for a in np.arange(11) / 11 * TAU:
        d.line([at(.08 * r * np.cos(a), .08 * r * np.sin(a) * tilt), at(.86 * r * np.cos(a), .86 * r * np.sin(a) * tilt)], max(r * .03, .7), 230)


def scroll(w, h):
    """One repeat of the border: a small lotus on a running stem with curls."""
    d = Sheet(w, h, 4); t = np.linspace(-.1, 1.1, 60); d.line([(a * w, h * (.62 + .16 * np.sin(TAU * a))) for a in t], h * .045, 210)
    for sg, x in ((1, .27), (-1, .77)):
        a = np.linspace(0, 1.6 * TAU, 40); q = h * .20 * (1 - a / (1.75 * TAU)); d.line([(x * w + k * np.cos(sg * b + 1), h * (.40 if sg > 0 else .84) + k * np.sin(sg * b + 1) * .8) for k, b in zip(q, a)], h * .035, 210)
    lotus(d, .5 * w, .62 * h, h * .50); return d.get()


def tiled(a, s, t):
    """Sample a repeat: s in repeats along, t 0..1 across."""
    h, w = a.shape; return nd.map_coordinates(np.pad(a, ((0, 0), (0, 1)), mode="wrap"), [np.clip(t, 0, 1) * (h - 1), (s % 1) * w], order=1) * (t > 0) * (t < 1)


def silk(c):
    """Ivory lined silk: sewn seams, piped edges, lotus embroidery in gold thread."""
    n = c.n; import geo_const as K; X, Y, Z = c.P[..., 0], c.P[..., 1], c.P[..., 2]; sg = np.where(X > 0, 1., -1.); body = c.on("body"); names = np.array([k[:-4] for k in c.D if k.endswith("|mat") and str(c.D[k]) == "silk"]); tro = names[c.pid] == "trousers"
    n1, n2 = noise((n, n), 170, 901), noise((n, n), (7, 60), 902); hh = (n2 - .5) * .00010; em = np.zeros((n, n)); px = 1600.0; pipe = np.zeros((n, n))
    arm = ~tro & (np.abs(X) > .125) & (Y < 1.24) & body; torso = body & ~tro & ~arm; th = np.arctan2(X, Z - .02); tl = np.arctan2(sg * X - .098, Z - .012); ta = np.arctan2(Z - .0149, sg * X - .16)
    for d, m, s in (((np.abs(np.abs(th) - np.pi / 2)) * .12, torso, Y), ((np.abs(tl - np.pi / 2)) * .09, tro, Y), ((Y - 1.235) * .55 + (np.abs(X) - .118) * .8, body & ~tro & (Y > 1.13), Y), (np.abs(ta + np.pi / 2) * .05, arm, Y)):
        d = np.where(m, d, 9.); hh += .0006 * np.exp(-(d / .0012) ** 2) - .0004 * np.exp(-((np.abs(d) - .0024) / .001) ** 2)
    crease = np.exp(-(np.where(tro, tl * .09, 9.) / .0014) ** 2) * ss(.75, .55, Y); hh += .0008 * crease
    # the slanting opening on her right: a corded edge
    q = K.spline([(.052, 1.292), (.092, 1.245), (.128, 1.19), (.150, 1.12), (.17, 1.0)], 60); lx = np.interp(Y, q[::-1, 1], q[::-1, 0]); d = np.where(torso & (Y > 1.0) & (X < 0), -th * .12 - lx, 9.); k = np.sqrt(np.clip(1 - (d / .0016) ** 2, 0, 1)); hh += .0012 * k; pipe = np.maximum(pipe, k)
    sc = scroll(320, 200)
    e = Y - .046; s = np.where(tro, tl * .098 / .062, 0); em = np.maximum(em, tiled(sc, s, np.where(tro, 1 - e / .038, -1))); hh += .0006 * np.exp(-((np.where(tro, Y, 9.) - .0435) / .0012) ** 2)
    # the panels: a lotus pond rising from the hem, sparser as it climbs; piped edge
    x, y, w, h = K.SILK["panel"]; d = Sheet(w, h, 4); U = lambda a: a * w; W = lambda b: b * h  # noqa: E731
    kx = 1.55  # (the map is tighter across than along: a circle on the cloth is this much wider here)
    class Wide:  # draws in cloth units, stretched into the map
        def poly(s_, p, v=255): d.poly([(U(.5) + (a - U(.5)) * kx, b) for a, b in p], v)
        def line(s_, p, wd, v=255): d.line([(U(.5) + (a - U(.5)) * kx, b) for a, b in p], wd * 1.2, v)
    g = Wide(); r = .078 * h
    for p in ([(.40, 1.0), (.37, .86), (.45, .72), (.47, .60)], [(.62, 1.0), (.66, .90), (.62, .80), (.645, .735)], [(.50, 1.0), (.52, .84), (.58, .66), (.565, .50), (.55, .43)], [(.30, 1.0), (.29, .92), (.32, .86)], [(.70, 1.0), (.72, .95), (.70, .915)], [(.44, 1.0), (.42, .93), (.405, .80), (.36, .71)]):
        stem(g, [(U(a), W(b)) for a, b in p], h * .0038)
    leaf(g, U(.305), W(.865), r * .95, .34, -.10); leaf(g, U(.70), W(.915), r * .85, .32, .12); leaf(g, U(.50), W(.955), r * .9, .28, 0)
    lotus(g, U(.47), W(.615), r * 1.25); lotus(g, U(.645), W(.752), r * .95, .85); lotus(g, U(.36), W(.718), r * .60, .45); lotus(g, U(.55), W(.44), r * .55, .40)
    for a, b, t in ((.60, .36, .5), (.42, .33, 2.2), (.53, .24, 4), (.47, .13, 1), (.36, .46, 3), (.66, .55, 5)):
        petal(g, U(a), W(b), r * .22, r * .07, t, 230)  # drifting petals
    pv = d.get(); yy, xx = np.mgrid[0:h, 0:w].astype(float); b = yy / h; wd = .30 * (1 + .24 * b); ex = np.minimum((1 - np.abs(xx / w - .5) * 2) * wd / 2, (1 - b) * .765); R = (slice(y, y + h), slice(x, x + w))
    em[R] = pv * (ex > .006); k = np.sqrt(np.clip(1 - ((ex - .0022) / .0018) ** 2, 0, 1)); pipe[R] = k; hh[R] = (noise((h, w), (7, 60), 903) - .5) * .0001 + .0010 * k - .0005 * np.exp(-((ex - .0052) / .0008) ** 2); ln = band((yy / h) * .765 + xx / w * wd, ex - .0085, "line", 1, .0011, 1500); em[R] = np.maximum(em[R], ln * .9)
    # the yoke: one open lotus at the middle, stems and buds running out to the shoulders
    x, y, w, h = K.SILK["yoke"]; x0, y0, x1, y1 = K.YOKE_BOX; to = lambda a, b: ((a - x0) / (x1 - x0) * w, (y1 - b) / (y1 - y0) * h); px = w / (x1 - x0); d = Sheet(w, h, 4)  # noqa: E731
    for s_ in (1, -1):
        stem(d, [to(0, 1.176), to(s_ * .03, 1.170), to(s_ * .06, 1.188), to(s_ * .088, 1.214), to(s_ * .098, 1.246)], 2.6); stem(d, [to(s_ * .055, 1.184), to(s_ * .085, 1.178), to(s_ * .108, 1.186)], 2.2); stem(d, [to(s_ * .078, 1.203), to(s_ * .066, 1.226), to(s_ * .064, 1.243)], 2.0)
        lotus(d, *to(s_ * .099, 1.243), .026 * px, .62); lotus(d, *to(s_ * .064, 1.240), .018 * px, .42); leaf(d, *to(s_ * .115, 1.190), .016 * px, .42, -s_ * .4); leaf(d, *to(s_ * .042, 1.163), .015 * px, .40, s_ * .3)
    lotus(d, *to(0, 1.176), .046 * px); half = K.spline(K.YOKE, 80); out = np.vstack([half, (half * [-1, 1])[-2:0:-1]]); e, s = outline_field(np.array([to(*p) for p in out]), w, h); e, s = e / px, s / px
    R = (slice(y, y + h), slice(x, x + w)); low = ss(1.180, 1.215, y1 - np.mgrid[0:h, 0:w][0] / h * (y1 - y0))  # (no edge below the bust: a line there makes a short top and a bare belly of one tunic)
    k = np.sqrt(np.clip(1 - ((e - .0020) / .0019) ** 2, 0, 1)) * low; pipe[R] = k; em[R] = np.maximum(d.get() * (e > .006), band(s, e - .0068, "line", 1, .0010, px) * .9 * low); hh[R] = (noise((h, w), (7, 60), 904) - .5) * .0001 + .0012 * k - .0006 * np.exp(-((e - .0048) / .0008) ** 2)
    # the pond goes on from the yoke to the belt, and round medallions are woven all over: at any light this is cloth
    d = Sheet(480, 420, 3); to = lambda a, b: ((a + .16) / .32 * 480, (1.20 - b) / .28 * 420)  # noqa: E731
    for q, wd in (([(0, 1.160), (.012, 1.12), (-.010, 1.07), (.006, 1.02), (0, .93)], 3.4), ([(.045, 1.150), (.062, 1.11), (.040, 1.06), (.052, .93)], 2.8), ([(-.045, 1.150), (-.060, 1.10), (-.044, 1.05), (-.056, .93)], 2.8)):
        stem(d, [to(*a) for a in q], wd)
    lotus(d, *to(.062, 1.105), 30, .7); lotus(d, *to(-.062, 1.090), 34, .9); lotus(d, *to(-.004, 1.070), 26, .45)
    for a, b, r, t in ((.028, 1.120, 20, -.3), (-.030, 1.128, 18, .3), (.030, 1.045, 26, -.2), (-.026, 1.030, 24, .25), (.082, 1.050, 20, -.3), (-.088, 1.040, 20, .3)):
        leaf(d, *to(a, b), r, .40, t)
    a = nd.map_coordinates(d.get(), [(1.20 - Y) / .28 * 420, (X + .16) / .32 * 480], order=1); em = np.maximum(em, a * (torso & (Z > .01)) * ss(1.165, 1.150, Y))
    u, v = np.where(arm, ta * .050, th * .135) / .046, Y / .040; v0 = np.floor(v); u = u + .5 * (v0 % 2); fu, fv = (u % 1 - .5) * .046, (v % 1 - .5) * .040; r = np.hypot(fu, fv); a = np.arctan2(fv, fu)
    dam = np.where(body & ~tro, np.maximum(np.exp(-((r - .0135) / .0008) ** 2), (r < .0050 + .0055 * np.abs(np.cos(a * 4))) * 1.0), 0) * (1 - ss(.05, .2, em)); dam = nd.gaussian_filter(dam, .6)
    x, y, w, h = K.SILK["collar"]; R = (slice(y, y + h), slice(x, x + w)); yy, xx = np.mgrid[0:h, 0:w].astype(float); t = yy / h; em[R] = tiled(sc, xx / w * 7, (t - .16) / .50) * .95; k = np.sqrt(np.clip(1 - ((t - .09) / .05) ** 2, 0, 1)); pipe[R] = k; hh[R] = .0011 * k
    em = nd.gaussian_filter(em, .5); on = ss(.12, .30, em); yy, xx = np.mgrid[0:n, 0:n]; thr = np.sin((xx + yy) * 1.9) * .5 + .5; hh += .0007 * nd.gaussian_filter(on, .8) + .0006 * nd.gaussian_filter(em, .6) + .00010 * thr * on
    base = np.ones((n, n, 3)) * hexc("#efe9de") * (.965 + .05 * n1)[..., None]; occ = nd.gaussian_filter(c.occ, 2); base *= (np.array([.86, .84, .82]) + np.array([.14, .16, .18]) * occ[..., None]); base *= (1 - dam[..., None] * [.10, .105, .115]); hh += .00012 * dam; c.ao = .5 + .5 * occ
    g = lay(np.ones((n, n, 3)) * hexc("#9a6c28"), hexc("#e8c67e"), np.clip(em * 1.05, 0, 1)) * (.88 + .16 * thr)[..., None]; base = lay(base, g, on); base = lay(base, hexc("#cfa455"), pipe * .92)
    me = np.maximum(on * .72, pipe * .6); return hh, np.clip(base, 0, 1), np.clip(.50 + .06 * (n1 - .5) - .16 * np.maximum(on, pipe) - .12 * dam, .2, 1), me, None


def gold(c):
    """Slim gold: cuffs with a lotus border, clasps, buttons, sandal straps, the hair cord; the sandals' soles."""
    n = c.n; import geo_const as K; hh = np.zeros((n, n)); C = np.ones((n, n, 3)) * .5; Ro = np.full((n, n), .3); M = np.ones((n, n)); sc = scroll(240, 150)
    for i, (nm, (x, y, w, h)) in enumerate(K.GOLD.items()):
        R = (slice(y, y + h), slice(x, x + w)); yy, xx = np.mgrid[0:h, 0:w].astype(float); u, t = xx / w, yy / h; q = np.zeros((h, w)); e = np.minimum(t, 1 - t)
        if nm == "cuff":
            q = tiled(sc, u * 5, (t - .24) / .52) * .0009; bead = ((u * 60) % 1 - .5) * w / 60; q += .0011 * np.sqrt(np.clip(1 - (bead ** 2 + ((e - .145) * h) ** 2) / 49, 0, 1)); q += .0006 * np.exp(-((e - .20) / .012) ** 2) + .0006 * np.exp(-((e - .09) / .012) ** 2)
        elif nm in ("clasp", "button"):
            d = Sheet(w, h, 4); [petal(d, w / 2, h / 2, w * .40, w * .085, a * TAU / 8 + .39, 170) for a in range(8)]; [petal(d, w / 2, h / 2, w * .30, w * .085, a * TAU / 8, 240) for a in range(8)]; d.dot(w / 2, h / 2, w * .08, 255); q = nd.gaussian_filter(d.get(), .8) * .0012
        elif nm == "shoe":  # (u runs round the foot from the top; v from ankle to toe)
            n2 = h * 2; d = Sheet(n2, n2, 4); lotus(d, n2 / 2, n2 * .60, n2 * .30); leaf(d, n2 * .24, n2 * .62, n2 * .13, .42, -.3); leaf(d, n2 * .76, n2 * .62, n2 * .13, .42, .3); stem(d, [(n2 * .1, n2 * .70), (n2 * .3, n2 * .67), (n2 * .5, n2 * .62), (n2 * .7, n2 * .67), (n2 * .9, n2 * .70)], 5)  # 12 cm of cloth; the map is 2.3 times denser across than along
            em = nd.map_coordinates(d.get()[::-1], [(t * .25 - .160) / .12 * n2, (((u + .5) % 1 - .5) * .25 / .12 + .5) * n2], order=1)
            q = em * .0006
        elif nm == "strap":
            q = .0005 * np.exp(-((e - .22) / .05) ** 2) + .0005 * np.maximum(0, np.sin(u * TAU * 60) * np.sin(t * np.pi)) * (e > .3)
        elif nm == "cord":
            q = .0009 * np.abs(np.sin(u * TAU * 24 + t * 9))
        col, ro, me = bronze(q, c.occ[R], 950 + i, 0, gold=True)
        if nm == "sole":  # cream leather above and below, a gold welt round the edge
            lc, lr = leather((h, w), "#a98c66", 960); k, sh = stitch(u * .55, (t - .79) * .05, w / .55, .004, .002, .0008); lc = lay(lc, hexc("#f0dcae"), k * (t > .7)); me = me * ((t > .52) & (t < .72)); g = me[..., None] > .1; col = np.where(g, col, lc); ro = np.where(g[..., 0], ro, lr); q = sh * (t > .7)
        if nm == "shoe":
            on = ss(.12, .3, em); col = lay(np.ones((h, w, 3)) * hexc("#ece4d6"), hexc("#d2a552"), on); ro = np.where(on > .5, .34, .5); me = on * .7
        hh[R], C[R], Ro[R], M[R] = q, col, ro, me
    return hh, C, Ro, M, None


PAINT = dict(silk=silk, gold=gold, armour=armour, suit=suit, cape=cape, hat=hat, head=head, limb=limb, eye=eye, lash=lash, hair=hair)
