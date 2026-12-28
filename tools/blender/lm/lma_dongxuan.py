# Chợ Đồng Xuân (1889; burnt 1994, rebuilt behind the old front): Hà Nội's biggest covered market.
# Executed by vnkit_lm.py (frame and materials in its docstring).
#
# Measured: OpenStreetMap way/1212230635 (the market's outline) and its 12 building:part ways (landmarks.json parts:
# outlines only, no heights): the front of five gables stands on the west edge of the main part, at bearing 336°
# along Phố Đồng Xuân, so it faces 246°; the 1994 halls are the big parts behind it.
# Drawn, not measured (proportions read off the Commons photos below; no published dimensions found): five
# 10.1 m gable bays between 1.5 m piers (59.7 m in all, the length of the building's own west edge), the ground colonnade 4.6 m, the lattice arches
# (spring 7.2 m, radius 4.1 m), the gables' apex 15 m, the pier pavilions to 13.6 m, the tiled roofs behind each gable
# 9 m deep (to the 1994 hall), the 1994 halls 16 m (main) and 12 m (east part) with the red roof sign "CHỢ ĐỒNG XUÂN".
# Reference (visual only): commons.wikimedia.org/wiki/File:Dong_Xuan_market.jpg, File:Chợ_Đồng_Xuân_-_NKS.jpg
@landmark("lma_dongxuan", "hn", "Q1094375", note="Đồng Xuân market: the five-gable front with lattice arches and pier "
          "pavilions, tiled roofs, the 1994 halls behind with the roof sign", ao_r=3.0, night="flood")
def lma_dongxuan(A, L):
    cream = mat_add("dx_cream", "#ece3cf", 0.85, 0.0)
    trim = mat_add("dx_trim", "#f6f1e4", 0.8, 0.0)
    lattice = mat_add("dx_lattice_wall", "#a89490", 0.85, 0.0)  # the grey-pink trellis inside the arches
    hall = mat_add("dx_hall", "#e6ddcc", 0.85, 0.0)
    pink = mat_add("dx_pink", "#d9b4b0", 0.85, 0.0)
    foot = mat_add("dx_pier_stone_foot", "#a39a88", 0.9, 0.0)
    sign = mat_add("dx_sign", "#c0262c", 0.5, 0.0, "metal")
    R = ring(L)
    (ax, ay), (bx, by) = R[6], R[0]  # the west edge: (-52.4, -72.0) → (-88.3, 8.7)
    face = atan2(bx - ax, by - ay) - pi / 2  # outward (west)
    # the front stands on the building's own west edge (parts[0], 59.7 m long), 3.8 m behind the outline of the market's
    # ground: between them runs the paved footway, and OSM's parking lane enters beside its north end
    (px0, py0), (px1, py1) = parts(L)[0][6][0], parts(L)[0][6][4]
    F = frame(face, (px0 + px1) / 2, (py0 + py1) / 2)
    A.front = face % (2 * pi)
    # the 1994 halls (OSM parts), behind the front
    P = parts(L)
    back = [(x - 8.8 * sin(face), y - 8.8 * cos(face)) for x, y in P[0][6][:5]]  # (behind the old front's own roofs)
    extrude(A, [back[0], back[4]] + P[0][6][7:20], 0, 16.0, hall)
    extrude(A, P[5][6], 0, 12.0, hall)
    for k in (3, 7, 8, 9, 10, 11):
        extrude(A, P[k][6], 0, 8.0, hall)
    # the old front: five gable bays between six piers
    BAY, PW, AR, SP = 10.14, 1.5, 4.1, 7.2  # AR, SP: the arches' radius and spring
    xs = [-(2.5 * (BAY + PW)) + i * (BAY + PW) for i in range(6)]  # pier centres
    for i in range(5):
        cx = (xs[i] + xs[i + 1]) / 2
        h = BAY / 2
        for k in (1, 2, 3):  # colonnade
            A.add(box(0.6, 4.6, 0.6), cream, F @ M(cx - h + k * BAY / 4, 2.3, -0.6))
        A.add(box(BAY, 0.6, 1.4), trim, F @ M(cx, 4.9, -0.4))  # the band over the colonnade
        A.add(box(BAY, 4.6, 0.2), "dark_opening", F @ M(cx, 2.3, -4.0))  # the shade of the hall behind
        # the upper wall: a gable with the arch cut out
        n = 16
        arc = [(-AR * cos(pi * k / n), SP + AR * sin(pi * k / n)) for k in range(n + 1)]
        poly = [(-h, 5.2), (-AR, 5.2)] + arc + [(AR, 5.2), (h, 5.2), (h, 10.5), (0, 15.0), (-h, 10.5)]
        A.add(loft([[(cx + x, y, -0.6) for x, y in poly], [(cx + x, y, 0.0) for x, y in poly]]), cream, F, flat=True)
        half = [(-AR, 5.2)] + arc + [(AR, 5.2)]
        A.add(loft([[(cx + x, y, -0.5) for x, y in half], [(cx + x, y, -0.3) for x, y in half]]), lattice, F, flat=True)
        for m in range(-4, 5):  # the trellis's white slats
            x = m * 1.0
            top = SP + (AR ** 2 - x * x) ** 0.5 - 0.1
            A.add(box(0.14, top - 5.2, 0.12), trim, F @ M(cx + x, (top + 5.2) / 2, -0.25))
        for s in (-1, 1):  # the raking cornices and the arch's moulding
            ln = hypot(h, 4.5)
            A.add(box(ln + 0.4, 0.45, 0.9), trim, F @ M(cx + s * h / 2, 12.75 + 0.2, -0.3, 0, 0, -s * atan2(4.5, h)))
        for k in range(n):
            (x0, y0), (x1, y1) = arc[k], arc[k + 1]
            A.add(box(hypot(x1 - x0, y1 - y0) + 0.05, 0.35, 0.25), trim,
                  F @ M(cx + (x0 + x1) / 2, (y0 + y1) / 2, 0.05, 0, 0, atan2(y1 - y0, x1 - x0)))
        A.add(cyl(0.7, 0.7, 0.2, 20), trim, F @ M(cx, 13.2, 0.05, pi / 2, 0, 0))  # the medallion under the apex
        A.add(gable(BAY, 9.0, 4.2, 0.3, 10.4), "tile_red", F @ M(cx, 0, -5.1))  # the tiled roof behind the gable
        A.add(box(BAY, 5.8, 9.0), cream, F @ M(cx, 7.7, -5.1))  # its hall's upper walls
    for x in xs:  # the piers with their small pavilions
        A.add_trim(box(PW, 10.5, PW + 0.4), cream, "plaster", F @ M(x, 5.25, -0.6))
        A.add_trim(box(PW + 0.2, 0.9, PW + 0.6), foot, "stone_plinth", F @ M(x, 0.45, -0.6))  # a darker stone foot
        A.add_trim(box(PW + 0.4, 0.4, PW + 0.8), trim, "stone_cornice", F @ M(x, 10.7, -0.6))
        A.add_trim(box(1.6, 1.6, 1.6), cream, "plaster", F @ M(x, 11.7, -0.6))
        recessed_rect(A, F @ M(x, 0, 0.2), 0, 11.2, 0.6, 1.0, "dark_opening", trim, d=0.14, fw=0.10, sill=True)
        A.add_trim(box(2.0, 0.3, 2.0), trim, "stone_cornice", F @ M(x, 12.65, -0.6))
        A.add(cone(1.0, 0.9, 4, pi / 4), trim, F @ M(x, 13.25, -0.6))
    # the 1994 hall's street face: big pink diamonds on its upper wall and a dark window band under them (the
    # pattern simplified from the photo: one row of 9 m diamonds)
    (px0, py0), (px1, py1) = back[0], back[4]  # its west edge
    el = hypot(px1 - px0, py1 - py0)
    ex, ey = (px1 - px0) / el, (py1 - py0) / el
    nx, ny = sin(face), cos(face)  # outward
    glass = mat_add("dx_glass", "#3e5a63", 0.15, 0.1)

    def plate(pts, col, off):
        """A thin plate on the wall (both faces), pts [(t along the edge, y)…]."""
        q = [(px0 + ex * t + nx * off, y, -(py0 + ey * t + ny * off)) for t, y in pts]
        m = len(q)
        A.add((q + q, [tuple(range(m)), tuple(reversed(range(m, 2 * m)))]), col)
    n = int(el // 9.0)
    for k in range(n):
        t = (el - n * 9.0) / 2 + 4.5 + k * 9.0
        plate([(t - 4.5, 12.6), (t, 9.4), (t + 4.5, 12.6), (t, 15.8)], pink, 0.15)
    F_hall = M(px0 + ex * (el / 2), 0, -(py0 + ey * (el / 2)), 0, atan2(nx, -ny), 0)
    recessed_rect(A, F_hall, 0, 6.0, el - 4.0, 2.4, glass, hall, d=0.18, fw=0.22, sill=True, mullion=False)
    for t in range(4, int(el) - 2, 4):  # mullions across the recessed 1994 hall glass band
        A.add(box(0.18, 2.4, 0.22), hall, F_hall @ M(t - el / 2, 7.2, 0.09))
    # the roof sign over the 1994 hall's front
    for k in range(12):
        if k in (3, 8):
            continue  # (the spaces between the words)
        A.add(box(1.3, 1.9, 0.25), sign, F @ M(-8.6 + k * 1.55, 17.1, -11.5))
    A.add(box(18.0, 0.15, 0.15), "iron_dark", F @ M(0, 16.1, -11.6))
