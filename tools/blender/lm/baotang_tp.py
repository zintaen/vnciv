# Bảo tàng Thành phố Hồ Chí Minh (the former Gia Long Palace, A. Foulhoux, 1885–1890), 65 Lý Tự Trọng.
# Facts: vi.wikipedia "Bảo tàng Thành phố Hồ Chí Minh" (read 2026-11-30): on a ~2 ha park between Lý Tự Trọng, Pasteur,
# Lê Thánh Tôn and Nam Kỳ Khởi Nghĩa. OSM way 802105071: the U-shaped outline (68 × 37 m) with its wings toward Lý Tự
# Trọng and the rounded porch between them. Drawn from the Commons photo "Bảo tàng Thành phố Hồ Chí Minh 7.jpg" (visual
# reference only), estimated: two tall storeys (cornice 13 m) behind giant Corinthian columns, the porch's curved
# balcony (6.5 m) on its columns, the centre pavilion with its pediment (to 20 m), the roof balustrades.
@landmark("lma_baotang_tp", "hcm", "Q864767", ao_r=3.0, night="flood",
          note="Gia Long Palace (City Museum): grey-white neoclassical, giant columns, rounded porch, pedimented centre")
def lma_baotang_tp(A, L):
    b = radians(131.5)  # the front faces south-east across the park to Lý Tự Trọng (OSM axis 41.5° + 90°)
    A.front = b
    B = frame(b)
    wall = mat_add("gl_wall", "#dedcd3", 0.8, 0.0)
    white = mat_add("gl_trim", "#f4f3ee", 0.7, 0.0)
    add = lambda part, col, m=M(), **kw: A.add(part, col, B @ m, **kw)  # noqa: E731
    H = 13.0
    blocks = [(-34.6, 33.8, -13.2, 5.3), (-6.1, 6.1, -16.9, -13.2), (-34.2, -18.0, 5.3, 20.0), (18.0, 34.6, 5.3, 19.8)]
    for x0, x1, z0, z1 in blocks:  # (frame x: OSM mirrored)
        poly = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
        colonial(A, B, poly, H, wall, white, None, floors=2, pitch=4.8, rise=0)
    # giant columns along the courtyard front and the wings' ends
    for x0, x1, z, step in ((-18.0, -8.5, 5.3, 3.2), (7.0, 18.0, 5.3, 3.2), (-34.2, -18.0, 20.0, 4.0), (18.0, 34.6, 19.8, 4.0)):
        n = max(1, round((x1 - x0) / step))
        for i in range(n + 1):
            A.add_trim(cyl(0.38, 0.42, 10.6, 16), white, "stone", B @ M(x0 + (x1 - x0) * i / n, 1.0 + 5.3, z + 0.7))
            A.add_trim(box(1.0, 0.6, 1.0), white, "stone_cornice", B @ M(x0 + (x1 - x0) * i / n, 11.9, z + 0.7))
    # the centre: a pavilion rising over the cornice with its pediment; the rounded porch with a balcony
    A.add_trim(box(15.0, 17.0, 18.6), wall, "plaster", B @ M(-0.7, 8.5, -3.9))
    A.add_trim(box(15.6, 0.6, 19.2), white, "stone_cornice", B @ M(-0.7, 16.7, -3.9))
    Fc = face(B, -0.7, 5.4)
    A.add_trim(xy_slab([(-7.8, 17.0), (7.8, 17.0), (0, 20.2)], -18.6, 0.3), white, "stone", Fc)
    A.add_trim(xy_slab([(-6.6, 17.4), (6.6, 17.4), (0, 19.8)], -18.0, 0.4), wall, "plaster", Fc)
    opening(A, Fc, 0, 7.6, 2.6, 4.4, "glass_dark", white, seg=16, fw=0.4)
    for x in (-4.8, 4.8):
        opening(A, Fc, x, 7.6, 1.6, 3.4, "glass_dark", white, seg=16)
        A.add_trim(box(1.0, 9.6, 0.5), white, "stone", Fc @ M(x * 1.45, 11.8, 0.2))
    A.add_trim(box(9.0, 1.0, 0.3), white, "stone", Fc @ M(0, 14.4, 0.2))  # the name panel's frame
    porch = [(x, z) for x, z in halfpoly(7.5, 10, 5.3, -0.7)]
    porch = [(x, 2 * 5.3 - z) for x, z in porch]  # bulging toward +z
    A.add_trim(prism(porch, 0.9), "stone_light", "stone_plinth", B)
    A.add_trim(prism(offset(porch, 0.4), 0.7, 6.2), white, "stone_cornice", B)  # the balcony's floor
    for x, z in halfpoly(6.8, 10, 5.3, -0.7)[1:-1]:
        A.add_trim(cyl(0.3, 0.34, 5.3, 16), white, "stone", B @ M(x, 0.9 + 2.65, 2 * 5.3 - z))
    for mx, mz, ry, ln in walls(porch, 1.0):
        if abs(mz - 5.3) > 0.5:
            balustrade(A, face(B, mx, mz, ry), -ln / 2, ln / 2, 6.9, white, 0.9, 0.3)
    hall_poly = offset(porch, -1.5)
    add(prism(hall_poly, 6.2), "glass_dark")  # recessed glazed hall behind porch columns
    for x, z in hall_poly[1:-1]:
        A.add_trim(box(0.24, 6.2, 0.24), white, "stone", B @ M(x, 3.1, z))
    for k in range(7):  # the steps
        add(box(8.0, 0.2, 1.2), "stone_light", M(-0.7, 0.1 + k * 0.13, 13.4 + 0.6 + (6 - k) * 0.35))
    add(cyl(0.06, 0.08, 6.0, 16), "steel", M(-0.7, 23.2, 0.0))  # the flagstaff on the pediment
    vn_flag(A, B @ M(-0.7, 25.3, 0.0), 2.4)
    # ground context: the paved terrace round the palace
    apron(A, B, local(L, b), 2.5)
