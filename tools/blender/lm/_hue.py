# Shared by the Huế models (lma_ngomon, lma_kydai, lma_thienmu): a building frame from an OSM site and the Nguyễn
# hip roof (concave slopes, upturned corners). Executed by vnkit_lm.py before them ("_" sorts first).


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


def hue_roof(A, col, w, l, h, m, eave=0.9, lift=0.45, ridge=None, tips=None):
    """A Nguyễn hip roof on a w × l (x × z) plan at y = 0 of m: concave slopes (8-point sections, the corners turned
    up by `lift`), a ridge and four upturned corner tips (đầu đao)."""
    X0, Z0 = w / 2 + eave, l / 2 + eave
    rz = max(0.2, l / 2 - w / 2)
    secs = []
    for k in range(5):
        s = k / 4
        x = X0 + (0.15 - X0) * s
        z = Z0 + (rz - Z0) * s
        y = h * s ** 1.7
        up = lift * (1 - s) ** 2
        secs.append([(x, y + up, z), (0, y, z), (-x, y + up, z), (-x, y, 0), (-x, y + up, -z), (0, y, -z),
                     (x, y + up, -z), (x, y, 0)])
    A.add(loft(secs), col, m)
    A.add(box(0.34, 0.3, 2 * rz + 0.5), ridge or col, m @ M(0, h + 0.1, 0))
    for sx in (1, -1):
        for sz in (1, -1):
            A.add(cone(0.18, 0.9, 4), tips or ridge or col, m @ M(sx * X0, lift + 0.25, sz * Z0, sz * 0.7, 0, -sx * 0.7))
