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
  bus, taxi, công nông, ba gác, xe bò, gondola: footprints kept from the previous kit models (traffic code spacing);
             shapes after common Vietnamese types, no brand, livery, logo or text.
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


def blank_plate(A, x, y, z, w=0.19, h=0.14, rx=0.0):
    """A number plate without characters (no text anywhere in the kit)."""
    A.add(box(w, h, 0.008), "sign_white", M(x, y, z, rx, 0, 0), bev=0.004)
    A.add(box(w + 0.01, h + 0.01, 0.004), "steel_dark", M(x, y, z - 0.006, rx, 0, 0))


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
    lens(A, 0, 0.965, hz + 0.155, 0.065, 0.045, "glass_lamp", 0.025)
    for sx in (1, -1):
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
    A.add(box(0.15, 0.065, 0.05), "lens_red", M(0, 0.77, -0.95), bev=0.015)
    for sx in (1, -1):
        lens(A, sx * 0.13, 0.75, -0.9, 0.025, 0.02, "lens_amber", 0.02, pi + sx * 0.5)
    fender_arc(A, 0, r, zr, r + 0.05, 1.7, 2.6, 0.06, 0.01, BLK)
    blank_plate(A, 0, 0.58, -0.98, rx=0.25)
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
    A.add(box(0.012, 0.07, 0.3), "steel_dark", M(-0.2, 0.27, -0.42, 0.12, 0, 0), bev=0.004)  # heat shield
    rider(A, -0.28, 0.8, "#2f6db5", reach=0.75, bar_y=1.03)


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
    for sx in (1, -1):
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
    # the bed: steel channel frame, plank floor, low sides, hitched under the seat
    A.add(r_rod((0, 0.42, 0.1), (0, 0.46, -0.2), 0.03, 8), "steel_dark")
    A.add(box(1.08, 0.06, 1.5), "steel_dark", M(0, 0.47, -0.55))
    for i in range(6):
        A.add(box(1.0, 0.025, 0.23), "wood_weathered", M(0, 0.515, -1.18 + i * 0.25))
    for sx in (1, -1):
        A.add(box(0.035, 0.16, 1.5), "steel_dark", M(sx * 0.53, 0.6, -0.55))
    A.add(box(1.08, 0.16, 0.035), "steel_dark", M(0, 0.6, -1.29))
    for i in range(3):
        for j in range(3):
            x, z = (j - 1) * 0.33, -0.12 - 0.42 * i
            A.add(lathe([(0.0, 0.0), (0.13, 0.0), (0.145, 0.03), (0.145, 0.32), (0.11, 0.4), (0.045, 0.43), (0.045, 0.47), (0.0, 0.47)], 12),
                  "plastic_blue", M(x, 0.53, z))
    A.add(box(0.12, 0.05, 0.04), "lens_red", M(0.45, 0.6, -1.31))
    A.add(box(0.12, 0.05, 0.04), "lens_red", M(-0.45, 0.6, -1.31))
    rider(A, 0.35, 0.82, reach=0.5, bar_y=1.03)
    lamps_c("veh_bagac", [(0, 0.945, 0.97)], [(0.45, 0.6, -1.32), (-0.45, 0.6, -1.32)], 0.5)
