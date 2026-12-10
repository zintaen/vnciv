# Nhà tù Hỏa Lò (Maison Centrale, 1896): the part kept as the relic site on Hỏa Lò street (executed by vnkit_lm.py).
#
# Measured: the OpenStreetMap outline (way 340128580, building:levels 2; the landmarks.json part gives 6.4 m), its
# ranges read in the street's frame (Phố Hỏa Lò, way 28864369, runs at bearing 17.4°; the front faces 107.4°): the
# street range (u -53.5..-15.1 m along the street, 8.7 m deep), the gatehouse that juts 2.5 m toward the street
# (u -15.1..3.5), the long range north of it (to u 62.6), a small west wing and the diagonal south-west wing. vi.wikipedia
# "Nhà tù Hỏa Lò" (read 2026-11-30): the perimeter wall of stone 4 m high and 0.5 m thick, glass shards set on its top
# and a high-voltage wire strung above; about 2,000 m² kept of 12,908 m².
# Drawn, not measured: the gatehouse's height (7.6 m to its pediment, a storey over the 6.4 m ranges), the gate arch
# (3.6 × 4.6 m) and the plain raised band where 'MAISON CENTRALE' is lettered (no text), the hipped tiled roofs behind
# the street parapet, the window rhythm, the colours (ochre plaster over a black plinth, as the Commons photos show:
# Category:Hanoi Hilton, e.g. File:03687-Hanoi (32791895705).jpg).
@landmark("lma_hoalo", "hn", "Q1359941", note="Hỏa Lò prison relic: ochre street wall with glass shards and wire, the "
          "MAISON CENTRALE gatehouse, tiled ranges behind", ao_r=2.5, night="flood")
def lma_hoalo(A, L):
    ochre = mat_add("hoalo_ochre", "#dba52c", 0.9, 0.0)
    plinth = mat_add("hoalo_plinth_render", "#2b2926", 0.85, 0.0)  # (a tarred, painted render, not stone)
    stain = mat_add("hoalo_stain", "#9e7524", 0.95, 0.0)  # rain streaks and the damp line over the plinth
    band = mat_add("hoalo_band", "#efe3c2", 0.8, 0.0)
    shard = mat_add("hoalo_shard_glass", "#3d5a46", 0.25, 0.0)  # bottle glass
    door = mat_add("hoalo_door", "#344a3c", 0.6, 0.0)
    tile = mat_add("hoalo_roof_tile", "#6a3b29", 0.75, 0.0)
    tile_old = mat_add("hoalo_roof_tile_old", "#57342a", 0.8, 0.0)  # older, darker ranges
    a = radians(17.4)
    A.front = radians(107.4)
    R = M(0, 0, 0, 0, -a, 0)  # local x = w (toward the street, ESE), local -z = u (along the street, NNE)

    def blk(u0, u1, w0, w1, y0, y1, col, **kw):
        A.add(box(w1 - w0, y1 - y0, u1 - u0), col, R @ M((w0 + w1) / 2, (y0 + y1) / 2, -(u0 + u1) / 2), **kw)

    def roof(u0, u1, w0, w1, y0, h, col=tile):  # a hipped roof, ridge along the longer span
        rw, rl = w1 - w0 + 0.8, u1 - u0 + 0.8
        m = R @ M((w0 + w1) / 2, y0, -(u0 + u1) / 2, 0, pi / 2 if rw > rl else 0.0, 0)
        A.add(hip_solid(min(rw, rl), max(rw, rl), h, 0), col, m)

    def pw(u0, u1, w, y0, y1, col):  # a plate on a street face (looking +w): one quad, 4 vertices
        from mathutils import Vector
        A.plate([R @ Vector(p) for p in ((w, y0, -u0), (w, y0, -u1), (w, y1, -u1), (w, y1, -u0))], col)

    def weather(u0, u1, w, top):  # the damp line over the plinth and rain streaks under the parapet, every ~5 m
        pw(u0, u1, w + 0.01, 0.9, 1.25, stain)
        k = 0
        while u0 + 1.3 + k * 4.7 < u1 - 0.8:
            u = u0 + 1.3 + k * 4.7
            wd = 0.35 + 0.25 * ((k * 7) % 3) / 2
            pw(u, u + wd, w + 0.01, top - 0.9 - 0.5 * (k % 3), top, stain)
            k += 1

    def shards(u0, u1, w, y):  # the glass shards along a parapet top and the wire on posts above them
        n = max(1, int((u1 - u0) / 0.9))
        for k in range(n):
            u = u0 + (k + 0.5) * (u1 - u0) / n
            A.add(cone(0.12, 0.28, 3, k * 0.7), shard, R @ M(w, y + 0.12, -u))
        for k in range(int((u1 - u0) / 3.0) + 1):
            A.add(box(0.06, 0.7, 0.06), "iron_dark", R @ M(w, y + 0.35, -(u0 + k * 3.0)))
        for dy in (0.45, 0.65):
            A.add(box(0.03, 0.03, u1 - u0), "iron_dark", R @ M(w, y + dy, -(u0 + u1) / 2))

    def ranged(u0, u1, w0, w1, front=True, col=tile):  # two storeys: ochre walls, black plinth, hipped roof to 6.4 m
        blk(u0, u1, w0, w1, 0, 4.6, ochre)
        blk(u0 - 0.04, u1 + 0.04, w0 - 0.04, w1 + 0.04, 0, 0.9, plinth)
        blk(u0 - 0.15, u1 + 0.15, w0 - 0.15, w1 + 0.15, 4.45, 4.6, band)  # eave band
        roof(u0, u1, w0, w1, 4.6, 1.8, col)  # top at 6.4 m (OSM)
        if front:  # the street face carries the perimeter wall line: a parapet to 5.2 m, its shards and wire
            blk(u0, u1, w1 - 0.5, w1, 4.6, 5.2, ochre)
            blk(u0, u1, w1 - 0.55, w1 + 0.05, 5.2, 5.3, "stone_grey")
            shards(u0 + 0.3, u1 - 0.3, w1 - 0.25, 5.3)
            weather(u0, u1, w1 + 0.04, 4.45)
            for k in range(int((u1 - u0) / 4.0)):  # small high recessed barred windows of the cells, sill & frame
                u = u0 + 2.0 + k * 4.0
                Fw = R @ M(w1, 0, -u, 0, pi / 2, 0)
                recessed_rect(A, Fw, 0, 3.0, 0.7, 0.8, "dark_opening", band, d=0.14, fw=0.10, sill=True, mullion=False)
                for b_k in range(3):
                    A.add(box(0.04, 0.78, 0.04), "iron_dark", Fw @ M(-0.2 + b_k * 0.2, 3.4, 0.06))

    ranged(-53.5, -15.1, -2.3, 6.4)  # the street range
    ranged(3.5, 54.3, -2.0, 8.2, col=tile_old)  # the long range north of the gatehouse
    ranged(54.3, 62.4, -6.1, 7.5)
    ranged(-28.5, -16.8, -11.7, -2.3, front=False, col=tile_old)  # the small west wing
    ranged(3.5, 17.6, -6.7, -2.0, front=False)
    # the diagonal south-west wing (a parallelogram from the outline): extruded, a low hipped cap
    sw = [(-18.4, -51.0), (-35.0, -31.8), (-30.4, -28.4), (-16.3, -44.2)]
    extrude(A, sw, 0, 4.6, ochre)
    extrude(A, sw, 0, 0.9, plinth)
    c = [sum(p[i] for p in sw) / 4 for i in (0, 1)]
    ang = atan2(-35.0 + 18.4, -31.8 + 51.0)  # bearing of its long side
    A.add(hip(5.0, 24.0, 1.6, 0), tile, M(c[0], 4.6, -c[1], 0, -ang, 0))

    # the gatehouse: juts to w 9.0, a storey higher, the arched carriage gate, the lettered band and a stepped pediment
    gu0, gu1, gc = -15.1, 3.5, -5.8
    blk(gu0, gu1, -6.2, 9.0, 0, 6.4, ochre)
    blk(gu0 - 0.04, gu1 + 0.04, -6.24, 9.04, 0, 0.9, plinth)
    blk(gu0 - 0.2, gu1 + 0.2, -6.4, 9.2, 6.4, 6.75, band)  # cornice
    roof(gu0, gu1, -6.2, 6.0, 6.75, 1.9)
    weather(gu0, gc - 4.7, 9.04, 6.4)
    weather(gc + 4.7, gu1, 9.04, 6.4)
    blk(gc - 4.6, gc + 4.6, 7.6, 9.4, 0, 7.0, ochre, bev=0.06)  # the gate frontispiece, proud of the wall
    blk(gc - 4.7, gc + 4.7, 7.55, 9.45, 0, 1.0, plinth)
    for s in (-1, 1):  # its pilasters
        blk(gc + s * 4.1 - 0.4, gc + s * 4.1 + 0.4, 9.4, 9.6, 0.9, 6.6, band, bev=0.04)
        pw(gc + s * 4.1 - 0.4, gc + s * 4.1 + 0.4, 9.61, 0.9, 1.4, stain)  # splash dirt on the pilaster foot
    blk(gc - 3.3, gc + 3.3, 9.4, 9.62, 5.15, 6.05, band)  # the band lettered MAISON CENTRALE
    for k, ch in enumerate("MAISON CENTRALE"):  # the letters as plain dark blocks (no glyphs)
        if ch != " ":
            u = gc - 2.9 + k * 5.8 / 14
            pw(u - 0.13, u + 0.13, 9.63, 5.35, 5.85, "black")
    blk(gc - 4.9, gc + 4.9, 7.4, 9.75, 7.0, 7.3, band, bev=0.05)  # cornice
    pw(gc - 4.6, gc + 4.6, 9.41, 6.6, 7.0, stain)  # the dark band of run-off under it
    blk(gc - 2.6, gc + 2.6, 7.6, 9.5, 7.3, 7.6, ochre)  # the stepped pediment
    blk(gc - 1.4, gc + 1.4, 7.6, 9.5, 7.6, 7.9, ochre)
    gw, gh = 3.6, 4.6
    Fg = R @ M(9.40, 0, -gc, 0, pi / 2, 0)
    opening(A, Fg, 0, 0.0, gw, gh, "dark_opening", band, seg=20, d=0.22, fw=0.24, sill=False)
    for s in (-1, 1):  # the two door leaves recessed inside the arched gateway
        blk(gc + s * 0.05, gc + s * (gw / 2 - 0.1), 9.41, 9.45, 0.05, gh - gw / 2 + 0.6, door)
        blk(gc + s * (gw / 2 + 0.15) - 0.15, gc + s * (gw / 2 + 0.15) + 0.15, 9.4, 9.68, gh - gw / 2 - 0.25, gh - gw / 2, band)
    for s in (-1, 1):  # the gatehouse's recessed barred windows either side of the frontispiece
        for u in (gc + s * 6.6,):
            Fw = R @ M(9.00, 0, -u, 0, pi / 2, 0)
            recessed_rect(A, Fw, 0, 2.4, 1.0, 1.5, "dark_opening", band, d=0.18, fw=0.14, sill=True)
            recessed_rect(A, Fw, 0, 4.6, 1.0, 1.0, "dark_opening", band, d=0.18, fw=0.14, sill=True)
            for k in range(4):  # their bars
                A.add(box(0.04, 1.48, 0.04), "iron_dark", Fw @ M(-0.36 + k * 0.24, 3.15, 0.06))
