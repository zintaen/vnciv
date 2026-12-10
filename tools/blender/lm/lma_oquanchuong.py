# Ô Quan Chưởng (Đông Hà môn 東河門, 1749, rebuilt 1817): the last of Thăng Long's city gates (cửa ô).
# Executed by vnkit_lm.py (frame and materials in its docstring).
#
# Measured: OpenStreetMap way/700627452 (historic=city_gate): an 18.0 m × 7.7 m outline whose long side runs at
# bearing 346.5° (so the gate faces 76.5°, east along Phố Ô Quan Chưởng), the road (way/700627451,
# tunnel=building_passage) passing through it 0.2 m north of the outline's centroid. vi.wikipedia "Ô Quan Chưởng"
# (read 2026-11-30): a three-way gate (tam quan: a main arch and a smaller one each side), a watch pavilion (vọng lâu)
# over the main arch, the three characters 東河門 over it and the 1881 stone stele on the wall left of it.
# Drawn, not measured (proportions read off the Commons photo below, with riders for scale): the main arch 3.2 m wide
# and 4.6 m high, the side arches 3.0 m, the brick wings 4.8 m to their coping, the central block 6.4 m, the
# lattice parapets 0.9 m, the pavilion 2.6 m square rising to about 10.6 m; the stele and plaque sizes.
# Reference (visual only): commons.wikimedia.org/wiki/File:Hanoi,_Vietnam_(12036443176).jpg
@landmark("lma_oquanchuong", "hn", "Ô Quan Chưởng", note="Ô Quan Chưởng city gate: three arches, brick wings with "
          "lattice parapets, the watch pavilion over the main arch", ao_r=1.5, night="flood")
def lma_oquanchuong(A, L):
    plaster = mat_add("oqc_plaster", "#c4bfb2", 0.9, 0.0)  # old lime plaster, grey with age
    trim = mat_add("oqc_trim", "#d8d3c6", 0.85, 0.0)
    brick = mat_add("oqc_brick", "#8b4a36", 0.95, 0.0)  # the bare old brick of the wings
    lattice = mat_add("oqc_lattice_wall", "#8a8476", 0.9, 0.0)  # the grey openwork of the tile-lattice parapets
    B = radians(76.5)  # the gate's face (east)
    F = frame(B)  # x along the wall (south when facing east), z through the gate (the 0.2 m offset is left out)
    A.front = B
    D = 7.7  # depth through the gate (OSM)

    def arch_wall(x0, x1, H, arches, col, z0=-D / 2, z1=D / 2):
        """A wall from x0 to x1 (along), 0..H high, through z0..z1, cut by arches [(cx, r, spring)]: piers between the
        arches and a spandrel over each; the arches' soffits are left open (the road passes)."""
        xs = x0
        for cx, r, ys in sorted(arches):
            if cx - r > xs:
                A.add(box(cx - r - xs, H, z1 - z0), col, F @ M((xs + cx - r) / 2, H / 2, (z0 + z1) / 2))
            n = 16
            arc = [(cx - r * cos(pi * k / n), ys + r * sin(pi * k / n)) for k in range(1, n)]
            poly = [(cx - r, ys)] + arc + [(cx + r, ys), (cx + r, H), (cx - r, H)]
            A.add_trim(loft([[(x, y, z0) for x, y in poly], [(x, y, z1) for x, y in poly]]), col, "plaster", F, flat=True)
            # projecting archivolts on both gate faces for architectural depth
            for zz, sgn in ((z0, -1), (z1, 1)):
                A.add_trim(_arch_surround_mesh(r * 2, ys + r, 0.24, -0.05, 0.14, 16), trim, "stone",
                           F @ M(cx, 0, zz, 0, pi if sgn < 0 else 0, 0))
            xs = cx + r
        if x1 > xs:
            A.add_trim(box(x1 - xs, H, z1 - z0), col, "plaster", F @ M((xs + x1) / 2, H / 2, (z0 + z1) / 2))

    def parapet(x0, x1, y, z, depth=0.35):
        """A pierced lattice parapet: coping rail, bottom plinth, brick piers and openwork ceramic lattice bars."""
        A.add_trim(box(x1 - x0, 0.16, depth + 0.12), trim, "stone_cornice", F @ M((x0 + x1) / 2, y + 0.85, z))  # rail
        A.add_trim(box(x1 - x0, 0.22, depth + 0.04), plaster, "plaster", F @ M((x0 + x1) / 2, y + 0.11, z))
        n = max(1, round((x1 - x0) / 1.6))
        bw = (x1 - x0) / n
        for k in range(n + 1):
            px = x0 + bw * k
            A.add_trim(box(0.28, 0.56, depth), plaster, "plaster", F @ M(px, y + 0.50, z))
        for k in range(n):
            cx = x0 + bw * (k + 0.5)
            pw = max(0.3, bw - 0.30)
            A.add(box(pw, 0.08, 0.12), lattice, F @ M(cx, y + 0.50, z))
            for ox in (-pw * 0.28, 0.0, pw * 0.28):
                A.add(box(0.08, 0.54, 0.12), lattice, F @ M(cx + ox, y + 0.50, z))

    # the brick wings with their side arches (tam quan), coping and parapets
    HW, HC = 4.8, 6.4
    arch_wall(-9.0, -2.75, HW, [(-5.6, 1.5, 2.4)], brick)
    arch_wall(2.75, 9.0, HW, [(5.9, 1.5, 2.4)], brick)
    for x0, x1 in ((-9.0, -2.75), (2.75, 9.0)):
        A.add(box(x1 - x0 + 0.2, 0.45, D + 0.3), trim, F @ M((x0 + x1) / 2, HW + 0.22, 0))
        for z in (-D / 2 + 0.2, D / 2 - 0.2):
            parapet(x0, x1, HW + 0.45, z)
    # the central block: the main arch, its cornice, the plaque 東河門, the terrace parapet
    arch_wall(-2.75, 2.75, HC, [(0.0, 1.6, 3.0)], plaster, -D / 2 - 0.25, D / 2 + 0.25)
    for z in (-1, 1):
        A.add(box(5.9, 0.3, 0.25), trim, F @ M(0, 4.75, z * (D / 2 + 0.35)))  # the band over the arch
        A.add(box(1.9, 0.7, 0.1), "black", F @ M(0, 5.35, z * (D / 2 + 0.3)))  # the plaque
        A.add(box(2.1, 0.85, 0.06), "gilt", F @ M(0, 5.35, z * (D / 2 + 0.27)))
        for k in (-0.6, 0.0, 0.6):  # its three characters (light marks)
            A.add(box(0.36, 0.42, 0.05), trim, F @ M(k, 5.35, z * (D / 2 + 0.36)))
    A.add(box(6.1, 0.35, D + 0.9), trim, F @ M(0, HC + 0.17, 0))  # cornice
    for x0, x1, z in ((-2.75, 2.75, -D / 2 - 0.05), (-2.75, 2.75, D / 2 + 0.05)):
        parapet(x0, x1, HC + 0.35, z)
    for x in (-2.85, 2.85):
        A.add(box(0.35, 0.9, D), plaster, F @ M(x, HC + 0.8, 0))
    # weathering: a darker damp foot on the brick wings, rain stains under the central block's cornice
    foot = mat_add("oqc_brick_foot", "#6b3a2c", 0.95, 0.0)
    stain = mat_add("oqc_plaster_stain", "#9e978a", 0.9, 0.0)
    for x0, x1 in ((-9.0, -2.75), (2.75, 9.0)):
        for r, cx in (((-5.6 if x0 < 0 else 5.9), (x0 + x1) / 2),):
            for z in (-1, 1):
                for a0, a1 in ((x0, r - 1.5), (r + 1.5, x1)):
                    A.add(box(a1 - a0, 0.7, 0.04), foot, F @ M((a0 + a1) / 2, 0.35, z * (D / 2 + 0.02)))
    for z in (-1, 1):
        for x in (-2.2, -1.95, 1.9, 2.25):
            A.add(box(0.18, 1.4, 0.04), stain, F @ M(x, HC - 0.75, z * (D / 2 + 0.27)))
    # the stele (1881) on the wall left of the main arch, on the outer (east) face
    A.add(box(0.9, 1.6, 0.25), "stone_dark", F @ M(-3.9, 1.6, D / 2 + 0.13))
    # the watch pavilion: a 2.6 m square room with a recessed arched opening each side, heavy cornice with upturned corners
    P0, PS, PH = HC + 0.35, 2.6, 3.0
    for k in range(4):
        R = F @ M(0, 0, 0, 0, k * pi / 2, 0)
        A.add_trim(box(PS, PH, 0.35), plaster, "plaster", R @ M(0, P0 + PH / 2, PS / 2 - 0.17))
        opening(A, R @ M(0, 0, PS / 2), 0, P0 + 0.55, 1.0, 2.0, col="dark_opening", trim=trim, seg=16, d=0.14, fw=0.18, sill=True)
    A.add_trim(box(PS + 0.7, 0.35, PS + 0.7), trim, "stone_cornice", F @ M(0, P0 + PH + 0.17, 0))
    A.add_trim(box(PS + 0.3, 0.3, PS + 0.3), plaster, "plaster", F @ M(0, P0 + PH + 0.5, 0))
    # the pavilion's small tiled roof: its four corners curl up (đao), a gilt gourd on top
    roof = mat_add("oqc_roof_tile", "#6e4a3a", 0.8, 0.0)
    y0, c0 = P0 + PH + 0.65, (PS + 0.5) / 2

    def sq(c, y, lift):
        out = []
        for k in range(4):
            a = k * pi / 2
            ca, sa = cos(a), sin(a)
            out += [(c * (ca - sa), y + lift, c * (sa + ca)), (c * ca, y, c * sa)]  # a corner, then a mid-edge
        return out
    A.add(loft_tri_caps([sq(c0, y0, 0.45), sq(c0 * 0.75, y0 + 0.3, 0.2), sq(c0 * 0.25, y0 + 0.8, 0.0)]), roof, F, flat=True)
    A.add(sphere(0.18, 16, 10), "gilt", F @ M(0, y0 + 0.98, 0))
    for sx in (-1, 1):  # the corner horns
        for sz in (-1, 1):
            c = (PS + 0.7) / 2
            A.add(cone(0.18, 0.7, 16), trim, F @ M(sx * c, P0 + PH + 0.55, sz * c, -sz * 0.5, 0, sx * 0.5))
    for sx in (-1, 1):  # the gable crests in the middle of two faces
        A.add(box(0.5, 0.35, 0.2), trim, F @ M(0, P0 + PH + 0.95, sx * 1.1))
