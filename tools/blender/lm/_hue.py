# Shared by the Huế models (lma_ngomon, lma_kydai, lma_thienmu): a building frame from an OSM site, the Nguyễn hip
# roof (concave slopes of âm-dương tiles, upturned corners, glazed ridge and hip rows, curled ridge ends, the ridge
# ornament) and a simple tree. Executed by vnkit_lm.py before them ("_" sorts first).
# Ornament forms (read from Commons photos of the Huế monuments, drawn simply): the ridge's middle carries a "bầu rượu"
# gourd or a "lưỡng long chầu nhật" (two dragons facing a sun disc); ridge and hip ends curl up into hooks (đầu đao /
# "rồng hóa"); the eave's first course is the darkest (rain, lichen).
HUE_MOSS = mat_add("hue_roof_moss", "#4b4a3c", 0.95, 0.0, "moss")  # the lichen-dark eave course
HUE_RIDGE = mat_add("hue_ridge_plaster", "#cfc3a8", 0.8, 0.0, "plaster")  # lime-plastered ridge with inlaid shards
HUE_SHARD = mat_add("hue_shard_inlay", "#5f8c7a", 0.4, 0.0, "plain")  # the porcelain-shard (khảm sành sứ) inlay
HUE_LEAF = mat_add("hue_leaf", "#3b5530", 0.9, 0.0, "plain")
HUE_BARK = mat_add("hue_bark", "#55443a", 0.95, 0.0, "wood")


def hue_frame(site, osm, bearing_deg):
    """Anchor the asset's place at OSM way `osm` → (F, uv): F the matrix from the building frame (x right as seen from
    the front, z toward bearing_deg, y up) to the model frame; uv(points) maps site points to that building frame."""
    b = radians(bearing_deg)

    def setup(A):
        c = anchor(A, site, osm)
        A.front = b

        def uv(p):
            return [((x - c[0]) * -cos(b) + (y - c[1]) * sin(b), (x - c[0]) * sin(b) + (y - c[1]) * cos(b)) for x, y in p]
        return frame(b), uv
    return setup


def hue_hook(A, col, m, s=1.0):
    """A curled hook (đầu đao / rồng hóa) rising from m's origin toward +x, +y: three flame-like tips."""
    A.add(sweep([(0, 0, 0), (0.45 * s, 0.25 * s, 0), (0.7 * s, 0.75 * s, 0), (0.55 * s, 1.15 * s, 0), (0.3 * s, 1.2 * s, 0)],
                [0.16 * s, 0.14 * s, 0.11 * s, 0.07 * s, 0.03 * s], 8), col, m)
    for k in (-1, 1):
        A.add(cone(0.08 * s, 0.5 * s, 6), col, m @ M(0.35 * s, 0.35 * s, k * 0.06 * s, 0, 0, -0.9 + k * 0.15))


def hue_ornament(A, m, kind="gourd", s=1.0, col="gilt"):
    """The ridge's middle ornament at m's origin (on the ridge top): a bầu rượu gourd on a lotus base, or two small
    dragons facing a sun disc (lưỡng long chầu nhật) along the ridge (x)."""
    if kind == "gourd":
        A.add(lathe([(0.35 * s, 0), (0.42 * s, 0.15 * s), (0.2 * s, 0.3 * s), (0.34 * s, 0.55 * s), (0.36 * s, 0.75 * s),
                     (0.18 * s, 0.98 * s), (0.24 * s, 1.15 * s), (0.18 * s, 1.35 * s), (0.04 * s, 1.55 * s)], 16), col, m)
        return
    A.add(cyl(0.45 * s, 0.45 * s, 0.1 * s, 20), col, m @ M(0, 0.75 * s, 0, pi / 2, 0, 0))  # the sun
    for k in range(8):  # its flames
        a = k * pi / 4
        A.add(cone(0.1 * s, 0.35 * s, 6), col, m @ M(sin(a) * 0.55 * s, 0.75 * s + cos(a) * 0.55 * s, 0, 0, 0, -a))
    for sx in (1, -1):  # the two dragons: an S-curved body rising to the disc
        pts = [(sx * (2.2 - 0.25 * k) * s, (0.15 + 0.55 * sin(k * pi / 6) + 0.05 * k) * s, 0) for k in range(8)]
        A.add(sweep(pts, [0.14 * s] * 6 + [0.18 * s, 0.2 * s], 10), HUE_SHARD, m)
        A.add(sphere(0.22 * s, 12, 8), HUE_SHARD, m @ M(sx * 0.6 * s, 0.85 * s, 0, 0, 0, 0, 1.4, 1, 1))


def hue_roof(A, col, w, l, h, m, eave=0.9, lift=0.45, ridge=None, tips=None, orn="gourd"):
    """A Nguyễn hip roof on a w × l (x × z) plan at y = 0 of m: concave slopes of âm-dương tiles (8-point sections,
    the corners turned up by `lift`; the eave course lichen-dark), a plastered ridge with inlaid shards and curled
    ends, hip ridges down to upturned corner hooks, and the ridge's middle ornament (orn: gourd, dragons or None)."""
    X0, Z0 = w / 2 + eave, l / 2 + eave
    rz = max(0.2, l / 2 - w / 2)
    secs = []
    for k in range(6):
        s = k / 5
        x = X0 + (0.15 - X0) * s
        z = Z0 + (rz - Z0) * s
        y = h * s ** 1.7
        up = lift * (1 - s) ** 2
        secs.append([(x, y + up, z), (0, y, z), (-x, y + up, z), (-x, y, 0), (-x, y + up, -z), (0, y, -z),
                     (x, y + up, -z), (x, y, 0)])
    A.add(loft_tri_caps(secs), col, m)
    # the eave course: a darker band just under the first section's edge
    lo = [(x * 1.005, y - 0.12, z * 1.005) for x, y, z in secs[0]]
    A.add(loft_tri_caps([lo, [(x, y + 0.02, z) for x, y, z in secs[0]], [(x2, y2 + 0.02, z2) for x2, y2, z2 in
                         [(a[0] + (b[0] - a[0]) * 0.25, a[1] + (b[1] - a[1]) * 0.25, a[2] + (b[2] - a[2]) * 0.25)
                          for a, b in zip(secs[0], secs[1])]]]), HUE_MOSS, m)
    rc = ridge or HUE_RIDGE
    s0 = max(0.6, min(1.3, w / 6))
    rs = 0.25 + 0.15 * s0
    A.add(box(rs, rs, 2 * rz + 0.4), rc, m @ M(0, h + 0.15, 0), bev=0.04)
    A.add(box(rs + 0.02, rs * 0.3, 2 * rz + 0.3), HUE_SHARD, m @ M(0, h + 0.18, 0))  # the inlaid band  # the inlaid band
    for sz in (1, -1):  # curled ridge ends
        hue_hook(A, rc, m @ M(0, h + 0.3, sz * (rz + 0.15), 0, -sz * pi / 2, 0), s0 * 0.8)
    if orn:
        hue_ornament(A, m @ M(0, h + 0.36, 0, 0, pi / 2, 0), orn, s0, "gilt")
    for sx in (1, -1):
        for sz in (1, -1):
            # the hip ridge from the ridge end down to the corner, then the corner hook turned outward
            a0 = (0.15 * sx, h + 0.15, rz * sz)
            a1 = (sx * (X0 - 0.2), lift + 0.25, sz * (Z0 - 0.2))
            mid = ((a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2 - h * 0.12, (a0[2] + a1[2]) / 2)
            A.add(sweep([a0, mid, a1], [0.1 * s0 + 0.04] * 3, 8), rc, m)
            ang = atan2(sx * X0, sz * Z0)
            hue_hook(A, tips or rc, m @ M(a1[0], a1[1], a1[2], 0, ang - pi / 2, 0), s0 * 0.7)


def hue_tree(A, x, z, h, m, kind="pine"):
    """A tree at (x, z) of m, h tall: a pine (stacked cones) or a broadleaf (the kit's bàng tree, kit_tree)."""
    if kind != "pine":
        return kit_tree(A, m, x, z, h)
    A.add(cyl(0.12 * h / 6, 0.2 * h / 6, h * 0.55, 6), HUE_BARK, m @ M(x, h * 0.275, z))
    if kind == "pine":
        for k in range(3):
            A.add(cone(h * (0.28 - 0.06 * k), h * 0.35, 7), HUE_LEAF, m @ M(x, h * (0.5 + 0.17 * k), z))
    else:
        for k, (dx, dy, dz) in enumerate(((0, 0.72, 0), (0.18, 0.62, 0.1), (-0.16, 0.64, -0.12), (0.05, 0.85, -0.05))):
            A.add(sphere(h * (0.24 - 0.03 * k), 7, 5), HUE_LEAF, m @ M(x + dx * h, dy * h, z + dz * h, 0, 0, 0, 1, 0.75, 1))
