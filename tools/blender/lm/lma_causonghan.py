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
# The scene is flat (the river at street level): the deck rises from the street at both abutments to 6 m along the
# swing span (estimated; the real clearance needs the span turned for ships), and the scene's streets and walkers follow
# it (set_deck → kit.json landmark.deck).
# Visual reference (not copied): https://commons.wikimedia.org/wiki/File:Han_River_Bridge,_Da_Nang.jpg
@landmark("lma_causonghan", "dn", "Q10752400", note="Hàn River swing bridge: 122.7 m cable-stayed swing span on a turntable pier, 11 concrete spans",
          ao_r=4.0, night="flood")
def lma_causonghan(A, L):
    BEAR = radians(82.1)
    F = frame(BEAR, 0.0, 0.0)
    A.front = BEAR
    TOP, W = 0.13, 12.9
    deck = mat_add("songhan_deck", "#58595a", 0.9, 0.0, "paving")
    tower = mat_add("songhan_steel", "#d9dcdc", 0.4, 0.6, "metal")  # the white-grey painted steel
    w0, e0 = -61.35 - 4 * 33.0, 61.35 + 7 * 33.0
    # the deck's profile: street level at both abutments, 6 m up along the swing span (which turns level)
    PROF = [(w0, 0.0), (-61.35, 6.0), (61.35, 6.0), (e0, 0.0)]
    set_deck(A, 0.0, 0.0, BEAR, W / 2, PROF)

    def D(z):
        return TOP + deck_h(PROF, z)

    ST = sorted(set([w0 + (e0 - w0) * k / 60 for k in range(61)] + [-61.35, 61.35]))

    def strip(x0, x1, y0, y1, col, za=w0, zb=e0):
        zs = [z for z in ST if za <= z <= zb]
        A.add(loft([[(x0, D(z) + y0, z), (x1, D(z) + y0, z), (x1, D(z) + y1, z), (x0, D(z) + y1, z)] for z in zs]), col, F)
    strip(-W / 2, W / 2, -0.04, 0.0, deck)
    strip(-W / 2 + 0.5, W / 2 - 0.5, -1.64, -0.04, "concrete")  # fixed girders (the swing one overdrawn)
    A.add(box(W + 0.4, 1.9, 122.7), tower, F @ M(0, D(0) - 0.97, 0))  # the steel swing girder
    for s in (1, -1):
        strip(s * (W / 2 - 2.2), s * (W / 2), 0.0, 0.22, "paving")  # side lanes
        strip(s * (W / 2 - 0.1), s * (W / 2), 1.1, 1.2, "iron_grey")  # top rail
        strip(s * (W / 2 - 0.08), s * (W / 2 - 0.02), 0.62, 0.70, "iron_dark")  # open mid-rail
        for zz in range(int(w0) + 4, int(e0), 10):
            A.add(box(0.08, 0.92, 0.08), "iron_dark", F @ M(s * (W / 2 - 0.05), D(zz) + 0.66, zz))
        for k in range(int((e0 - w0) / 16.5) + 1):
            zz = w0 + 8 + k * 16.5
            if abs(zz) < 6:
                continue
            A.add(cyl(0.08, 0.12, 8.0, 16), "iron_grey", F @ M(s * (W / 2 - 0.4), D(zz) + 4.0, zz))
            A.add(box(1.2, 0.18, 0.35), "iron_grey", F @ M(s * (W / 2 - 0.9), D(zz) + 8.0, zz))
    # piers of the fixed spans: two round columns from the river bed, a cap beam
    for zp in [-61.35 - 33.0 * k for k in range(1, 4)] + [61.35 + 33.0 * k for k in range(1, 7)]:
        top = D(zp) - 1.64
        A.add(box(W - 1.0, 1.2, 2.0), "concrete", F @ M(0, top - 0.6, zp))
        for s in (1, -1):
            h = top - 1.2 + 4.0
            A.add(cyl(0.8, 0.8, h, 16), "concrete", F @ M(s * 3.4, top - 1.2 - h / 2, zp))
    for zp in (-61.35, 61.35):  # the rest piers at the swing span's ends
        A.add(box(W + 1.0, D(zp) - 1.9 + 4.0, 4.0), "concrete", F @ M(0, (D(zp) - 1.9 - 4.0) / 2, zp))
    # the turntable pier: a drum under the middle of the swing span
    A.add(cyl(7.0, 7.0, D(0) - 1.9 + 4.0, 28), "concrete", F @ M(0, (D(0) - 2.4 - 4.0) / 2, 0))
    A.add(cyl(7.4, 7.4, 0.5, 28), "iron_dark", F @ M(0, D(0) - 2.15, 0))
    # the tower: two steel legs from outside the deck edges leaning in to a joint 32 m up, a cross beam, the stays
    HT, Y0 = 32.0, D(0)
    for s in (1, -1):
        A.add(sweep([(s * (W / 2 + 0.9), Y0 - 1.9, 0), (s * 1.1, Y0 + HT - 1.0, 0)], [0.9, 0.6], 16), tower, F)
    A.add(box(2.8, 3.0, 1.6), tower, F @ M(0, Y0 + HT - 0.6, 0))  # the head where the stays anchor
    A.add(box(W + 0.6, 0.9, 1.2), tower, F @ M(0, Y0 + 7.0, 0))  # the cross beam over the lanes
    A.add(cone(0.5, 2.0, 16), tower, F @ M(0, Y0 + HT + 1.9, 0))
    for d in (1, -1):
        for k in range(8):
            zz = d * (12.0 + k * 6.6)
            ya = Y0 + HT - 1.0 - k * 0.45
            for s in (1, -1):
                A.add(sweep([(s * 0.9, ya, d * 0.6), (s * (W / 2 - 0.3), Y0 + 0.2, zz)], 0.07, 16), "steel", F)
