"""divassets part "vehicles": pack vehicles3 (more two-, three- and four-wheelers and loads of everyday Vietnamese
roads), see vnkit_d.py. Generic shapes, no brand, livery, logo or text. Lean on purpose (map-symbol size, ~10 B/tri
gzipped): wheels are 12-sided tyres with a hub disc, bodies are a few lofted sections. Every helper here is prefixed
vh_ (all part files share one namespace). +x is the vehicle's left (LIGHTS "left"), +z forward.

sources (proportions, mm):
  underbone   SYM Symba / Super Cub class: wheelbase 1225, length 1900, seat 760, 2.50-17 tyres
              https://en.wikipedia.org/wiki/Honda_Super_Cub ; old Cub / Dream class kept on the same frame
  scooter_big Air Blade 125 class: 1887 x 687 x 1092, wheelbase 1286, seat 775, 14 in wheels (80/90-14, 90/90-14)
              https://www.honda.com.vn/xe-may/san-pham/air-blade-125 (spec table)
  scooter_lead Lead 125 class: 1844 x 680 x 1130, wheelbase 1273, seat 760, 90/90-12 front, 100/90-10 rear
              https://www.honda.com.vn/xe-may/san-pham/lead-125 (spec table)
  bicycle     26 in roadster: wheel 0.66 m, wheelbase ~1.08 m (common Vietnamese step-through city bike; estimate)
  minibus     16-seat Transit class: 5780 x 2000 x 2360, wheelbase 3750 https://en.wikipedia.org/wiki/Ford_Transit
  truck_small 1-1.5 t cabover (Porter II class): 5115 x 1740 x 1970, wheelbase 2640; canvas bed ~2.55 m high
              https://en.wikipedia.org/wiki/Hyundai_Porter
  dump        6x4 tipper (Howo ZZ3257 class): 8545 x 2496 x 3450, wheelbase 3825 + 1350
  coach_seats 45-seat 12 m coach (Universe class): 12000 x 2495 x 3450, wheelbase 6120
              https://en.wikipedia.org/wiki/Hyundai_Universe
  container   ISO 668: 20 ft 6058 x 2438 x 2591, 40 ft 12192 x 2438 x 2591
              https://en.wikipedia.org/wiki/Intermodal_container ; conventional ("đầu kéo Mỹ") 6x4 tractor ~6.5 m
  garbage     small rear-loader compactor on a 3.5-5 t cabover: ~5.9 x 2.0 x 2.6 m (estimate from dealer listings)
  flatbed, tanker  2-axle 8 t cabover class ~8.4 x 2.45 m (estimates); fuel tank elliptical ~2.3 x 1.55 m
  cargo_trike, xe lôi, ba gác, hand-push garbage cart (~1.3 x 0.75 x 1.0 m bin), walking tractor (máy cày tay: ~2.6 x
              0.9 m, 6.00-12 tyres; paddy cage wheels ~0.9 m): estimates from photographs, no published drawings.
"""
VH_PACK = "vehicles3"
VH_RND = random.Random(23)  # noqa: F821
CARTON = ["#c19a6b", "#b48a5a", "#cfa978", "#a87d4f"]


# ------------------------------------------------------------------------------------------------ shared ----------
def vh_ring(prof, seg):
    """A closed profile [(r, y)…] revolved around y (a tyre)."""
    V, F, n = [], [], len(prof)
    for i in range(seg):
        a = 2 * pi * i / seg  # noqa: F821
        V.extend((r * sin(a), y, r * cos(a)) for r, y in prof)  # noqa: F821
    for i in range(seg):
        i2 = (i + 1) % seg
        for k in range(n):
            k2 = (k + 1) % n
            F.append((i * n + k, i * n + k2, i2 * n + k2, i2 * n + k))
    return V, F


def vh_wheel(A, x, y, z, r, w, hub="alu", seg=10, hub_r=None):
    """A tyre (rounded 4-point tread, axis along x) and a hub disc (hub_r: a small hub for open spoked wheels)."""
    h = min(0.09, r * 0.3)
    if hub_r:
        A.add(vh_ring([(r - h, -w / 2), (r, -w * 0.35), (r, w * 0.35), (r - h, w / 2)], seg), "tyre", M(x, y, z, 0, 0, pi / 2))  # noqa: F821
        A.add(vh_ring([(r - h - 0.02, -0.012), (r - h, 0.0), (r - h - 0.02, 0.012)], seg), hub, M(x, y, z, 0, 0, pi / 2))  # noqa: F821
        A.add(cyl(hub_r, hub_r, w * 2, 8), hub, M(x, y, z, 0, 0, pi / 2))  # noqa: F821
        for k in range(4):
            A.add(box(0.008, 2 * (r - h), 0.008), "steel", M(x, y, z, k * pi / 4, 0, 0))  # noqa: F821
        return
    A.add(vh_ring([(r - h, -w / 2), (r, -w * 0.35), (r, w * 0.35), (r - h, w / 2)], seg), "tyre", M(x, y, z, 0, 0, pi / 2))  # noqa: F821
    A.add(cyl(r - h, r - h, w * 0.8, 8), hub, M(x, y, z, 0, 0, pi / 2))  # noqa: F821


def vh_rod(A, p0, p1, r, mat, seg=5, tint=0):
    A.add(sweep([p0, p1], r, seg), mat, tint=tint)  # noqa: F821


def vh_slab(A, p0, p1, w, t, col, x=0.0, tint=0):
    """A thin plate of width w from (y0, z0) to (y1, z1) in the plane x (windscreens, ramps)."""
    dy, dz = p1[0] - p0[0], p1[1] - p0[1]
    A.add(box(w, t, hypot(dy, dz)), col, M(x, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, atan2(-dy, dz), 0, 0), tint=tint)  # noqa: F821


def vh_hsec(y, w, zc, d, bulge=0.05, n=4):
    """A horizontal section at height y: convex front around zc, a flatter back d behind (scooter aprons)."""
    us = [-1 + 2 * k / n for k in range(n + 1)]
    return [(u * w / 2, y, zc + bulge * (1 - u * u)) for u in us] + [(u * w / 2 * 0.95, y, zc - d) for u in reversed(us)]


def vh_lens(A, x, y, z, rx, ry, mat, ry_rot=0.0, depth=0.03):
    A.add(sphere(1.0, 8, 3, y0=0.0), mat, M(x, y, z, pi / 2, ry_rot, 0, rx, depth, ry))  # noqa: F821


def vh_plate(A, x, y, z, w=0.19, h=0.13, rx=0.0, ry=0.0, col="sign_white", rear=False):
    dz = 1 if rear else -1
    m = M(x, y, z, rx, ry, 0)  # noqa: F821
    A.add(box(w + 0.012, h + 0.012, 0.005), "steel_dark", m @ M(0, 0, 0.004 * dz))  # noqa: F821
    A.add(box(w + 0.006, h + 0.006, 0.006), "#ffffff", m @ M(0, 0, 0.002 * dz), trim="inox", sheet="modern")  # noqa: F821
    A.add(box(w, h, 0.008), col, m)  # noqa: F821


def vh_lit(name, head, tail, half, ind=None):
    """kit.json lights: head / tail lists; indicators at ±half on the first head and tail lamp heights."""
    L = {"head": [list(p) for p in head], "tail": [list(p) for p in tail], "left": [], "right": []}
    for p in (head[:1] + tail[:1]) if ind is None else ind:
        L["left"].append([half, p[1], p[2]]); L["right"].append([-half, p[1], p[2]])
    LIGHTS[name] = L  # noqa: F821


_BIKE = [["#c8302a", "#3a5a8a"], ["#f4f1e8", "#2a2622"], ["#2a2622", "#d8483a"], ["#3a6fb0", "#e8e4da"]]
_TRUCK = [["#2f6db5", "#c9c2b0"], ["#e8e4da", "#3d6f9a"], ["#c8302a", "#4a6a3a"]]
VH_PAINTS = {  # [paint A, paint B] pairs, first = default (tinted parts render white without a paint)
    "veh_scooter_big": [["#2a2622", "#3a5a8a"], ["#c8302a", "#2a2622"], ["#e8e4da", "#4a6a3a"], ["#3a6fb0", "#e8e4da"]],
    "veh_scooter_lead": [["#e8e4da", "#d86a9a"], ["#c8a87a", "#6a8ac8"], ["#8a2a3a", "#e8d8a0"], ["#3a3f48", "#9ac8a8"]],
    "veh_underbone_old": [["#7a2a2a", "#9aa7b8"], ["#3a5a7a", "#e8e4da"], ["#c8b88a", "#5a6a4a"]],
    "veh_moto_highland": [["#7a2a2a", "#3a4a6a"], ["#2a2622", "#6a3a3a"], ["#3a5a7a", "#4a5a3a"]],
    "veh_moto_flowers": [["#3a5a3a", "#e8e4da"], ["#2a2622", "#d86a9a"], ["#7a2a2a", "#9ac8e8"]],
    "veh_bicycle_vendor": [["#3a5a3a", "#d8c9a0"], ["#2a2622", "#c8584a"], ["#3a6fb0", "#e8e4da"]],
    "veh_bagac_sand": [["#3a5a8a", "#9aa7b8"], ["#c8302a", "#5a6a4a"], ["#2a2622", "#c8b88a"]],
    "veh_cargo_trike": [["#2f6db5", "#9aa7b8"], ["#c8302a", "#5a6a4a"], ["#3d7a4a", "#e8e4da"]],
    "veh_xeloi": [["#3a6fb0", "#e8e4da"], ["#c8302a", "#3a5a3a"], ["#3d7a4a", "#c8b88a"]],
    "veh_truck_small": [["#2f6db5", "#3d6f9a"], ["#e8e4da", "#4a6a3a"], ["#c8302a", "#2a5a8a"], ["#e8e4da", "#d8c9a0"]],
    "veh_truck_dump": [["#c8302a", "#d8a030"], ["#e8e4da", "#3a5a8a"], ["#2f6db5", "#8a8e93"]],
    "veh_truck_flatbed": _TRUCK,
    "veh_truck_tanker": [["#e8e4da", "#d8d4c8"], ["#c8302a", "#e8e4da"], ["#2f6db5", "#9aa7b8"]],
    "veh_garbage": [["#e8e4da", "#3d7a4a"], ["#e8e4da", "#d88a2a"], ["#2f6db5", "#e8e4da"]],
    "veh_minibus": [["#e8e4da", "#e8e4da"], ["#9aa7b8", "#9aa7b8"], ["#2a2622", "#2a2622"], ["#c8b88a", "#c8b88a"]],
    "veh_coach_seats": [["#f4f1e8", "#c8302a"], ["#e8e4da", "#2f6db5"], ["#3d7a4a", "#e8c84a"], ["#2a2622", "#d8483a"]],
    "veh_container_20": [["#c8302a", "#3a6fb0"], ["#e8e4da", "#a85a36"], ["#2f6db5", "#4a7a4a"], ["#2a2622", "#c9c2b0"]],
    "veh_container_40": [["#2f6db5", "#a85a36"], ["#c8302a", "#3a6fb0"], ["#e8e4da", "#4a7a4a"], ["#2a2622", "#d8a030"]],
    "veh_garbage_cart": [["#3d7a4a", "#e8762a"], ["#c8a030", "#e8762a"], ["#8a8e93", "#e8762a"]],
    "veh_tractor": [["#c8302a", "#3a5a8a"], ["#3d7a4a", "#c8584a"], ["#2f6db5", "#e8e4da"]],
    "veh_tractor_field": [["#c8302a", "#3a5a8a"], ["#3d7a4a", "#c8584a"], ["#e8762a", "#e8e4da"]],
}


def vh_life(name, where, regions=None, hours=None, share=0.02, weather=None, months=None, group=(1, 1), sticker=None):
    LIFE[name] = {"cls": "vehicle", "regions": regions, "where": where, "months": months, "hours": hours,  # noqa: F821
                  "weather": weather, "group": list(group), "share": share, "paints": VH_PAINTS.get(name, _BIKE),
                  **({"sticker": sticker} if sticker else {})}


def vh_sub(A, fn, m):
    """Build fn(sub) at the origin and graft it under matrix m (preserving UVs, trim mats, PBR)."""
    from mathutils import Vector
    sub = Asset("_", "_")  # noqa: F821
    fn(sub)
    o = len(A.V)
    for L, v in ((sub.UV, None), (sub.FL, 0.0), (sub.NN, None)):
        L.extend([v] * (len(sub.V) - len(L)))
    for L, v in ((A.UV, None), (A.FL, 0.0), (A.NN, None)):
        L.extend([v] * (o - len(L)))
    sub.fuv.extend([None] * (len(sub.F) - len(sub.fuv)))
    sub.fmat.extend([None] * (len(sub.F) - len(sub.fmat)))
    A.fuv.extend([None] * (len(A.F) - len(A.fuv)))
    A.fmat.extend([None] * (len(A.F) - len(A.fmat)))
    A.V.extend(tuple(m @ Vector(v)) for v in sub.V)
    A.UV.extend(sub.UV)
    A.FL.extend(sub.FL)
    nm = m.to_3x3()
    A.NN.extend(tuple((nm @ Vector(n)).normalized()) if n is not None else None for n in sub.NN)
    if getattr(sub, "has_uv", False):
        A.has_uv = True
    if getattr(sub, "has_trim", False):
        A.has_trim = True
    if getattr(sub, "pbr", False):
        A.pbr = True
    for f, c, t, fl, fuv, fm in zip(sub.F, sub.fc, sub.ft, sub.ff, sub.fuv, sub.fmat):
        A.F.append(tuple(i + o for i in f))
        A.fc.append(c); A.ft.append(t); A.ff.append(fl)
        A.fuv.append(fuv); A.fmat.append(fm)


def vh_rider(A, z, seat, helmet="#c0392b", reach=0.5, bar_y=1.0, lean=0.18, hat="helmet", t_shirt=2, shirt=W):  # noqa: F821
    """MakeHuman seated rider with hands on the grips."""
    mh_rider(A, z, seat, helmet=helmet, reach=reach, bar_y=bar_y, lean=lean, hat=hat, t_shirt=t_shirt, shirt=shirt, target_tris=320)  # noqa: F821


def vh_walker(A, top=W, bottom=W, t_top=1, t_bot=2, hat="nonla"):  # noqa: F821
    """MakeHuman standing figure facing +z."""
    mh_figure(A, top=top, bottom=bottom, t_top=t_top, t_bot=t_bot, hat=hat, height=1.78 if hat == "nonla" else 1.66, target_tris=340)  # noqa: F821


def vh_pillion(A, z, seat, shirt, helmet="#e8e4da", t=0, hair=False, legs="#2f3a4f"):
    """MakeHuman seated passenger sitting upright behind the rider."""
    mh_pillion(A, z=z, seat=seat, shirt=shirt, helmet=helmet, t=t, hair=hair, legs=legs, target_tris=300)  # noqa: F821


# ------------------------------------------------------------------------------------------- two-wheelers -------
UBZ = (0.62, -0.6, 0.28)  # underbone front / rear axle z, wheel radius (2.50-17)
UB_LIT = ([(0, 0.965, 0.62)], [(0, 0.77, -0.98)], 0.13)


def vh_ub(A, old=False, rack=True):
    """A lean underbone (xe số): spoked-look 17 in wheels, leg shield, backbone, horizontal engine, rear body, long
    seat, chrome rack. paint A = body. No rider."""
    zf, zr, r = UBZ
    vh_wheel(A, 0, r, zf, r, 0.065, "chrome" if old else "alu")
    vh_wheel(A, 0, r, zr, r, 0.075, "chrome" if old else "alu")
    for sx in (1, -1):
        vh_rod(A, (sx * 0.06, r, zf), (sx * 0.055, 0.9, 0.44), 0.02, "chrome")
        vh_rod(A, (sx * 0.09, 0.3, -0.1), (sx * 0.09, r, zr), 0.02, "steel_dark")
        vh_rod(A, (sx * 0.12, r + 0.02, zr + 0.06), (sx * 0.12, 0.7, zr + 0.13), 0.022, "chrome")
    A.add(sweep([(0, r + 0.32 * sin(a), zf + 0.32 * cos(a)) for a in (-0.3, 0.4, 1.1, 1.8)], 0.065, 6, scale_y=0.2),  # noqa: F821
          "chrome" if old else "paint", tint=0 if old else 1)
    A.add(loft([rsec(0.26, 0.9, 1.02, 0.34, 0.04), rsec(0.32, 0.88, 1.06, 0.47, 0.05), rsec(0.18, 0.9, 1.0, 0.6, 0.04)]),  # noqa: F821
          "paint", tint=1)
    vh_lens(A, 0, 0.965, 0.6, 0.065, 0.045, "glass_lamp")
    for sx in (1, -1):
        vh_rod(A, (sx * 0.12, 1.03, 0.46), (sx * 0.34, 1.035, 0.43), 0.016, "rubber")
        vh_rod(A, (sx * 0.16, 1.05, 0.44), (sx * 0.24, 1.32, 0.4), 0.007, "chrome", 4)
        A.add(sphere(1.0, 4, 2), "steel_dark", M(sx * 0.26, 1.35, 0.4, 0, sx * 0.3, 0, 0.055, 0.04, 0.015))  # noqa: F821
        vh_lens(A, sx * 0.13, 0.95, 0.56, 0.03, 0.022, "lens_amber", sx * 0.7)
    ls = []
    for y, w, zc in ((0.36, 0.26, 0.3), (0.6, 0.44, 0.35), (0.86, 0.26, 0.41)):
        ls.append(vh_hsec(y, w, zc + 0.03, 0.03, 0.05))
    A.add(loft(ls), "paint", tint=1)  # noqa: F821 leg shield
    A.add(sweep([(0, 0.86, 0.36), (0, 0.55, 0.25), (0, 0.44, 0.05), (0, 0.5, -0.14)], 0.085, 8, scale_y=0.75), "paint", tint=1)  # noqa: F821
    A.add(cyl(0.15, 0.15, 0.26, 10), "alu", M(0, 0.3, -0.02, 0, 0, pi / 2))  # noqa: F821 crankcase
    A.add(cyl(0.07, 0.07, 0.24, 8), "alu", M(0, 0.33, 0.13, pi / 2 - 0.12, 0, 0))  # noqa: F821 cylinder
    A.add(loft([rsec(0.24, 0.5, 0.72, -0.08, 0.06), rsec(0.32, 0.46, 0.75, -0.3, 0.08), rsec(0.3, 0.5, 0.76, -0.6, 0.08),  # noqa: F821
                rsec(0.14, 0.64, 0.77, -0.93, 0.04)]), "paint", tint=1)
    A.add(loft([rsec(0.2, 0.74, 0.8, 0.03, 0.03), rsec(0.27, 0.74, 0.82, -0.12, 0.04), rsec(0.25, 0.74, 0.81, -0.73, 0.035)]),  # noqa: F821
          "vinyl")
    if rack:
        for sx in (1, -1):
            A.add(sweep([(sx * 0.1, 0.79, -0.62), (sx * 0.11, 0.84, -0.72), (sx * 0.11, 0.84, -0.95)], 0.011, 4), "chrome")  # noqa: F821
        vh_rod(A, (0.11, 0.84, -0.95), (-0.11, 0.84, -0.95), 0.01, "chrome", 4)
    A.add(box(0.15, 0.06, 0.05), "lens_red", M(0, 0.77, -0.95))  # noqa: F821
    for sx in (1, -1):
        vh_lens(A, sx * 0.12, 0.75, -0.92, 0.024, 0.018, "lens_amber", pi + sx * 0.45)  # noqa: F821
    vh_plate(A, 0, 0.58, -0.97, 0.19, 0.13, rx=0.25, rear=True)
    A.add(sweep([(-0.03, 0.27, 0.35), (-0.1, 0.17, 0.05), (-0.14, 0.24, -0.2)], 0.022, 5), "chrome")  # noqa: F821
    A.add(capsule(0.05, 0.42, 6, 1), "chrome", M(-0.15, 0.27, -0.42, pi / 2 + 0.12, 0, 0))  # noqa: F821 muffler
    A.add(box(0.012, 0.06, 0.24), "#ffffff", M(-0.19, 0.27, -0.42, 0.12, 0, 0), trim="inox", sheet="modern")  # noqa: F821 heat shield


def vh_ub_rider(A, shirt=W, helmet="#2f6db5", hat="helmet", z=-0.28):  # noqa: F821
    vh_rider(A, z, 0.8, helmet, reach=0.73, bar_y=1.035, hat=hat, shirt=shirt)  # noqa: F821


def vh_scoot(A, lead=False):
    """Tay ga body. lead=False: Air Blade class (sharp angular fairings, twin apron headlamps, kicked-up tail, 14 in
    wheels); lead=True: Lead class (upright boxy apron with one big lamp, wide floor, deep rounded rear, 12/10 in)."""
    if lead:
        zf, zr, rf, rr, c = 0.63, -0.64, 0.233, 0.217, 0.1
        aps = [(0.28, 0.4, 0.42, 0.24, 0.04), (0.6, 0.5, 0.52, 0.24, 0.05), (0.9, 0.46, 0.54, 0.2, 0.05), (1.02, 0.32, 0.47, 0.14, 0.04)]
        rear = [(-0.18, 0.36, 0.27, 0.74), (-0.45, 0.44, 0.24, 0.82), (-0.8, 0.42, 0.3, 0.84), (-1.0, 0.3, 0.45, 0.82), (-1.06, 0.16, 0.56, 0.78)]
        hz = 0.4
    else:
        zf, zr, rf, rr, c = 0.66, -0.62, 0.255, 0.26, 0.025
        aps = [(0.3, 0.3, 0.38, 0.22, 0.06), (0.55, 0.44, 0.52, 0.24, 0.1), (0.8, 0.46, 0.58, 0.2, 0.12), (1.0, 0.34, 0.5, 0.16, 0.08),
               (1.1, 0.2, 0.42, 0.1, 0.04)]
        rear = [(-0.2, 0.3, 0.3, 0.7), (-0.45, 0.38, 0.28, 0.8), (-0.78, 0.36, 0.38, 0.85), (-1.0, 0.2, 0.62, 0.88), (-1.08, 0.1, 0.74, 0.86)]
        hz = 0.36
    vh_wheel(A, 0, rf, zf, rf, 0.085)
    vh_wheel(A, 0, rr, zr, rr, 0.1)
    for sx in (1, -1):
        vh_rod(A, (sx * 0.06, rf, zf), (sx * 0.055, 0.86, 0.38), 0.022, "steel_dark")
    A.add(sweep([(0, rf + (rf + 0.04) * sin(a) - rf, zf + (rf + 0.04) * cos(a)) for a in (0.2, 0.9, 1.7)], 0.07, 6, scale_y=0.2),  # noqa: F821
          "paint", M(0, rf, 0), tint=1)
    A.add(loft([vh_hsec(y, w, zc, d, b, 4) for y, w, zc, d, b in aps]), "paint", tint=1)  # noqa: F821 apron
    A.add(box(0.4 if lead else 0.34, 0.05, 0.58), "paint_matte", M(0, 0.3, 0.02), tint=1)  # noqa: F821 floor
    A.add(box(0.34 if lead else 0.28, 0.012, 0.54), "rubber", M(0, 0.33, 0.02))  # noqa: F821
    A.add(loft([rsec(w, y0, y1, z, c) for z, w, y0, y1 in rear]), "paint", tint=1)  # noqa: F821
    A.add(loft([rsec(0.32, 0.36 if lead else 0.3, 0.42, z, 0.03) for z in (-0.25, -0.7)]), "plastic_black")  # noqa: F821 skirt
    ys = rear[2][3]
    A.add(loft([rsec(0.24, ys - 0.06, ys + 0.03, -0.06, 0.03), rsec(0.32 if lead else 0.29, ys - 0.06, ys + 0.07, -0.22, 0.05),  # noqa: F821
                rsec(0.3 if lead else 0.26, ys - 0.06, ys + (0.06 if lead else 0.1), -0.86, 0.04)]), "vinyl")
    A.add(loft([rsec(0.24, 0.9, 1.02, hz - 0.12, c * 0.6), rsec(0.36, 0.9, 1.08, hz, c * 0.8), rsec(0.2, 0.92, 1.0, hz + 0.14, c * 0.5)]),  # noqa: F821
          "paint", tint=1)  # bar cover
    for sx in (1, -1):
        vh_rod(A, (sx * 0.17, 1.03, hz - 0.04), (sx * 0.35, 1.035, hz - 0.07), 0.017, "rubber")
        vh_rod(A, (sx * 0.15, 1.05, hz - 0.05), (sx * 0.24, 1.3, hz - 0.08), 0.007, "steel_dark", 4)
        A.add(sphere(1.0, 4, 2), "plastic_black", M(sx * 0.26, 1.34, hz - 0.08, 0, sx * 0.3, 0, 0.06, 0.04, 0.015))  # noqa: F821
    if lead:
        vh_lens(A, 0, 0.82, 0.585, 0.12, 0.07, "glass_lamp")
        A.add(box(0.42, 0.025, 0.02), "chrome", M(0, 0.66, 0.6))  # noqa: F821 chrome strip
        for sx in (1, -1):
            vh_lens(A, sx * 0.18, 0.72, 0.55, 0.035, 0.025, "lens_amber", sx * 0.5)
        A.add(sweep([(0.16, 0.86, -0.68), (0.17, 0.9, -0.92), (-0.17, 0.9, -0.92), (-0.16, 0.86, -0.68)], 0.014, 4), "chrome")  # noqa: F821
        A.add(box(0.22, 0.07, 0.04), "lens_red", M(0, 0.76, -1.06))  # noqa: F821
    else:
        for sx in (1, -1):  # twin angled lamps in a V on the apron, a dark centre spine
            A.add(box(0.15, 0.045, 0.03), "glass_lamp", M(sx * 0.1, 0.8, 0.66, 0, sx * 0.35, -sx * 0.35))  # noqa: F821
            vh_lens(A, sx * 0.17, 0.66, 0.6, 0.03, 0.02, "lens_amber", sx * 0.6)
        A.add(box(0.05, 0.36, 0.03), "plastic_black", M(0, 0.78, 0.665, -0.2, 0, 0))  # noqa: F821
        A.add(box(0.16, 0.05, 0.08), "lens_red", M(0, 0.82, -1.07, 0.4, 0, 0))  # noqa: F821
        A.add(box(0.012, 0.16, 0.7), "plastic_black", M(0.19, 0.5, -0.6, -0.12, 0, 0))  # noqa: F821 side accent
        A.add(sweep([(0.15, 0.9, -0.7), (0.15, 0.94, -0.95)], 0.016, 4), "alu")  # noqa: F821 grab handle
    A.add(loft([rsec(0.1, 0.16, 0.42, z, 0.04) for z in (-0.2, -0.66)]), "alu", M(0.14, 0, 0))  # noqa: F821 CVT case
    A.add(capsule(0.05, 0.3, 8, 2), "steel_dark", M(-0.16, 0.3, -0.62, pi / 2 + 0.12, 0, 0))  # noqa: F821
    A.add(box(0.012, 0.06, 0.24), "#ffffff", M(-0.205, 0.3, -0.62, 0.12, 0, 0), trim="inox", sheet="modern")  # noqa: F821
    vh_plate(A, 0, 0.5, -1.06, 0.19, 0.13, rx=0.2, rear=True)


@asset("veh_scooter_big", VH_PACK, wear=0.25,  # noqa: F821
       note="xe tay ga thể thao (Air Blade class, generic): sharp angular fairings, twin V headlamps in the apron, kicked-up "
            "tail, 14 in wheels, wheelbase 1.29 m; paint A = body, paint B = rider's shirt")
def veh_scooter_big(A):
    vh_scoot(A)
    vh_rider(A, -0.32, 0.84, "#2a2622", reach=0.66, bar_y=1.04, shirt=W)  # noqa: F821
    vh_lit("veh_scooter_big", [(0.1, 0.8, 0.68), (-0.1, 0.8, 0.68)], [(0, 0.82, -1.1)], 0.17)
    vh_life("veh_scooter_big", ["city", "town", "highway"], share=0.1, group=(1, 3))


@asset("veh_scooter_lead", VH_PACK, wear=0.25,  # noqa: F821
       note="xe tay ga cốp rộng (Lead class, generic): upright boxy apron with one big lamp, wide floor, deep rounded rear, "
            "12/10 in wheels; a woman rider in an áo chống nắng (long sleeves, hood over the helmet, face mask, wrap skirt over "
            "the knees); paint A = body, paint B = sun jacket")
def veh_scooter_lead(A):
    vh_scoot(A, lead=True)
    z, seat = -0.3, 0.82
    vh_rider(A, z, seat, "#e8e4da", reach=0.66, bar_y=1.04, shirt=W)  # noqa: F821
    A.add(sphere(0.215, 8, 5, y0=-0.4), W, M(0, seat + 0.9, z + 0.02, -0.2), tint=2)  # noqa: F821 hood over the helmet
    A.add(box(0.24, 0.12, 0.06), "#45506a", M(0, seat + 0.8, z + 0.21))  # noqa: F821 face mask
    A.add(box(0.2, 0.05, 0.05), "#1d1a18", M(0, seat + 0.9, z + 0.22))  # noqa: F821 sunglasses
    for sx in (1, -1):
        A.add(sphere(0.06, 6, 4), W, M(sx * 0.22, 1.04, z + 0.66), tint=2)  # noqa: F821 sleeves over the hands
    A.add(box(0.46, 0.04, 0.42), W, M(0, seat + 0.16, z + 0.15), tint=2)  # noqa: F821 wrap skirt over the thighs
    vh_slab(A, (seat + 0.14, z + 0.38), (0.42, z + 0.47), 0.46, 0.03, W, tint=2)  # noqa: F821 hanging to the ankles
    vh_lit("veh_scooter_lead", [(0, 0.82, 0.63)], [(0, 0.76, -1.08)], 0.18)
    vh_life("veh_scooter_lead", ["city", "town", "market"], hours=[6, 19], weather="dry", share=0.1, group=(1, 3))


@asset("veh_underbone_old", VH_PACK, wear=0.55,  # noqa: F821
       note="old Cub / Dream-class underbone (generic): chrome fender and hubs, a wire basket on the front, an older man in a "
            "half-shell bucket helmet with a brim; paint A = body, paint B = shirt")
def veh_underbone_old(A):
    vh_ub(A, old=True)
    for x, y, z, w, h, l in ((0, 0.86, 0.78, 0.34, 0.02, 0.26), (0.17, 0.98, 0.78, 0.015, 0.24, 0.26), (-0.17, 0.98, 0.78, 0.015, 0.24, 0.26),
                             (0, 0.98, 0.91, 0.34, 0.24, 0.015), (0, 0.98, 0.65, 0.34, 0.24, 0.015)):
        A.add(box(w, h, l), "steel_dark", M(x, y, z))  # noqa: F821 the basket
    A.add(box(0.28, 0.14, 0.2), "#3d6a3a", M(0, 0.95, 0.78))  # noqa: F821 a bag of greens in it
    z, seat = -0.28, 0.8
    vh_rider(A, z, seat, reach=0.73, bar_y=1.035, hat=None, shirt=W, lean=0.25)  # noqa: F821
    A.add(sphere(0.19, 10, 4, y0=0.0), "#4a5a3a", M(0, seat + 0.88, z + 0.05))  # noqa: F821 bucket helmet
    A.add(vh_ring([(0.2, 0.0), (0.28, -0.02), (0.28, 0.0), (0.2, 0.02)], 12), "#4a5a3a", M(0, seat + 0.89, z + 0.05))  # noqa: F821
    vh_lit("veh_underbone_old", *UB_LIT)
    vh_life("veh_underbone_old", ["village", "town", "city", "market"], share=0.06)


@asset("veh_moto_family", VH_PACK, wear=0.35,  # noqa: F821
       note="gia đình trên xe số: dad riding (paint B shirt), a small child on the seat in front of him, mum behind with "
            "long hair; paint A = body")
def veh_moto_family(A):
    vh_ub(A)
    vh_ub_rider(A, z=-0.24)
    vh_sub(A, lambda s: vh_pillion(s, 0, 0, "#f2c230", "#e85a8a", legs="#3a5a8a"), M(0, 0.8, 0.16, 0, 0, 0, 0.6))  # noqa: F821
    vh_pillion(A, -0.7, 0.8, "#c8584a", "#e8e4da", hair=True)
    vh_lit("veh_moto_family", *UB_LIT)
    vh_life("veh_moto_family", ["city", "town", "village"], hours=[6, 21], share=0.05, group=(1, 2))


@asset("veh_moto_boxes", VH_PACK, wear=0.4,  # noqa: F821
       note="xe số chở thùng các-tông: a tall stack of cardboard boxes strapped on a board behind the rider; paint A = body, "
            "paint B = rider")
def veh_moto_boxes(A):
    vh_ub(A)
    vh_ub_rider(A)
    A.add(box(0.6, 0.03, 0.5), "wood", M(0, 0.87, -0.78))  # noqa: F821
    y = 0.885
    for i, (w, h, d, dx) in enumerate(((0.7, 0.4, 0.52, 0.0), (0.62, 0.34, 0.48, 0.03), (0.66, 0.38, 0.5, -0.02), (0.52, 0.3, 0.44, 0.02),
                                       (0.44, 0.26, 0.38, -0.01))):
        A.add(box(w, h, d), CARTON[i % 4], M(dx, y + h / 2, -0.78 - 0.02 * (i % 2)))  # noqa: F821
        A.add(box(w + 0.01, 0.02, d + 0.01), "#e6dcc4", M(dx, y + h * 0.8, -0.78 - 0.02 * (i % 2)))  # noqa: F821 tape
        y += h
    for x in (0.15, -0.15):
        A.add(box(0.03, y - 0.86, 0.56), "#c8302a", M(x, (y + 0.86) / 2, -0.78))  # noqa: F821 rubber straps
    vh_lit("veh_moto_boxes", *UB_LIT)
    vh_life("veh_moto_boxes", ["city", "town", "market"], hours=[6, 20], share=0.03, sticker=["v", "courier", 2])


@asset("veh_moto_water", VH_PACK, wear=0.45,  # noqa: F821
       note="xe số giao nước: two 20 L water jugs standing in steel side frames by the rear wheel; paint A = body, paint B = "
            "rider")
def veh_moto_water(A):
    vh_ub(A)
    vh_ub_rider(A)
    jug = [(0.0, 0.0), (0.13, 0.0), (0.14, 0.03), (0.14, 0.32), (0.1, 0.4), (0.04, 0.43), (0.04, 0.47), (0.0, 0.47)]
    for sx in (1, -1):
        A.add(lathe(jug, 10), "#9ccbe8", M(sx * 0.33, 0.36, -0.66))  # noqa: F821
        A.add(cyl(0.045, 0.045, 0.03, 8), "plastic_blue", M(sx * 0.33, 0.85, -0.66))  # noqa: F821
        A.add(box(0.3, 0.02, 0.3), "steel_dark", M(sx * 0.33, 0.35, -0.66))  # noqa: F821
        for dz in (0.15, -0.15):
            vh_rod(A, (sx * 0.2, 0.84, -0.66 + dz), (sx * 0.47, 0.36, -0.66 + dz), 0.012, "steel_dark", 4)
    vh_lit("veh_moto_water", *UB_LIT)
    vh_life("veh_moto_water", ["city", "town"], hours=[7, 18], share=0.02)


def vh_bicycle(A, rack=True):
    """A step-through 26 in city bicycle (frame paint A), a wide rear rack and a front basket."""
    zf, zr, r = 0.54, -0.54, 0.33
    vh_wheel(A, 0, r, zf, r, 0.04, "chrome", hub_r=0.04)
    vh_wheel(A, 0, r, zr, r, 0.04, "chrome", hub_r=0.04)
    for p0, p1 in (((0, 0.98, 0.4), (0, 0.42, -0.02)), ((0, 0.42, -0.02), (0, 0.9, -0.24)), ((0, 0.42, -0.02), (0, r, zr)),
                   ((0, 0.86, -0.22), (0, r, zr)), ((0, 0.98, 0.4), (0, r, zf)), ((0, 0.98, 0.4), (0, 1.08, 0.36))):
        vh_rod(A, p0, p1, 0.02, "paint", 5, tint=1)
    A.add(sweep([(0.28, 1.1, 0.24), (0.2, 1.1, 0.36), (-0.2, 1.1, 0.36), (-0.28, 1.1, 0.24)], 0.012, 4), "chrome")  # noqa: F821
    A.add(box(0.16, 0.05, 0.24), "vinyl", M(0, 0.94, -0.26))  # noqa: F821
    A.add(cyl(0.09, 0.09, 0.02, 8), "steel_dark", M(0.05, 0.42, -0.02, 0, 0, pi / 2))  # noqa: F821 chainring
    if rack:
        A.add(box(0.36, 0.025, 0.46), "steel_dark", M(0, 0.78, -0.62))  # noqa: F821
        vh_rod(A, (0, 0.77, -0.45), (0, 0.9, -0.24), 0.01, "steel_dark", 4)


@asset("veh_moto_flowers", VH_PACK, wear=0.35,  # noqa: F821
       note="xe đạp bán hoa (Hà Nội): a bicycle laden with a wide flat basket of flowers behind and a front basket, walked "
            "by a woman in a nón lá; paint A = frame, paint B = her top")
def veh_moto_flowers(A):
    vh_bicycle(A)
    A.add(cyl(0.48, 0.42, 0.14, 12), "rattan", M(0, 0.86, -0.62))  # noqa: F821 the big basket
    A.add(cyl(0.18, 0.15, 0.2, 8), "rattan", M(0, 1.0, 0.62))  # noqa: F821 front basket
    fl = ["#e8486a", "#f2c230", "#f4f1e8", "#d24a9a", "#ff8a3a", "#c8302a"]
    for k in range(16):
        a, rr = k * 2.4, 0.42 * ((k % 5) + 1) / 5
        A.add(sphere(0.09, 5, 3), fl[k % 6], M(rr * cos(a), 1.0 + 0.1 * (1 - rr), -0.62 + rr * sin(a)))  # noqa: F821
    for k in range(6):
        A.add(sphere(0.06, 5, 3), fl[(k + 2) % 6], M(0.09 * cos(k), 1.14, 0.62 + 0.09 * sin(k)))  # noqa: F821
    for x in (-0.3, 0.0, 0.3):
        A.add(cone(0.05, 0.5, 5), LEAF[0], M(x, 1.15, -0.62, 0.3 * x, 0, 0.4 * x))  # noqa: F821 gladiolus spikes
    vh_sub(A, lambda s: vh_walker(s, W, "#2a2622", t_top=2, t_bot=0), M(-0.62, 0, -0.05))  # noqa: F821
    LIGHTS["veh_moto_flowers"] = {"head": [], "tail": [], "left": [], "right": []}  # noqa: F821
    vh_life("veh_moto_flowers", ["city", "market"], regions=["red_river"], hours=[5, 11], share=0.02, months=None)


@asset("veh_bicycle_vendor", VH_PACK, wear=0.4,  # noqa: F821
       note="xe đạp bán hàng rong: a bicycle with two fruit baskets hung either side of the rack, bread loaves in a crate on "
            "top and the front basket; rider in a nón lá; paint A = frame, paint B = rider's top")
def veh_bicycle_vendor(A):
    vh_bicycle(A)
    fr = ["#f29a2e", "#e8c84a", "#7ab648", "#c8302a"]
    for sx in (1, -1):
        A.add(cyl(0.22, 0.18, 0.3, 8), "rattan", M(sx * 0.36, 0.58, -0.62))  # noqa: F821
        vh_rod(A, (sx * 0.17, 0.79, -0.62), (sx * 0.36, 0.74, -0.62), 0.01, "steel_dark", 4)
        for k in range(6):
            A.add(sphere(0.075, 6, 4), fr[(k + (sx > 0)) % 4], M(sx * 0.36 + 0.1 * cos(k), 0.76, -0.62 + 0.1 * sin(k)))  # noqa: F821
    A.add(box(0.4, 0.14, 0.44), "plastic_blue", M(0, 0.86, -0.62))  # noqa: F821
    for k in range(5):
        A.add(capsule(0.04, 0.26, 6, 2), "#d9a55a", M(-0.16 + k * 0.08, 0.96, -0.62, pi / 2, 0, 0))  # noqa: F821 bánh mì
    A.add(cyl(0.17, 0.15, 0.18, 8), "rattan", M(0, 1.0, 0.62))  # noqa: F821
    for k in range(3):
        A.add(capsule(0.035, 0.2, 6, 2), "#d9a55a", M(-0.06 + k * 0.06, 1.1, 0.62, pi / 2, 0, 0))  # noqa: F821
    vh_rider(A, -0.3, 0.9, reach=0.66, bar_y=1.1, hat="nonla", shirt=W, lean=0.1)  # noqa: F821
    LIGHTS["veh_bicycle_vendor"] = {"head": [], "tail": [], "left": [], "right": []}  # noqa: F821
    vh_life("veh_bicycle_vendor", ["city", "town", "village", "market"], hours=[5, 18], share=0.02)


@asset("veh_moto_highland", VH_PACK, wear=0.7,  # noqa: F821
       note="xe máy vùng cao: an old underbone with a widened wooden rack loaded high with sacks of maize cobs and a bundle "
            "of firewood, chains round the rear tyre, rider in a jacket; paint A = body, paint B = jacket")
def veh_moto_highland(A):
    vh_ub(A, old=True)
    vh_ub_rider(A, helmet="#3a3f48")
    zr, r = UBZ[1], UBZ[2]
    for k in range(8):
        a = 2 * pi * k / 8  # noqa: F821
        A.add(box(0.11, 0.025, 0.04), "steel_dark", M(0, r + r * sin(a), zr + r * cos(a), -a, 0, 0))  # noqa: F821 chains
    for z in (-0.6, -0.95):
        A.add(box(1.0, 0.05, 0.06), "wood_weathered", M(0, 0.87, z))  # noqa: F821
    for x, y, z in ((0.27, 1.05, -0.78), (-0.27, 1.05, -0.78), (0.0, 1.38, -0.8)):
        A.add(capsule(0.2, 0.22, 8, 3), "#c9b88a", M(x, y, z, pi / 2, 0, 0, 1, 0.85, 1))  # noqa: F821 sacks
    for k in range(7):
        A.add(capsule(0.05, 0.14, 6, 2), "#e8c040", M(-0.18 + 0.06 * k, 1.6, -0.82 + 0.05 * (k % 2), 0, 0, pi / 2 + 0.2 * (k % 3)))  # noqa: F821
    for k in range(6):
        A.add(cyl(0.035, 0.035, 1.3, 5), "wood_dark", M(-0.08 + 0.05 * (k % 3), 1.72 + 0.06 * (k // 3), -0.86, 0, 0, pi / 2))  # noqa: F821
    vh_lit("veh_moto_highland", *UB_LIT)
    vh_life("veh_moto_highland", ["highland", "village", "market"], regions=["north_mountains"], hours=[6, 18], share=0.15,
            months=[9, 10, 11, 12, 1, 2])


# ----------------------------------------------------------------------------------------- three-wheelers -------
def vh_moto_front(A, zf, hz):
    """The front end of a motorbike-derived three-wheeler: wheel, fork, fender, bar cover with the lamp, leg shield."""
    r = 0.27
    vh_wheel(A, 0, r, zf, r, 0.07, "chrome")
    for sx in (1, -1):
        vh_rod(A, (sx * 0.065, r, zf), (sx * 0.06, 0.92, hz + 0.02), 0.02, "chrome")
        vh_rod(A, (sx * 0.13, 1.01, hz), (sx * 0.34, 1.02, hz - 0.04), 0.016, "rubber")
    A.add(sweep([(0, r + 0.31 * sin(a), zf + 0.31 * cos(a)) for a in (-0.3, 0.5, 1.3, 2.0)], 0.065, 6, scale_y=0.2), "paint", tint=1)  # noqa: F821
    A.add(loft([rsec(0.22, 0.88, 1.0, hz - 0.1, 0.04), rsec(0.3, 0.86, 1.04, hz, 0.05), rsec(0.16, 0.9, 0.98, hz + 0.14, 0.04)]),  # noqa: F821
          "paint", tint=1)
    vh_lens(A, 0, 0.945, hz + 0.14, 0.06, 0.042, "glass_lamp")
    A.add(loft([vh_hsec(y, w, hz - 0.12, 0.03) for y, w in ((0.36, 0.26), (0.6, 0.42), (0.86, 0.26))]), "paint", tint=1)  # noqa: F821
    return (0, 0.945, hz + 0.16)


def vh_bagac(A):
    """xe ba gác máy: an underbone front, engine under the seat, a flat steel-framed plank bed on two wheels."""
    head = vh_moto_front(A, 1.0, 0.82)
    A.add(sweep([(0, 0.84, 0.7), (0, 0.5, 0.55), (0, 0.44, 0.3), (0, 0.5, 0.12)], 0.08, 8, scale_y=0.75), "paint", tint=1)  # noqa: F821
    A.add(cyl(0.15, 0.15, 0.26, 10), "alu", M(0, 0.3, 0.3, 0, 0, pi / 2))  # noqa: F821
    A.add(loft([rsec(0.26, 0.48, 0.72, z, 0.07) for z in (0.25, 0.0)]), "paint", tint=1)  # noqa: F821
    A.add(loft([rsec(0.26, 0.72, 0.8, z, 0.035) for z in (0.3, -0.05)]), "vinyl")  # noqa: F821
    vh_rod(A, (0, 0.42, 0.1), (0, 0.46, -0.2), 0.03, "steel_dark", 6)
    A.add(box(1.08, 0.06, 1.5), "steel_dark", M(0, 0.47, -0.55))  # noqa: F821
    A.add(box(1.0, 0.025, 1.46), "#ffffff", M(0, 0.51, -0.55), trim="go_nha_san", sheet="highland")  # noqa: F821
    for sx in (1, -1):
        vh_wheel(A, sx * 0.52, 0.27, -0.62, 0.27, 0.09, "steel")
        A.add(box(0.035, 0.16, 1.5), "steel_dark", M(sx * 0.53, 0.6, -0.55))  # noqa: F821
        A.add(box(0.12, 0.05, 0.04), "lens_red", M(sx * 0.45, 0.6, -1.31))  # noqa: F821
        A.add(box(0.06, 0.05, 0.04), "lens_amber", M(sx * 0.35, 0.6, -1.31))  # noqa: F821
    A.add(box(1.08, 0.16, 0.035), "steel_dark", M(0, 0.6, -1.29))  # noqa: F821
    vh_plate(A, 0, 0.44, -1.31, 0.19, 0.13, col="sign_yellow", rear=True)
    vh_rider(A, 0.35, 0.82, reach=0.5, bar_y=1.03, shirt=W)  # noqa: F821
    return head


BAGAC_TAIL = [(0.45, 0.6, -1.32), (-0.45, 0.6, -1.32)]


@asset("veh_bagac_sand", VH_PACK, wear=0.7,  # noqa: F821
       note="ba gác chở xi măng / cát: two layers of cement and sand sacks on the bed; paint A = front body, paint B = rider")
def veh_bagac_sand(A):
    head = vh_bagac(A)
    for i in range(3):
        for j in range(2):
            A.add(capsule(0.2, 0.3, 8, 2), ["#b9b6ae", "#d8c9a0"][(i + j) % 2], M((j - 0.5) * 0.48, 0.63, -0.1 - 0.44 * i, 0, pi / 2, pi / 2, 1, 0.55, 1))  # noqa: F821
    for i in range(2):
        A.add(capsule(0.2, 0.3, 8, 2), "#b9b6ae", M(0, 0.85, -0.3 - 0.44 * i, 0, pi / 2, pi / 2, 1, 0.55, 1))  # noqa: F821
    vh_lit("veh_bagac_sand", [head], BAGAC_TAIL, 0.5)
    vh_life("veh_bagac_sand", ["city", "town", "village"], hours=[5, 20], share=0.02)


@asset("veh_bagac_scrap", VH_PACK, wear=0.8,  # noqa: F821
       note="ba gác ve chai: a tall tied heap of flattened cartons, sacks of cans and bottles, scrap metal and a fan; paint A "
            "= front body, paint B = rider")
def veh_bagac_scrap(A):
    head = vh_bagac(A)
    rnd = random.Random(5)  # noqa: F821
    A.add(box(0.96, 0.45, 1.4), "#a88a62", M(0, 0.76, -0.56))  # noqa: F821 carton bale
    for k in range(9):
        x, z = rnd.uniform(-0.32, 0.32), rnd.uniform(-1.1, -0.05)
        kind = k % 3
        if kind == 0:
            A.add(sphere(0.26, 7, 4), rnd.choice(["#e8e8e0", "#3d6a9a", "#2a2622"]), M(x, 1.15 + rnd.uniform(0, 0.25), z))  # noqa: F821
        elif kind == 1:
            A.add(box(rnd.uniform(0.3, 0.6), 0.04, rnd.uniform(0.3, 0.5)), "rust", M(x, 1.05 + rnd.uniform(0, 0.3), z, rnd.uniform(-0.4, 0.4), rnd.uniform(0, 3), 0))  # noqa: F821
        else:
            A.add(cyl(0.12, 0.12, 0.3, 8), rnd.choice(["#c8302a", "#e8e4da"]), M(x, 1.15, z, rnd.uniform(0, 1.5), 0, 0))  # noqa: F821
    A.add(cyl(0.2, 0.2, 0.06, 10), "#e8e4da", M(0.1, 1.6, -0.6, pi / 2, 0, 0))  # noqa: F821 old fan
    vh_rod(A, (0.1, 1.6, -0.6), (0.1, 1.2, -0.6), 0.025, "#e8e4da")
    for z in (-0.3, -0.85):
        A.add(box(1.02, 0.02, 0.03), "#2a2622", M(0, 1.42, z))  # noqa: F821 ropes
    vh_lit("veh_bagac_scrap", [head], BAGAC_TAIL, 0.5)
    vh_life("veh_bagac_scrap", ["city", "town"], hours=[6, 19], share=0.015)


@asset("veh_bagac_furniture", VH_PACK, wear=0.6,  # noqa: F821
       note="ba gác chở đồ (moving house): an upright wooden wardrobe, two chairs and a rolled mattress; paint A = front "
            "body, paint B = rider")
def veh_bagac_furniture(A):
    head = vh_bagac(A)
    A.add(box(0.95, 1.7, 0.5), "wood", M(0, 1.38, -0.95))  # noqa: F821 wardrobe
    A.add(box(0.01, 1.5, 0.45), "wood_dark", M(0, 1.38, -0.95))  # noqa: F821 door split
    for sx in (1, -1):
        A.add(box(0.42, 0.04, 0.4), "wood_dark", M(sx * 0.25, 0.92, -0.35))  # noqa: F821 chair seats
        A.add(box(0.42, 0.45, 0.04), "wood_dark", M(sx * 0.25, 1.15, -0.53))  # noqa: F821
        for lx in (0.18, -0.18):
            A.add(box(0.035, 0.38, 0.035), "wood_dark", M(sx * 0.25 + lx, 0.72, -0.35 + 0.17 * (1 if lx > 0 else -1)))  # noqa: F821
    A.add(capsule(0.17, 0.75, 8, 2), "#d8a0a8", M(0, 1.28, -0.45, 0, 0, pi / 2))  # noqa: F821 rolled mattress
    vh_lit("veh_bagac_furniture", [head], BAGAC_TAIL, 0.5)
    vh_life("veh_bagac_furniture", ["city", "town"], hours=[6, 20], share=0.01, sticker=["v", "bagac", 0])


@asset("veh_cargo_trike", VH_PACK, wear=0.55,  # noqa: F821
       note="xe ba bánh chở hàng: a motor tricycle with an open seat, a windscreen and a steel tray with drop sides (crates "
            "and a sack); paint A = front body and tray, paint B = driver")
def veh_cargo_trike(A):
    head = vh_moto_front(A, 1.25, 1.0)
    vh_slab(A, (1.1, 0.98), (1.55, 0.94), 0.5, 0.02, GLASS)  # noqa: F821 windscreen
    A.add(box(0.7, 0.32, 0.9), "paint", M(0, 0.55, 0.45), tint=1)  # noqa: F821 engine cover / seat box
    A.add(box(0.5, 0.08, 0.45), "vinyl", M(0, 0.75, 0.42))  # noqa: F821
    A.add(box(0.12, 0.12, 2.8), "steel_dark", M(0, 0.42, -0.2))  # noqa: F821 frame
    A.add(box(1.25, 0.05, 1.75), "steel_dark", M(0, 0.66, -0.88))  # noqa: F821
    for sx in (1, -1):
        vh_wheel(A, sx * 0.55, 0.28, -0.95, 0.28, 0.11)
        A.add(box(0.03, 0.34, 1.75), "paint", M(sx * 0.62, 0.85, -0.88), tint=1)  # noqa: F821
        A.add(box(0.12, 0.05, 0.04), "lens_red", M(sx * 0.5, 0.78, -1.78))  # noqa: F821
    for z in (-0.02, -1.74):
        A.add(box(1.25, 0.34, 0.03), "paint", M(0, 0.85, z), tint=1)  # noqa: F821
    for x, z, c in ((0.3, -0.4, "plastic_red"), (-0.3, -0.4, "plastic_blue"), (0.3, -0.85, "plastic_blue"), (0.3, -0.4, "plastic_red")):
        A.add(box(0.5, 0.3, 0.4), c, M(x, 0.84 if c != "plastic_red" or x < 0 or z < -0.5 else 0.84, z))  # noqa: F821
    A.add(box(0.5, 0.3, 0.4), "plastic_red", M(0.3, 1.14, -0.4))  # noqa: F821
    A.add(capsule(0.2, 0.3, 8, 2), "#d8c9a0", M(-0.3, 0.88, -1.2, 0, pi / 2, pi / 2, 1, 0.6, 1))  # noqa: F821
    vh_rider(A, 0.4, 0.82, reach=0.6, bar_y=1.02, shirt=W)  # noqa: F821
    tail = [(0.5, 0.78, -1.8), (-0.5, 0.78, -1.8)]
    vh_lit("veh_cargo_trike", [head], tail, 0.62)
    vh_life("veh_cargo_trike", ["town", "village", "market", "city"], hours=[5, 20], share=0.02)


@asset("veh_xeloi", VH_PACK, wear=0.6,  # noqa: F821
       note="xe lôi (Mekong): an underbone towing a two-wheeled passenger cart with side benches and a tarp roof on posts, a "
            "passenger aboard; paint A = motorbike body and cart sides, paint B = driver")
def veh_xeloi(A):
    dz = 1.25
    vh_sub(A, lambda s: (vh_ub(s, rack=False), vh_ub_rider(s, helmet="#d8483a")), M(0, 0, dz))  # noqa: F821
    vh_rod(A, (0, 0.6, dz - 0.92), (0, 0.55, 0.0), 0.03, "steel_dark", 6)
    A.add(box(1.2, 0.06, 1.7), "#ffffff", M(0, 0.55, -0.85), trim="go_nha_san", sheet="highland")  # noqa: F821 floor
    for sx in (1, -1):
        vh_wheel(A, sx * 0.68, 0.28, -0.9, 0.28, 0.09, "steel")
        A.add(box(0.04, 0.32, 1.7), "paint", M(sx * 0.6, 0.74, -0.85), tint=1)  # noqa: F821 sides
        A.add(box(0.28, 0.05, 1.5), "#ffffff", M(sx * 0.44, 0.88, -0.9), trim="go_lim", sheet="heritage")  # noqa: F821 benches
        for z in (0.0, -1.7):
            vh_rod(A, (sx * 0.58, 0.58, z), (sx * 0.58, 1.85, z), 0.02, "steel_dark", 4)
        A.add(box(0.12, 0.05, 0.04), "lens_red", M(sx * 0.5, 0.7, -1.72))  # noqa: F821
        A.add(box(0.06, 0.05, 0.04), "lens_amber", M(sx * 0.4, 0.7, -1.72))  # noqa: F821
    vh_plate(A, 0, 0.62, -1.72, 0.19, 0.13, col="sign_yellow", rear=True)
    A.add(box(1.0 if False else 1.3, 0.04, 1.9), "#3d6f9a", M(0, 1.87, -0.85))  # noqa: F821 tarp roof
    vh_sub(A, lambda s: vh_pillion(s, 0, 0.88, "#e8c84a", None, hair=True), M(-0.36, 0, -0.95, 0, pi / 2, 0))  # noqa: F821
    tail = [(0.5, 0.7, -1.74), (-0.5, 0.7, -1.74)]
    vh_lit("veh_xeloi", [(0, 0.965, 0.62 + dz)], tail, 0.6)
    vh_life("veh_xeloi", ["town", "village", "market"], regions=["mekong"], hours=[5, 19], share=0.04)


# ------------------------------------------------------------------------------------------ four+ wheels --------
def vh_cab(A, zf, W_, y0, h, d, grille="plastic_black"):
    """A cabover truck cab: shell (paint A), windscreen, side windows, grille, bumper, lamps, mirrors. Returns head lamps."""
    A.add(loft([rsec(W_, y0, h, zf - d, 0.1), rsec(W_, y0, h, zf - 0.25, 0.14), rsec(W_ * 0.97, y0, h - 0.1, zf, 0.12)]),  # noqa: F821
          "paint", tint=1)
    hh = h - y0
    vh_slab(A, (h - 0.12, zf - 0.06), (h - hh * 0.5, zf + 0.012), W_ * 0.86, 0.03, "glass")
    for sx in (1, -1):
        A.add(box(0.03, hh * 0.36, d * 0.42), "#ffffff", M(sx * W_ / 2, h - hh * 0.28, zf - d * 0.35), trim="khung_kinh_nhom", sheet="modern")  # noqa: F821
        A.add(box(0.32, 0.15, 0.035), "chrome", M(sx * W_ * 0.35, y0 + 0.16, zf + 0.005))  # noqa: F821
        A.add(box(0.24, 0.12, 0.042), "glass_lamp", M(sx * W_ * 0.33, y0 + 0.16, zf + 0.01))  # noqa: F821
        A.add(box(0.1, 0.1, 0.042), "lens_amber", M(sx * W_ * 0.46, y0 + 0.16, zf + 0.01))  # noqa: F821
        vh_rod(A, (sx * W_ / 2, h - 0.45, zf - 0.2), (sx * (W_ / 2 + 0.2), h - 0.4, zf - 0.1), 0.015, "steel_dark", 4)
        A.add(box(0.06, 0.32, 0.14), "plastic_black", M(sx * (W_ / 2 + 0.2), h - 0.55, zf - 0.1))  # noqa: F821
    A.add(box(W_ * 0.6, hh * 0.18, 0.03), grille, M(0, y0 + hh * 0.3, zf + 0.005))  # noqa: F821
    A.add(box(W_, 0.2, 0.16), "steel_dark", M(0, y0 - 0.06, zf - 0.02))  # noqa: F821 bumper
    vh_plate(A, 0, y0 - 0.06, zf + 0.065, 0.42, 0.11, col="sign_yellow")
    return [(sx * W_ * 0.35, y0 + 0.16, zf + 0.03) for sx in (1, -1)]


def vh_axles(A, W_, zs, r, w=0.3, dual=(), hub="steel"):
    for z in zs:
        for sx in (1, -1):
            vh_wheel(A, sx * (W_ / 2 - w * (0.9 if z in dual else 0.5)), r, z, r, w * (1.8 if z in dual else 1.0), hub)


def vh_rear(A, W_, y, z, tail=True):
    pts = [(sx * (W_ / 2 - 0.15), y, z - 0.02) for sx in (1, -1)]
    for sx, p in zip((1, -1), pts):
        A.add(box(0.22, 0.12, 0.04), "lens_red", M(*p))  # noqa: F821
        A.add(box(0.09, 0.12, 0.04), "lens_amber", M(p[0] - sx * 0.16, p[1], p[2]))  # noqa: F821
    vh_plate(A, 0, y, z - 0.02, 0.42, 0.11, col="sign_yellow", rear=True)
    return pts


def vh_truck(A, name, L, W_, r, cab, zs, dual, rails_y=None):
    """Shared truck base: chassis rails, axles, a cab at the front (y0, h, d). Returns (head, front z)."""
    zf = L / 2
    ry = rails_y or r + 0.15
    for sx in (1, -1):
        A.add(box(0.12, 0.25, L - 0.3), "steel_dark", M(sx * 0.42, ry, -0.1))  # noqa: F821
    vh_axles(A, W_, zs, r, 0.28 if r > 0.4 else 0.2, dual)
    return vh_cab(A, zf, W_, *cab)


@asset("veh_truck_small", VH_PACK, wear=0.45,  # noqa: F821
       note="xe tải nhẹ 1-1.5 t (cabover, generic): narrow cab, a steel bed under a canvas cover on bows; paint A = cab, "
            "paint B = the canvas")
def veh_truck_small(A):
    L, W_ = 5.1, 1.74
    head = vh_truck(A, "veh_truck_small", L, W_, 0.36, (0.62, 2.0, 1.5), (1.6, -1.05), (-1.05,))
    A.add(box(W_, 0.1, 3.4), "steel_dark", M(0, 0.86, -0.85))  # noqa: F821
    A.add(box(W_ + 0.02, 0.4, 3.42), "paint", M(0, 1.1, -0.85), tint=1)  # noqa: F821 dropsides
    A.add(loft([rsec(W_ - 0.02, 1.25, 2.5, z, 0.14) for z in (0.82, -2.53)]), "fabric", tint=2)  # noqa: F821 canvas
    for z in (0.3, -0.5, -1.3, -2.0):
        A.add(box(W_ + 0.01, 0.03, 0.03), "#2a2622", M(0, 1.35, z))  # noqa: F821 ropes
    tail = vh_rear(A, W_, 1.0, -2.55)
    vh_lit("veh_truck_small", head, tail, W_ / 2)
    vh_life("veh_truck_small", ["city", "town", "village", "highway", "market"], share=0.12, group=(1, 2))


@asset("veh_truck_dump", VH_PACK, wear=0.7,  # noqa: F821
       note="xe ben 6x4: cabover with a tipper body heaped with sand, a cab-protector lip and the lifting ram; paint A = cab, "
            "paint B = tipper")
def veh_truck_dump(A):
    L, W_ = 8.5, 2.5
    head = vh_truck(A, "veh_truck_dump", L, W_, 0.52, (0.95, 3.0, 2.2), (2.75, -1.07, -2.42), (-1.07, -2.42))
    A.add(loft([rsec(W_, 1.25, 2.55, 1.95, 0.05), rsec(W_, 1.25, 2.45, -3.6, 0.05), rsec(W_, 1.35, 2.4, -4.2, 0.05)]),  # noqa: F821
          "paint", tint=2)
    vh_slab(A, (2.6, 1.95), (2.85, 2.3), W_ * 0.9, 0.05, W, tint=2)  # noqa: F821 lip over the cab
    A.add(sphere(1.0, 10, 4, y0=0.0), "#c9a46a", M(0, 2.45, -1.1, 0, 0, 0, 1.15, 0.55, 2.7))  # noqa: F821 sand heap
    A.add(cyl(0.1, 0.1, 1.1, 8), "chrome", M(0, 1.0, 1.75, 0.5, 0, 0))  # noqa: F821 ram
    tail = vh_rear(A, W_, 1.0, -4.22)
    vh_lit("veh_truck_dump", head, tail, W_ / 2)
    vh_life("veh_truck_dump", ["highway", "town", "village", "city"], share=0.05, group=(1, 3))


@asset("veh_truck_flatbed", VH_PACK, wear=0.55,  # noqa: F821
       note="xe tải sàn: cabover with a flat deck and low drop sides carrying bundles of rebar and two pallets of bricks; "
            "paint A = cab, paint B = drop sides")
def veh_truck_flatbed(A):
    L, W_ = 8.4, 2.45
    head = vh_truck(A, "veh_truck_flatbed", L, W_, 0.5, (0.95, 2.85, 2.0), (3.0, -2.2), (-2.2,))
    A.add(box(W_, 0.12, 6.0), "wood_weathered", M(0, 1.2, -1.15))  # noqa: F821
    for sx in (1, -1):
        A.add(box(0.04, 0.3, 6.0), "paint", M(sx * W_ / 2, 1.4, -1.15), tint=2)  # noqa: F821
    A.add(box(W_, 0.3, 0.04), "paint", M(0, 1.4, -4.15), tint=2)  # noqa: F821
    for x in (-0.6, 0.0, 0.6):
        A.add(cyl(0.22, 0.22, 3.6, 8), "rust", M(x, 1.5, -2.2, pi / 2, 0, 0, 1, 1, 0.75))  # noqa: F821 rebar bundles
        for z in (-1.0, -3.2):
            A.add(cyl(0.235, 0.235, 0.05, 8), "steel_dark", M(x, 1.5, z, pi / 2, 0, 0, 1, 1, 0.75))  # noqa: F821
    for x in (-0.6, 0.6):
        A.add(box(1.05, 0.12, 1.05), "wood", M(x, 1.32, 0.8))  # noqa: F821
        A.add(box(1.0, 0.75, 1.0), "brick", M(x, 1.75, 0.8))  # noqa: F821
    tail = vh_rear(A, W_, 1.0, -4.18)
    vh_lit("veh_truck_flatbed", head, tail, W_ / 2)
    vh_life("veh_truck_flatbed", ["highway", "town", "city", "port"], share=0.04)


@asset("veh_truck_tanker", VH_PACK, wear=0.4,  # noqa: F821
       note="xe bồn chở xăng dầu: cabover with an elliptical fuel tank, top hatches, a walkway rail, rear ladder and hose "
            "box; paint A = cab, paint B = tank")
def veh_truck_tanker(A):
    L, W_ = 8.0, 2.45
    head = vh_truck(A, "veh_truck_tanker", L, W_, 0.5, (0.95, 2.85, 2.0), (2.8, -2.0), (-2.0,))
    ell = lambda z, s: [(1.15 * s * cos(2 * pi * k / 14), 1.95 + 0.8 * s * sin(2 * pi * k / 14), z) for k in range(14)]  # noqa: E731,F821
    A.add(loft([ell(1.8, 0.9), ell(1.7, 1.0), ell(-3.8, 1.0), ell(-3.9, 0.9)]), "paint", tint=2)  # noqa: F821
    for z in (1.1, -0.3, -1.7, -3.1):
        A.add(cyl(0.22, 0.22, 0.1, 8), "alu", M(0, 2.78, z))  # noqa: F821 hatches
    for sx in (1, -1):
        vh_rod(A, (sx * 0.4, 3.0, 1.6), (sx * 0.4, 3.0, -3.6), 0.02, "alu", 4)
        A.add(box(0.03, 0.12, 5.6), "sign_red", M(sx * 1.16, 1.5, -1.0))  # noqa: F821 reflective band
    A.add(box(0.5, 0.5, 1.4), "steel", M(-1.0, 0.85, -0.5))  # noqa: F821 hose box
    for sx in (1, -1):
        vh_rod(A, (sx * 0.2, 1.0, -3.95), (sx * 0.2, 2.9, -3.95), 0.02, "alu", 4)
    tail = vh_rear(A, W_, 1.0, -3.98)
    vh_lit("veh_truck_tanker", head, tail, W_ / 2)
    vh_life("veh_truck_tanker", ["highway", "town", "city", "port"], share=0.02)


@asset("veh_garbage", VH_PACK, wear=0.75,  # noqa: F821
       note="xe ép rác: a small rear-loader compactor on a cabover chassis, sloped hopper at the back with lifting arms; "
            "paint A = cab, paint B = body")
def veh_garbage(A):
    L, W_ = 5.9, 1.95
    head = vh_truck(A, "veh_garbage", L, W_, 0.38, (0.65, 2.25, 1.6), (1.9, -1.4), (-1.4,))
    A.add(loft([rsec(2.0, 0.85, 2.55, z, 0.3) for z in (1.3, -1.9)]), "paint", tint=2)  # noqa: F821
    A.add(loft([rsec(2.0, 0.7, 2.55, -1.9, 0.3), rsec(1.95, 0.75, 2.2, -2.6, 0.25), rsec(1.9, 0.8, 1.5, -2.95, 0.15)]), "paint", tint=2)  # noqa: F821
    A.add(box(1.5, 0.5, 0.04), "#1e1d1c", M(0, 1.05, -2.96))  # noqa: F821 hopper mouth
    for sx in (1, -1):
        A.add(cyl(0.06, 0.06, 1.1, 6), "chrome", M(sx * 1.02, 1.9, -2.2, 0.9, 0, 0))  # noqa: F821
        A.add(box(0.08, 0.5, 0.08), "steel_dark", M(sx * 0.7, 0.75, -3.0))  # noqa: F821 bin lift arms
    tail = vh_rear(A, W_, 1.6, -2.97)
    vh_lit("veh_garbage", head, tail, W_ / 2)
    vh_life("veh_garbage", ["city", "town"], hours=[19, 5], share=0.02)


@asset("veh_minibus", VH_PACK, wear=0.3,  # noqa: F821
       note="xe 16 chỗ (Transit class, generic): semi-bonnet van, high roof, a side window band, sliding door on the right; "
            "paint A = body")
def veh_minibus(A):
    L, W_ = 5.8, 2.0
    A.add(loft([rsec(1.95, 0.45, 2.28, -2.9, 0.15), rsec(W_, 0.4, 2.36, -2.75, 0.18), rsec(W_, 0.4, 2.36, 1.3, 0.18),  # noqa: F821
                rsec(1.96, 0.42, 1.3, 2.4, 0.12), rsec(1.86, 0.48, 1.08, 2.9, 0.1)]), "paint", tint=1)
    vh_slab(A, (2.3, 1.38), (1.35, 2.36), 1.78, 0.04, "glass")
    for sx in (1, -1):
        A.add(box(0.03, 0.62, 3.6), "#ffffff", M(sx * W_ / 2, 1.72, -0.75), trim="khung_kinh_nhom", sheet="modern")  # noqa: F821
        A.add(box(0.32, 0.16, 0.035), "chrome", M(sx * 0.68, 0.92, 2.895))  # noqa: F821
        A.add(box(0.22, 0.13, 0.042), "glass_lamp", M(sx * 0.65, 0.92, 2.9))  # noqa: F821
        A.add(box(0.09, 0.12, 0.042), "lens_amber", M(sx * 0.80, 0.92, 2.9))  # noqa: F821
        A.add(box(0.12, 0.4, 0.04), "lens_red", M(sx * 0.88, 1.2, -2.91))  # noqa: F821
        A.add(box(0.12, 0.12, 0.04), "lens_amber", M(sx * 0.88, 1.46, -2.91))  # noqa: F821
        vh_rod(A, (sx * 1.0, 1.4, 1.7), (sx * 1.15, 1.45, 1.8), 0.015, "steel_dark", 4)
        A.add(box(0.06, 0.26, 0.12), "plastic_black", M(sx * 1.17, 1.38, 1.8))  # noqa: F821
    A.add(box(0.02, 1.7, 1.0), "plastic_black", M(-W_ / 2 - 0.005, 1.3, 0.7))  # noqa: F821 sliding door seam
    A.add(box(0.03, 0.62, 1.0), "#ffffff", M(-W_ / 2 - 0.02, 1.72, 0.7), trim="khung_kinh_nhom", sheet="modern")  # noqa: F821
    A.add(box(0.9, 0.22, 0.04), "plastic_black", M(0, 0.85, 2.92))  # noqa: F821 grille
    A.add(box(W_, 0.18, 0.12), "plastic_black", M(0, 0.5, 2.88))  # noqa: F821
    A.add(box(1.4, 0.5, 0.03), "glass", M(0, 1.75, -2.91))  # noqa: F821 rear window
    vh_plate(A, 0, 0.5, 2.945, 0.44, 0.11, col="sign_yellow")
    vh_plate(A, 0, 0.72, -2.915, 0.44, 0.11, col="sign_yellow", rear=True)
    vh_axles(A, W_, (1.99, -1.76), 0.35, 0.21, hub="alu")
    vh_lit("veh_minibus", [(0.68, 0.92, 2.92), (-0.68, 0.92, 2.92)], [(0.88, 1.2, -2.93), (-0.88, 1.2, -2.93)], 0.98)
    vh_life("veh_minibus", ["city", "highway", "town"], share=0.04)


@asset("veh_coach_seats", VH_PACK, wear=0.25,  # noqa: F821
       note="xe khách 45 chỗ ngồi (12 m tourist coach, generic): high floor, one tall window band (unlike the sleeper's two), "
            "luggage bays, a big windscreen, rabbit-ear mirrors, roof AC; paint A = body, paint B = side band")
def veh_coach_seats(A):
    L, W_, H = 12.0, 2.5, 3.45
    A.add(loft([rsec(W_ * 0.96, 0.45, H - 0.1, -L / 2, 0.3), rsec(W_, 0.4, H, -L / 2 + 0.2, 0.35),  # noqa: F821
                rsec(W_, 0.4, H, L / 2 - 0.5, 0.35), rsec(W_ * 0.96, 0.45, H - 0.15, L / 2, 0.3)]), "paint", tint=1)
    A.add(box(W_ + 0.02, 1.05, L * 0.84), "#ffffff", M(0, 2.55, -0.55), trim="khung_kinh_nhom", sheet="modern")  # noqa: F821
    vh_slab(A, (H - 0.2, L / 2 - 0.25), (1.2, L / 2 + 0.015), W_ * 0.92, 0.04, "glass")
    A.add(box(W_ + 0.03, 0.22, L * 0.9), W, M(0, 1.75, -0.3), tint=2)  # noqa: F821 band
    A.add(box(W_ + 0.035, 0.05, L * 0.9), "#ffffff", M(0, 1.62, -0.3), trim="inox", sheet="modern")  # noqa: F821
    for z in (-2.5, -0.9, 0.7):
        A.add(box(W_ + 0.03, 0.75, 0.025), "steel_dark", M(0, 0.95, z))  # noqa: F821 luggage bay seams
    A.add(box(1.6, 0.3, 2.4), "#d9dcdf", M(0, H + 0.15, -0.8), trim="ton_chong_nong", sheet="modern")  # noqa: F821 roof AC
    A.add(box(0.03, 2.2, 0.9), "#ffffff", M(-W_ / 2 - 0.01, 1.6, L / 2 - 0.9), trim="khung_kinh_nhom", sheet="modern")  # noqa: F821 front door
    for sx in (1, -1):
        A.add(sweep([(sx * 1.2, 2.9, L / 2 - 0.2), (sx * 1.45, 2.8, L / 2 + 0.15), (sx * 1.35, 2.2, L / 2 + 0.35)], 0.025, 4), "plastic_black")  # noqa: F821
        A.add(box(0.12, 0.35, 0.08), "plastic_black", M(sx * 1.35, 2.05, L / 2 + 0.35))  # noqa: F821
        A.add(box(0.42, 0.16, 0.035), "chrome", M(sx * 0.9, 0.8, L / 2 + 0.005))  # noqa: F821
        A.add(box(0.28, 0.12, 0.042), "glass_lamp", M(sx * 0.86, 0.8, L / 2 + 0.01))  # noqa: F821
        A.add(box(0.11, 0.12, 0.042), "lens_amber", M(sx * 1.04, 0.8, L / 2 + 0.01))  # noqa: F821
        A.add(box(0.18, 0.45, 0.04), "lens_red", M(sx * 1.05, 1.1, -L / 2 - 0.01))  # noqa: F821
        A.add(box(0.16, 0.12, 0.04), "lens_amber", M(sx * 1.05, 1.4, -L / 2 - 0.01))  # noqa: F821
    A.add(box(1.4, 0.5, 0.03), "plastic_black", M(0, 1.2, -L / 2 - 0.01))  # noqa: F821 engine grille
    vh_plate(A, 0, 0.6, L / 2 + 0.015, 0.46, 0.12, col="sign_yellow")
    vh_plate(A, 0, 0.72, -L / 2 - 0.015, 0.46, 0.12, col="sign_yellow", rear=True)
    vh_axles(A, W_, (3.55, -2.55), 0.52, 0.3, dual=(-2.55,))
    vh_lit("veh_coach_seats", [(0.9, 0.8, 6.02), (-0.9, 0.8, 6.02)], [(1.05, 1.1, -6.02), (-1.05, 1.1, -6.02)], 1.25)
    vh_life("veh_coach_seats", ["highway", "city", "town", "coast"], share=0.04)


def vh_tractor_unit(A, zf):
    """A conventional long-nose 6x4 tractor (đầu kéo Mỹ): hood, chrome grille, cab with a sleeper, exhaust stacks, fuel
    tanks, fifth wheel. paint A. Returns head lamps; axles at zf-1.25, zf-4.95, zf-6.25."""
    W_ = 2.5
    for sx in (1, -1):
        A.add(box(0.14, 0.28, 6.4), "steel_dark", M(sx * 0.45, 0.85, zf - 3.3))  # noqa: F821
    A.add(loft([rsec(1.35, 0.95, 1.95, zf - 1.95, 0.12), rsec(1.3, 0.85, 1.85, zf - 0.3, 0.15), rsec(1.2, 0.8, 1.65, zf, 0.1)]),  # noqa: F821
          "paint", tint=1)  # hood
    for sx in (1, -1):
        A.add(sweep([(sx * 0.72, 0.6, zf - 2.1), (sx * 1.05, 1.15, zf - 1.3), (sx * 1.02, 1.0, zf - 0.5), (sx * 0.85, 0.6, zf - 0.25)],  # noqa: F821
                    0.12, 6, scale_y=0.5), "paint", tint=1)  # fenders
    A.add(box(1.0, 0.9, 0.05), "chrome", M(0, 1.25, zf + 0.01))  # noqa: F821 grille
    A.add(box(W_, 0.3, 0.25), "chrome", M(0, 0.62, zf + 0.05))  # noqa: F821 bumper
    vh_plate(A, 0, 0.62, zf + 0.18, 0.44, 0.11, col="sign_yellow")
    A.add(loft([rsec(W_, 0.95, 3.0, zf - 3.9, 0.2), rsec(W_, 0.95, 3.25, zf - 3.3, 0.2), rsec(W_, 0.95, 2.95, zf - 1.95, 0.15)]),  # noqa: F821
          "paint", tint=1)  # sleeper + cab
    vh_slab(A, (2.85, zf - 2.2), (2.05, zf - 1.9), 2.2, 0.03, "glass")
    for sx in (1, -1):
        A.add(box(0.03, 0.6, 0.9), "#ffffff", M(sx * W_ / 2, 2.4, zf - 2.5), trim="khung_kinh_nhom", sheet="modern")  # noqa: F821
        A.add(cyl(0.09, 0.09, 2.6, 8), "chrome", M(sx * 1.32, 2.4, zf - 3.7))  # noqa: F821 stacks
        A.add(cyl(0.3, 0.3, 1.2, 10), "alu", M(sx * 0.85, 0.8, zf - 3.0, pi / 2, 0, 0))  # noqa: F821 fuel tanks
        A.add(box(0.34, 0.17, 0.045), "chrome", M(sx * 0.95, 0.95, zf - 0.305))  # noqa: F821
        A.add(box(0.24, 0.14, 0.052), "glass_lamp", M(sx * 0.92, 0.95, zf - 0.3))  # noqa: F821
        A.add(box(0.09, 0.14, 0.052), "lens_amber", M(sx * 1.07, 0.95, zf - 0.3))  # noqa: F821
        vh_rod(A, (sx * 1.25, 2.3, zf - 2.1), (sx * 1.4, 2.2, zf - 1.9), 0.02, "chrome", 4)
        A.add(box(0.08, 0.45, 0.18), "chrome", M(sx * 1.42, 2.1, zf - 1.9))  # noqa: F821
    A.add(cyl(0.6, 0.6, 0.12, 10), "steel_dark", M(0, 1.12, zf - 5.6))  # noqa: F821 fifth wheel
    vh_axles(A, W_, (zf - 1.25, zf - 4.95, zf - 6.25), 0.52, 0.3, dual=(zf - 4.95, zf - 6.25))
    return [(sx * 0.95, 0.95, zf - 0.27) for sx in (1, -1)]


def vh_container_rig(A, name, feet):
    """Tractor + skeletal trailer + one ISO container (paint B), ribbed sides, end doors with lock bars."""
    CL, CW, CH = (6.06 if feet == 20 else 12.19), 2.44, 2.59
    zf = 4.3 + CL / 2 + 0.05
    head = vh_tractor_unit(A, zf)
    c0 = zf - 4.3  # container front
    cz = c0 - CL / 2
    tz = (cz - CL / 2) + 0.05
    for sx in (1, -1):
        A.add(box(0.16, 0.3, CL), "steel_dark", M(sx * 0.5, 1.2, cz))  # noqa: F821
        vh_rod(A, (sx * 0.5, 1.05, c0 - 1.8), (sx * 0.5, 0.05, c0 - 1.8), 0.05, "steel_dark")  # landing legs
    axz = (tz + 2.1, tz + 0.85) if feet == 20 else (tz + 3.3, tz + 2.05, tz + 0.8)
    vh_axles(A, 2.5, axz, 0.5, 0.3, dual=axz)
    A.add(box(CW, CH, CL), "paint", M(0, 1.35 + CH / 2, cz), tint=2)  # noqa: F821
    n = 5 if feet == 20 else 8
    for i in range(n):
        z = c0 - 0.4 - i * (CL - 0.8) / (n - 1)
        for sx in (1, -1):
            A.add(box(0.04, CH - 0.2, 0.14), "paint", M(sx * (CW / 2 + 0.015), 1.35 + CH / 2, z), tint=2)  # noqa: F821
    for x in (-0.85, -0.3, 0.3, 0.85):
        vh_rod(A, (x, 1.45, tz - 0.03), (x, 1.25 + CH, tz - 0.03), 0.02, "steel", 4)
    A.add(box(0.02, CH - 0.1, 0.03), "steel_dark", M(0, 1.35 + CH / 2, tz - 0.02))  # noqa: F821
    A.add(box(2.45, 0.12, 0.1), "steel_dark", M(0, 1.05, tz))  # noqa: F821 rear bar
    tail = vh_rear(A, 2.5, 1.05, tz - 0.04)
    vh_lit(name, head, tail, 1.25)


@asset("veh_container_20", VH_PACK, wear=0.45,  # noqa: F821
       note="đầu kéo + rơ moóc 20 ft: a conventional long-nose 6x4 tractor (hood, chrome grille and stacks, sleeper) on a "
            "skeletal trailer with one 20 ft container; paint A = tractor, paint B = container")
def veh_container_20(A):
    vh_container_rig(A, "veh_container_20", 20)
    vh_life("veh_container_20", ["highway", "port", "city"], share=0.04)


@asset("veh_container_40", VH_PACK, wear=0.45,  # noqa: F821
       note="đầu kéo + rơ moóc 40 ft: the conventional tractor with a three-axle skeletal trailer and one 40 ft container; "
            "paint A = tractor, paint B = container")
def veh_container_40(A):
    vh_container_rig(A, "veh_container_40", 40)
    vh_life("veh_container_40", ["highway", "port"], share=0.06)


@asset("veh_garbage_cart", VH_PACK, wear=0.8,  # noqa: F821
       note="xe đẩy rác tay: a steel bin on two wheels with push handles, a sanitation worker behind it in a reflective-"
            "striped uniform, nón lá and face mask; paint A = bin, paint B = uniform (orange)")
def veh_garbage_cart(A):
    A.add(loft([rsec(0.78, 0.32, 1.05, z, 0.06) for z in (0.62, -0.62)]), "paint", tint=1)  # noqa: F821 bin
    vh_slab(A, (1.07, 0.64), (1.17, -0.62), 0.82, 0.03, "paint", tint=1)  # noqa: F821 lid
    A.add(sphere(0.3, 7, 4, y0=0.0), "#4a4a3a", M(0, 1.12, -0.1, 0, 0, 0, 1.0, 0.6, 1.4))  # noqa: F821 bags heaped
    for sx in (1, -1):
        vh_wheel(A, sx * 0.47, 0.26, -0.2, 0.26, 0.07, "steel")
        A.add(sweep([(sx * 0.3, 0.95, -0.62), (sx * 0.3, 0.95, -0.95), (sx * 0.28, 0.88, -1.1)], 0.018, 4), "steel_dark")  # noqa: F821
    vh_rod(A, (0.28, 0.88, -1.1), (-0.28, 0.88, -1.1), 0.02, "steel_dark", 4)
    A.add(cyl(0.05, 0.05, 0.3, 6), "steel_dark", M(0, 0.18, 0.5))  # noqa: F821 front stand

    def worker(s):
        vh_walker(s, W, W, t_top=2, t_bot=2)  # noqa: F821
        for y in (0.68, 0.98):
            s.add(cyl(0.205, 0.205, 0.05, 8), "#e8e8d8", M(0, y, 0, 0, 0, 0, 1, 1, 0.84))  # noqa: F821 reflective stripes
        s.add(box(0.14, 0.08, 0.04), "#5a6a8a", M(0, 1.48, 0.11))  # noqa: F821 mask
    vh_sub(A, worker, M(0, 0, -1.5))  # noqa: F821
    LIGHTS["veh_garbage_cart"] = {"head": [], "tail": [], "left": [], "right": []}  # noqa: F821
    vh_life("veh_garbage_cart", ["city", "town"], hours=[18, 23], share=0.01)


def vh_tiller(A, cage=False):
    """máy cày tay: engine (paint A) with radiator and water hopper, flywheel, fuel tank, belt guard, gearbox on the
    axle, two long handlebars back to z≈0.1 (grips at ±0.22, y 1.0). Rubber lug tyres, or paddy cage wheels."""
    ay, az = (0.45, 1.55) if cage else (0.34, 1.55)
    dy = ay - 0.34
    if cage:
        for sx in (1, -1):
            A.add(vh_ring([(0.44, -0.04), (0.47, 0.0), (0.44, 0.04)], 12), "steel_dark", M(sx * 0.42, ay, az, 0, 0, pi / 2))  # noqa: F821
            for k in range(10):
                a = 2 * pi * k / 10  # noqa: F821
                A.add(box(0.22, 0.03, 0.12), "rust", M(sx * 0.42, ay + 0.45 * sin(a), az + 0.45 * cos(a), -a + 0.6, 0, 0))  # noqa: F821
            for k in range(4):
                A.add(box(0.03, 0.88, 0.04), "steel_dark", M(sx * 0.42, ay, az, k * pi / 4, 0, 0))  # noqa: F821
    else:
        for sx in (1, -1):
            vh_wheel(A, sx * 0.42, ay, az, 0.34, 0.16, "#c8392e")
            for k in range(6):
                a = 2 * pi * k / 6  # noqa: F821
                A.add(box(0.16, 0.04, 0.06), "tyre", M(sx * 0.42, ay + 0.34 * sin(a), az + 0.34 * cos(a), -a, 0, 0))  # noqa: F821
    A.add(box(0.3, 0.45, 0.42), "steel_dark", M(0, ay + 0.12, az))  # noqa: F821 gearbox
    A.add(box(0.42, 0.38, 0.7), "paint", M(0, 0.82 + dy, az + 0.3), tint=1)  # noqa: F821 engine
    A.add(box(0.46, 0.46, 0.16), "#2a2622", M(0, 0.9 + dy, az + 0.72))  # noqa: F821 radiator
    A.add(cyl(0.13, 0.15, 0.22, 8), "paint", M(0, 1.2 + dy, az + 0.6), tint=1)  # noqa: F821 water hopper
    A.add(box(0.3, 0.16, 0.36), "paint", M(0, 1.1 + dy, az + 0.2), tint=1)  # noqa: F821 fuel tank
    A.add(cyl(0.26, 0.26, 0.05, 12), "steel_dark", M(0.26, 0.82 + dy, az + 0.25, 0, 0, pi / 2))  # noqa: F821 flywheel
    A.add(box(0.08, 0.6, 0.22), "paint", M(-0.25, 0.62 + dy, az + 0.15, 0.3, 0, 0), tint=1)  # noqa: F821 belt guard
    vh_rod(A, (-0.15, 1.0 + dy, az + 0.15), (-0.15, 1.5 + dy, az + 0.15), 0.03, "steel_dark", 5)  # muffler
    vh_lens(A, 0, 1.05 + dy, az + 0.81, 0.07, 0.07, "glass_lamp")
    gz = -0.5 if cage else 0.15
    for sx in (1, -1):
        A.add(sweep([(sx * 0.12, ay + 0.3, az - 0.1), (sx * 0.2, 0.85, az - 0.8), (sx * 0.3, 1.0, gz + 0.08)], 0.022, 5), "steel_dark")  # noqa: F821
        vh_rod(A, (sx * 0.3, 1.0, gz + 0.08), (sx * 0.26, 1.0, gz - 0.06), 0.028, "rubber", 5)
    return (0, 1.05 + dy, az + 0.84)


@asset("veh_tractor", VH_PACK, wear=0.75,  # noqa: F821
       note="máy cày tay kéo rơ moóc (trâu sắt): a two-wheel walking tractor pulling a small wooden trailer with straw and "
            "sacks, the farmer in a nón lá seated at its front holding the handlebars; paint A = engine, paint B = farmer")
def veh_tractor(A):
    head = vh_tiller(A)
    vh_rod(A, (0, 0.45, 1.25), (0, 0.55, 0.3), 0.035, "steel_dark", 6)
    A.add(box(1.35, 0.07, 1.9), "wood_weathered", M(0, 0.62, -0.75))  # noqa: F821
    for sx in (1, -1):
        A.add(box(0.05, 0.28, 1.9), "wood", M(sx * 0.66, 0.8, -0.75))  # noqa: F821
        vh_wheel(A, sx * 0.78, 0.3, -0.95, 0.3, 0.14, "steel")
    A.add(box(1.35, 0.28, 0.05), "wood", M(0, 0.8, -1.7))  # noqa: F821
    A.add(box(0.6, 0.12, 0.3), "wood", M(0, 0.86, 0.0))  # noqa: F821 seat plank
    for x, z in ((0.32, -0.75), (-0.32, -0.75), (0.32, -1.3), (-0.32, -1.3)):
        A.add(cyl(0.2, 0.2, 0.5, 8), "straw", M(x, 0.86, z, 0, 0, pi / 2))  # noqa: F821
    A.add(capsule(0.2, 0.3, 8, 2), "#d8c9a0", M(0, 1.2, -1.0, pi / 2, 0, 0, 1, 0.7, 1))  # noqa: F821
    vh_rider(A, -0.2, 0.92, reach=0.38, bar_y=1.0, lean=0.05, hat="nonla", shirt=W)  # noqa: F821
    LIGHTS["veh_tractor"] = {"head": [list(head)], "tail": [], "left": [], "right": []}  # noqa: F821
    vh_life("veh_tractor", ["village", "field"], regions=None, hours=[5, 18], share=0.04)


@asset("veh_tractor_field", VH_PACK, wear=0.85,  # noqa: F821
       note="máy cày tay ngoài ruộng: the walking tractor on iron paddy cage wheels, a plough under the handlebars, the "
            "farmer in a nón lá walking behind; paint A = engine, paint B = farmer's shirt")
def veh_tractor_field(A):
    head = vh_tiller(A, cage=True)
    vh_rod(A, (0, 0.55, 1.3), (0, 0.3, 0.3), 0.03, "steel_dark", 5)
    vh_slab(A, (0.35, 0.35), (0.05, 0.05), 0.35, 0.03, "steel")  # noqa: F821 plough share
    vh_sub(A, lambda s: vh_walker(s, W, "#2a2622", t_top=2, t_bot=0), M(0, 0, -0.85))  # noqa: F821
    LIGHTS["veh_tractor_field"] = {"head": [list(head)], "tail": [], "left": [], "right": []}  # noqa: F821
    vh_life("veh_tractor_field", ["field"], hours=[5, 17], share=0.05, months=[1, 2, 5, 6, 7, 11, 12])
