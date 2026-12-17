# Chùa Một Cột (One Pillar Pagoda, 1049; rebuilt 1955), Hà Nội — tier-A model (executed by vnkit_lm.py).
# Facts: vi.wikipedia "Chùa Một Cột" (read 2026-11-30): the shrine (đài Liên Hoa) is square, about 3 m a side, with a
# tiled roof of four upturned corners and "lưỡng long chầu nguyệt" on the ridge; it stands on one stone column about
# 1.2 m across and about 4 m above the ground (two stacked stone drums), topped by a frame of wooden beams; the pond
# Linh Chiểu around it has a balustrade of green-glazed tiles (gạch sành). OpenStreetMap: the shrine way 697326496
# (building:colour #85552e, 7 × 7 m with its eaves), the pond way 697326497 (about 17.5 m square, turned 23.5°, with
# the notch of the stair on the shrine's SSW side, which gives the front: bearing 203.5°).
# Visual reference only: https://commons.wikimedia.org/wiki/File:04254-Hanoi_(31979406784).jpg
# Drawn, not measured: the water at ground level, the bracket frame (0.8 m), the shrine's wall height (2.2 m) and
# roof (1.9 m), the stair's 2 m width and 14 steps, the balustrade's 0.8 m height, the moon disc on the ridge.
@landmark("lma_motcot", "vn", "Q1186292", note="One Pillar Pagoda: square shrine on one stone pillar in the Linh Chiểu pond",
          ao_r=1.5, night="flood", pack="lma-vn-hanoi")
def lma_motcot(A, L):
    wood = mat_add("motcot_wood", "#6b4129", 0.6, 0.0, "wood")  # OSM building:colour #85552e, darkened by its varnish
    pillar = mat_add("motcot_pillar", "#8a8780", 0.9, 0.0, "stone")
    pillar_moss = mat_add("motcot_pillar_moss", "#5f6455", 0.95, 0.0, "moss")  # the wet foot of the column
    roof = mat_add("motcot_tile", "#3d2f27", 0.8, 0.0, "tiles")  # weathered dark-brown mũi hài tiles
    ridge = mat_add("motcot_ridge", "#6a5a4c", 0.75, 0.0, "plaster")  # the stucco ridge and its dragons
    glaze = mat_add("motcot_glaze", "#3f7a5a", 0.18, 0.0, "plain")  # gạch sành: green-glazed balustrade
    brick = mat_add("motcot_brick", "#8e4a34", 0.9, 0.0, "brick")
    coping = mat_add("motcot_coping", "#a29d92", 0.85, 0.0, "stone")
    pond = mat_add("motcot_water", "#3c5a4e", 0.04, 0.0, "plain")  # the green pond
    lacq = mat_add("motcot_lacquer", "#8a2a1c", 0.22, 0.0, "lacquer")
    gilt = mat_add("motcot_gilt", "#c39a3e", 0.24, 0.92, "gilt")
    leaf = mat_add("motcot_lotus", "#4d7a3a", 0.36, 0.0, "plain")
    c = anchor(A, "badinh", "way/697326496")
    A.front = radians(203.5)
    F = frame(A.front)
    pc = [(-71.8, -43.1), (-64.8, -27.0), (-49.8, -33.5), (-56.7, -49.7)]  # the pond's four corners (outer ring)
    lx, lz, pw, pl = lbox(F, rel(pc, c))
    s = (pw + pl) / 2  # ~17.5 m
    W0 = 0.05  # the water's surface, level with the ground (a terrain at 0 would hide a lower one)
    # pond: water, a brick-lined basin, coping and the green-glazed balustrade
    A.add(box(s - 0.6, 0.65, s - 0.6), pond, F @ M(lx, W0 - 0.325, lz))
    for k in range(4):
        R = F @ M(lx, 0, lz, 0, k * pi / 2, 0)
        A.add(box(s, 0.5, 0.6), brick, R @ M(0, -0.18, s / 2 - 0.3))  # basin wall to the coping
        A.add(box(s + 0.2, 0.14, 0.8), coping, R @ M(0, 0.1, s / 2 - 0.3), bev=0.03)
        n = 14
        for i in range(n + 1):  # posts
            A.add(box(0.28, 0.8, 0.28), glaze, R @ M(-s / 2 + 0.3 + (s - 0.6) * i / n, 0.57, s / 2 - 0.3))
        for y in (0.45, 0.85):  # rails
            A.add(box(s - 0.6, 0.1, 0.16), glaze, R @ M(0, y, s / 2 - 0.3))
    # the pillar: two stone drums, 1.2 m across, 4 m above the water
    top = W0 + 4.0
    A.add(cyl(0.62, 0.62, 0.5, 16), pillar_moss, F @ M(0, W0 + 0.25, 0))
    A.add(cyl(0.6, 0.62, 1.5, 16), pillar, F @ M(0, W0 + 1.25, 0))
    A.add(cyl(0.6, 0.6, 2.0, 16), pillar, F @ M(0, W0 + 3.0, 0))
    A.add(cyl(0.66, 0.66, 0.08, 16), coping, F @ M(0, W0 + 2.0, 0))
    # the wooden frame: a cap block, four struts out to the corners (the lotus calyx) and the floor beams
    A.add(box(1.3, 0.35, 1.3), wood, F @ M(0, top + 0.17, 0))
    fl = top + 0.8
    for k in range(4):
        a = pi / 4 + k * pi / 2
        A.add(sweep([(0, top + 0.2, 0), (sin(a) * 1.1, top + 0.45, cos(a) * 1.1), (sin(a) * 1.85, fl - 0.15, cos(a) * 1.85)],
                    0.11, 16), wood)
        A.add(box(3.6, 0.22, 0.2), wood, F @ M(0, fl - 0.11, 0, 0, k * pi / 2, 0) @ M(0, 0, 1.6))
    A.add(box(3.7, 0.12, 3.7), wood, F @ M(0, fl + 0.06, 0))  # the floor
    # the shrine: a low railing round a narrow gallery, the cella walls with recessed doors, the corner columns
    for k in range(4):
        R = F @ M(0, 0, 0, 0, k * pi / 2, 0)
        A.add(box(3.6, 0.07, 0.07), lacq, R @ M(0, fl + 0.55, 1.8))
        for i in range(7):
            A.add(box(0.05, 0.45, 0.05), lacq, R @ M(-1.8 + 0.6 * i, fl + 0.34, 1.8))
        A.add(cyl(0.09, 0.09, 2.2, 16), lacq, R @ M(1.75, fl + 1.2, 1.75))
    A.add(box(2.6, 2.1, 2.6), wood, F @ M(0, fl + 1.17, 0))
    recessed_rect(A, F @ M(0, 0, 1.30), 0, fl + 0.15, 1.0, 1.6, "dark_opening", "wood_dark", d=0.14, fw=0.10, sill=False)
    A.add(box(1.2, 0.25, 0.08), gilt, F @ M(0, fl + 1.95, 1.32))  # the name board
    for k in (1, 3):  # recessed side windows
        recessed_rect(A, F @ M(0, 0, 0, 0, k * pi / 2, 0) @ M(0, 0, 1.30), 0, fl + 0.90, 0.6, 0.6,
                      "dark_opening", "wood_dark", d=0.12, fw=0.08, sill=True)
    y1 = fl + 2.3
    A.add(box(3.8, 0.18, 3.8), wood, F @ M(0, y1 - 0.09, 0))
    vn_roof(A, F, 6.4, 6.0, 1.9, y1, roof, ridge=1.8, curl=0.55, ridge_col=ridge, orn="dragons")  # noqa: F821
    # the lotus leaves floating in the pond (a few, as in summer photos)
    for k, (px, pz, r) in enumerate(((3.5, -4.0, 0.5), (-4.6, -3.2, 0.42), (5.2, 2.8, 0.55), (-3.0, 5.0, 0.45),
                                     (4.0, 5.4, 0.38), (-5.6, 1.0, 0.5))):
        A.add(cyl(r, r, 0.03, 16), leaf, F @ M(lx + px, W0 + 0.02, lz + pz, 0, k, 0))
    # the stair from the pond's SSW edge up to the gallery (in the pond's notch)
    z0, z1 = 1.85, s / 2 - 0.3
    nst = 14
    for i in range(nst):
        t = (i + 0.5) / nst
        y = fl - (fl - 0.0) * t
        A.add(box(1.9, 0.22, (z1 - z0) / nst + 0.05), brick, F @ M(0, y - 0.11, z0 + (z1 - z0) * t))
    for sx in (1.05, -1.05):  # its two brick side walls with a glazed-tile rail
        A.add(loft([[(sx - 0.1, fl - 0.3, z0), (sx + 0.1, fl - 0.3, z0), (sx + 0.1, -0.2, z1), (sx - 0.1, -0.2, z1)],
                    [(sx - 0.1, fl + 0.6, z0), (sx + 0.1, fl + 0.6, z0), (sx + 0.1, 0.8, z1), (sx - 0.1, 0.8, z1)]]),
              coping, F)
    ph = fl / 2 - 0.3 - W0  # a brick pier under the stair's middle
    A.add(box(0.6, ph, 0.6), brick, F @ M(0, W0 + ph / 2, (z0 + z1) / 2))
