# Bưu điện Trung tâm Sài Gòn (Saigon Central Post Office, A. H. Vildieu and A. Foulhoux, 1886–1891; renovated 2014).
# Facts: vi/en.wikipedia "Bưu điện Trung tâm Sài Gòn" (read 2026-11-30): a large clock in the arch over the front; the
# front's rectangular panels with the names of telegraphy and electricity pioneers; the hall under a long iron vault on
# two rows of iron columns. OSM way 39514793 and its building:parts give the plan and heights: the front range 70 × 16 m,
# 13.5 m with a hipped orange roof (5 m roof height), its centre pavilion 17.3 m wide and 18.5 m (pyramidal roof), the
# gabled vault of the hall (9.5 m wide) between flat-roofed side halls, the rear range; building:colour #e1cb8c. Drawn
# from the Commons photo "Ho Chi Minh City, Central Post Office, 2020-01 CN-01.jpg" (visual reference only), estimated:
# the cornices (11.3 m wings, 15.8 m pavilion), the windows (two floors, 3.2 m bays, green shutters, arched upstairs),
# the clock arch (7 m wide, 9.6 m high, clock 0.95 m radius at 6.1 m), the canopy.
@landmark("lma_buudien", "hcm", "Q2227270", ao_r=3.0, night="flood",
          note="Saigon Central Post Office: yellow front with green shutters, clock arch, centre pavilion, iron-vaulted hall")
def lma_buudien(A, L):
    b = radians(222.9)  # the front faces the cathedral across Công xã Paris square (OSM axis 132.9° + 90°)
    A.front = b
    B = frame(b)
    wall = mat_add("bd_wall", "#e6c66e", 0.85, 0.0)  # the yellow render (OSM building:colour #e1cb8c, photos warmer)
    white = mat_add("bd_trim", "#f2ecd9", 0.8, 0.0)
    base = mat_add("bd_base", "#b86f45", 0.9, 0.0)  # the orange-brown plinth
    shutter = mat_add("bd_shutter", "#3f6b4a", 0.6, 0.0)  # green louvred shutters
    roof = mat_add("bd_roof", "#b35e36", 0.75, 0.0)  # orange tiles (OSM roof:colour orange)
    vault = mat_add("bd_vault", "#7d8a86", 0.5, 0.4)  # the hall's iron-and-glass vault
    add = lambda part, col, m=M(), **kw: A.add(part, col, B @ m, **kw)  # noqa: E731
    x0, x1, zf, zr = -35.4, 34.2, 25.4, 9.7  # the front range (frame x: OSM mirrored)

    def range_(xa, xb, za, zb, eaves, ridge):
        A.add_trim(box(xb - xa, eaves, zb - za), wall, "plaster", B @ M((xa + xb) / 2, eaves / 2, (za + zb) / 2))
        A.add_trim(box(xb - xa + 0.5, 1.2, zb - za + 0.5), base, "stone_plinth", B @ M((xa + xb) / 2, 0.6, (za + zb) / 2))
        A.add_trim(box(xb - xa + 0.6, 0.5, zb - za + 0.6), white, "stone_cornice", B @ M((xa + xb) / 2, eaves - 0.25, (za + zb) / 2))
        add(hip(zb - za, xb - xa, ridge - eaves, eaves), roof, M((xa + xb) / 2, 0, (za + zb) / 2, 0, pi / 2, 0))

    range_(x0, x1, zr, zf, 11.3, 13.5)  # the front range
    range_(-22.2, 21.6, -32.2, -20.7, 11.3, 13.5)  # the rear range
    for xa, xb in ((-22.0, -4.8), (4.7, 18.4)):  # the side halls (flat roofs) and the hall's vault between them
        A.add_trim(box(xb - xa, 11.0, 30.6), wall, "plaster", B @ M((xa + xb) / 2, 5.5, -5.5))
        A.add_trim(box(xb - xa + 0.3, 0.6, 30.9), white, "stone_cornice", B @ M((xa + xb) / 2, 11.0, -5.5))
    A.add_trim(box(9.5, 11.0, 30.6), wall, "plaster", B @ M(0, 5.5, -5.5))
    add(xy_slab([(x, 11.0 + y * 0.55) for x, y in arch(9.8, 4.9, 16)], -20.7, 9.7), vault)
    for z in (-17.0, -11.0, -5.0, 1.0, 7.0):  # the vault's iron ribs
        add(xy_slab([(x, 11.0 + y * 0.55) for x, y in arch(10.0, 5.0, 16)], z - 0.2, z + 0.2), "iron_dark")
    # the side and back walls: windows in bays
    for fx, fz, ry, ln in ((x1, (zr + zf) / 2, pi / 2, zf - zr), (x0, (zr + zf) / 2, -pi / 2, zf - zr),
                           (21.6, -26.45, pi / 2, 11.5), (-22.2, -26.45, -pi / 2, 11.5), (-0.3, -32.2, pi, 43.8)):
        F = face(B, fx, fz, ry)
        bays(A, F, -ln / 2 + 1, ln / 2 - 1, 3.2, [(1.8, 1.3, 2.4, shutter, white, 0), (6.0, 1.3, 2.8, shutter, white, 6)])
    for xa, xb in ((x0, -18.4), (18.5, x1)):  # the front range's back over the side courts
        F = face(B, (xa + xb) / 2, zr, pi)
        bays(A, F, -(xb - xa) / 2 + 1, (xb - xa) / 2 - 1, 3.2, [(6.0, 1.3, 2.8, shutter, white, 6)])

    # --- the front: two floors of windows in pairs, pilasters, the centre pavilion with its clock arch ---------------
    F = face(B, 0, zf)
    rows = [(1.8, 1.3, 2.4, shutter, white, 0), (6.0, 1.4, 2.9, shutter, white, 6)]
    bays(A, F, x0 + 1.2, -8.6, 3.1, rows, pil=(white, 0.5, 10.6))
    bays(A, F, 8.6, x1 - 1.2, 3.1, rows, pil=(white, 0.5, 10.6))
    for x in (x0 + 0.6, x1 - 0.6):  # the end pilasters
        A.add(box(1.2, 10.8, 0.4), white, F @ M(x, 5.4, 0.15))
    band(A, F, x0, x1, 5.1, 0.35, white, 0.25)
    for i in range(16):  # the name panels between the floors
        x = x0 + 2.5 + i * (x1 - x0 - 5) / 15
        if abs(x) > 9.5:
            A.add(box(1.6, 0.6, 0.1), white, F @ M(x, 4.65, 0.27))
    balustrade(A, F, x0, -8.6, 11.6, white, 0.7, 0.3)
    balustrade(A, F, 8.6, x1, 11.6, white, 0.7, 0.3)
    zp = 26.4  # the pavilion's front
    add(box(17.3, 15.8, zp - 8.6), wall, M(-0.45, 7.9, (zp + 8.6) / 2))
    add(box(17.8, 1.2, zp - 8.1), base, M(-0.45, 0.6, (zp + 8.6) / 2))
    add(box(18.0, 0.6, zp - 7.9), white, M(-0.45, 11.0, (zp + 8.6) / 2))
    add(box(18.3, 0.7, zp - 7.6), white, M(-0.45, 15.5, (zp + 8.6) / 2))
    add(lathe([(12.2, 15.8), (0.4, 18.5)], 4, pi / 4), roof, M(-0.45, 0, (zp + 8.6) / 2, 0, 0, 0, 1, 1, (zp - 8.6) / 17.3), flat=True)
    Fp = face(B, -0.45, zp)
    for x in (-8.0, -7.0, 7.0, 8.0):  # the corner pilasters
        A.add(box(0.6, 15.4, 0.4), white, Fp @ M(x, 7.7, 0.15))
    opening(A, Fp, 0, 0.0, 7.0, 9.6, shutter, white, seg=16, fw=0.6, sill=False)  # the arch, its green louvred infill
    recessed_rect(A, Fp, 0, 0.0, 4.6, 4.2, "glass_dark", white, d=0.22, fw=0.18, sill=False, mullion=True)  # doors
    A.add_trim(box(6.0, 0.25, 2.2), white, "stone_cornice", Fp @ M(0, 4.4, 1.0))  # the canopy
    oculus(A, Fp, 0, 6.1, 0.95, "clock_face", white, seg=24, d=0.3, fw=0.25)
    for ln, a in ((0.7, 2.1), (0.5, -1.0)):
        A.add(box(0.07, ln, 0.04), "black", Fp @ M(0, 6.1, 0.08, 0, 0, a) @ M(0, ln / 2, 0))
    for i in range(7):  # "BƯU ĐIỆN" over the clock
        A.add(box(0.45, 0.6, 0.06), "lacquer_red", Fp @ M(-1.8 + i * 0.6, 8.0 - abs(i - 3) * 0.15, 0.24))
    for x in (-5.8, -3.4, 3.4, 5.8):  # the ground floor's windows each side of the arch
        recessed_rect(A, Fp, x, 1.8, 1.3, 2.4, shutter, white, d=0.22, fw=0.15, sill=True, mullion=True)
        opening(A, Fp, x, 6.2, 1.3, 2.8, shutter, white, seg=16)
    for i in range(8):  # the upper storey's windows
        x = -6.3 + i * 1.8
        recessed_rect(A, Fp, x, 12.0, 1.1, 2.4, shutter, white, d=0.20, fw=0.14, sill=True, mullion=True)
        A.add_trim(box(0.35, 3.6, 0.3), white, "stone", Fp @ M(x + 0.9, 13.4, 0.1)) if i < 7 else None
    balustrade(A, Fp, -8.6, 8.6, 15.8, white, 0.9, 0.35)
    for x in (-8.4, 8.4):  # the corner urns
        A.add(box(0.9, 1.2, 0.9), white, Fp @ M(x, 17.3, -0.2))
    # (no mast on the pavilion: the photos and OSM show none; an earlier red-white lattice mast here was invented)
    # ground context: the forecourt, the steps, the railings with stone posts and the globe lamps along the front
    apron(A, B, local(L, b), 4.0)
    add(prism([(x0 - 1, zf), (x1 + 1, zf), (x1 + 1, zf + 6.5), (x0 - 1, zf + 6.5)], 0.08), "paving")
    for k in range(4):
        add(box(9.0 - k * 0.0, 0.18, 1.6 - k * 0.4), "stone_light", M(-0.45, 0.18 * (k + 1) - 0.09, zp + 0.8 - k * 0.2))
    fence(A, B, [(x0, zf + 6.0), (-6.5, zf + 6.0)], 1.5, 2.6)
    fence(A, B, [(5.6, zf + 6.0), (x1, zf + 6.0)], 1.5, 2.6)
    for x in (-24.0, -12.0, 11.0, 23.0):
        lamp(A, B, x, zf + 4.2, 4.0, 2)
