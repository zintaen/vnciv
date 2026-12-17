"""culture3d, road group: motorbikes (xe số, tay ga, xe ôm), ba gác, công nông, xe bò, xích lô, city bus, taxi, a
cable-car gondola, a metre-gauge passenger coach and a metro car. Executed by vnkit_c.py inside vnkit.py's namespace
(helpers box, cyl, lathe, loft, sweep, M, rider, ... come from there; lit / lamps / pillion / LIGHTS / legs4 from
vnkit_v.py when the vehicles2 ids are built there).

sources (proportions):
  underbone  SYM Symba 100 (licensed Super Cub design): wheelbase 1225, length 1900, width 690, seat 760 mm, tyres
             2.50-17; Honda C100: wheelbase 1180, length 1780, seat 760 mm, 2.25x17
             https://en.wikipedia.org/wiki/Honda_Super_Cub
  scooter    Honda Vision 110: 1925 x 686 x 1125 mm, wheelbase 1280 mm, seat 785 mm, 14 in wheels
             https://honda.co.uk/motorcycles/range/scooter/vision-110/specifications.html
  xích lô    three wheels, passengers seated in front, the driver pedalling behind
             https://vi.wikipedia.org/wiki/Xích_lô
  train_se   metre gauge (1000 mm) https://en.wikipedia.org/wiki/Rail_transport_in_Vietnam ; the coach's 20 m x 2.8 m
             body is an estimate (no published VNR coach drawing found), marked as such in the note
  metro_car  standard gauge 1435 mm, 3-car Hitachi sets (HCMC line 1)
             https://en.wikipedia.org/wiki/Line_1_(Ho_Chi_Minh_City_Metro) ; car 20 m x 2.95 m is an estimate
  taxi       B-segment sedan class (Toyota Vios XP150: 4425 x 1730 x 1475 mm, wheelbase 2550 mm)
             https://en.wikipedia.org/wiki/Toyota_Vios ; generic shape, no brand
  xe bò      bò vàng Việt Nam (small yellow cattle, ~1.0-1.15 m at the withers) https://vi.wikipedia.org/wiki/Bò_vàng_Việt_Nam ;
             cart wheels 1.3 m (estimate from photographs)
  bus, công nông, ba gác, gondola: footprints kept from the previous kit models (traffic code spacing); bus 10.5 x 2.5 m
             with 22.5 in wheels, gondola an 8-seat cabin ~1.8 x 2.0 m; shapes after common Vietnamese types, no brand,
             livery, logo or text.
"""
from math import pi, sin, cos, atan2, hypot

CW = "#e9e6de"   # off-white body parts
BLK = "plastic_black"


# --------------------------------------------------------------------------------------------- shared shapes ------
def ring(prof, seg):
    """A closed profile [(r, y)…] revolved around y (a torus-like solid, wrapping both ways)."""
    V, F, n = [], [], len(prof)
    for i in range(seg):
        a = 2 * pi * i / seg
        V.extend((r * sin(a), y, r * cos(a)) for r, y in prof)
    for i in range(seg):
        i2 = (i + 1) % seg
        for k in range(n):
            k2 = (k + 1) % n
            F.append((i * n + k, i * n + k2, i2 * n + k2, i2 * n + k))
    return V, F


def rrect(w, y0, y1, z, c, n=2, top_w=None):
    """A rounded rectangle section at z (counter-clockwise seen from +z), n points per corner; top_w narrows the top."""
    xb, xt = w / 2, (top_w if top_w is not None else w) / 2
    c = min(c, xt * 0.9, xb * 0.9, (y1 - y0) * 0.45)
    pts = []
    for cx, cy, a0 in ((xb - c, y0 + c, -pi / 2), (xt - c, y1 - c, 0.0), (-xt + c, y1 - c, pi / 2), (-xb + c, y0 + c, pi)):
        for k in range(n + 1):
            a = a0 + pi / 2 * k / n
            pts.append((cx + c * cos(a), cy + c * sin(a), z))
    return pts


def tyre(A, x, y, z, r, w, seg=20, mat="tyre"):
    """A tyre with a rounded tread (axis along x)."""
    h = min(0.09, r * 0.28)
    prof = [(r - h, -w * 0.42), (r - h * 0.3, -w * 0.5), (r - 0.01, -w * 0.32), (r - 0.01, w * 0.32),
            (r - h * 0.3, w * 0.5), (r - h, w * 0.42)]
    A.add(ring(prof, seg), mat, M(x, y, z, 0, 0, pi / 2))
    return r - h


def spoke_wheel(A, x, y, z, r, w, n=10, seg=18, hub_w=0.11):
    """A motorbike / bicycle wheel: tyre, chrome rim channel, drum hub, n wire spokes."""
    ri = tyre(A, x, y, z, r, w, seg)
    A.add(ring([(ri - 0.022, -w * 0.38), (ri + 0.004, -w * 0.42), (ri + 0.004, w * 0.42), (ri - 0.022, w * 0.38)], seg), "chrome", M(x, y, z, 0, 0, pi / 2))
    A.add(lathe([(0.03, -hub_w / 2), (0.065, -hub_w / 2), (0.065, hub_w / 2), (0.03, hub_w / 2)], 10), "alu", M(x, y, z, 0, 0, pi / 2))
    for k in range(n):
        a = 2 * pi * k / n
        side = 1 if k % 2 else -1
        p0 = (x + side * hub_w * 0.45, y + 0.06 * sin(a + 0.5), z + 0.06 * cos(a + 0.5))
        p1 = (x + side * 0.01, y + (ri - 0.02) * sin(a), z + (ri - 0.02) * cos(a))
        A.add(r_rod(p0, p1, 0.0035, 3), "steel")


def cast_wheel(A, x, y, z, r, w, rim_r, n=5, seg=20, mat="alu"):
    """A cast wheel: tyre, rim and n flat spokes (scooters, cars)."""
    ri = tyre(A, x, y, z, r, w, seg)
    A.add(ring([(ri - 0.03, -w * 0.4), (ri + 0.003, -w * 0.44), (ri + 0.003, w * 0.44), (ri - 0.03, w * 0.4)], seg), mat, M(x, y, z, 0, 0, pi / 2))
    A.add(cyl(rim_r * 0.28, rim_r * 0.28, w * 0.7, 10), mat, M(x, y, z, 0, 0, pi / 2))
    for k in range(n):
        a = 2 * pi * k / n
        L = ri - 0.03 - rim_r * 0.25
        m = (rim_r * 0.25 + L / 2)
        A.add(box(w * 0.3, L, 0.04), mat, M(x, y + m * sin(a + pi / 2), z + m * cos(a + pi / 2), -a, 0, 0))
    A.add(cyl(rim_r * 0.7, rim_r * 0.7, w * 0.35, 12), "steel_dark", M(x, y, z, 0, 0, pi / 2))  # disc / drum behind


def r_rod(p0, p1, r, seg=6):
    """A straight round rod from p0 to p1."""
    return sweep([p0, p1], r, seg)


def fender_arc(A, cx, cy, cz, R, a0, a1, half_w, th, mat, tint=0, n=8):
    """A mudguard: an arc of radius R around the axle (cx, cy, cz) from angle a0 to a1 (0 = +z, pi/2 = up)."""
    pts = [(cx, cy + R * sin(a0 + (a1 - a0) * k / n), cz + R * cos(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]
    A.add(sweep(pts, half_w, 8, scale_y=th / half_w), mat, tint=tint)


def lens(A, x, y, z, rx, ry, mat, depth=0.03, ry_rot=0.0, rx_rot=0.0):
    """An oval lamp lens facing +z (rotate with ry_rot / rx_rot)."""
    A.add(sphere(1.0, 8, 4, y0=0.0), mat, M(x, y, z, pi / 2 + rx_rot, ry_rot, 0, rx, depth, ry))


def blank_plate(A, x, y, z, w=0.19, h=0.14, rx=0.0, ry=0.0, col="sign_white", rear=False):
    """A bordered Vietnamese number plate without characters (no text anywhere in the kit)."""
    dz = -1 if not rear else 1
    m = M(x, y, z, rx, ry, 0)
    A.add(box(w + 0.012, h + 0.012, 0.005), "steel_dark", m @ M(0, 0, 0.005 * dz))
    A.add(box(w + 0.006, h + 0.006, 0.006), "#ffffff", m @ M(0, 0, 0.002 * dz), trim="inox", sheet="modern")
    A.add(box(w, h, 0.008), col, m, bev=0.002)
    for sx in (-1, 1):
        A.add(cyl(0.004, 0.004, 0.01, 6), "chrome", m @ M(sx * (w * 0.4), h * 0.34, -0.002 * dz, pi / 2, 0, 0))


# ------------------------------------------------------------------------------------------- motorbikes ----------
UB = dict(zf=0.62, zr=-0.605, r=0.28)  # SYM Symba / Super Cub class: wheelbase 1.225, 2.50-17 tyres


@replace("veh_underbone", "vehicles", wear=0.35,
         note="xe số (Cub / Wave-style underbone, generic, no logo): step-through frame, curved leg shield, 17 in spoked "
              "wheels, chrome muffler and rear rack, wheelbase 1.225 m; paint A = body, paint B = rider")
def veh_underbone(A):
    zf, zr, r = UB["zf"], UB["zr"], UB["r"]
    spoke_wheel(A, 0, r, zf, r, 0.065)
    spoke_wheel(A, 0, r, zr, r, 0.075)
    # front fork (chrome stanchions, painted lower covers) up to the steering head
    head = (0.42, 0.9)
    for sx in (1, -1):
        A.add(r_rod((sx * 0.065, r, zf), (sx * 0.06, head[1], head[0] + 0.03), 0.018, 8), "chrome")
        A.add(r_rod((sx * 0.065, r - 0.01, zf + 0.005), (sx * 0.064, 0.52, zf - 0.1), 0.027, 8), "paint_matte", tint=1)
    fender_arc(A, 0, r, zf, r + 0.045, -0.35, 2.0, 0.065, 0.012, "paint", tint=1)
    # handlebar cover with the headlamp, speedo top, grips, levers, mirrors
    hz = 0.47
    secs = [rrect(0.2, 0.9, 1.02, hz - 0.11, 0.05, 2, 0.16), rrect(0.3, 0.88, 1.06, hz, 0.06, 2, 0.26),
            rrect(0.26, 0.9, 1.04, hz + 0.1, 0.05, 2, 0.2), rrect(0.16, 0.92, 1.0, hz + 0.16, 0.04, 2, 0.12)]
    A.add(loft(secs), "paint", tint=1)
    A.add(box(0.14, 0.02, 0.09), "glass", M(0, 1.065, hz - 0.03, -0.25, 0, 0), bev=0.008)  # meter
    A.add(ring([(0.046, -0.008), (0.058, -0.008), (0.058, 0.008), (0.046, 0.008)], 10), "chrome", M(0, 0.965, hz + 0.145, pi / 2, 0, 0, 1.15, 0.85, 1))
    lens(A, 0, 0.965, hz + 0.155, 0.065, 0.045, "glass_lamp", 0.025)
    for sx in (1, -1):
        A.add(box(0.018, 0.24, 0.018), "#ffffff", M(sx * 0.19, 0.62, 0.34, -0.24, 0, 0), trim="inox", sheet="modern")
        lens(A, sx * 0.13, 0.96, hz + 0.09, 0.03, 0.022, "lens_amber", 0.02, sx * 0.7)
        A.add(r_rod((sx * 0.13, 1.03, hz), (sx * 0.33, 1.035, hz - 0.03), 0.011, 6), "chrome")
        A.add(r_rod((sx * 0.25, 1.035, hz - 0.025), (sx * 0.34, 1.035, hz - 0.035), 0.017, 8), "rubber")
        A.add(r_rod((sx * 0.2, 1.05, hz + 0.01), (sx * 0.31, 1.04, hz + 0.06), 0.006, 4), "alu")  # lever
        A.add(r_rod((sx * 0.16, 1.05, hz - 0.02), (sx * 0.24, 1.32, hz - 0.06), 0.007, 5), "chrome")
        A.add(sphere(1.0, 8, 4), "steel_dark", M(sx * 0.26, 1.36, hz - 0.06, 0, sx * 0.3, 0, 0.055, 0.04, 0.015))
    # leg shield: curved in plan, convex forward, leaning with the fork
    ls = []
    for y, w, zc in ((0.36, 0.26, 0.3), (0.52, 0.42, 0.33), (0.7, 0.44, 0.37), (0.86, 0.26, 0.41)):
        pts = []
        for k in range(9):
            u = -1 + 2 * k / 8
            pts.append((u * w / 2, y, zc + 0.05 * (1 - u * u)))
        for k in range(8, -1, -1):
            u = -1 + 2 * k / 8
            pts.append((u * w / 2 * 0.97, y, zc + 0.05 * (1 - u * u) - 0.028))
        ls.append(pts)
    A.add(loft(ls), "paint", tint=1)
    # backbone tunnel (the "under bone") from the head down to the floor and up under the seat
    A.add(sweep([(0, 0.86, 0.36), (0, 0.6, 0.26), (0, 0.46, 0.12), (0, 0.44, -0.02), (0, 0.5, -0.14)], 0.085, 10, scale_y=0.75), "paint", tint=1)
    # engine: horizontal finned cylinder pointing forward, alloy crankcase, covers
    A.add(lathe([(0.0, -0.13), (0.15, -0.13), (0.165, -0.1), (0.165, 0.1), (0.15, 0.13), (0.0, 0.13)], 14), "alu", M(0, 0.3, -0.02, 0, 0, pi / 2, 1, 1, 1))
    A.add(sphere(0.11, 8, 4, y0=0), "alu", M(0.13, 0.3, 0.0, 0, 0, -pi / 2, 1, 0.35, 1))     # magneto cover (left)
    A.add(sphere(0.12, 8, 4, y0=0), "alu", M(-0.13, 0.28, -0.03, 0, 0, pi / 2, 1, 0.35, 1))  # clutch cover (right)
    fins = []
    for k in range(5):
        fins += [(0.075, 0.04 * k), (0.075, 0.04 * k + 0.012), (0.056, 0.04 * k + 0.016), (0.056, 0.04 * k + 0.036)]
    A.add(lathe([(0.0, -0.01)] + fins + [(0.06, 0.215), (0.0, 0.215)], 8), "alu", M(0, 0.33, 0.12, pi / 2 - 0.12, 0, 0))
    A.add(box(0.1, 0.1, 0.08), "steel_dark", M(0, 0.31, 0.37), bev=0.015)  # head cover
    # rear body under the seat, tail
    rb = [rrect(0.24, 0.5, 0.72, -0.08, 0.06, 2), rrect(0.32, 0.46, 0.74, -0.3, 0.08, 2), rrect(0.3, 0.5, 0.75, -0.6, 0.08, 2),
          rrect(0.2, 0.6, 0.78, -0.86, 0.06, 2), rrect(0.12, 0.66, 0.76, -0.93, 0.04, 2)]
    A.add(loft(rb), "paint", tint=1)
    A.add(loft([rrect(0.235, 0.49, 0.55, z, 0.02, 1) for z in (-0.12, -0.75)]), BLK)  # lower trim
    # seat (long, for two)
    A.add(loft([rrect(0.2, 0.72, 0.79, 0.04, 0.03, 2), rrect(0.27, 0.72, 0.815, -0.1, 0.04, 2), rrect(0.27, 0.72, 0.8, -0.55, 0.04, 2),
                rrect(0.22, 0.73, 0.79, -0.74, 0.035, 2)]), "vinyl")
    # rear rack, tail lamp, plate, rear mudguard
    for sx in (1, -1):
        A.add(sweep([(sx * 0.1, 0.79, -0.62), (sx * 0.11, 0.84, -0.72), (sx * 0.11, 0.84, -0.94), (0, 0.84, -0.97)], 0.011, 6), "chrome")
    for z in (-0.78, -0.86):
        A.add(r_rod((0.11, 0.84, z), (-0.11, 0.84, z), 0.009, 5), "chrome")
    A.add(box(0.16, 0.075, 0.045), "steel_dark", M(0, 0.77, -0.942), bev=0.012)
    A.add(box(0.15, 0.065, 0.05), "lens_red", M(0, 0.77, -0.95), bev=0.015)
    for sx in (1, -1):
        lens(A, sx * 0.13, 0.75, -0.9, 0.025, 0.02, "lens_amber", 0.02, pi + sx * 0.5)
    fender_arc(A, 0, r, zr, r + 0.05, 1.7, 2.6, 0.06, 0.01, BLK)
    blank_plate(A, 0, 0.58, -0.986, rx=0.25, rear=True)
    # swingarm, chain case (left), two rear shocks, muffler (right), foot pegs
    for sx in (1, -1):
        A.add(r_rod((sx * 0.09, 0.3, -0.12), (sx * 0.09, r, zr), 0.022, 6), "steel_dark")
        A.add(r_rod((sx * 0.12, r + 0.02, zr + 0.06), (sx * 0.12, 0.68, zr + 0.12), 0.02, 8), "chrome")
        A.add(cyl(0.03, 0.03, 0.2, 8), "steel_dark", M(sx * 0.12, 0.5, zr + 0.095, -0.16, 0, 0))  # spring cover
        A.add(r_rod((sx * 0.1, 0.27, 0.16), (sx * 0.2, 0.27, 0.16), 0.016, 6), "rubber")
    A.add(capsule(0.045, 0.6, 8, 3), BLK, M(0.12, 0.3, -0.33, pi / 2 + 0.05, 0, 0, 1, 1.3, 1))
    A.add(sweep([(-0.03, 0.27, 0.37), (-0.06, 0.16, 0.25), (-0.1, 0.16, 0.0), (-0.13, 0.22, -0.18)], 0.022, 8), "chrome")
    A.add(lathe([(0.0, 0.0), (0.045, 0.0), (0.058, 0.08), (0.06, 0.42), (0.05, 0.52), (0.03, 0.56), (0.0, 0.56)], 12), "chrome",
          M(-0.14, 0.24, -0.18, -pi / 2 + 0.12, 0, 0))
    A.add(box(0.014, 0.072, 0.3), "#ffffff", M(-0.2, 0.27, -0.42, 0.12, 0, 0), bev=0.004, trim="inox", sheet="modern")  # heat shield
    mh_rider(A, -0.28, 0.8, "#2f6db5", reach=0.75, bar_y=1.03)  # noqa: F821


UB_LIGHTS = ([(0, 0.965, 0.63)], [(0, 0.77, -0.98)], 0.13)


@replace("veh_xeom", "vehicles2", wear=0.45,
         note="xe ôm: an underbone (xe số) with its rider (faded jacket = paint B) and a passenger; paint A = body")
def veh_xeom(A):
    veh_underbone(A)
    pillion(A)  # noqa: F821 (vnkit_v.py)
    lamps_c("veh_xeom", *UB_LIGHTS)


def lamps_c(name, head, tail, half):
    lit(name, head, tail, half)  # noqa: F821 (vnkit_v.py: kit.json lights)


@replace("veh_bagac", "vehicles2", wear=0.55,
         note="xe ba gác máy: an underbone front end pulling a flat steel-framed bed of 20 L water jugs on two wheels; "
              "paint A = front body, paint B = rider")
def veh_bagac(A):
    r = 0.27
    zf = 1.0
    spoke_wheel(A, 0, r, zf, r, 0.07)
    for sx in (1, -1):
        cast_wheel(A, sx * 0.52, r, -0.62, r, 0.09, r, 5, 18, "steel")
        fender_arc(A, sx * 0.52, r, -0.62, r + 0.04, 0.5, 2.6, 0.06, 0.01, "steel_dark")
    for sx in (1, -1):
        A.add(r_rod((sx * 0.065, r, zf), (sx * 0.06, 0.92, zf - 0.2), 0.02, 8), "chrome")
    fender_arc(A, 0, r, zf, r + 0.045, -0.3, 2.0, 0.065, 0.012, "paint", tint=1)
    hz = 0.82
    A.add(loft([rrect(0.2, 0.88, 1.0, hz - 0.1, 0.05, 2, 0.16), rrect(0.3, 0.86, 1.04, hz, 0.06, 2, 0.26),
                rrect(0.16, 0.9, 0.98, hz + 0.15, 0.04, 2, 0.12)]), "paint", tint=1)
    lens(A, 0, 0.945, hz + 0.145, 0.06, 0.042, "glass_lamp", 0.025)
    A.add(ring([(0.042, -0.007), (0.053, -0.007), (0.053, 0.007), (0.042, 0.007)], 10), "chrome", M(0, 0.945, hz + 0.138, pi / 2, 0, 0, 1.12, 0.85, 1))
    for sx in (1, -1):
        lens(A, sx * 0.13, 0.94, hz + 0.08, 0.026, 0.02, "lens_amber", 0.018, sx * 0.65)
        A.add(r_rod((sx * 0.13, 1.01, hz), (sx * 0.33, 1.02, hz - 0.03), 0.011, 6), "chrome")
        A.add(r_rod((sx * 0.25, 1.02, hz - 0.025), (sx * 0.34, 1.02, hz - 0.035), 0.017, 8), "rubber")
    ls = []
    for y, w, zc in ((0.36, 0.26, 0.66), (0.55, 0.42, 0.7), (0.84, 0.26, 0.76)):
        ls.append([(u * w / 2, y, zc + 0.05 * (1 - u * u)) for u in (-1, -0.5, 0, 0.5, 1)] +
                  [(u * w / 2 * 0.97, y, zc + 0.05 * (1 - u * u) - 0.028) for u in (1, 0.5, 0, -0.5, -1)])
    A.add(loft(ls), "paint", tint=1)
    A.add(sweep([(0, 0.84, 0.7), (0, 0.5, 0.55), (0, 0.44, 0.3), (0, 0.5, 0.12)], 0.08, 10, scale_y=0.75), "paint", tint=1)
    A.add(lathe([(0.0, -0.13), (0.16, -0.13), (0.16, 0.13), (0.0, 0.13)], 12), "alu", M(0, 0.3, 0.3, 0, 0, pi / 2))
    A.add(loft([rrect(0.26, 0.48, 0.72, z, 0.07, 2) for z in (0.25, 0.02)]), "paint", tint=1)
    A.add(loft([rrect(0.26, 0.72, 0.8, z, 0.035, 2) for z in (0.3, -0.05)]), "vinyl")
    # the bed: steel channel frame, UV wood-grain plank floor, low sides, hitched under the seat
    A.add(r_rod((0, 0.42, 0.1), (0, 0.46, -0.2), 0.03, 8), "steel_dark")
    A.add(box(1.08, 0.06, 1.5), "steel_dark", M(0, 0.47, -0.55))
    for i in range(6):
        A.add(box(1.0, 0.025, 0.23), "#ffffff", M(0, 0.515, -1.18 + i * 0.25), trim="go_nha_san", sheet="highland")
    for sx in (1, -1):
        A.add(box(0.035, 0.16, 1.5), "steel_dark", M(sx * 0.53, 0.6, -0.55))
    A.add(box(1.08, 0.16, 0.035), "steel_dark", M(0, 0.6, -1.29))
    for i in range(3):
        for j in range(3):
            x, z = (j - 1) * 0.33, -0.12 - 0.42 * i
            A.add(lathe([(0.0, 0.0), (0.13, 0.0), (0.145, 0.03), (0.145, 0.32), (0.11, 0.4), (0.045, 0.43), (0.045, 0.47), (0.0, 0.47)], 12),
                  "plastic_blue", M(x, 0.53, z))
    for sx in (1, -1):
        A.add(box(0.2, 0.06, 0.04), "steel_dark", M(sx * 0.42, 0.6, -1.305))
        A.add(box(0.11, 0.05, 0.045), "lens_red", M(sx * 0.45, 0.6, -1.31))
        A.add(box(0.06, 0.05, 0.045), "lens_amber", M(sx * 0.35, 0.6, -1.31))
    blank_plate(A, 0, 0.44, -1.31, 0.19, 0.13, col="sign_yellow", rear=True)
    mh_rider(A, 0.35, 0.82, reach=0.5, bar_y=1.03)  # noqa: F821
    lamps_c("veh_bagac", [(0, 0.945, 0.97)], [(0.45, 0.6, -1.32), (-0.45, 0.6, -1.32)], 0.5)


# ---------------------------------------------------------------------------------------- scooter (tay ga) -------
def r_hsec(y, w, zc, d, bulge=0.06, n=8):
    """A horizontal section at height y (closed, in x/z): convex front face around zc, a flatter back face d behind."""
    front = [((-1 + 2 * k / n) * w / 2, y, zc + bulge * (1 - (-1 + 2 * k / n) ** 2)) for k in range(n + 1)]
    back = [((-1 + 2 * k / n) * w / 2 * 0.96, y, zc - d + bulge * 0.4 * (1 - (-1 + 2 * k / n) ** 2)) for k in range(n, -1, -1)]
    return front + back


@replace("veh_scooter", "vehicles", wear=0.3,
         note="xe tay ga (Vision-class scooter, generic, no logo): flat floor, apron with indicators, headlamp in the "
              "bar cover, 14 in cast wheels, wheelbase 1.28 m, seat 0.785 m; paint A = body, paint B = rider")
def veh_scooter(A):
    zf, zr, r = 0.64, -0.64, 0.255
    cast_wheel(A, 0, r, zf, r, 0.085, 0.2, 5, 18)
    cast_wheel(A, 0, r, zr, r, 0.095, 0.2, 5, 18)
    for sx in (1, -1):  # telescopic fork, raked ~27 deg
        A.add(r_rod((sx * 0.06, r, zf), (sx * 0.055, 0.86, 0.36), 0.02, 8), "steel_dark")
    fender_arc(A, 0, r, zf, r + 0.04, 0.3, 1.8, 0.07, 0.012, "paint", tint=1)
    # apron (front shield) and inner panel, one lofted shell from the floor up to the bar cover
    A.add(loft([r_hsec(0.3, 0.3, 0.34, 0.2), r_hsec(0.5, 0.4, 0.45, 0.2), r_hsec(0.74, 0.42, 0.5, 0.18),
                r_hsec(0.9, 0.3, 0.46, 0.14, 0.04)]), "paint", tint=1)
    for sx in (1, -1):
        lens(A, sx * 0.15, 0.74, 0.56, 0.035, 0.022, "lens_amber", 0.02, sx * 0.5)
    # bar cover with the headlamp, meter, grips, levers, mirrors
    hz = 0.4
    A.add(loft([rrect(0.22, 0.88, 1.0, hz - 0.12, 0.05, 2, 0.18), rrect(0.36, 0.9, 1.06, hz - 0.02, 0.06, 2, 0.3),
                rrect(0.3, 0.88, 1.02, hz + 0.1, 0.05, 2, 0.22), rrect(0.16, 0.9, 0.98, hz + 0.15, 0.04, 2, 0.12)]), "paint", tint=1)
    A.add(ring([(0.045, -0.007), (0.056, -0.007), (0.056, 0.007), (0.045, 0.007)], 10), "chrome", M(0, 0.945, hz + 0.138, pi / 2, 0, 0, 1.35, 0.72, 1))
    lens(A, 0, 0.945, hz + 0.145, 0.08, 0.035, "glass_lamp", 0.025)
    A.add(box(0.16, 0.015, 0.1), "glass", M(0, 1.065, hz - 0.06, -0.3, 0, 0), bev=0.006)
    for sx in (1, -1):
        A.add(r_rod((sx * 0.17, 1.03, hz - 0.03), (sx * 0.34, 1.035, hz - 0.06), 0.011, 6), "steel_dark")
        A.add(r_rod((sx * 0.25, 1.035, hz - 0.05), (sx * 0.35, 1.035, hz - 0.065), 0.018, 8), "rubber")
        A.add(r_rod((sx * 0.2, 1.05, hz - 0.01), (sx * 0.32, 1.045, hz + 0.04), 0.006, 4), "alu")
        A.add(r_rod((sx * 0.15, 1.05, hz - 0.05), (sx * 0.24, 1.3, hz - 0.08), 0.007, 5), "steel_dark")
        A.add(sphere(1.0, 8, 4), "plastic_black", M(sx * 0.26, 1.34, hz - 0.08, 0, sx * 0.3, 0, 0.06, 0.04, 0.015))
    # floorboard with its mat, side skirts
    A.add(box(0.36, 0.05, 0.6), "paint_matte", M(0, 0.29, 0.02), tint=1, bev=0.015)
    A.add(box(0.3, 0.012, 0.56), "rubber", M(0, 0.32, 0.02))
    for sx in (1, -1):
        A.add(box(0.018, 0.025, 0.52), "#ffffff", M(sx * 0.185, 0.29, 0.02), trim="inox", sheet="modern")
    # rear body: wide under the seat, tapering to the tail
    A.add(loft([rrect(0.3, 0.3, 0.72, -0.24, 0.07, 2), rrect(0.37, 0.27, 0.78, -0.42, 0.09, 2), rrect(0.36, 0.36, 0.8, -0.72, 0.09, 2),
                rrect(0.26, 0.5, 0.8, -0.93, 0.07, 2), rrect(0.14, 0.58, 0.77, -1.0, 0.04, 2)]), "paint", tint=1)
    A.add(loft([rrect(0.3, 0.27, 0.36, z, 0.03, 1) for z in (-0.26, -0.7)]), BLK)
    A.add(loft([rrect(0.2, 0.72, 0.79, -0.05, 0.03, 2), rrect(0.3, 0.74, 0.85, -0.2, 0.05, 2), rrect(0.3, 0.76, 0.86, -0.62, 0.05, 2),
                rrect(0.23, 0.77, 0.84, -0.88, 0.04, 2)]), "vinyl")
    A.add(sweep([(0.15, 0.8, -0.66), (0.17, 0.84, -0.86), (0.08, 0.85, -0.98), (-0.08, 0.85, -0.98), (-0.17, 0.84, -0.86), (-0.15, 0.8, -0.66)], 0.013, 6), "plastic_black")
    A.add(box(0.18, 0.06, 0.045), "steel_dark", M(0, 0.74, -0.992), bev=0.01)
    A.add(box(0.17, 0.05, 0.048), "lens_red", M(0, 0.74, -1.0), bev=0.012)
    for sx in (1, -1):
        lens(A, sx * 0.12, 0.7, -0.99, 0.03, 0.02, "lens_amber", 0.02, pi + sx * 0.4)
    fender_arc(A, 0, r, zr, r + 0.04, 1.9, 2.7, 0.06, 0.01, BLK)
    blank_plate(A, 0, 0.5, -1.036, rx=0.2, rear=True)
    # CVT case and engine on the left (+x), a single rear shock, muffler on the right
    A.add(loft([rrect(0.1, 0.16, 0.42, z, 0.04, 2) for z in (-0.18, -0.4, -0.66)]), "alu", M(0.13, 0, 0))
    A.add(r_rod((0.13, 0.4, -0.55), (0.13, 0.66, -0.7), 0.022, 8), "steel_dark")
    A.add(lathe([(0.0, 0.0), (0.045, 0.0), (0.055, 0.06), (0.056, 0.34), (0.045, 0.4), (0.0, 0.4)], 12), "steel_dark",
          M(-0.15, 0.27, -0.6, -pi / 2 + 0.12, 0, 0))
    A.add(box(0.014, 0.075, 0.28), "#ffffff", M(-0.21, 0.28, -0.76, 0.12, 0, 0), bev=0.004, trim="inox", sheet="modern")
    mh_rider(A, -0.3, 0.8, "#c0392b", reach=0.7, bar_y=1.04)  # noqa: F821


# --------------------------------------------------------------------------------------------- xích lô ------------
@replace("veh_xichlo", "vehicles", wear=0.4,
         note="xích lô: passenger tub between two front wheels (paint A), folding canvas hood, the driver pedalling "
              "behind (paint B) on a bicycle rear end")
def veh_xichlo(A):
    r = 0.33
    for sx in (1, -1):
        spoke_wheel(A, sx * 0.47, r, 0.55, r, 0.045, 12, 16, 0.08)
        fender_arc(A, sx * 0.47, r, 0.55, r + 0.04, -0.2, 1.7, 0.035, 0.008, "paint", tint=1)
    spoke_wheel(A, 0, r, -0.95, r, 0.045, 12, 16, 0.1)
    fender_arc(A, 0, r, -0.95, r + 0.04, 1.6, 2.8, 0.035, 0.008, "steel_dark")
    A.add(r_rod((0.47, r, 0.55), (-0.47, r, 0.55), 0.018, 6), "steel_dark")  # front axle
    # the passenger tub: floor, sides with rolled armrests, backrest, cushions, footboard
    A.add(loft([rrect(0.84, 0.36, 0.6, z, 0.04, 2) for z in (0.95, 0.2)]), "paint", tint=1)
    A.add(box(0.86, 0.66, 0.07), "paint", M(0, 0.86, 0.2, -0.2, 0, 0), tint=1, bev=0.02)
    for sx in (1, -1):
        A.add(box(0.035, 0.32, 0.72), "paint", M(sx * 0.43, 0.74, 0.58), tint=1, bev=0.01)
        A.add(sweep([(sx * 0.44, 0.9, 0.22), (sx * 0.44, 0.9, 0.7), (sx * 0.44, 0.84, 0.92)], 0.028, 6), "chrome")
    A.add(box(0.76, 0.08, 0.56), "vinyl", M(0, 0.65, 0.55), bev=0.03)
    A.add(box(0.74, 0.5, 0.06), "vinyl", M(0, 0.95, 0.27, -0.2, 0, 0), bev=0.025)
    # UV wood-grain footboard slats, front chrome carriage lamp, rear tail reflector & plate
    for k in range(4):
        A.add(box(0.68, 0.02, 0.06), "#ffffff", M(0, 0.318, 0.94 + k * 0.075, -0.15, 0, 0), trim="go_lim", sheet="heritage")
    A.add(box(0.72, 0.03, 0.3), "steel_dark", M(0, 0.3, 1.05, -0.15, 0, 0))
    A.add(cyl(0.045, 0.045, 0.04, 10), "chrome", M(0, 0.46, 0.97, pi / 2, 0, 0))
    A.add(sphere(0.04, 8, 5), "glass_lamp", M(0, 0.46, 0.99))
    A.add(box(0.07, 0.04, 0.03), "lens_red", M(0, 0.62, -0.92))
    blank_plate(A, 0, 0.52, -0.92, 0.16, 0.11, rear=True)
    for sx in (1, -1):
        A.add(r_rod((sx * 0.3, 0.36, 0.92), (sx * 0.3, 0.28, 1.18), 0.012, 5), "steel_dark")
        A.add(box(0.03, 0.04, 0.06), "lens_amber", M(sx * 0.45, 0.85, 0.90))
    # folding hood (raised): canvas over three hoops with woven trim edge
    hood = []
    for z, yc, rr in ((0.12, 0.98, 0.44), (0.32, 1.02, 0.45), (0.6, 1.0, 0.44)):
        hood.append([(rr * cos(a), yc + rr * 0.8 * sin(a), z) for a in [i * pi / 10 for i in range(11)]] +
                    [((rr - 0.015) * cos(a), yc + (rr - 0.015) * 0.8 * sin(a), z) for a in [i * pi / 10 for i in range(10, -1, -1)]])
    A.add(loft(hood), "#2f4f44")
    A.add(box(0.86, 0.03, 0.06), "#ffffff", M(0, 1.35, 0.59), trim="phen_tre", sheet="highland")
    A.add(sweep([(0.44, 0.98, 0.6), (0.44, 0.86, 0.75)], 0.01, 4), "chrome")
    A.add(sweep([(-0.44, 0.98, 0.6), (-0.44, 0.86, 0.75)], 0.01, 4), "chrome")
    # the bicycle rear: frame, bottom bracket with crank and chainring, chain, saddle, handlebar behind the backrest
    bb = (0, 0.36, -0.36)
    for a, b in (((0, 0.5, 0.12), bb), ((0, 0.75, 0.1), (0, 1.0, -0.66)), (bb, (0, 1.0, -0.66)), ((0, 0.5, 0.12), (0, 0.75, 0.1))):
        A.add(r_rod(a, b, 0.024, 6), "paint", tint=1)
    for sx in (1, -1):
        A.add(r_rod((sx * 0.03, bb[1], bb[2]), (sx * 0.05, r, -0.95), 0.012, 5), "steel_dark")
        A.add(r_rod((sx * 0.02, 0.98, -0.68), (sx * 0.05, r, -0.95), 0.011, 5), "steel_dark")
    A.add(lathe([(0.0, -0.005), (0.1, -0.005), (0.1, 0.005), (0.0, 0.005)], 16), "steel", M(0.05, bb[1], bb[2], 0, 0, pi / 2))
    A.add(box(0.008, 0.012, 0.6), "steel_dark", M(0.05, 0.35, -0.65, 0.03, 0, 0))
    for sx, a in ((1, 0.6), (-1, 0.6 + pi)):
        p = (sx * 0.08, bb[1] - 0.16 * cos(a), bb[2] + 0.16 * sin(a))
        A.add(r_rod((sx * 0.06, bb[1], bb[2]), p, 0.01, 4), "steel")
        A.add(box(0.09, 0.02, 0.06), "rubber", M(sx * 0.12, p[1], p[2]))
    A.add(r_rod((0, 0.98, -0.66), (0, 1.02, -0.7), 0.014, 5), "steel")
    A.add(loft([rrect(0.14, 1.02, 1.07, -0.6, 0.02, 1), rrect(0.22, 1.02, 1.08, -0.78, 0.03, 1)]), "vinyl")
    A.add(r_rod((0, 0.9, 0.06), (0, 1.0, -0.17), 0.016, 6), "steel_dark")
    A.add(sweep([(0.3, 1.0, -0.24), (0.1, 1.0, -0.18), (-0.1, 1.0, -0.18), (-0.3, 1.0, -0.24)], 0.013, 6), "chrome")
    for sx in (1, -1):
        A.add(r_rod((sx * 0.24, 1.0, -0.22), (sx * 0.33, 1.0, -0.25), 0.017, 6), "rubber")
    mh_rider(A, -0.72, 1.02, reach=0.5, bar_y=1.0, lean=0.1, hat="nonla")  # noqa: F821
    mh_pillion(A, 0.42, 0.66, shirt="#3d7a52", helmet=None, t=0, hair=True, hat=None)  # noqa: F821 passenger, hands on knees


# -------------------------------------------------------------------------------------------------- xe bò --------
def r_ox(A, z0):
    """A Vietnamese yellow ox (bò vàng, ~1.15 m at the withers, ~2 m nose to tail), facing +z, its chest at z0 + 0.55."""
    c, c2, hoof = "#b07a42", "#9a6636", "#2e2620"
    secs = []
    for z, w, y0, y1 in ((-0.7, 0.26, 0.72, 1.08), (-0.55, 0.42, 0.62, 1.12), (-0.2, 0.5, 0.58, 1.12), (0.15, 0.5, 0.6, 1.16),
                         (0.42, 0.44, 0.66, 1.24), (0.6, 0.3, 0.78, 1.2)):
        secs.append([(w / 2 * cos(a), (y0 + y1) / 2 + (y1 - y0) / 2 * sin(a), z0 + z) for a in [i * pi / 6 for i in range(12)]])
    A.add(loft(secs), c)
    A.add(sphere(1.0, 8, 5), c2, M(0, 1.24, z0 + 0.38, 0, 0, 0, 0.13, 0.12, 0.2))           # hump
    A.add(sphere(1.0, 6, 4), c, M(0, 0.62, z0 + 0.5, 0, 0, 0, 0.06, 0.18, 0.14))             # dewlap
    A.add(sweep([(0, 1.08, z0 + 0.58), (0, 1.12, z0 + 0.78), (0, 1.0, z0 + 0.98)], [0.17, 0.15, 0.12], 8), c)  # neck
    A.add(loft([[(w / 2 * cos(a), y + h / 2 * sin(a), z0 + z) for a in [i * pi / 5 for i in range(10)]]
                for z, w, y, h in ((0.95, 0.24, 1.02, 0.28), (1.12, 0.2, 0.92, 0.24), (1.28, 0.16, 0.82, 0.16))]), c)  # head
    A.add(sphere(1.0, 6, 4), "#3a2e26", M(0, 0.8, z0 + 1.3, 0, 0, 0, 0.08, 0.07, 0.04))      # muzzle
    for sx in (1, -1):
        A.add(sphere(1.0, 6, 3), c2, M(sx * 0.15, 1.08, z0 + 0.98, 0, 0, sx * 0.5, 0.1, 0.03, 0.05))  # ears
        A.add(sweep([(sx * 0.07, 1.14, z0 + 1.0), (sx * 0.12, 1.22, z0 + 0.98), (sx * 0.13, 1.28, z0 + 1.02)], [0.022, 0.016, 0.006], 5), "#d8cfb8")
        A.add(sphere(0.018, 5, 3), "#14110f", M(sx * 0.1, 1.02, z0 + 1.1))
    for x, z in ((0.14, 0.42), (-0.14, 0.42), (0.14, -0.55), (-0.14, -0.55)):
        hind = z < 0
        pts = [(x, 0.8, z0 + z), (x, 0.5, z0 + z + (0.06 if hind else 0.0)), (x, 0.12, z0 + z + (-0.02 if hind else 0.02)), (x, 0.04, z0 + z)]
        A.add(sweep(pts, [0.085, 0.055, 0.042, 0.042], 6), c)
        A.add(cyl(0.045, 0.05, 0.07, 6), hoof, M(x, 0.035, z0 + z))
    A.add(sweep([(0, 1.05, z0 - 0.7), (0, 0.8, z0 - 0.76), (0, 0.45, z0 - 0.74)], 0.025, 5), c2)
    A.add(sphere(0.05, 5, 3), "#3a2e26", M(0, 0.42, z0 - 0.74))


def r_cartwheel(A, x, y, z, R, n=12):
    """A wooden cart wheel with an iron tyre, n spokes, a big hub (axis along x)."""
    A.add(ring([(R - 0.06, -0.035), (R, -0.04), (R, 0.04), (R - 0.06, 0.035)], 20), "wood_weathered", M(x, y, z, 0, 0, pi / 2))
    A.add(ring([(R - 0.003, -0.042), (R + 0.012, -0.04), (R + 0.012, 0.04), (R - 0.003, 0.042)], 20), "steel_dark", M(x, y, z, 0, 0, pi / 2))
    A.add(lathe([(0.0, -0.14), (0.07, -0.14), (0.09, -0.05), (0.09, 0.05), (0.07, 0.12), (0.0, 0.12)], 10), "wood_dark", M(x, y, z, 0, 0, -pi / 2))
    for k in range(n):
        a = 2 * pi * k / n
        A.add(r_rod((x, y + 0.08 * sin(a), z + 0.08 * cos(a)), (x, y + (R - 0.05) * sin(a), z + (R - 0.05) * cos(a)), 0.022, 5), "wood_weathered")


@replace("veh_xebo", "vehicles2", wear=0.6,
         note="xe bò: a yellow ox under a wooden yoke pulling a two-wheeled cart (1.3 m spoked wooden wheels) with a "
              "woven bamboo arched roof, the driver sitting on the front; paint B = driver's shirt")
def veh_xebo(A):
    r_ox(A, 1.0)
    R = 0.64
    for sx in (1, -1):
        r_cartwheel(A, sx * 0.66, R, -1.0, R)
    A.add(r_rod((0.75, R, -1.0), (-0.75, R, -1.0), 0.035, 8), "wood_dark")  # axle
    # bed and two long shafts (càng) running forward to the yoke on the ox's neck
    A.add(box(1.12, 0.07, 1.8), "#ffffff", M(0, 0.98, -0.95), trim="go_nha_san", sheet="highland")
    for sx in (1, -1):
        A.add(box(0.05, 0.22, 1.8), "wood_weathered", M(sx * 0.56, 1.12, -0.95))
        A.add(sweep([(sx * 0.42, 0.94, -1.6), (sx * 0.38, 0.95, 0.0), (sx * 0.22, 1.08, 1.55), (sx * 0.12, 1.2, 1.88)], 0.035, 6), "wood_weathered")
    A.add(sweep([(0.42, 1.26, 1.85), (0.2, 1.3, 1.86), (0, 1.31, 1.86), (-0.2, 1.3, 1.86), (-0.42, 1.26, 1.85)], 0.04, 6), "wood_dark")  # yoke
    for sx in (1, -1):
        A.add(r_rod((sx * 0.22, 1.28, 1.86), (sx * 0.2, 1.04, 1.86), 0.014, 4), "wood_dark")
    # woven arched roof (mui) over the back half, with rice sacks under it
    hood = []
    for z in (-1.85, -1.2, -0.45):
        hood.append([(0.6 * cos(a), 1.05 + 0.75 * sin(a), z) for a in [i * pi / 10 for i in range(11)]] +
                    [(0.58 * cos(a), 1.05 + 0.73 * sin(a), z) for a in [i * pi / 10 for i in range(10, -1, -1)]])
    A.add(loft(hood), "#ffffff", trim="phen_tre", sheet="highland")
    for z in (-1.82, -1.2, -0.48):
        A.add(sweep([(0.61 * cos(a), 1.05 + 0.76 * sin(a), z) for a in [i * pi / 8 for i in range(9)]], 0.015, 4), "bamboo_old")
    for i, (x, z) in enumerate(((0.25, -1.5), (-0.25, -1.5), (0.25, -0.95), (-0.22, -0.95))):
        A.add(capsule(0.2, 0.3, 8, 4), ("#e2d6b4", "#d8c9a0", "#c9b88a")[i % 3], M(x, 1.18, z, pi / 2, 0, 0, 1, 0.75, 1))
    mh_rider(A, -0.2, 1.0, reach=0.4, bar_y=1.05, lean=0.0, hat="nonla")  # noqa: F821 hands on the reins
    A.add(sweep([(0.22, 1.05, 0.2), (0.15, 1.15, 1.0), (0.08, 1.15, 1.9)], 0.005, 3), "rubber")
    LIGHTS["veh_xebo"] = {"head": [], "tail": [], "left": [], "right": []}  # noqa: F821 (vnkit_v.py)


# ---------------------------------------------------------------------------------------------- công nông --------
@replace("veh_congnong", "vehicles2", wear=0.6,
         note="xe công nông: a single-cylinder diesel with radiator, open flywheel and belt on a two-wheeled front unit "
              "steered by long tiller handles, pulling a wooden-sided bed of sacks on two big wheels; paint A = engine, "
              "paint B = driver's shirt")
def veh_congnong(A):
    for sx in (1, -1):
        cast_wheel(A, sx * 0.4, 0.3, 1.4, 0.3, 0.16, 0.24, 6, 16, "steel_dark")
        cast_wheel(A, sx * 0.66, 0.4, -1.0, 0.4, 0.2, 0.3, 6, 18, "steel_dark")
        fender_arc(A, sx * 0.66, 0.4, -1.0, 0.46, 0.4, 2.7, 0.12, 0.01, "steel_dark")
    A.add(r_rod((0.42, 0.3, 1.4), (-0.42, 0.3, 1.4), 0.03, 6), "steel_dark")
    # front unit: frame, engine block, cylinder head, radiator with core, water tank, flywheel, belt, exhaust
    A.add(box(0.5, 0.1, 0.9), "steel_dark", M(0, 0.48, 1.35))
    A.add(loft([rrect(0.4, 0.55, 0.92, z, 0.05, 2) for z in (0.98, 1.6)]), "paint", tint=1)
    A.add(box(0.34, 0.14, 0.26), "paint", M(0, 1.0, 1.25), tint=1, bev=0.02)
    A.add(box(0.56, 0.6, 0.14), "steel_dark", M(0, 0.95, 1.76), bev=0.02)
    for i in range(9):
        A.add(box(0.48, 0.018, 0.02), "alu", M(0, 0.71 + i * 0.055, 1.835))
    A.add(cyl(0.12, 0.12, 0.42, 12), "paint", M(0, 1.36, 1.72, 0, 0, pi / 2), tint=1)
    A.add(cyl(0.04, 0.04, 0.08, 6), "steel", M(0, 1.5, 1.72))
    A.add(lathe([(0.0, -0.03), (0.26, -0.03), (0.28, -0.015), (0.28, 0.015), (0.26, 0.03), (0.0, 0.03)], 18), "#b0302a", M(0.26, 0.82, 1.3, 0, 0, pi / 2))
    A.add(cyl(0.06, 0.06, 0.08, 8), "steel", M(0.3, 0.82, 1.3, 0, 0, pi / 2))
    A.add(sweep([(0.3, 0.98, 1.3), (0.3, 0.55, 0.98), (0.3, 0.42, 1.05), (0.3, 0.66, 1.42), (0.3, 0.98, 1.3)], 0.012, 4), "rubber")
    A.add(sweep([(-0.16, 1.02, 1.3), (-0.2, 1.4, 1.25), (-0.2, 1.62, 1.2)], 0.032, 8), "steel_dark")
    A.add(cyl(0.04, 0.032, 0.08, 8), "rust", M(-0.2, 1.66, 1.2))
    # tiller handles back to the driver, gear lever
    for sx in (1, -1):
        A.add(sweep([(sx * 0.22, 0.95, 1.05), (sx * 0.28, 1.0, 0.7), (sx * 0.32, 1.02, 0.42)], 0.018, 6), "steel_dark")
        A.add(r_rod((sx * 0.32, 1.02, 0.42), (sx * 0.32, 1.02, 0.28), 0.022, 6), "rubber")
    A.add(r_rod((0.05, 0.95, 1.0), (0.1, 1.15, 0.8), 0.01, 4), "steel")
    # hitch and the trailer bed: chassis, planks, plank sides, tail board, sacks
    A.add(r_rod((0, 0.5, 0.95), (0, 0.6, 0.15), 0.035, 6), "steel_dark")
    A.add(box(1.0, 0.1, 2.1), "steel_dark", M(0, 0.68, -0.8))
    A.add(box(1.4, 0.06, 2.1), "wood_weathered", M(0, 0.76, -0.8))
    for sx in (1, -1):
        A.add(box(0.05, 0.36, 2.1), "wood", M(sx * 0.7, 0.96, -0.8))
    for z in (0.25, -1.85):
        A.add(box(1.42, 0.36, 0.05), "wood", M(0, 0.96, z))
    for i, (x, z) in enumerate([(0.3, -0.25), (-0.3, -0.25), (0.3, -0.85), (-0.3, -0.85), (0.3, -1.45), (-0.3, -1.45), (0, -0.55)]):
        A.add(capsule(0.2, 0.3, 8, 4), ("#e2d6b4", "#d8c9a0", "#c9b88a")[i % 3], M(x, 1.0 + (0.22 if i == 6 else 0), z, pi / 2, 0, 0, 1, 0.75, 1))
    A.add(box(0.5, 0.06, 0.3), "wood", M(0, 0.92, 0.12))  # driver's bench
    mh_rider(A, 0.08, 0.95, reach=0.32, bar_y=1.02, lean=0.05, hat="nonla")  # noqa: F821
    head = [(0, 0.95, 1.92)]
    tail = [(0.5, 0.95, -1.8), (-0.5, 0.95, -1.8)]
    lens(A, 0, 0.95, 1.86, 0.07, 0.07, "glass_lamp", 0.04)
    for p in tail:
        A.add(box(0.12, 0.06, 0.03), "lens_red", M(p[0], p[1], p[2] - 0.075))
    lamps_c("veh_congnong", head, tail, 0.55)


# -------------------------------------------------------------------------------------------------- taxi ---------
def r_carbody(A, stations, glass, roof, wheels, w_r, tread, mat="paint", tint=1):
    """A lofted car: stations [(z, y0, y1, w)] for the body (y0 rises over the wheel arches), glass [(z, y0, y1, w, top_w)]
    for the greenhouse, roof [(z, y, w)] the painted roof skin on top, wheels [z] with radius w_r on track tread."""
    A.add(loft([rrect(w, y0, y1, z, 0.1, 2, w * 0.96) for z, y0, y1, w in stations]), mat, tint=tint)
    A.add(loft([rrect(w, y0, y1, z, 0.08, 2, tw) for z, y0, y1, w, tw in glass]), "glass")
    A.add(loft([rrect(w, y - 0.02, y + 0.03, z, 0.04, 2) for z, y, w in roof]), mat, tint=tint)
    for z in wheels:
        for sx in (1, -1):
            cast_wheel(A, sx * tread / 2, w_r, z, w_r, 0.19, 0.2, 5, 18)
            A.add(cyl(w_r + 0.06, w_r + 0.06, 0.03, 12), "plastic_black", M(sx * (tread / 2 - 0.16), w_r, z, 0, 0, pi / 2))  # wheel well


@replace("veh_taxi", "vehicles", wear=0.15,
         note="taxi: a generic 4.4 m B-segment sedan (no brand, no text) with a blank roof light; paint A = body")
def veh_taxi(A):
    zf, zr, r = 1.31, -1.24, 0.3
    st = [(2.21, 0.36, 0.74, 1.56), (2.12, 0.27, 0.84, 1.68), (1.75, 0.27, 0.9, 1.72), (1.66, 0.5, 0.91, 1.73), (1.31, 0.63, 0.92, 1.73),
          (0.96, 0.5, 0.94, 1.73), (0.88, 0.27, 0.96, 1.73), (-0.85, 0.27, 1.0, 1.73), (-0.93, 0.5, 1.0, 1.73), (-1.24, 0.63, 1.0, 1.72),
          (-1.56, 0.5, 1.0, 1.71), (-1.64, 0.28, 1.0, 1.7), (-2.08, 0.3, 0.98, 1.66), (-2.21, 0.4, 0.92, 1.52)]
    gl = [(0.78, 0.94, 0.97, 1.62, 1.6), (0.05, 0.95, 1.44, 1.6, 1.22), (-0.62, 0.98, 1.46, 1.62, 1.22), (-1.34, 0.99, 1.02, 1.62, 1.6)]
    rf = [(0.06, 1.44, 1.2), (-0.62, 1.46, 1.2)]
    r_carbody(A, st, gl, rf, (zf, zr), r, 1.48)
    for sx in (1, -1):  # A, B and C pillars, door handles, mirrors, lamps
        for a, b in (((sx * 0.8, 0.96, 0.78), (sx * 0.6, 1.44, 0.06)), ((sx * 0.8, 0.98, -0.15), (sx * 0.62, 1.45, -0.2)),
                     ((sx * 0.8, 0.99, -1.3), (sx * 0.6, 1.46, -0.6))):
            A.add(r_rod(a, b, 0.035, 5), "paint", tint=1)
        A.add(box(0.02, 0.025, 0.12), "chrome", M(sx * 0.87, 0.86, 0.35))
        A.add(box(0.02, 0.025, 0.12), "chrome", M(sx * 0.87, 0.88, -0.55))
        A.add(box(0.016, 0.02, 1.65), "#ffffff", M(sx * 0.865, 0.92, -0.15), trim="inox", sheet="modern")
        A.add(box(0.06, 0.09, 0.16), "paint", M(sx * 0.9, 1.0, 0.68), tint=1, bev=0.02)
        A.add(box(0.07, 0.07, 0.025), "glass", M(sx * 0.93, 1.0, 0.6))
        # multi-element headlamp & tail lamp housings (chrome bezel + main lamp + amber indicator)
        A.add(box(0.28, 0.09, 0.04), "chrome", M(sx * 0.6, 0.8, 2.13, 0, sx * 0.35, 0))
        lens(A, sx * 0.58, 0.8, 2.16, 0.18, 0.06, "glass_lamp", 0.04, sx * 0.35)
        lens(A, sx * 0.72, 0.8, 2.12, 0.07, 0.05, "lens_amber", 0.035, sx * 0.45)
        A.add(box(0.28, 0.08, 0.04), "steel_dark", M(sx * 0.62, 0.88, -2.14, 0, -sx * 0.35, 0))
        lens(A, sx * 0.60, 0.88, -2.16, 0.16, 0.05, "lens_red", 0.04, pi - sx * 0.35)
        lens(A, sx * 0.74, 0.88, -2.12, 0.07, 0.045, "lens_amber", 0.035, pi - sx * 0.42)
    A.add(box(0.7, 0.14, 0.04), "plastic_black", M(0, 0.55, 2.2), bev=0.01)  # grille
    A.add(box(0.72, 0.025, 0.045), "chrome", M(0, 0.61, 2.205))
    A.add(box(1.5, 0.12, 0.08), "plastic_black", M(0, 0.36, 2.17), bev=0.03)
    A.add(box(1.5, 0.12, 0.08), "plastic_black", M(0, 0.4, -2.17), bev=0.03)
    A.add(cyl(0.03, 0.03, 0.12, 8), "chrome", M(0.42, 0.28, -2.14, pi / 2, 0, 0))
    blank_plate(A, 0, 0.45, 2.226, 0.52, 0.11, col="sign_yellow")
    blank_plate(A, 0, 0.62, -2.226, 0.52, 0.11, col="sign_yellow", rear=True)
    A.add(box(0.6, 0.15, 0.24), "sign_white", M(0, 1.56, -0.3), bev=0.04)  # roof light, no text
    A.add(box(0.62, 0.04, 0.26), "lens_amber", M(0, 1.49, -0.3))


# --------------------------------------------------------------------------------------------------- bus ----------
@replace("veh_bus", "vehicles", wear=0.25,
         note="city bus: a generic 10.5 m low-entry bus (no brand, blank destination panel), front and middle doors on "
              "the right (-x), roof air-conditioning; paint A = body")
def veh_bus(A):
    L, W_, H = 10.5, 2.5, 3.0
    zf, zr, r = 2.85, -2.15, 0.48
    st = [(5.25, 0.42, 2.0, W_ * 0.97), (5.18, 0.35, 2.95, W_), (3.45, 0.35, H, W_), (3.38, 1.0, H, W_), (2.3, 1.0, H, W_),
          (2.23, 0.35, H, W_), (-1.55, 0.35, H, W_), (-1.62, 1.0, H, W_), (-2.7, 1.0, H, W_), (-2.77, 0.35, H, W_),
          (-5.2, 0.38, H, W_), (-5.25, 0.45, H - 0.05, W_ * 0.97)]
    A.add(loft([rrect(w, y0, y1, z, 0.18, 2, w * 0.96) for z, y0, y1, w in st]), "paint", tint=1)
    for z in (zf, zr):
        for sx in (1, -1):
            cast_wheel(A, sx * 1.0, r, z, r, 0.28, 0.32, 8, 18, "steel")
            A.add(cyl(r + 0.08, r + 0.08, 0.04, 12), "plastic_black", M(sx * 0.7, r, z, 0, 0, pi / 2))  # wheel well
    # glazing: a continuous side band with dark pillars, a raked windscreen, the rear window
    for sx in (1, -1):
        A.add(box(0.025, 1.07, 9.42), "#ffffff", M(sx * 1.252, 2.2, -0.2), trim="khung_kinh_nhom", sheet="modern")
        for z in [4.6 - 1.2 * i for i in range(9)]:
            A.add(box(0.03, 1.07, 0.09), "plastic_black", M(sx * 1.255, 2.2, z))
    A.add(loft([rrect(2.3, 1.35, 2.62, 5.2, 0.1, 2), rrect(2.28, 1.37, 2.6, 5.215, 0.1, 2)]), "glass")
    A.add(box(2.0, 0.26, 0.03), "plastic_black", M(0, 2.8, 5.205))  # destination panel (blank)
    A.add(box(1.6, 0.14, 0.04), "lens_amber", M(0, 2.8, 5.215))
    A.add(box(2.0, 0.6, 0.03), "glass", M(0, 2.5, -5.27))
    # doors (right side, -x): front ahead of the front axle, middle between the axles; glazed leaves in frames
    for z0, wdt in ((4.3, 1.05), (-0.1, 1.2)):
        A.add(box(0.04, 2.55, wdt), "plastic_black", M(-1.25, 1.65, z0))
        for k in (-1, 1):
            A.add(box(0.05, 2.35, wdt / 2 - 0.06), "glass", M(-1.27, 1.65, z0 + k * wdt / 4))
    A.add(box(0.03, 0.2, 9.8), "#ffffff", M(1.255, 1.1, 0), trim="inox", sheet="modern")
    A.add(box(0.03, 0.2, 9.8), "#ffffff", M(-1.255, 1.1, 0), trim="inox", sheet="modern")
    # front: bumper, multi-element lamps, wiper; rear: engine grille, tail lamps
    A.add(box(2.45, 0.28, 0.1), "plastic_black", M(0, 0.55, 5.24), bev=0.03)
    A.add(box(2.45, 0.3, 0.1), "plastic_black", M(0, 0.55, -5.24), bev=0.03)
    for sx in (1, -1):
        A.add(box(0.48, 0.18, 0.045), "chrome", M(sx * 0.85, 0.95, 5.23), bev=0.01)
        A.add(box(0.32, 0.13, 0.05), "glass_lamp", M(sx * 0.80, 0.95, 5.245), bev=0.01)
        A.add(box(0.11, 0.13, 0.05), "lens_amber", M(sx * 0.99, 0.95, 5.245), bev=0.01)
        A.add(box(0.18, 0.68, 0.045), "steel_dark", M(sx * 1.08, 1.25, -5.255), bev=0.01)
        A.add(box(0.14, 0.44, 0.05), "lens_red", M(sx * 1.08, 1.18, -5.265), bev=0.01)
        A.add(box(0.14, 0.14, 0.05), "lens_amber", M(sx * 1.08, 1.50, -5.265), bev=0.01)
        A.add(box(0.12, 0.08, 0.05), "glass_lamp", M(sx * 1.08, 0.98, -5.265), bev=0.01)
        A.add(sweep([(sx * 1.22, 2.7, 5.0), (sx * 1.4, 2.75, 5.3), (sx * 1.38, 2.3, 5.45)], 0.02, 4), "plastic_black")
        A.add(box(0.06, 0.38, 0.2), "plastic_black", M(sx * 1.38, 2.15, 5.45), bev=0.02)
        A.add(r_rod((sx * 0.1, 1.38, 5.24), (sx * 0.75, 1.9, 5.22), 0.01, 4), "plastic_black")
    for i in range(6):
        A.add(box(1.6, 0.03, 0.03), "steel_dark", M(0, 0.85 + 0.09 * i, -5.27))
    blank_plate(A, 0, 0.78, 5.3, 0.52, 0.11, col="sign_yellow")
    blank_plate(A, 0, 0.9, -5.3, 0.52, 0.11, col="sign_yellow", rear=True)
    A.add(loft([rrect(1.6, H - 0.02, H + 0.3, z, 0.12, 2, 1.4) for z in (0.8, -1.8)]), "#e4e4e0", trim="ton_chong_nong", sheet="modern")  # A/C pod
    for z in (0.3, -0.5, -1.3):
        A.add(cyl(0.22, 0.22, 0.04, 12), "steel_dark", M(0, H + 0.31, z))


# -------------------------------------------------------------------------------------------- cable car -----------
def r_xz(w, d, y, c, n=3):
    """A rounded rectangle in x/z at height y (w along x, d along z)."""
    c = min(c, w * 0.45, d * 0.45)
    pts = []
    for cx, cz, a0 in ((w / 2 - c, d / 2 - c, 0.0), (-w / 2 + c, d / 2 - c, pi / 2), (-w / 2 + c, -d / 2 + c, pi), (w / 2 - c, -d / 2 + c, 1.5 * pi)):
        for k in range(n + 1):
            a = a0 + pi / 2 * k / n
            pts.append((cx + c * cos(a), y, cz + c * sin(a)))
    return pts


@replace("cable_gondola", "vehicles2", ground=False, wear=0.1,
         note="cable-car gondola: an 8-seat cabin with a wraparound glass band under a curved hanger and a detachable "
              "grip (origin = the cable); paint A = cabin")
def cable_gondola(A):
    A.add(box(0.28, 0.26, 0.6), "steel_dark", M(0, 0.0, 0), bev=0.05)       # grip
    for z in (-0.2, 0.2):
        A.add(cyl(0.08, 0.08, 0.05, 10), "steel", M(0.16, -0.02, z, 0, 0, pi / 2))
    A.add(sweep([(0, -0.12, 0), (0, -0.7, 0), (0.15, -1.1, 0), (0.2, -1.42, 0), (0, -1.66, 0)], 0.045, 8), "alu")
    A.add(box(0.6, 0.08, 0.3), "alu", M(0, -1.66, 0), bev=0.02)
    secs = [r_xz(1.5, 1.7, -3.6, 0.3), r_xz(1.78, 1.98, -3.45, 0.4), r_xz(1.8, 2.0, -3.1, 0.42)]
    A.add(loft(secs), "paint", tint=1)
    A.add(loft([r_xz(1.81, 2.01, -3.1, 0.42), r_xz(1.78, 1.98, -2.0, 0.42), r_xz(1.72, 1.92, -1.95, 0.4)]), "glass")
    A.add(loft([r_xz(1.74, 1.94, -1.97, 0.4), r_xz(1.6, 1.8, -1.8, 0.36), r_xz(1.1, 1.2, -1.7, 0.25)]), "paint", tint=1)
    for x, z in ((0.77, 0.87), (-0.77, 0.87), (0.77, -0.87), (-0.77, -0.87), (0.0, 0.99), (0.0, -0.99)):
        A.add(box(0.05, 1.12, 0.05), "paint", M(x, -2.53, z), tint=1)
    A.add(box(0.02, 1.0, 0.03), "rubber", M(0.0, -2.55, 1.005))  # door seam
    for sx in (1, -1):
        A.add(box(1.3, 0.05, 0.36), "plastic_black", M(0, -3.15, sx * 0.6))  # benches
    LIGHTS["cable_gondola"] = {"head": [[0, -2.45, 0]], "tail": [], "left": [], "right": []}  # noqa: F821 cabin light


# ------------------------------------------------------------------------------------------------- rail -----------
def r_rail_sec(w, y0, ye, yr, z, n=6):
    """A rail-car section: flat floor y0, vertical sides to the eaves ye, an arched roof up to yr (same count always)."""
    pts = [(w / 2 - 0.06, y0, z), (w / 2, y0 + 0.08, z), (w / 2, ye, z)]
    pts += [(w / 2 * cos(pi * k / n), ye + (yr - ye) * sin(pi * k / n), z) for k in range(1, n)]
    pts += [(-w / 2, ye, z), (-w / 2, y0 + 0.08, z), (-w / 2 + 0.06, y0, z)]
    return pts


def r_bogie(A, z, gauge, wr, axle=2.2, frame_w=None):
    """A two-axle bogie centred at z: wheelsets on gauge (the wheel tread centres at ±gauge/2 + 0.035), a side frame."""
    fx = (frame_w or gauge + 0.35) / 2
    for dz in (-axle / 2, axle / 2):
        for sx in (1, -1):
            A.add(lathe([(0.0, -0.06), (wr + 0.025, -0.06), (wr + 0.025, -0.035), (wr, -0.025), (wr * 0.98, 0.06), (0.0, 0.06)], 16),
                  "steel", M(sx * (gauge / 2 + 0.035), wr, z + dz, 0, 0, -sx * pi / 2))
        A.add(cyl(0.07, 0.07, gauge + 0.3, 8), "steel_dark", M(0, wr, z + dz, 0, 0, pi / 2))
    for sx in (1, -1):
        A.add(box(0.14, 0.3, axle + 0.7), "steel_dark", M(sx * fx, wr + 0.05, z), bev=0.03)
        for dz in (-axle / 2, axle / 2):
            A.add(box(0.2, 0.22, 0.3), "steel_dark", M(sx * fx, wr, z + dz))
        A.add(lathe([(0.11, 0.0), (0.11, 0.26), (0.0, 0.26)], 10), "rust", M(sx * fx, wr + 0.2, z))
    A.add(box(gauge + 0.2, 0.16, 0.45), "steel_dark", M(0, wr + 0.12, z))


@asset("train_se", CPACK + "-rail", wear=0.35,
       note="tàu Thống Nhất (SE) passenger coach on metre gauge (1000 mm): ~19.8 m over the couplers, ~2.8 m wide (body "
            "size estimated, no published VNR coach drawing), side windows, end doors, gangway, two 2-axle bogies, roof "
            "A/C; paint A = livery band and skirt; origin on the rail top")
def train_se(A):
    L, Wd, y0, ye, yr = 19.4, 2.8, 1.08, 3.3, 3.72
    A.add(loft([r_rail_sec(Wd - 0.12, y0 + 0.05, ye - 0.05, yr - 0.08, -L / 2)] + [r_rail_sec(Wd, y0, ye, yr, z) for z in (-L / 2 + 0.12, L / 2 - 0.12)] +
               [r_rail_sec(Wd - 0.12, y0 + 0.05, ye - 0.05, yr - 0.08, L / 2)]), CW, rough=0.35)
    for sx in (1, -1):
        A.add(box(0.02, 0.32, L - 0.4), "paint", M(sx * (Wd / 2 + 0.005), 1.62, 0), tint=1)      # skirt band
        A.add(box(0.02, 0.1, L - 0.4), "paint", M(sx * (Wd / 2 + 0.005), 2.98, 0), tint=1)       # cant rail stripe
        for i in range(10):  # passenger windows
            z = -7.2 + 1.6 * i
            A.add(box(0.025, 0.78, 1.15), "plastic_black", M(sx * (Wd / 2 + 0.006), 2.35, z), bev=0.02)
            A.add(box(0.03, 0.7, 1.05), "glass", M(sx * (Wd / 2 + 0.01), 2.35, z), bev=0.02)
        for z in (-L / 2 + 0.75, L / 2 - 0.75):  # end vestibule doors and their steps
            A.add(box(0.03, 2.05, 0.8), "steel_dark", M(sx * (Wd / 2 + 0.008), 2.05, z))
            A.add(box(0.035, 0.55, 0.45), "glass", M(sx * (Wd / 2 + 0.012), 2.55, z))
            A.add(box(0.3, 0.05, 0.7), "steel_dark", M(sx * (Wd / 2 - 0.08), 0.82, z))
    for e in (1, -1):  # gangway bellows, coupler, buffers-free centre coupler
        A.add(box(1.1, 2.1, 0.22), "rubber", M(0, 2.15, e * (L / 2 + 0.08)))
        A.add(box(0.3, 0.25, 0.4), "steel_dark", M(0, 0.85, e * (L / 2 + 0.15)))
        A.add(box(0.8, 1.9, 0.02), "glass", M(0, 2.2, e * (L / 2 + 0.2)))
    A.add(box(Wd - 0.3, 0.3, L - 0.6), "steel_dark", M(0, y0 - 0.12, 0))                          # underframe
    for z, w in ((-2.0, 1.4), (2.5, 1.0), (0.5, 0.8)):
        A.add(box(1.6, 0.45, w), "steel_dark", M(0, y0 - 0.45, z), bev=0.03)
    for z in (-6.9, 6.9):
        r_bogie(A, z, 1.0, 0.42)
    for z in (-6.0, 6.0):
        A.add(loft([rrect(1.6, yr - 0.1, yr + 0.22, zz, 0.1, 2, 1.4) for zz in (z - 1.2, z + 1.2)]), "galv")


@asset("metro_car", CPACK + "-rail", wear=0.12,
       note="metro cab car after HCMC Line 1 (3-car sets, standard gauge 1435 mm, 1500 V DC overhead): ~20.5 m long, "
            "~3.0 m wide (estimated), four double doors a side, a raked nose with a big windscreen, single-arm "
            "pantograph; paint A = body, paint B = livery stripe; no logo; origin on the rail top")
def metro_car(A):
    L, Wd, y0, ye, yr = 20.0, 3.0, 1.12, 3.35, 3.75
    zs = [-L / 2 + 0.05, -L / 2 + 0.15, L / 2 - 2.2, L / 2 - 1.0, L / 2 - 0.4, L / 2]
    secs = []
    for z in zs:
        k = max(0.0, (z - (L / 2 - 2.2)) / 2.2)  # the nose: narrower and lower toward the front
        secs.append(r_rail_sec(Wd * (1 - 0.12 * k * k), y0 + 0.2 * k * k, ye - 0.3 * k * k, yr - 0.9 * k ** 1.5, z))
    A.add(loft(secs), "paint", tint=1)
    A.add(loft([r_rail_sec(Wd * 0.9, 1.9, 2.95, 3.2, L / 2 - 1.05), r_rail_sec(Wd * 0.84, 1.95, 2.85, 2.95, L / 2 - 0.25)]), "glass")
    for sx in (1, -1):
        A.add(box(0.02, 1.0, L - 3.2), "glass", M(sx * (Wd / 2 + 0.005), 2.42, -1.2))
        A.add(box(0.02, 0.16, L - 1.5), "paint", M(sx * (Wd / 2 + 0.006), 1.62, -0.3), tint=2)      # livery stripe
        for i in range(4):  # double doors, 1.3 m openings
            z = -7.3 + 4.7 * i
            A.add(box(0.03, 1.95, 1.4), "alu", M(sx * (Wd / 2 + 0.01), 2.08, z))
            for k in (-1, 1):
                A.add(box(0.035, 1.0, 0.5), "glass", M(sx * (Wd / 2 + 0.014), 2.4, z + k * 0.33))
            A.add(box(0.04, 1.95, 0.015), "rubber", M(sx * (Wd / 2 + 0.015), 2.08, z))
    for sx in (1, -1):
        lens(A, sx * 1.0, 1.75, L / 2 - 0.1, 0.16, 0.06, "glass_lamp", 0.03, sx * 0.3)
        lens(A, sx * 1.12, 1.6, L / 2 - 0.06, 0.07, 0.04, "lens_red", 0.03, sx * 0.3)
    A.add(box(0.9, 0.2, 0.05), "plastic_black", M(0, 3.05, L / 2 - 0.7))  # destination display (blank)
    A.add(box(Wd - 0.4, 0.5, L - 1.2), "steel_dark", M(0, y0 - 0.2, 0))
    for z, w in ((-3.0, 2.0), (1.5, 1.6), (3.8, 1.0)):
        A.add(box(2.0, 0.45, w), "steel_dark", M(0, y0 - 0.5, z), bev=0.03)
    A.add(box(1.4, 0.4, 0.5), "plastic_black", M(0, 0.95, L / 2 + 0.2))  # coupler / anticlimber
    for z in (-6.9, 6.9):
        r_bogie(A, z, 1.435, 0.43)
    # roof: two A/C units and a single-arm pantograph (folded)
    for z in (-1.0, 5.0):
        A.add(loft([rrect(2.0, yr - 0.15, yr + 0.18, zz, 0.12, 2, 1.8) for zz in (z - 1.3, z + 1.3)]), "galv")
    pz = -6.0
    for sx in (1, -1):
        A.add(cyl(0.06, 0.06, 0.25, 8), "ceramic_glaze", M(sx * 0.5, yr + 0.08, pz))
    A.add(box(1.0, 0.08, 0.8), "steel_dark", M(0, yr + 0.24, pz))
    A.add(r_rod((0, yr + 0.3, pz - 0.3), (0, yr + 0.55, pz + 1.0), 0.04, 6), "steel")
    A.add(r_rod((0, yr + 0.55, pz + 1.0), (0, yr + 0.78, pz - 0.2), 0.03, 6), "steel")
    A.add(box(1.5, 0.05, 0.08), "steel_dark", M(0, yr + 0.8, pz - 0.2))
