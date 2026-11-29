# Hồ Con Rùa (Công trường Quốc tế: the fountain lake at Võ Văn Tần × Phạm Ngọc Thạch × Trần Cao Vân; monument 1967).
# Facts: vi.wikipedia "Hồ Con Rùa" (read 2026-11-30): an artificial fountain lake in the middle of the roundabout,
# officially Công trường Quốc tế. Not in landmarks.json (a lake / square is not a registry candidate): placed at the
# centre of the OSM water ring of the roundabout (hcm.json water: 54 m across, centre x -223, y 1120). Drawn from the
# Commons photo "Cong truong con rua.jpg" (visual reference only), estimated: the four slender concrete shafts (to 19 m)
# carrying the open crown of 16 curved petals (4.6 m radius), the central island (7 m) with its steps, the basin's rim
# just inside the water ring, the walkway over the water.
@landmark("lma_conrua", "hcm", "Hồ Con Rùa", ao_r=3.0, night="flood", at=(-223.0, 1120.0),
          note="Hồ Con Rùa (Công trường Quốc tế): four tall shafts with an open lotus crown on an island in the round lake")
def lma_conrua(A, L):
    A.front = 0.0
    conc = mat_add("cr_concrete", "#d8d4ca", 0.85, 0.0)
    A.add(lathe([(26.6, 0.0), (26.6, 0.7), (25.6, 0.7), (25.6, 0.2)], 40), conc)  # the basin's rim
    A.add(cyl(25.6, 25.6, 0.3, 40), "water", M(0, 0.25, 0))
    A.add(lathe([(7.5, 0.0), (7.5, 0.6), (6.2, 0.6), (6.2, 1.2), (4.8, 1.2), (4.8, 1.8), (0.0, 1.8)], 24), conc)  # island
    A.add(box(2.4, 0.5, 19.0), conc, M(0, 0.8, -15.5))  # the walkway to the island
    for k in range(4):  # the shafts, leaning together toward the crown
        a = k * pi / 2 + pi / 4
        x0, z0 = 2.2 * sin(a), 2.2 * cos(a)
        A.add(loft([[(x0 + 0.35 * sin(t), 1.8, z0 + 0.35 * cos(t)) for t in [i * pi / 3 for i in range(6)]],
                    [(x0 * 0.45 + 0.25 * sin(t), 17.2, z0 * 0.45 + 0.25 * cos(t)) for t in [i * pi / 3 for i in range(6)]]]), conc)
    A.add(cyl(1.4, 1.1, 0.8, 12), conc, M(0, 17.4, 0))  # the ring that ties them
    for k in range(16):  # the crown's petals: curved blades fanning up and out
        a = k * 2 * pi / 16
        pts = [(0.9, 17.8), (2.4, 18.4), (3.8, 19.3), (4.6, 20.3)]
        sec = []
        for r, y in pts:
            w = 0.18 + 0.32 * (r / 4.6)
            sec.append([(r * sin(a) + w * cos(a), y, r * cos(a) - w * sin(a)), (r * sin(a) - w * cos(a), y, r * cos(a) + w * sin(a)),
                        (r * sin(a) - w * cos(a), y + 0.18, r * cos(a) + w * sin(a)), (r * sin(a) + w * cos(a), y + 0.18, r * cos(a) - w * sin(a))])
        A.add(loft(sec), conc)
    A.add(cone(0.4, 2.2, 8), conc, M(0, 19.3, 0))
