# Tier-A landmark models of the TP. Hồ Chí Minh scene (executed by vnkit_lm.py; see its docstring for the frame).


def offset(poly, d):
    """A simple polygon (map frame) moved out by d metres (in when d < 0), mitred, the mitre capped at 3 d."""
    a = sum(poly[i - 1][0] * poly[i][1] - poly[i][0] * poly[i - 1][1] for i in range(len(poly)))
    s = 1 if a > 0 else -1  # outward normal of a counter-clockwise ring is (dy, -dx)
    out = []
    n = len(poly)
    for i in range(n):
        (x0, y0), (x1, y1), (x2, y2) = poly[i - 1], poly[i], poly[(i + 1) % n]
        l0 = hypot(x1 - x0, y1 - y0) or 1
        l1 = hypot(x2 - x1, y2 - y1) or 1
        n0 = (s * (y1 - y0) / l0, -s * (x1 - x0) / l0)
        n1 = (s * (y2 - y1) / l1, -s * (x2 - x1) / l1)
        bx, by = n0[0] + n1[0], n0[1] + n1[1]
        bl = hypot(bx, by) or 1
        k = min(3.0, 1 / max(0.33, (bx * n0[0] + by * n0[1]) / bl))
        out.append((x1 + bx / bl * d * k, y1 + by / bl * d * k))
    return out


# --- Dinh Độc Lập (Independence Palace, Ngô Viết Thụ, 1962–1966) ------------------------------------------------------
# Facts: vi.wikipedia "Dinh Độc Lập" (read 2026-11-30): 26 m tall (also Wikidata Q933384 P2048); 4,500 m² on the ground;
# 3 main floors, 2 mezzanines, a ground floor and a roof terrace where helicopters land; the facade dressed in stone
# "bamboo-node" screens after the bamboo blinds of Vietnamese houses; semicircular lotus ponds both sides of the steps
# to the main hall. The outline is OpenStreetMap way 39598493. Drawn, not measured: the storey heights (the 26 m shared
# over a 1.5 m terrace, a 6 m ground floor, three 5.5 m storeys and the roof pavilion), the screens' 1.3 m bays and
# nodes, the setbacks, the ponds' radius (8 m) and the helipad's circle (16 m).
@landmark("lma_dinhdoclap", "hcm", "Q933384", note="Independence Palace: stone bamboo-node screens, slab floors, roof terrace",
          ao_r=4.0, night="flood")
def lma_dinhdoclap(A, L):
    stone = mat_add("ddl_stone", "#e6e2d6", 0.8, 0.0)  # the screens and slabs (light grey-white stone)
    wall = mat_add("ddl_wall", "#cfc8b6", 0.85, 0.0)
    out = ring(L)  # the OSM outline, map frame around the place's centroid
    A.add(prism(to3(offset(out, 2.0)), 1.5, 0.0), "stone_light")  # the terrace it stands on
    core = offset(out, -1.2)
    A.add(prism(to3(core), 22.5, 1.5), wall)  # the walls behind the screens
    A.add(prism(to3(offset(core, 0.05)), 5.4, 1.5), "glass_dark")  # the glazed ground floor behind its columns
    slabs = (7.5, 13.0, 18.5, 24.0)
    for y in slabs:  # each floor a thin slab projecting past the screens
        A.add(prism(to3(offset(out, 1.0)), 0.45, y - 0.45), stone)
    # the screens: slim stone posts every ~1.3 m on every side, with a "node" bar every ~1.1 m (floors 1–3)
    for i in range(len(out)):
        (x0, y0), (x1, y1) = out[i - 1], out[i]
        ln = hypot(x1 - x0, y1 - y0)
        if ln < 3:
            continue
        ux, uy = (x1 - x0) / ln, (y1 - y0) / ln
        k = max(1, round(ln / 1.3))
        for j in range(k + 1):
            t = j / k
            px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            A.add(box(0.28, 16.0, 0.28), stone, M(px, 7.5 + 8.0, -py))
        for y in [7.5 + 0.55 + q * 1.1 for q in range(15)]:
            if any(abs(y - s) < 0.5 for s in slabs):
                continue
            A.add(box(ln, 0.16, 0.34), stone, M((x0 + x1) / 2, y, -(y0 + y1) / 2, 0, atan2(uy, ux), 0))
    for x, y in out:  # ground-floor columns at the corners of the outline
        A.add(box(0.7, 6.0, 0.7), stone, M(x, 1.5 + 3.0, -y))
    # the roof terrace: a parapet, a pavilion in the middle and the helipad's circle
    A.add(prism(to3(offset(out, 1.0)), 0.9, 24.0), stone)
    A.add(prism(to3(offset(out, 0.6)), 0.1, 24.0), "concrete")
    ax = radians(L["axis"][0])
    a2, b2 = L["axis"][1] * 0.22, L["axis"][2] * 0.16
    A.add(box(a2, 2.0, b2), wall, M(0, 25.0, 0, 0, -ax + pi / 2, 0))
    A.add(box(a2 + 1.2, 0.3, b2 + 1.2), stone, M(0, 26.0 - 0.15, 0, 0, -ax + pi / 2, 0))
    hx, hz = sin(ax) * L["axis"][1] * 0.28, -cos(ax) * L["axis"][1] * 0.28
    A.add(cyl(8.0, 8.0, 0.06, 32), "white", M(hx, 24.13, hz))
    A.add(cyl(7.4, 7.4, 0.08, 32), "concrete", M(hx, 24.14, hz))
