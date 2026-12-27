# Hồ Con Rùa (Công trường Quốc tế: the fountain lake at Võ Văn Tần × Phạm Ngọc Thạch × Trần Cao Vân; monument 1967).
# Facts: vi.wikipedia "Hồ Con Rùa" (read 2026-11-30): an artificial fountain lake in the middle of the roundabout,
# officially Công trường Quốc tế. Not in landmarks.json (a lake / square is not a registry candidate): placed at the
# centre of the OSM water ring of the roundabout (hcm.json water: 54 m across, centre x -223, y 1120). Drawn from the
# Commons photo "Cong truong con rua.jpg" (visual reference only), estimated: the four slender concrete shafts (to 19 m)
# carrying the open crown of 16 curved petals (4.6 m radius), the central island (7 m) with its steps, the basin's rim
# just inside the water ring, the walkway over the water.
@landmark("lma_conrua", "hcm", "Hồ Con Rùa", ao_r=3.0, night="flood", at=(-223.3, 1114.1),
          note="Hồ Con Rùa (Công trường Quốc tế): four tall shafts with an open lotus crown on an island in the round lake")
def lma_conrua(A, L):
    A.front = 0.0
    conc = mat_add("cr_concrete", "#d8d4ca", 0.85, 0.0)
    A.add_trim(lathe([(26.6, 0.0), (26.6, 0.72), (25.55, 0.72), (25.55, 0.2)], 48), conc, "stone_plinth")  # basin rim
    A.add(cyl(25.6, 25.6, 0.3, 48), "water", M(0, 0.25, 0))
    A.add_trim(lathe([(7.5, 0.0), (7.5, 0.6), (6.2, 0.6), (6.2, 1.2), (4.8, 1.2), (4.8, 1.8), (0.0, 1.8)], 32), conc, "stone")  # island
    A.add_trim(box(2.4, 0.5, 19.0), conc, "stone", M(0, 0.8, -15.5))  # the walkway to the island
    for sx in (-1, 1):
        A.add_trim(box(0.18, 0.32, 18.6), conc, "stone", M(sx * 1.11, 1.16, -15.5))  # walkway side curbs
    for k in range(4):  # smooth 16-seg shafts, leaning together toward the crown
        a = k * pi / 2 + pi / 4
        x0, z0 = 2.2 * sin(a), 2.2 * cos(a)
        A.add_trim(loft([[(x0 + 0.36 * sin(t), 1.8, z0 + 0.36 * cos(t)) for t in [i * pi / 8 for i in range(16)]],
                         [(x0 * 0.45 + 0.25 * sin(t), 17.2, z0 * 0.45 + 0.25 * cos(t)) for t in [i * pi / 8 for i in range(16)]]]),
                   conc, "plaster")
    A.add_trim(cyl(1.45, 1.15, 0.85, 24), conc, "stone_cornice", M(0, 17.4, 0))  # the ring that ties them
    A.add_trim(cyl(1.85, 1.85, 0.32, 24), conc, "stone", M(0, 9.6, 0))  # mid-height tie collar
    for k in range(16):  # the crown's petals: smooth curved blades fanning up and out
        a = k * 2 * pi / 16
        pts = [(0.9, 17.8), (1.7, 18.08), (2.55, 18.48), (3.6, 19.22), (4.6, 20.3)]
        sec = []
        for r, y in pts:
            w = 0.18 + 0.32 * (r / 4.6)
            sec.append([(r * sin(a) + w * cos(a), y, r * cos(a) - w * sin(a)), (r * sin(a) - w * cos(a), y, r * cos(a) + w * sin(a)),
                        (r * sin(a) - w * cos(a), y + 0.18, r * cos(a) + w * sin(a)), (r * sin(a) + w * cos(a), y + 0.18, r * cos(a) - w * sin(a))])
        A.add_trim(loft(sec), conc, "plaster")
    A.add_trim(cone(0.4, 2.2, 16), conc, "stone", M(0, 19.3, 0))
    A.add_trim(lathe([(0.05, 20.1), (0.4, 20.55), (0.28, 20.95), (0.12, 21.4), (0.0, 21.7)], 16), conc, "stone")
