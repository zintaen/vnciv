# Chùa Cầu (Lai Viễn Kiều, the Japanese covered bridge of Hội An, early 17th c.) — for the Phố cổ Hội An row (it is
# the old town's emblem). Executed by vnkit_lm.py (see its docstring for the frame).
#
# Facts: vi.wikipedia "Chùa Cầu" (read 2026-11-30): about 18 m long, a covered wooden bridge curving over the creek
# that runs to the Thu Bồn, on brick-and-stone piers; the whole roofed with yin-yang tiles; the temple (to Bắc Đế Trấn
# Võ) attached to the NORTH side, projecting from the middle; the board "Lai Viễn Kiều" over its door; wood lacquered
# red (sơn son); a pair of seated wooden guardian animals at each end, dogs at one, monkeys at the other.
# OpenStreetMap (sites.json "hoian", extract 2026-11-27): building=bridge way/631074476 (the bridge 18.2 × 8 m with
# its eaves and the temple 8.5 × 7.3 m north of it), the footway way/39268284 (axis bearing 94°).
# Commons (visual reference only): https://commons.wikimedia.org/wiki/File:Chua_Cau_Hoi_An.jpg
# Measured: length, axis, the temple's place and plan (OSM). Estimated: the deck (3.4 m wide, 1.6 m above the water
# at the ends rising 0.6 m), the roof (6.2 m wide, ridge 4.4 m over the deck), post spacing (2.2 m), the piers'
# openings, the statues' size (0.7 m) and which end has the monkeys (west here), the lanterns.


@landmark("lma_chuacau", "vn", "Q5965459", note="Chua Cau, the Japanese covered bridge: arched wooden bridge, "
          "yin-yang tile roof, the temple on its north side", ao_r=2.0, night="flood", pack="lma-vn-hoian")
def lma_chuacau(A, L):
    wood = mat_add("cc_wood", "#5a3524", 0.65, 0.0)  # old dark-lacquered wood
    red = "lacquer_red"
    tile = mat_add("cc_tile", "#4a3a32", 0.85, 0.0)  # weathered yin-yang tiles (brown-grey, mossy)
    plaster = mat_add("cc_plaster", "#dcae4e", 0.85, 0.0)  # the temple's ochre-yellow walls
    stone = mat_add("cc_stone", "#5f5a52", 0.9, 0.0)
    lantern = mat_add("cc_lantern", "#d23a2a", 0.6, 0.0)
    c = anchor(A, "hoian", "way/631074476")
    ax = way("hoian", "way/39268284")
    bearing = atan2(ax[1][0] - ax[0][0], ax[1][1] - ax[0][1])  # west → east
    A.front = (bearing - pi / 2) % (2 * pi)  # the temple's face: north
    mx = (-28.0 - 10.0) / 2  # the bridge's middle (site m), between the OSM outline's ends
    my = (-12.4 - 4.5) / 2
    T = M(mx - c[0], 0, -(my - c[1]), 0, pi / 2 - bearing, 0)  # local +x east along the bridge, -z north
    Ln, Wd, y0, rise = 18.2, 3.4, 1.6, 0.6

    def dy(x):
        return y0 + rise * (1 - (2 * x / Ln) ** 2)

    # the piers: a stone base with openings for the water (north and south faces)
    A.add(box(Ln + 0.6, y0 - 0.25, Wd + 1.2), stone, T @ M(0, (y0 - 0.25) / 2, 0))
    for x in (-5.5, 0.0, 5.5):
        for s in (-1, 1):
            A.add(box(2.4, 0.7, 0.1), "dark_opening", T @ M(x, 0.35, s * (Wd / 2 + 0.62)))
            A.add(cyl(1.2, 1.2, 0.1, 12), "dark_opening", T @ M(x, 0.7, s * (Wd / 2 + 0.62), pi / 2, 0, 0, 1, 1, 0.5))
    n = 13  # the arched deck
    secs = []
    for i in range(n):
        x = -Ln / 2 + Ln * i / (n - 1)
        y = dy(x)
        secs.append([(x, y - 0.35, -Wd / 2 - 0.3), (x, y - 0.35, Wd / 2 + 0.3), (x, y, Wd / 2 + 0.3), (x, y, -Wd / 2 - 0.3)])
    A.add(loft(secs), wood, T)
    # posts, balustrade panels, the top rail on both sides
    for i in range(9):
        x = -Ln / 2 + 0.3 + (Ln - 0.6) * i / 8
        for s in (-1, 1):
            A.add(cyl(0.13, 0.15, 3.0, 8), red, T @ M(x, dy(x) + 1.5, s * Wd / 2))
    for s in (-1, 1):
        A.add(loft([[(x, dy(x) + yy, s * Wd / 2 + zz) for yy, zz in ((0, -0.05), (0, 0.05), (0.85, 0.05), (0.85, -0.05))]
                    for x in [-Ln / 2 + Ln * i / (n - 1) for i in range(n)]]), wood, T)
        A.add(loft([[(x, dy(x) + yy, s * Wd / 2 + zz) for yy, zz in ((0.85, -0.12), (0.85, 0.12), (0.95, 0.12), (0.95, -0.12))]
                    for x in [-Ln / 2 + Ln * i / (n - 1) for i in range(n)]]), red, T)
        A.add(loft([[(x, dy(x) + yy, s * Wd / 2 + zz) for yy, zz in ((2.75, -0.18), (2.75, 0.18), (3.05, 0.18), (3.05, -0.18))]
                    for x in [-Ln / 2 + Ln * i / (n - 1) for i in range(n)]]), wood, T)  # the eave beam
    # the roof: a long gable following the arch, the ridge with upturned ends
    rw, rh = 6.2, 1.5
    secs = []
    for i in range(n):
        x = -(Ln + 0.8) / 2 + (Ln + 0.8) * i / (n - 1)
        y = dy(max(-Ln / 2, min(Ln / 2, x))) + 2.9
        secs.append([(x, y, -rw / 2), (x, y, rw / 2), (x, y + rh, 0.0)])
    A.add(loft(secs), tile, T)
    rr = []
    for i in range(n):
        x = -(Ln + 0.8) / 2 + (Ln + 0.8) * i / (n - 1)
        rr.append((x, dy(max(-Ln / 2, min(Ln / 2, x))) + 2.9 + rh + 0.25, 0.0))
    rr[0] = (rr[0][0] - 0.3, rr[0][1] + 0.5, 0.0)
    rr[-1] = (rr[-1][0] + 0.3, rr[-1][1] + 0.5, 0.0)
    A.add(sweep(rr, 0.16, 6), mat_add("cc_ridge", "#8a8378", 0.85, 0.0), T)  # the plastered ridge
    for s in (-1, 1):  # the gable ends: wooden boards over the entrances
        A.add(loft([[(s * (Ln / 2 + 0.05), y0 + 2.9 + yy, zz) for yy, zz in ((0.1, -2.6), (0.1, 2.6), (rh, 0.0))],
                    [(s * (Ln / 2 + 0.25), y0 + 2.9 + yy, zz) for yy, zz in ((0.1, -2.6), (0.1, 2.6), (rh, 0.0))]]), wood, T)
    # the temple on the north side, over its own piers, ochre walls, its roof crossing the bridge's
    tw, td = 8.4, 6.6  # along the bridge, outward (north)
    tz = -(Wd / 2 + td / 2)
    A.add(box(tw - 1.0, y0, td - 0.8), stone, T @ M(0, y0 / 2, tz))
    A.add(box(tw, 0.4, td), wood, T @ M(0, y0 + rise + 0.0, tz))
    A.add(box(tw - 0.4, 2.8, td - 0.4), plaster, T @ M(0, y0 + rise + 1.6, tz))
    for x in (-2.0, 0.0, 2.0):  # three wooden doors on its north face, the red board above the middle one
        A.add(box(1.4, 2.0, 0.12), red if x == 0 else wood, T @ M(x, y0 + rise + 1.4, tz - td / 2 + 0.16))
    A.add(box(2.4, 0.6, 0.1), red, T @ M(0, y0 + rise + 2.75, tz - td / 2 + 0.17))
    A.add(box(2.0, 0.4, 0.11), "gilt", T @ M(0, y0 + rise + 2.75, tz - td / 2 + 0.18))
    ty = y0 + rise + 3.0
    A.add(hip(tw + 1.2, td + 0.9, 1.7, ty), tile, T @ M(0, 0, tz))  # its ridge across the bridge's (north–south)
    A.add(box(0.3, 0.3, td - tw / 2 + 1.6), stone, T @ M(0, ty + 1.75, tz))
    # the guardian animals: monkeys at the west end, dogs at the east, seated on pedestals inside the entrances
    for s, ear in ((-1, 0.0), (1, 0.18)):
        for side in (-1, 1):
            x, z = s * (Ln / 2 - 0.7), side * (Wd / 2 - 0.4)
            b = T @ M(x, dy(x), z)
            A.add(box(0.5, 0.5, 0.5), stone, b @ M(0, 0.25, 0))
            A.add(capsule(0.2, 0.25, 8, 4), wood, b @ M(0, 0.75, 0))
            A.add(sphere(0.17, 8, 6), wood, b @ M(-s * 0.08, 1.12, 0))
            if ear:
                for e in (-1, 1):
                    A.add(cone(0.06, 0.16, 4), wood, b @ M(-s * 0.08, 1.3, e * 0.09))
    for i in range(6):  # red silk lanterns under the eaves
        x = -Ln / 2 + 1.5 + (Ln - 3.0) * i / 5
        for s in (-1, 1):
            if s == -1 and abs(x) < tw / 2:
                continue
            A.add(sphere(0.22, 8, 6), lantern, T @ M(x, dy(x) + 2.45, s * (Wd / 2 + 0.6), 0, 0, 0, 1, 1.3, 1))
