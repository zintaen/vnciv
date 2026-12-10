# Tier-A landmark models of the Hà Nội scene (executed by vnkit_lm.py; see its docstring for the frame and materials).

# --- Cột cờ Hà Nội (Flag Tower of Hanoi, 1805–1812) ---------------------------------------------------------------------
# Dimensions: vi.wikipedia "Cột cờ Hà Nội" (read 2026-11-30): three square stepped bases "hình chóp vuông cụt" 42.5 m ×
# 3.1 m, 27 m × 3.7 m, 12.8 m × 5.1 m (12 m in all); the third has four doors; an octagonal shaft of 2.13 m sides, 18.2 m
# tall, tapering, lit by 39 quatrefoil and 6 fan-shaped windows along its sides; an octagonal lantern 3.3 m tall with 8
# windows; a 0.4 m post in the middle carrying an 8 m flagstaff (33.4 m to the lantern top, over 40 m with the staff).
# OpenStreetMap way 184959290 and its building:part ways agree (outline 41.4 × 40.8 m, shaft top at 30.1 m, lantern to
# 33.4 m) and give the colours. Drawn, not measured: the bases' batter (0.5 m a side), the shaft's taper (to 85 %), the
# parapets, the windows' exact places and the flag's size (2:3, the legal proportion).
@landmark("lma_cotco_hn", "hn", "Q864752", note="Flag Tower of Hanoi: three stepped bases, octagonal shaft, lantern, flag",
          ao_r=4.0, night="flood")
def lma_cotco_hn(A, L):
    stone = mat_add("cotco_stone", "#686360", 0.9, 0.0)  # OSM building:colour of the lowest base
    brick = mat_add("cotco_brick", "#674a3b", 0.9, 0.0)  # the upper bases
    shaft = mat_add("cotco_shaft", "#9a6759", 0.85, 0.0)  # the shaft
    lantern = mat_add("cotco_lantern", "#685f62", 0.85, 0.0)
    ry = -radians(L["axis"][0])  # the outline's own turn (square: modulo 90°)
    R = M(0, 0, 0, 0, ry, 0)

    def square(s):
        h = s / 2
        return [(-h, -h), (h, -h), (h, h), (-h, h)]

    y = 0.0
    for size, h, col in ((42.5, 3.1, stone), (27.0, 3.7, brick), (12.8, 5.1, brick)):
        top = size - 1.0
        A.add_trim(loft([[(x, y, z) for x, z in square(size)], [(x, y + h, z) for x, z in square(top)]]), col, "stone", R, bev=0.0)
        for k in range(4):  # a parapet on the edge of each terrace
            a = k * pi / 2
            A.add_trim(box(top, 0.9, 0.35), "stone_grey", "stone", R @ M(0, 0, 0, 0, a, 0) @ M(0, y + h + 0.45, top / 2 - 0.18))
            A.add_trim(box(top + 0.08, 0.16, 0.42), "stone_grey", "stone_cornice", R @ M(0, 0, 0, 0, a, 0) @ M(0, y + h + 0.92, top / 2 - 0.18))
        y += h
    y3 = y  # 11.9 (OSM: the third base top)
    batter3 = atan2(0.5, 5.1)
    for k in range(4):  # the four recessed arched doors of the third base (tilted cleanly with the batter)
        a = k * pi / 2
        F_door = R @ M(0, 0, 0, 0, a, 0) @ M(0, y3 - 5.1, 6.40, -batter3, 0, 0)
        opening(A, F_door, 0, 0, 1.8, 3.5, col="dark_opening", trim="stone_grey", seg=16, d=0.22, fw=0.26, sill=False)
    r0 = 2.13 / (2 * sin(pi / 8))  # circumradius of the octagon of 2.13 m sides
    r1 = r0 * 0.85
    H = 18.2
    A.add_trim(lathe([(r0, y3), (r1, y3 + H)], 8, pi / 8), shaft, "plaster", R, flat=True)
    # the windows: 39 quatrefoils and 6 fans on the eight faces, framed with recessed brick/stone bezels
    taper = atan2(r0 - r1, H)
    for k in range(45):
        face = k % 8
        t = (k + 0.5) / 45
        yy = y3 + 1.6 + t * (H - 3.0)
        rr = r0 + (r1 - r0) * (yy - y3) / H
        a = face * pi / 4
        ap = rr * cos(pi / 8)
        Fw = R @ M(0, 0, 0, 0, a, 0) @ M(0, yy, ap, -taper, 0, 0)
        fan = k in (2, 10, 18, 26, 34, 42)
        if fan:
            A.add_trim(_arch_surround_mesh(0.76, 0.44, 0.10, -0.02, 0.12, 16), "stone_grey", "stone", Fw @ M(0, -0.22, 0))
            A.add(xy_slab(arch(0.76, 0.44, 16), -0.01, 0.025), "dark_opening", Fw @ M(0, -0.22, 0))
        else:
            A.add_trim(_ring_mesh(0.24, 0.34, -0.02, 0.12, 16), "stone_grey", "stone", Fw)
            for dx, dy in ((0.13, 0), (-0.13, 0), (0, 0.13), (0, -0.13)):
                A.add(cyl(0.12, 0.12, 0.04, 16), "dark_opening", Fw @ M(dx, dy, 0.01, pi / 2, 0, 0))
    y4 = y3 + H  # 30.1
    A.add_trim(lathe([(r1 + 0.35, y4), (r1 + 0.35, y4 + 0.3)], 8, pi / 8), "stone_grey", "stone_cornice", R)  # lantern floor band
    A.add_trim(lathe([(r1 + 0.1, y4 + 0.3), (r1 + 0.1, y4 + 3.0)], 8, pi / 8), lantern, "plaster", R, flat=True)
    for k in range(8):  # its eight recessed framed windows
        a = k * pi / 4
        ap = (r1 + 0.1) * cos(pi / 8)
        Fl = R @ M(0, 0, 0, 0, a, 0) @ M(0, 0, ap)
        recessed_rect(A, Fl, 0, y4 + 0.85, 0.82, 1.5, col="dark_opening", trim="stone_grey", d=0.18, fw=0.12, sill=True)
    A.add_trim(lathe([(r1 + 0.45, y4 + 3.0), (r1 + 0.45, y4 + 3.3), (0.6, y4 + 3.3)], 8, pi / 8), "stone_grey", "stone_cornice", R)
    A.add(cyl(0.2, 0.2, 8.0, 16), "white", M(0, y4 + 3.3 + 4.0, 0))  # the flagstaff
    A.add(sphere(0.25, 16, 10), "gold", M(0, y4 + 11.4, 0))
    fw, fh = 4.5, 3.0  # the flag (2:3), flying east of the staff
    A.add(box(fw, fh, 0.05), "flag_red", M(fw / 2 + 0.2, y4 + 3.3 + 8.0 - fh / 2 - 0.2, 0))
    cx, cy = fw / 2 + 0.2, y4 + 3.3 + 8.0 - fh / 2 - 0.2
    P = [(cx + (0.75 if k % 2 == 0 else 0.29) * sin(k * pi / 5), cy + (0.75 if k % 2 == 0 else 0.29) * cos(k * pi / 5))
         for k in range(10)]
    for side in (1, -1):  # the yellow star on both faces: a pentagon and five points (convex pieces)
        z0, z1 = side * 0.04, side * 0.07
        pieces = [[P[k] for k in (1, 3, 5, 7, 9)]] + [[P[(k - 1) % 10], P[k], P[(k + 1) % 10]] for k in (0, 2, 4, 6, 8)]
        for pc in pieces:
            A.add(loft([[(x, y, z0) for x, y in pc], [(x, y, z1) for x, y in pc]]), "flag_yellow")
