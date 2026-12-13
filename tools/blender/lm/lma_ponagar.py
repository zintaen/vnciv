# Tháp Bà Ponagar (Po Nagar, Nha Trang; 8th–13th c.) — executed by vnkit_lm.py (see its docstring for the frame).
#
# Facts: en.wikipedia "Po Nagar" (read 2026-11-30): the main tower about 25 m (vi sources: 23 m; we take 23 m), the
# complex on Cù Lao hill in levels, the towers in a row on the top terrace with their doors to the EAST, the hall of
# pillars (mandapa) on the lower terrace east of them. OpenStreetMap (sites.json "ponagar", extract 2026-11-27):
# Kalan A way/196896047 (14.4 × 12.3 m with its east vestibule), Kalan B way/196896048 (7 × 6 m), Kalan C
# way/196896049 (6.3 × 3.7 m), Kalan F way/196896050 (4 × 3.5 m), a ruin row way/1356115516 (12.5 × 3.8 m), the
# Mandapa way/196896051 (22.5 × 12 m). Commons (visual reference only):
# https://commons.wikimedia.org/wiki/File:Champa_Po_Nagar_Nha_Trang.jpg
# Measured: footprints and places (OSM), main tower height, east doors. Estimated: the tier heights (body 9 m + four
# roof tiers + finial = 23 m), the other towers' heights (B 12 m, C 9 m saddle roof, F 6 m), the terrace (4 m above the
# mandapa), the mandapa's 10 great octagonal pillars (2 rows of 5, 1 m, 4.2 m) and 12 small ones (0.5 m, 2.4 m),
# pilasters, false doors and corner miniatures (from the Cham kalan type, not counted from photos).


def _pn_T(x, y, z, bearing):
    """Placement: local +x (the door) faces compass bearing `bearing` (radians); three coordinates."""
    return M(x, y, z, 0, pi / 2 - bearing, 0)


@landmark("lma_ponagar", "vn", "Q600269", note="Po Nagar towers: 23 m main kalan with four receding tiers, the "
          "smaller towers, the pillar hall below", ao_r=4.0, night="flood", pack="lma-vn-nhatrang")
def lma_ponagar(A, L):
    brick = mat_add("pn_brick", "#93503a", 0.92, 0.0, "brick")  # dull red-brown fired brick (photos: not orange)
    top = mat_add("pn_brick_weathered", "#5a3d31", 0.95, 0.0, "brick")  # the darker, lichen-stained courses
    stone = mat_add("pn_terrace", "#575249", 0.95, 0.0, "stone")  # the granite terraces of Cù Lao hill
    brick_trim = mat_add("pn_brick_trim", "#d2b0a0", 0.90, 0.0, "brick")  # gach_cham trim tint
    top_trim = mat_add("pn_brick_weath_trim", "#9c8276", 0.94, 0.0, "brick")  # weathered gach_cham trim tint
    stone_trim = mat_add("pn_stone_trim", "#8e867a", 0.86, 0.0, "stone")  # sa_thach_cham / be_da_cham tint
    pave_trim = mat_add("pn_paving", "#b0a492", 0.86, 0.0, "paving")  # worn stone paving
    c = anchor(A, "ponagar", "way/196896047")  # Kalan A
    A.front = pi / 2  # the doors face east
    E = pi / 2
    tH = 4.0  # the top terrace above the pillar hall
    # the top terrace: a retaining platform around the four towers (OSM: towers x -3…22, y -25…18 site m)
    poly = rel([(-24, 22), (26, 22), (26, -29), (-24, -29)], c)
    A.add_trim(prism(to3(poly), tH, 0.0), stone_trim, "sa_thach_cham", sheet="highland")
    A.add_trim(box(10, 0.4, 4.0), stone_trim, "be_da_cham", M(26 - c[0] + 4.0, tH - 0.2, -(2 - c[1])), sheet="heritage")  # landing
    for (px0, py0), (px1, py1) in zip(poly, poly[1:] + poly[:1]):  # a low brick parapet round the top terrace
        ln = hypot(px1 - px0, py1 - py0)
        A.add_trim(box(ln, 0.7, 0.45), top_trim, "gach_cham",
                   M((px0 + px1) / 2, tH + 0.35, -(py0 + py1) / 2, 0, atan2(py1 - py0, px1 - px0), 0), sheet="highland")
    A.add_trim(prism(to3(rel([(-23, 21), (25, 21), (25, -28), (-23, -28)], c)), 0.06, tH),
               pave_trim, "be_da_cham", sheet="heritage")  # worn stone terrace paving
    for k, (tx, ty) in enumerate(((-20, 18), (-20, -24), (22, -25), (22, 17), (34, -16), (36, 14))):  # frangipani
        cham_tree(A, tx - c[0], tH if k < 4 else 0.0, -(ty - c[1]), 5.5, 2.4, k)
    for i in range(10):  # the steep stair down to the hall
        A.add_trim(box(1.0, tH * (10 - i) / 10, 4.0), stone_trim, "be_da_cham",
                   M(26 - c[0] + 1.0 + i * 0.8 - 0.4, tH * (10 - i) / 20, -(2 - c[1])), sheet="heritage")
    y = tH

    def at(osm, w, hb, tiers, cap, **kw):
        cx, cy = area_centroid(way("ponagar", osm))
        cham_kalan(A, _pn_T(cx - c[0], y, -(cy - c[1]), E), w, hb, tiers, brick, top, cap, **kw)

    at("way/196896047", 9.0, 8.4, [(0.78, 3.0), (0.6, 2.5), (0.45, 2.0), (0.32, 1.6)], 2.7, vest=1.0)  # Kalan A
    at("way/196896048", 5.2, 5.6, [(0.74, 1.9), (0.52, 1.5), (0.36, 1.1)], 1.2, vest=0.5)  # Kalan B
    at("way/196896049", 3.6, 3.8, [(1.0, 2.4)], 0, vest=0.0, saddle=True)  # Kalan C: the boat-shaped roof
    at("way/196896050", 2.8, 2.4, [(0.7, 1.0), (0.45, 0.8)], 0.7, vest=0.0)  # Kalan F
    cx, cy = area_centroid(way("ponagar", "way/1356115516"))  # a ruined row: low brick walls
    A.add_trim(box(12.0, 1.6, 3.2), top_trim, "gach_cham", M(cx - c[0], y + 0.8, -(cy - c[1])), sheet="highland")
    A.add(box(11.4, 0.1, 2.6), "moss", M(cx - c[0], y + 1.62, -(cy - c[1])))
    # the mandapa: a platform, 10 great octagonal brick pillars in two rows and 12 small ones beside them
    mx, my = area_centroid(way("ponagar", "way/196896051"))
    mx, mz = mx - c[0], -(my - c[1])
    A.add_trim(box(22.5, 0.8, 12.0), brick_trim, "gach_cham", M(mx, 0.4, mz), bev=0.05, sheet="highland")
    A.add_trim(box(23.2, 0.25, 12.7), stone_trim, "be_da_cham", M(mx, 0.12, mz), sheet="heritage")
    A.add_trim(box(22.0, 0.04, 11.5), pave_trim, "be_da_cham", M(mx, 0.82, mz), sheet="heritage")
    for i in range(5):
        for s in (-1, 1):
            x = mx - 9.0 + i * 4.5
            A.add_trim(lathe([(0.62, 0.8), (0.58, 4.6), (0.7, 4.8), (0.7, 5.05)], 8, pi / 8), brick_trim, "gach_cham",
                       M(x, 0, mz + s * 2.6), flat=True, sheet="highland")
    for i in range(6):
        for s in (-1, 1):
            x = mx - 10.0 + i * 4.0
            A.add_trim(cyl(0.28, 0.3, 2.4, 16), top_trim, "gach_cham", M(x, 0.8 + 1.2, mz + s * 5.0), sheet="highland")
