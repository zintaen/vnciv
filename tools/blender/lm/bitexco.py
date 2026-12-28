# Tháp Tài chính Bitexco (Bitexco Financial Tower, Carlos Zapata, 2010): massing only (a modern building under copyright).
# Facts: vi.wikipedia "Tháp Tài chính Bitexco" (read 2026-11-30): finished 31 October 2010, shaped after a lotus bud;
# Wikidata Q638512: 265.5 m. OSM way 804073951 and its building:parts: the 22.5 m podium; the bud's lower lobe to 191 m
# (where the helipad hangs out); the upper lobe to 191 m with a skillion top rising 71.5 m to 262.5 m; the crown part to
# 269 m; roof:direction 127.5° (the way the roofs fall). Estimated: the helipad (a 22 m disc 6 m out from the lower lobe,
# on that axis, away from the crown), the floor bands (every 4.3 m, darker every 10th).
@landmark("lma_bitexco", "hcm", "Q638512", ao_r=4.0, night={"flood": "#161c28", "windows": "grid"},
          note="Bitexco Financial Tower (massing): podium, glass lotus-bud tower with sloping crown and helipad")
def lma_bitexco(A, L):
    A.front = 0.0
    glass = mat_add("bx_glass", "#4d6f86", 0.12, 0.3)
    band_ = mat_add("bx_band", "#c3c8c9", 0.4, 0.6, "metal")
    P = parts(L)
    by_h = {round(p[0], 1): p for p in P}
    podium, lower, upper, crown = by_h[22.5], by_h[191.0], by_h[262.5], by_h[269.0]
    A.add_trim(prism(to3(offset(podium[6], -0.3)), 22.5), "concrete", "stone")
    A.add_trim(prism(to3(offset(podium[6], 0.1)), 0.8, 22.1), band_, "stone_cornice")
    for poly in (lower[6], upper[6], crown[6]):
        A.add(prism(to3(poly), 191.0, 0.0), glass)  # (the lobes stand beside the podium part, from the ground)
        for k in range(1, 44):  # floor bands
            y = 1.0 + k * 4.3
            A.add(prism(to3(offset(poly, 0.15)), 0.35 if k % 10 else 0.9, y), band_)
    # the roofs of the upper lobe (to 262.5 m) and of the crown part (262.5 → 269 m): each corner raised by its distance
    # up their axis (OSM roof:direction, a compass bearing: downhill)
    ox, oy = sin(radians(127.5)), cos(radians(127.5))
    for poly, lo, rise in ((upper[6], 191.05, 71.45), (crown[6], 262.5, 6.5)):
        t = [-(x * ox + y * oy) for x, y in poly]
        t0, t1 = min(t), max(t)
        A.add(loft([[(x, 191.0, -y) for x, y in poly], [(x, lo + rise * (tt - t0) / (t1 - t0), -y) for (x, y), tt in zip(poly, t)]]), glass)
    # the helipad: a disc hung out of the lower lobe at 191 m
    lx = sum(x for x, y in lower[6]) / len(lower[6])
    ly = sum(y for x, y in lower[6]) / len(lower[6])
    far = max((x - lx) * ox + (y - ly) * oy for x, y in lower[6])
    hx, hy = lx + ox * (far + 6.0 - 11.0), ly + oy * (far + 6.0 - 11.0)
    A.add(cyl(11.0, 9.0, 1.6, 36), band_, M(hx, 190.2, -hy))
    A.add(cyl(10.2, 10.2, 0.1, 36), "concrete", M(hx, 191.05, -hy))
    A.add(cyl(5.0, 5.0, 0.12, 32), "white", M(hx, 191.08, -hy))
