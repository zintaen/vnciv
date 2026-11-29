# Cầu Sông Hàn (Hàn River Bridge, Đà Nẵng, 1998–2000): tier-A model of the dn scene row Q10752400 (executed by
# vnkit_lm.py).
#
# Measured (en.wikipedia "Hàn River Bridge", vinwonders.com overview, read 2026-11-30): 487.7 m long, 12.9 m wide (two
# motor lanes and two side lanes for walkers and bikes); 12 spans: the 122.7 m swing span (two symmetrical cable-stayed
# arms on a circular turntable pier in the middle of the river, turned 90° at night for shipping) and 11 fixed
# prestressed-concrete spans; the swing girder and its tower are steel. OpenStreetMap way 1369549706 (bearing 82°) and
# the scene's water (banks at x -222 / 122 m) place it: the turntable pier is the river's middle, the outline's centroid.
# Drawn, not measured: the fixed spans as 4 west + 7 east of 33 m (11 × 33 + 122.7 ≈ 486), the tower (an A-frame of two
# steel legs 32 m over the deck), the 8 stays a side on each leg, the turntable's 14 m diameter, the pier shapes, the
# girder depths, the lamp posts' 16.5 m pitch.
# The scene is flat (streets at ground level over the river): the deck top sits at street level (y 0.13).
# Visual reference (not copied): https://commons.wikimedia.org/wiki/File:Han_River_Bridge,_Da_Nang.jpg
@landmark("lma_causonghan", "dn", "Q10752400", note="Hàn River swing bridge: 122.7 m cable-stayed swing span on a turntable pier, 11 concrete spans",
          ao_r=4.0, night="flood")
def lma_causonghan(A, L):
    BEAR = radians(82.1)
    F = frame(BEAR, 0.0, 0.0)
    A.front = BEAR
    TOP, W = 0.13, 12.9
    deck = mat_add("songhan_deck", "#58595a", 0.9, 0.0)
    tower = mat_add("songhan_steel", "#d9dcdc", 0.4, 0.6)  # the white-grey painted steel
    w0, e0 = -61.35 - 4 * 33.0, 61.35 + 7 * 33.0
    mid = (w0 + e0) / 2
    A.add(box(W, 0.04, e0 - w0), deck, F @ M(0, TOP, mid))
    A.add(box(W - 1.0, 1.6, e0 - w0), "concrete", F @ M(0, TOP - 0.82, mid))  # fixed girders (the swing one overdrawn)
    A.add(box(W + 0.4, 1.9, 122.7), tower, F @ M(0, TOP - 0.97, 0))  # the steel swing girder
    for s in (1, -1):
        A.add(box(2.2, 0.22, e0 - w0), "paving", F @ M(s * (W / 2 - 1.1), TOP + 0.11, mid))  # side lanes
        A.add(box(0.1, 0.1, e0 - w0), "iron_grey", F @ M(s * (W / 2 - 0.05), TOP + 1.15, mid))  # railing
        A.add(box(0.03, 0.9, e0 - w0), "iron_dark", F @ M(s * (W / 2 - 0.05), TOP + 0.65, mid))  # (the balusters as one panel)
        for k in range(int((e0 - w0) / 16.5) + 1):
            zz = w0 + 8 + k * 16.5
            if abs(zz) < 6:
                continue
            A.add(cyl(0.08, 0.12, 8.0, 6), "iron_grey", F @ M(s * (W / 2 - 0.4), TOP + 4.0, zz))
            A.add(box(1.2, 0.18, 0.35), "iron_grey", F @ M(s * (W / 2 - 0.9), TOP + 8.0, zz))
    # piers of the fixed spans: two round columns on a footing, a cap beam
    for zp in [-61.35 - 33.0 * k for k in range(5)] + [61.35 + 33.0 * k for k in range(8)]:
        A.add(box(W - 1.0, 1.2, 2.0), "concrete", F @ M(0, TOP - 2.2, zp))
        for s in (1, -1):
            A.add(cyl(0.8, 0.8, 4.0, 10), "concrete", F @ M(s * 3.4, TOP - 4.8, zp))
    # the turntable pier: a drum under the middle of the swing span
    A.add(cyl(7.0, 7.0, 5.0, 24), "concrete", F @ M(0, TOP - 4.4, 0))
    A.add(cyl(7.4, 7.4, 0.5, 24), "iron_dark", F @ M(0, TOP - 2.1, 0))
    # the tower: two steel legs from the deck edges leaning in to a joint 32 m up, a cross beam, the stays
    HT = 32.0
    top = (0.0, TOP + HT)
    for s in (1, -1):
        x0 = s * (W / 2 + 0.9)  # (outside the railings)
        A.add(sweep([(x0, TOP - 1.9, 0), (s * 1.1, TOP + HT - 1.0, 0)], [0.9, 0.6], 8), tower, F)
    A.add(box(2.8, 3.0, 1.6), tower, F @ M(0, TOP + HT - 0.6, 0))  # the head where the stays anchor
    A.add(box(W + 0.6, 0.9, 1.2), tower, F @ M(0, TOP + 7.0, 0))  # the cross beam over the lanes
    A.add(cone(0.5, 2.0, 8), tower, F @ M(0, TOP + HT + 1.9, 0))
    for d in (1, -1):
        for k in range(8):
            zz = d * (12.0 + k * 6.6)
            ya = TOP + HT - 1.0 - k * 0.45
            for s in (1, -1):
                A.add(sweep([(s * 0.9, ya, d * 0.6), (s * (W / 2 - 0.3), TOP + 0.2, zz)], 0.07, 4), "steel", F)
