# Part "regional" (pack regional): regional houses, everyday rural houses, crop patches, small fires.
# Executed inside vnkit_d.py's namespace (asset, Asset, M, box, cyl, cone, sphere, blob, hip, gable, loft, LIFE ... in scope).
RP = "regional"
WALL = "#e6d9bd"
TILEC, TILE2C, THATCH, WOODB, WOODD = "#a8512f", "#7d4a35", "#c9a65a", "#7a5232", "#5a3a22"


def rbxy(A, w, h, l, x, y0, z, col, tint=0, ry=0.0):
    A.add(box(w, h, l), col, M(x, y0 + h / 2, z, 0, ry, 0), tint=tint)


def rcy(A, rt, rb, h, x, y0, z, col, seg=6, tint=0):
    A.add(cyl(rt, rb, h, seg), col, M(x, y0 + h / 2, z), tint=tint)


def rroof(A, w, d, h, y0, col=TILEC, over=0.4, hp=False, x=0.0, z=0.0, tint=0):
    """Roof with the ridge along x: w x d footprint (+over), h high."""
    if hp:
        A.add(hip(d + 2 * over, w + 2 * over, h), col, M(x, y0, z, 0, pi / 2, 0), tint=tint)
    else:
        A.add(gable(d, w + 2 * over, h, over, y0=0), col, M(x, y0, z, 0, pi / 2, 0), tint=tint)


def rposts(A, xs, zs, h, col=WOODB, w=0.18):
    for x in xs:
        for z in zs:
            rbxy(A, w, h, w, x, 0, z, col)


def rleaf(A, x, y, z, L, yaw, pitch, col, w=0.08, tint=0):
    p = xf(xf(box(w, 0.02, L), M(0, 0, L / 2)), M(0, 0, 0, -pitch))
    A.add(p, col, M(x, y, z, 0, yaw, 0), tint=tint)


def rladder(A, x, z, h, col=WOODB):  # a plain pole ladder leaning on the floor edge, in front (+z)
    for s in (-0.2, 0.2):
        A.add(box(0.06, h * 1.1, 0.06), col, M(x + s, h / 2, z, -0.35))
    for k in range(1, 6):
        A.add(box(0.4, 0.05, 0.05), col, M(x, h * k / 6, z - 0.35 * h * k / 6 / h * 0.9 + 0.0))


def rend(A, W, D, h, y0, rx, col):
    """Axe-blade roof: base W x D at y0, ridge 2*rx long at y0+h (flared past the eaves)."""
    bx, bz = W / 2, D / 2
    V = [(-bx, y0, -bz), (bx, y0, -bz), (bx, y0, bz), (-bx, y0, bz), (-rx, y0 + h, 0), (rx, y0 + h, 0)]
    F = [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4), (0, 3, 2, 1)]
    A.add((V, F), col)


# ---------------------------------------------------------------- detail helpers -----------------------------------
def rweave(A, cx, z, w, y0, h, col="#6a4a2a", step=0.25, axis="x"):
    """Woven-bamboo wall pattern: thin dark battens + 3 horizontal bands over a wall of length w (axis x = front/back wall at z,
    axis z = side wall at x=z)."""
    n = int(w / step)
    for k in range(n + 1):
        o = cx - w / 2 + k * step
        if axis == "x":
            rbxy(A, 0.05, h, 0.05, o, y0, z, col)
        else:
            rbxy(A, 0.05, h, 0.05, z, y0, o, col)
    for j in (0.2, 0.5, 0.8):
        if axis == "x":
            rbxy(A, w, 0.07, 0.06, cx, y0 + h * j, z, col)
        else:
            rbxy(A, 0.06, 0.07, w, z, y0 + h * j, cx, col)


def rrail(A, x0, x1, z, y0, h=0.9, step=0.6, col=WOODB):
    n = max(1, int(abs(x1 - x0) / step))
    for k in range(n + 1):
        rbxy(A, 0.07, h, 0.07, x0 + (x1 - x0) * k / n, y0, z, col)
    rbxy(A, abs(x1 - x0) + 0.07, 0.07, 0.09, (x0 + x1) / 2, y0 + h, z, col)


def rrailz(A, z0, z1, x, y0, h=0.9, step=0.6, col=WOODB):
    n = max(1, int(abs(z1 - z0) / step))
    for k in range(n + 1):
        rbxy(A, 0.07, h, 0.07, x, y0, z0 + (z1 - z0) * k / n, col)
    rbxy(A, 0.09, 0.07, abs(z1 - z0) + 0.07, x, y0 + h, (z0 + z1) / 2, col)


def rhip_thatch(A, w, d, h, y0, over, col, edge, tint=0, cap=None):
    """Hip roof with a visible thick eave edge and a ridge cap."""
    rroof(A, w, d, h, y0, col, over, hp=True, tint=tint)
    W, D = w + 2 * over, d + 2 * over
    t = 0.22
    rbxy(A, W + 0.1, t, 0.14, 0, y0, D / 2 + 0.03, edge)
    rbxy(A, W + 0.1, t, 0.14, 0, y0, -D / 2 - 0.03, edge)
    rbxy(A, 0.14, t, D + 0.1, W / 2 + 0.03, y0, 0, edge)
    rbxy(A, 0.14, t, D + 0.1, -W / 2 - 0.03, y0, 0, edge)
    ridge = max(0.6, w - d)
    rbxy(A, ridge + 0.5, 0.22, 0.3, 0, y0 + h - 0.08, 0, cap or edge)


def rgable_thatch(A, w, d, h, y0, over, col, edge, tint=0):
    rroof(A, w, d, h, y0, col, over, tint=tint)
    D = d + 2 * over
    t = 0.22
    rbxy(A, w + 2 * over + 0.2, t, 0.14, 0, y0, D / 2 + 0.03, edge)
    rbxy(A, w + 2 * over + 0.2, t, 0.14, 0, y0, -D / 2 - 0.03, edge)
    rbxy(A, w + 2 * over + 0.4, 0.2, 0.3, 0, y0 + h - 0.08, 0, edge)


def rribs(A, w, d, h, y0, col, over=0.4, step=0.4, x=0.0, z=0.0):
    """Yin-yang tile rows suggested as thin ribs running down both slopes of a gable roof (ridge along x)."""
    hd = d / 2 + over
    th = atan2(h, hd)
    L = hypot(h, hd)
    n = int(w / step)
    for k in range(n + 1):
        o = x - w / 2 + k * w / n
        for s in (1, -1):
            A.add(box(0.07, 0.05, L), col, M(o, y0 + h / 2 + 0.03, z + s * hd / 2, s * th, 0, 0))


def rcurved_roof(A, L, d, h, y0, col, over=0.5, curl=0.7, tint=0, n=10):
    """Gable roof (ridge along x) whose ridge and eaves curve up toward the ends (Huế)."""
    hw = d / 2 + over
    secs = []
    for i in range(n + 1):
        x = -L / 2 + L * i / n
        c = curl * (2 * x / L) ** 4
        secs.append([(x, y0 + c, -hw), (x, y0 + c, hw), (x, y0 + h + c, 0)])
    A.add(loft(secs), col, M(), tint=tint)


def rdoor(A, x, y0, z, w, h, col="#4a3020", frame="#2a1e14"):
    rbxy(A, w + 0.16, h + 0.08, 0.06, x, y0, z - 0.01, frame)
    rbxy(A, w, h, 0.08, x, y0, z, col)


def rwindow(A, x, y0, z, w, h, col="#3a5a78", frame="#e8e0d0", shut=None):
    rbxy(A, w + 0.14, h + 0.14, 0.06, x, y0 - 0.07, z - 0.01, frame)
    rbxy(A, w, h, 0.08, x, y0, z, col)
    rbxy(A, 0.04, h, 0.1, x, y0, z, frame)
    if shut:
        for s in (-1, 1):
            rbxy(A, w * 0.5, h, 0.05, x + s * (w * 0.5 + 0.1), y0, z, shut)


def rshutter(A, x, y0, z, w, h, col="#8a8d92", slat="#a8abb0"):
    rbxy(A, w, h, 0.1, x, y0, z, col)
    for k in range(int(h / 0.12)):
        rbxy(A, w, 0.03, 0.13, x, y0 + 0.08 + k * 0.12, z, slat)


# ---------------------------------------------------------------- regional architecture --------------------------
# Source notes (checked by fetching the pages, 2026-11): only what each page says is cited; sizes/colours are modelling choices.
@asset("house_stilt", RP, note="nhà sàn Thái/Tày: stilt house ~10 x 7 m, floor 1.9 m up, woven bamboo walls, front balcony with rail, hip thatch roof, "
       "ladder; paint A = roof")
def house_stilt(A):
    # Wikipedia "Stilt house" (https://en.wikipedia.org/wiki/Stilt_house) lists a "Vietnamese stilt house"; the page does not name the
    # Thái/Tày or give dimensions: layout (9 x 5 m on posts, floor 1.9 m) is our modelling choice.
    rposts(A, (-3.6, -1.2, 1.2, 3.6), (-2.0, 2.0), 1.9, WOODB, 0.22)
    for x in (-3.6, -1.2, 1.2, 3.6):
        rbxy(A, 0.3, 0.08, 4.4, x, 1.2, 0, WOODD)  # cross beams
    rbxy(A, 8.6, 0.25, 5.0, 0, 1.9, 0, WOODD)
    rbxy(A, 7.8, 1.9, 4.0, 0, 2.15, -0.1, "#b89462")
    rweave(A, 0, 1.92, 7.8, 2.15, 1.9, axis="x")
    rweave(A, 0, -2.12, 7.8, 2.15, 1.9, axis="x")
    for s in (-1, 1):
        rweave(A, -0.1, s * 3.9, 4.0, 2.15, 1.9, axis="z")
    rdoor(A, 0.6, 2.15, 2.0, 1.0, 1.5)
    for x in (-2.6, 2.6):
        rwindow(A, x, 3.0, 2.0, 0.7, 0.6, "#3a2a1e", WOODD)
    rbxy(A, 8.6, 0.12, 1.6, 0, 2.05, 2.9, WOODD)  # balcony floor
    rrail(A, -4.2, 4.2, 3.65, 2.12, 0.9)
    rrailz(A, 2.2, 3.65, -4.2, 2.12, 0.9)
    rrailz(A, 2.2, 3.65, 4.2, 2.12, 0.9)
    rhip_thatch(A, 9.6, 6.0, 3.0, 4.05, 0.7, THATCH, "#8a7238", tint=1)
    for s in (-1, 1):
        A.add(box(0.1, 1.0, 0.1), WOODB, M(s * 2.1, 7.4, 0, 0, 0, s * 0.5))
    rladder(A, 0.6, 4.4, 1.95)


@asset("house_stilt_long", RP, note="nhà dài Ê Đê: long narrow stilt house ~24 x 6 m, floor 1.6 m, woven walls, front veranda + rail, low "
       "thatch gable roof with ridge, front stair; paint A = roof")
def house_stilt_long(A):
    # Wikipedia "Ede people" (https://en.wikipedia.org/wiki/Ede_people): longhouses "can be 100 meters long and house from three to nine
    # families", length counted by collar beams. The page does not mention stilts: floor height 1.6 m is a modelling choice (24 m long).
    rposts(A, [-11 + 2.0 * i for i in range(12)], (-2.2, 2.2), 1.6, WOODB, 0.2)
    rbxy(A, 24, 0.22, 5.6, 0, 1.6, 0, WOODD)
    rbxy(A, 22, 1.5, 4.6, 0, 1.82, 0, "#9a7448")
    rweave(A, 0, 2.33, 22, 1.82, 1.5, axis="x", step=0.4)
    for x in range(-9, 10, 3):
        rwindow(A, x, 2.3, 2.34, 0.7, 0.5, "#3a2a1e", WOODD)
    rdoor(A, -9.5, 1.82, 2.34, 1.0, 1.3)
    rbxy(A, 22, 0.1, 1.2, 0, 1.82, 3.0, WOODD)  # veranda
    rrail(A, -11, 11, 3.55, 1.8, 0.8, 0.8)
    rgable_thatch(A, 23, 5.2, 2.6, 3.3, 0.9, "#a89050", "#7a6430", tint=1)
    for s in (-1, 1):
        A.add(box(0.1, 1.2, 0.1), WOODB, M(s * 11.8, 6.2, 0, 0, 0, s * 0.45))
    rbxy(A, 1.6, 0.1, 1.6, -9.5, 1.55, 3.9, WOODD)
    rladder(A, -9.5, 5.2, 1.6)


@asset("house_rong", RP, note="nhà rông Ba Na/Gia Rai: communal house on posts, floor 2.6 m, very tall steep 'axe-blade' thatch roof ~19 m, crossed "
       "ridge horns, high ladder, 8 x 5 m base")
def house_rong(A):
    # Wikipedia "Bahnar people" (https://en.wikipedia.org/wiki/Bahnar_people) only has the caption "A Bahnar rong (communal house) in the
    # Kon Kotu village"; height ~15-20 m, floor and plan are the owner's brief / modelling choice, not from that page.
    rposts(A, (-3.2, -1.1, 1.1, 3.2), (-1.8, 1.8), 2.6, WOODB, 0.34)
    for x in (-3.2, 0, 3.2):
        rbxy(A, 0.3, 0.12, 4.4, x, 1.5, 0, WOODD)
    rbxy(A, 8.0, 0.3, 4.6, 0, 2.6, 0, WOODD)
    rbxy(A, 6.0, 1.3, 3.4, 0, 2.9, 0, "#8a6a44")
    rweave(A, 0, 1.73, 6.0, 2.9, 1.3, axis="x", step=0.3)
    rdoor(A, 0, 2.9, 1.74, 1.0, 1.0, "#3a2a1e")
    rrail(A, -3.9, 3.9, 2.3, 2.9, 0.7, 0.9)
    rend(A, 7.6, 5.2, 14.0, 4.1, 5.6, "#a88a52")
    rend(A, 7.7, 5.3, 2.4, 4.1, 5.6 - 0.8, "#7a6238")  # darker eave band
    rend(A, 4.6, 3.3, 2.2, 8.4, 5.0, "#8a7040")  # a darker mid band
    rend(A, 2.4, 1.8, 1.8, 13.0, 5.6 - 0.2, "#7a6238")
    for s in (1, -1):  # crossed horns at both ridge ends
        for t in (1, -1):
            A.add(box(0.2, 2.6, 0.2), WOODB, M(s * 5.5, 18.6, 0, 0, 0, s * t * 0.45))
    rbxy(A, 11.5, 0.3, 0.3, 0, 18.0, 0, WOODB)  # ridge beam
    rbxy(A, 1.6, 0.2, 1.4, 0, 2.5, 2.9, WOODD)
    rladder(A, 0, 4.2, 2.6)
    for k in range(1, 5):  # a second, higher ladder up to the gallery
        rbxy(A, 0.8, 0.07, 0.07, 0, 0.6 * k, 2.6 + 0.3 * k, WOODB)


@asset("house_ruong", RP, note="nhà rường Huế: timber house 12 x 8 m on a stone plinth, curved-ridge dark tiled roof with tile ribs, columns, "
       "porch, screen wall + pots; paint A = roof tile")
def house_ruong(A):
    # Wikipedia "Architecture of Vietnam" (https://en.wikipedia.org/wiki/Architecture_of_Vietnam): "People in the Central and South
    # regions built rường houses" (Nguyễn dynasty section). No dimensions on the page: 12 x 8 m is a modelling choice.
    rbxy(A, 13.0, 0.5, 9.0, 0, 0, 0, "#9a948a")
    rbxy(A, 11.0, 2.4, 7.0, 0, 0.5, -0.4, WALL)
    for x in (-4.5, -1.5, 1.5, 4.5):
        rcy(A, 0.15, 0.15, 2.6, x, 0.5, 3.6, "#7a4a2e", 8)
        rbxy(A, 0.4, 0.15, 0.4, x, 0.5, 3.6, "#5a3a22")
    for x in (-3.0, 0.0, 3.0):
        rdoor(A, x, 0.7, 3.12, 2.0, 1.9, "#5e3622", "#3a2210")
        for k in (-0.5, 0.5):
            rbxy(A, 0.03, 1.7, 0.1, x + k, 0.8, 3.17, "#3a2210")
    rbxy(A, 10.0, 0.15, 0.3, 0, 3.0, 3.6, "#5a3a22")  # lintel beam
    rcurved_roof(A, 13.8, 7.6, 3.2, 3.1, "#4f4440", 0.6, 0.8, tint=1)
    rribs(A, 12.0, 7.6, 3.2, 3.1, "#3a3230", 0.6, 0.5)
    rbxy(A, 7.0, 0.3, 0.45, 0, 6.2, 0, "#3a3230")
    for s in (1, -1):
        A.add(cone(0.25, 1.0, 4), "#3a3230", M(s * 6.9, 7.2, 0, 0, 0, -s * 0.2))
        for t in (1, -1):
            A.add(cone(0.22, 0.8, 4), "#3a3230", M(s * 6.9, 4.1, t * 4.3, t * 0.5, 0, -s * 0.5))
    rbxy(A, 3.4, 1.9, 0.5, 0, 0, 6.2, "#d8ccb0")  # screen wall
    rbxy(A, 3.7, 0.2, 0.7, 0, 1.9, 6.2, "#7a6a5a")
    rbxy(A, 1.4, 0.9, 0.06, 0, 0.5, 5.92, "#5a8a6a")
    for x in (-3.3, 3.3):
        rcy(A, 0.6, 0.45, 0.6, x, 0, 5.0, "#8a6a5a", 8)
        A.add(blob(0.8, 6, 4), "#4f8a3e", M(x, 1.3, 5.0))


@asset("house_phoco", RP, note="Hội An phố cổ: row of three yellow joined shophouses 12.6 x 9 m, 1-2 storey, tiled roofs with tile ribs, shutters, "
       "wooden fronts, red lanterns; paint A = wall yellow")
def house_phoco(A):
    # Wikipedia "Hoi An Ancient Town" (https://en.wikipedia.org/wiki/Hoi_An_Ancient_Town): "complex of timber-framed buildings", "1068
    # preserved houses". Yellow walls, tile roofs and the 4.2 m frontage are modelling choices not stated on the page.
    xs, ws, hs = (-4.2, 0, 4.2), (4.1, 4.2, 4.1), (6.0, 4.4, 5.4)
    for x, w, h in zip(xs, ws, hs):
        rbxy(A, w, h, 8.6, x, 0, 0, "#ffffff", tint=1)
        rbxy(A, w * 0.9, 2.6, 0.08, x, 0.1, 4.3, "#4a2e1e")
        for i in range(-3, 4):
            rbxy(A, 0.05, 2.6, 0.1, x + i * w * 0.14, 0.1, 4.34, "#2a1e14")
        rbxy(A, w, 0.2, 0.2, x, 2.8, 4.35, "#4a2e1e")
        if h > 5:
            for s in (1, -1):
                rwindow(A, x + s * w * 0.22, h - 2.1, 4.3, 0.7, 1.1, "#2f2a26", "#4a2e1e", "#3e6a68")
            rroof(A, w + 0.1, 1.4, 0.6, 3.1, "#6e3c2c", 0.1, x=x, z=4.8)
            rribs(A, w, 1.4, 0.6, 3.1, "#4a2820", 0.1, 0.3, x, 4.8)
        rroof(A, w + 0.15, 9.2, 1.9, h, "#6e3c2c", 0.3, x=x)
        rribs(A, w, 9.2, 1.9, h, "#4a2820", 0.3, 0.3, x, 0)
        rbxy(A, w + 0.2, 0.22, 0.3, x, h + 1.82, 0, "#4a2820")
    for x in (-2.1, 2.1, 6.0):
        A.add(box(0.03, 0.4, 0.03), "#2a1e14", M(x, 2.9, 4.75))
        A.add(blob(0.24, 6, 4), "#e0302a", M(x, 2.5, 4.75, 0, 0, 0, 1, 1.2, 1))
        A.add(box(0.03, 0.2, 0.03), "#e8b830", M(x, 2.2, 4.75))


@asset("house_phoco_hn", RP, note="Hà Nội phố cổ nhà ống: narrow 3-storey tube house 4 x 12 m, balconies with rails, shutters, tiled roof with ribs, "
       "shop front + blank sign; paint A = wall colour (ochre/pale yellow)")
def house_phoco_hn(A):
    # Wikipedia "Tube house" (https://en.wikipedia.org/wiki/Tube_house): about 4 m across the front, about 12 m deep, 3 to 8 storeys.
    rbxy(A, 4.0, 9.0, 12.0, 0, 0, 0, "#ffffff", tint=1)
    rbxy(A, 3.4, 2.6, 0.08, 0, 0.1, 6.04, "#5a4030")
    for i in range(-3, 4):
        rbxy(A, 0.04, 2.6, 0.1, i * 0.45, 0.1, 6.08, "#3a2a1c")
    rbxy(A, 4.1, 0.25, 0.7, 0, 3.0, 6.15, "#7a6a5a")
    rbxy(A, 3.0, 0.5, 0.08, 0, 3.4, 6.55, "#f2efe6")  # blank sign
    for y in (3.9, 6.5):
        rbxy(A, 3.6, 0.2, 0.9, 0, y, 6.4, "#8a8478")
        rrail(A, -1.7, 1.7, 6.83, y + 0.2, 0.8, 0.4, "#2f3a34")
        rwindow(A, -0.8, y + 0.5, 6.03, 1.0, 1.6, "#2f4a46", "#e8e0d0", "#3e6a68")
        rwindow(A, 1.0, y + 0.5, 6.03, 0.7, 1.5, "#2f4a46", "#e8e0d0", "#3e6a68")
    rroof(A, 4.2, 12.4, 1.2, 9.0, "#8a4a34", 0.2)
    rribs(A, 4.2, 12.4, 1.2, 9.0, "#5a2a1c", 0.2, 0.3)
    rbxy(A, 0.6, 0.5, 0.6, 1.0, 9.6, -2.0, "#8a8478")


@asset("house_cap4", RP, note="nhà cấp 4: single-storey brick house ~9 x 6 m, low gable roof (tôn/tile) with ridge cap, front porch, door, windows "
       "with shutters, small blank sign; paint A = wall, paint B = roof")
def house_cap4(A):
    # Our own modelling of the common rural nhà cấp 4 (no external source for the numbers).
    rbxy(A, 8.0, 0.3, 5.6, 0, 0, 0, "#b8b2a4")
    rbxy(A, 7.6, 2.8, 5.2, 0, 0.3, -0.2, "#ffffff", tint=1)
    rdoor(A, 0.0, 0.3, 2.42, 1.1, 2.0, "#6a4426")
    for x in (-2.4, 2.4):
        rwindow(A, x, 1.2, 2.42, 1.1, 1.1, "#3a5a78", "#f0ece0", "#3e6a68")
    rbxy(A, 0.9, 0.55, 0.06, 2.6, 2.4, 2.45, "#f2efe6")  # blank sign
    rroof(A, 8.4, 6.4, 1.9, 3.1, "#ffffff", 0.4, tint=2)
    rribs(A, 8.2, 6.4, 1.9, 3.1, "#3a3a3a", 0.4, 0.5)
    rbxy(A, 8.6, 0.2, 0.3, 0, 4.95, 0, "#6a3a2a")
    rbxy(A, 4.0, 0.15, 1.2, 0, 2.6, 3.2, "#9a948a")
    for x in (-1.8, 1.8):
        rcy(A, 0.08, 0.08, 2.3, x, 0.3, 3.7, "#e8e0d0", 6)
    rbxy(A, 4.2, 0.1, 1.2, 0, 0.3, 3.2, "#c8c0b0")
    rbxy(A, 0.5, 1.0, 0.5, -3.3, 3.1, -1.5, "#a8a8a0")  # chimney


@asset("house_tube_new", RP, note="nhà ống mới: modern 4-storey tube house 4.5 x 12 m, balconies with rails, door + rolling shutter, windows, blank "
       "sign board, flat roof with water tank; paint A = facade, paint B = balcony/trim colour")
def house_tube_new(A):
    # Wikipedia "Tube house" (https://en.wikipedia.org/wiki/Tube_house): about 4 m wide, about 12 m deep, 3 to 8 storeys.
    rbxy(A, 4.5, 13.0, 12.0, 0, 0, 0, "#ffffff", tint=1)
    rshutter(A, -0.7, 0.1, 6.04, 2.4, 2.5)
    rdoor(A, 1.6, 0.1, 6.04, 0.8, 2.1, "#4a4a52", "#d8d8dc")
    rbxy(A, 4.5, 0.2, 0.9, 0, 2.7, 6.4, "#ffffff", tint=2)
    rbxy(A, 3.4, 0.55, 0.08, 0, 3.05, 6.5, "#f2efe6")  # blank sign
    for k in range(1, 4):
        y = 0.4 + k * 3.2
        rbxy(A, 4.5, 0.25, 1.0, 0, y + 2.7 if k < 3 else y + 2.7, 6.45, "#ffffff", tint=2)
        rbxy(A, 4.5, 0.06, 0.06, 0, y + 3.7, 6.9, "#ffffff", tint=2)
        rbxy(A, 0.05, 0.75, 0.06, 0, y + 2.95, 6.9, "#ffffff", tint=2)
        rrail(A, -2.1, 2.1, 6.9, y + 2.95, 0.7, 0.3, "#ffffff")
        rwindow(A, -0.9, y + 0.7, 6.03, 1.2, 1.5, "#3a5a78", "#e8e8ec")
        rdoor(A, 1.0, y + 0.5, 6.03, 0.9, 1.9, "#7ab8d0", "#e8e8ec")
    rbxy(A, 4.6, 0.3, 12.1, 0, 12.9, 0, "#ffffff", tint=2)
    rcy(A, 0.55, 0.55, 1.2, -1.2, 13.2, -3.5, "#4a4a52", 8)
    rbxy(A, 1.0, 1.0, 1.0, 1.4, 13.2, -4.5, "#8a8a90")


@asset("house_mekong", RP, note="nhà sàn Nam Bộ ven kênh: wooden house on stilts over the canal bank, nipa-palm roof with thick eave, veranda rail, "
       "small jetty, 7 x 5 m")
def house_mekong(A):
    # Wikipedia "Architecture of Vietnam" has only generic captions ("Traditional house in the south of Vietnam"); layout is our own.
    rposts(A, (-2.8, 0, 2.8), (-1.8, 1.8), 1.5, WOODB, 0.16)
    rbxy(A, 7.2, 0.18, 4.6, 0, 1.5, 0, "#8a6a44")
    rbxy(A, 6.2, 2.0, 3.6, 0, 1.7, -0.2, "#9a7a52")
    rweave(A, 0, 1.62, 6.2, 1.7, 2.0, "#6a4a2a", 0.3)
    rdoor(A, 0.8, 1.7, 1.63, 1.0, 1.5)
    rwindow(A, -1.8, 2.5, 1.63, 0.9, 0.7, "#2a1e14", WOODD)
    rgable_thatch(A, 7.2, 4.8, 2.1, 3.7, 0.5, "#8c7a3c", "#6a5a28")
    rbxy(A, 7.2, 0.12, 1.2, 0, 1.55, 2.9, "#8a6a44")
    rrail(A, -3.5, 3.5, 3.45, 1.62, 0.8, 0.6)
    rbxy(A, 1.0, 0.1, 4.0, 3.3, 0.5, 4.5, "#8a6a44")
    for z in (3, 4.5, 6):
        rbxy(A, 0.12, 0.9, 0.12, 3.3, 0, z, WOODB)


@asset("house_hmong", RP, note="nhà trình tường H'Mông (Hà Giang): low rammed-earth house 9 x 6 m, thick walls, small windows, yin-yang tile roof "
       "with tile ribs, stone fence; paint A = earth wall")
def house_hmong(A):
    # Wikipedia "Hmong people" (https://en.wikipedia.org/wiki/Hmong_people), image caption: "A typical rammed earth house-building technique
    # of Flower Hmong in Vietnam." The page gives no dimensions or roof details: tile roof, 9 x 6 m plan are modelling choices.
    rbxy(A, 8.4, 2.7, 5.4, 0, 0, 0, "#ffffff", tint=1)
    for k in range(5):  # rammed-earth layers
        rbxy(A, 8.5, 0.05, 5.5, 0, 0.5 + k * 0.5, 0, "#9a7a5a")
    rdoor(A, 0, 0, 2.7, 1.0, 1.8)
    rwindow(A, -2.6, 1.5, 2.7, 0.45, 0.45, "#1e1610", "#6a5a46")
    rwindow(A, 2.6, 1.5, 2.7, 0.45, 0.45, "#1e1610", "#6a5a46")
    rroof(A, 9.2, 6.2, 1.7, 2.7, "#5a504a", 0.45)
    rribs(A, 9.0, 6.2, 1.7, 2.7, "#3a342f", 0.45, 0.3)
    rbxy(A, 9.4, 0.15, 0.25, 0, 4.35, 0, "#3a342f")
    rbxy(A, 3.0, 0.1, 1.0, 0, 0, 3.4, "#9a948a")
    for i in range(14):
        x = -6 + i * 0.9
        rbxy(A, 0.9, 0.7 + (i % 3) * 0.08, 0.5, x, 0, 4.9, "#8a8880" if i % 2 else "#7a7870")
    for z in (3.2, 1.0, -1.2, -3.0):
        rbxy(A, 0.5, 0.75, 0.9, -6.1, 0, z + 1.0, "#8a8880")


@asset("house_stilt_muong", RP, note="nhà sàn Mường (Hòa Bình): stilt house ~9 x 6 m, floor 1.8 m, woven walls, balcony rail, steep hipped roof "
       "with ribs, front stair; paint A = roof")
def house_stilt_muong(A):
    # Wikipedia "Mường people" (https://en.wikipedia.org/wiki/M%C6%B0%E1%BB%9Dng_people), caption: "Mường Settlement with traditional houses
    # near Hòa Bình (2007)." Nothing about house form: stilt form follows the stilt-house article; sizes are modelling choices.
    rposts(A, (-3.2, -1.1, 1.1, 3.2), (-1.8, 1.8), 1.8, WOODB, 0.2)
    rbxy(A, 8.2, 0.22, 4.8, 0, 1.8, 0, WOODD)
    rbxy(A, 7.4, 1.9, 4.0, 0, 2.02, 0, "#a07a4c")
    rweave(A, 0, 2.03, 7.4, 2.02, 1.9, "#6a4a2a", 0.3)
    rdoor(A, 0, 2.02, 2.04, 0.9, 1.3)
    for x in (-2.4, 2.4):
        rwindow(A, x, 2.8, 2.04, 0.8, 0.7, "#3a2a1e", WOODD)
    rbxy(A, 8.0, 0.12, 1.2, 0, 1.9, 3.0, WOODD)
    rrail(A, -4.0, 4.0, 3.55, 1.95, 0.8, 0.6)
    rroof(A, 8.4, 5.2, 2.6, 3.9, "#7d4a35", 0.6, hp=True, tint=1)
    rribs(A, 7.0, 5.2, 2.6, 3.9, "#5a3226", 0.6, 0.45)
    rbxy(A, 3.6, 0.2, 0.3, 0, 6.42, 0, "#5a3226")
    rladder(A, -1.5, 4.2, 1.85)


@asset("house_trinh_tuong", RP, note="nhà trình tường Hà Nhì (Y Tý, Lào Cai): rammed-earth house 9 x 6 m, thick earth walls with small windows, "
       "thick thatched hip roof; paint A = earth wall")
def house_trinh_tuong(A):
    # Wikipedia "Hani people" (https://en.wikipedia.org/wiki/Hani_people): "Hani houses are usually two or three stories high, built with
    # bamboo, mud, stone and wood", and a section on Hani of Vietnam (Hà Nhì). The page does not mention rammed earth, thatch or the
    # mushroom roof: single storey, thick thatch hip roof and sizes are modelling choices.
    rbxy(A, 8.6, 2.6, 5.6, 0, 0, 0, "#ffffff", tint=1)
    for k in range(5):
        rbxy(A, 8.7, 0.05, 5.7, 0, 0.5 + k * 0.5, 0, "#9a7a5a")
    rdoor(A, 1.0, 0, 2.8, 0.9, 1.7)
    for x in (-3.0, -1.5, 3.2):
        rwindow(A, x, 1.4, 2.8, 0.4, 0.45, "#1e1610", "#6a5a46")
    rhip_thatch(A, 9.4, 6.4, 2.6, 2.6, 0.5, "#b89a52", "#7a6430")
    rbxy(A, 8.8, 0.3, 0.3, 0, 5.2, 0, "#7a6430")
    rbxy(A, 2.0, 0.12, 1.0, 1.0, 0, 3.4, "#9a948a")
    for k in range(3):  # drying maize cobs under the eave
        A.add(blob(0.2, 5, 3), "#e0b83a", M(-3.5 + k * 0.5, 2.2, 3.1))


@asset("house_ba_gian", RP, note="nhà ba gian Bắc Bộ: 3-bay brick house 9 x 5.4 m, tile roof with ribs and ridge, red-brick sân gạch yard + low wall; "
       "paint A = wall")
def house_ba_gian(A):
    # Wikipedia "Architecture of Vietnam" (https://en.wikipedia.org/wiki/Architecture_of_Vietnam): "In the North, people built wooden or
    # thatched houses." It does not name the 3-bay type: three bays, brick walls, tile roof and yard are modelling choices.
    rbxy(A, 9.0, 0.35, 5.4, 0, 0, 0, "#9a948a")
    rbxy(A, 8.4, 2.9, 4.8, 0, 0.35, 0, "#ffffff", tint=1)
    for x in (-2.8, 0, 2.8):
        rdoor(A, x, 0.35, 2.43, 1.6, 2.2, "#6a3a22", "#3a2210")
        rbxy(A, 0.04, 2.2, 0.1, x, 0.35, 2.48, "#3a2210")
    for x in (-1.4, 1.4):
        rwindow(A, x, 1.8, 2.43, 0.5, 0.6, "#2a1e14", "#6a3a22")
    rroof(A, 9.2, 5.8, 1.6, 3.25, "#a8512f", 0.5)
    rribs(A, 9.0, 5.8, 1.6, 3.25, "#7d3a22", 0.5, 0.3)
    rbxy(A, 9.4, 0.18, 0.3, 0, 4.7, 0, "#7d4a35")
    rbxy(A, 9.0, 0.06, 5.0, 0, 0, 5.2, "#b8603e")
    for k in range(8):
        rbxy(A, 9.0, 0.02, 0.04, 0, 0.06, 2.9 + k * 0.62, "#8a4028")
    rbxy(A, 9.0, 0.55, 0.2, 0, 0, 7.8, "#d8ccb0")
    rbxy(A, 1.6, 0.9, 0.3, 0, 0, 7.8, "#9a948a")


@asset("house_vuon_nambo", RP, note="nhà vườn Nam Bộ: wooden house 10 x 7 m with hip tile roof (ribs) and front veranda with columns, among fruit trees; "
       "paint A = roof")
def house_vuon_nambo(A):
    # Wikipedia "Architecture of Vietnam" (https://en.wikipedia.org/wiki/Architecture_of_Vietnam): captions "Traditional house in the south
    # of Vietnam" and "People in the Central and South regions built rường houses". No details: plan and roof are modelling choices.
    rbxy(A, 10.0, 0.5, 7.0, 0, 0, 0, "#9a948a")
    rbxy(A, 8.4, 2.8, 4.6, 0, 0.5, -0.8, "#a07a4c")
    for k in range(10):
        rbxy(A, 8.4, 0.03, 0.04, 0, 0.7 + k * 0.28, 1.53, "#6a4a2a")
    for x in (-3.6, -1.2, 1.2, 3.6):
        rcy(A, 0.13, 0.13, 2.7, x, 0.5, 2.6, "#6a4426", 6)
    rbxy(A, 8.8, 0.15, 1.8, 0, 3.15, 2.4, "#6a4426")
    rrail(A, -3.6, 3.6, 2.9, 0.5, 0.8, 0.6, "#6a4426")
    rroof(A, 10.0, 7.0, 2.4, 3.2, "#a8512f", 0.4, hp=True, tint=1)
    rribs(A, 8.0, 5.0, 2.0, 3.4, "#7d3a22", 0.4, 0.4)
    rbxy(A, 4.0, 0.2, 0.3, 0, 5.55, 0, "#7d4a35")
    rdoor(A, 0, 0.5, 1.54, 1.2, 2.0)
    for x in (-2.8, 2.8):
        rwindow(A, x, 1.2, 1.54, 0.9, 1.2, "#2a1e14", "#6a4426", "#3e6a68")
    rnd = random.Random(21)
    for x, z in ((-6.5, 1.0), (6.5, -1.0), (-6.5, -4.0), (7.0, 3.0)):
        A.add(cyl(0.12, 0.18, 1.4, 6), "#6b4f35", M(x, 0.7, z))
        A.add(blob(1.1, 6, 4), rnd.choice(["#3f7a3a", "#4a8a3c"]), M(x, 2.1, z, 0, 0, 0, 1, 0.9, 1))
        for _ in range(4):
            a = rnd.uniform(0, 6.28)
            A.add(blob(0.12, 4, 2), "#e8b830", M(x + sin(a) * 1.0, 1.9 + rnd.uniform(0, .5), z + cos(a) * 1.0))


@asset("house_floating", RP, note="nhà nổi / nhà bè (Châu Đốc, Mekong): 7 x 5 m floating house on blue drums, tôn roof with ribs, deck + rail, fish "
       "cage beside it; paint A = roof")
def house_floating(A):
    # No source verified: Wikipedia "Châu Đốc" and "Floating village" do not mention floating houses of the Mekong; layout is our own.
    for x in (-2.8, -1.0, 1.0, 2.8):
        for z in (-1.8, 0, 1.8):
            A.add(cyl(0.3, 0.3, 0.9, 8), "#2f5f9a", M(x, 0.2, z, 0, 0, pi / 2))
    rbxy(A, 7.0, 0.2, 5.0, 0, 0.5, 0, "#8a6a44")
    rbxy(A, 5.0, 2.0, 3.6, -0.6, 0.7, -0.4, "#9ab0b8")
    for k in range(10):
        rbxy(A, 0.04, 2.0, 0.04, -3.0 + k * 0.5, 0.7, 1.43, "#7a9098")
    rdoor(A, 0, 0.7, 1.43, 0.9, 1.5, "#4a3020")
    rwindow(A, -1.9, 1.5, 1.43, 0.8, 0.7, "#3a5a78", "#f0ece0")
    rroof(A, 5.6, 4.4, 1.0, 2.7, "#ffffff", 0.3, tint=1)
    rribs(A, 5.4, 4.4, 1.0, 2.7, "#8a8a90", 0.3, 0.3, x=-0.6)
    rrail(A, -3.3, 3.3, 2.35, 0.7, 0.7, 0.6)
    rbxy(A, 3.6, 0.5, 3.0, 5.4, 0.1, 0, "#9a8a60")
    rbxy(A, 3.4, 0.1, 2.8, 5.4, 0.6, 0, "#5a8aa0")
    for x, z in ((3.6, -1.5), (7.2, -1.5), (3.6, 1.5), (7.2, 1.5)):
        rbxy(A, 0.1, 0.8, 0.1, x, 0.1, z, WOODB)
    rbxy(A, 1.8, 0.12, 0.6, 3.6, 0.5, 0, "#8a6a44")  # plank between house and cage


@asset("choi_vit", RP, note="chòi canh vịt: small thatched hut 2.4 x 2 m on 4 stilts at the field edge, floor 1.2 m, short ladder")
def choi_vit(A):
    rposts(A, (-0.9, 0.9), (-0.8, 0.8), 1.2, WOODB, 0.12)
    rbxy(A, 2.2, 0.1, 2.0, 0, 1.2, 0, WOODD)
    for s in (-1, 1):
        rbxy(A, 0.06, 0.9, 1.8, s * 1.0, 1.3, 0, "#9a7448")
    rhip_thatch(A, 2.2, 2.2, 1.1, 2.2, 0.35, "#b89a52", "#7a6430")
    rladder(A, 0.4, 1.6, 1.2)


@asset("rap_cuoi", RP, note="rạp cưới: framed wedding tent 8 x 12 m, coloured fabric roof (paint A) with white valance (paint B... trim), rows "
       "of tables with chairs")
def rap_cuoi(A):
    for x in (-4, 4):
        for z in (-6, -2, 2, 6):
            rbxy(A, 0.1, 3.0, 0.1, x, 0, z, "#c8c8cc")
    A.add(gable(8.4, 12.4, 1.4, 0.3, y0=0), "#ffffff", M(0, 3.0, 0), tint=1)
    rbxy(A, 8.8, 0.3, 12.8, 0, 2.8, 0, "#ffffff", tint=2)
    for x in (-2.2, 2.2):
        for z in (-4.5, -1.5, 1.5, 4.5):
            rbxy(A, 1.2, 0.05, 1.2, x, 0.75, z, "#f4f0e8")
            rbxy(A, 0.1, 0.75, 0.1, x, 0, z, "#8a8a90")
            for dx, dz in ((-0.9, 0), (0.9, 0), (0, -0.9), (0, 0.9)):
                rbxy(A, 0.4, 0.45, 0.4, x + dx, 0, z + dz, "#b8a8c8")
    rbxy(A, 3.0, 0.4, 1.2, 0, 0, -6.4, "#c83a3a")  # stage


@asset("san_phoi_lua", RP, note="sân phơi lúa: 8 x 8 m concrete yard with golden rice raked in lines, one farmer with a rake (conical hat)")
def san_phoi_lua(A):
    rbxy(A, 8.0, 0.12, 8.0, 0, 0, 0, "#b8b2a4")
    for i in range(7):
        rbxy(A, 7.0, 0.12 + (i % 2) * 0.04, 0.5, 0, 0.12, -3.0 + i * 1.0, "#e0b83a" if i % 2 else "#d4a82e")
    A.add(capsule(0.17, 0.55, 6, 3), "#3a6a9a", M(3.4, 0.95, 3.3))
    A.add(blob(0.13, 5, 3), SKIN, M(3.4, 1.6, 3.3))
    A.add(cone(0.34, 0.2, 7), "#e8dcb4", M(3.4, 1.78, 3.3))
    A.add(box(0.04, 0.04, 1.6), WOODB, M(3.0, 1.0, 3.0, 0.5, 0, 0))
    A.add(box(0.5, 0.05, 0.05), WOODB, M(3.0, 0.2, 2.35))


# ---------------------------------------------------------------- crops --------------------------------------------
def rpatch(A, w=4.0, l=4.0, col="#8a6a4a"):
    rbxy(A, w, 0.08, l, 0, 0, 0, col)


@asset("crop_cassava", RP, note="sắn: ~4 x 4 m patch of 9 cassava plants (woody stems, palmate leaf fans), ~1.8 m")
def crop_cassava(A):
    rpatch(A, 4, 4, "#9a7a52")
    rnd = random.Random(10)
    for i in range(9):
        x, z = (i % 3 - 1) * 1.2 + rnd.uniform(-.1, .1), (i // 3 - 1) * 1.2 + rnd.uniform(-.1, .1)
        A.add(cyl(0.03, 0.05, 1.5, 5), "#8a6a50", M(x, 0.8, z))
        for k in range(5):
            a = 2 * pi * k / 5
            A.add(blob(0.3, 5, 3), "#5aa045" if k % 2 else "#4a8e3c", M(x + 0.35 * cos(a), 1.55, z + 0.35 * sin(a), 0, 0, 0, 1, 0.35, 0.7))


def _maize(A, ripe):
    rpatch(A, 4, 4, "#8a6a4a")
    rnd = random.Random(11 + ripe)
    for i in range(9):
        x, z = (i % 3 - 1) * 1.2 + rnd.uniform(-.1, .1), (i // 3 - 1) * 1.2 + rnd.uniform(-.1, .1)
        h = 2.1 if ripe else 0.9
        A.add(cyl(0.025, 0.035, h, 5), "#c9b27a" if ripe else "#6aa64c", M(x, h / 2, z))
        for k in range(4):
            rleaf(A, x, 0.35 + h * 0.2 * k, z, 0.9 if ripe else 0.6, k * 1.7 + i, 0.5, "#b8a064" if ripe else "#5f9a45", 0.18)
        if ripe:
            A.add(cone(0.06, 0.32, 5), "#d9c07a", M(x + 0.08, 1.3, z, 0, 0, -0.25))
            A.add(box(0.05, 0.25, 0.04), "#e8d890", M(x, 2.1, z))  # tassel


@asset("crop_maize", RP, note="ngô non: ~4 x 4 m patch of 9 young green maize plants ~0.9 m")
def crop_maize(A):
    _maize(A, 0)


@asset("crop_maize_ripe", RP, note="ngô chín: ~4 x 4 m patch of 9 tall (2.1 m) dry maize plants with cobs and tassels")
def crop_maize_ripe(A):
    _maize(A, 1)


def _rg_tree(A, x, z, kind, fruit, rnd):
    """kind: mango (tall, wide dark crown), longan (dense round crown), citrus (short, compact)."""
    th, cr, cols = {"mango": (1.5, 0.8, ["#2f6a32", "#3a7a38", "#2a5e2e"]), "longan": (1.1, 0.65, ["#4a8a3c", "#5a9a44", "#3f7a3a"]),
                    "citrus": (0.8, 0.5, ["#4f9a3c", "#5aa845", "#3f8a38"])}[kind]
    A.add(cyl(0.07, 0.11, th, 5), "#6b4f35", M(x, th / 2, z))
    top = th + cr * 0.6
    for k in range(4):
        a = k * 1.6 + x
        A.add(blob(cr * (0.8 if k else 1.0), 6, 4), cols[k % 3], M(x + sin(a) * cr * 0.55 * (k > 0), top + 0.25 * (k % 2), z + cos(a) * cr * 0.55 * (k > 0), 0, 0, 0, 1, 0.85, 1))
    for _ in range(7):
        a = rnd.uniform(0, 6.28)
        A.add(blob(0.1, 4, 2), fruit, M(x + sin(a) * cr * 1.0, top - 0.1 + rnd.uniform(0, .5), z + cos(a) * cr * 1.0))


def _orchard(A, fruit, kinds):
    rpatch(A, 5.0, 4.4, "#8a7a52")
    rnd = random.Random(13)
    pos = [(-1.7, -1.3), (0, -1.3), (1.7, -1.3), (-0.85, 0.9), (0.85, 0.9), (2.2, 1.1)][:6]
    for i, (x, z) in enumerate(pos):
        _rg_tree(A, x + rnd.uniform(-.1, .1), z, kinds[i % len(kinds)], fruit, rnd)
    for k in range(5):  # a grass strip between the rows
        rbxy(A, 4.6, 0.02, 0.18, 0, 0.08, -0.2 + 0.0 * k, "#6a9a48") if k == 0 else None


def _dragon(A):
    rpatch(A, 4, 4, "#8a7a52")
    for x, z in ((-1.1, -1.1), (1.1, -1.1), (-1.1, 1.1), (1.1, 1.1)):
        A.add(box(0.2, 1.8, 0.2), "#b8b2a4", M(x, 0.9, z))
        for k in range(7):
            a = k * 0.9
            A.add(capsule(0.06, 0.55, 5, 2), "#4f9a4a", M(x + 0.3 * cos(a), 1.8 + 0.25 * (k % 2) - 0.2 * (k > 4), z + 0.3 * sin(a), 0, 0, 0.5 + 0.15 * k))
        A.add(blob(0.55, 6, 4), "#4f9a4a", M(x, 1.95, z, 0, 0, 0, 1, 0.45, 1))
        for k in range(3):
            A.add(blob(0.1, 5, 3), "#e0306a", M(x + 0.4 * cos(k * 2.1), 1.65, z + 0.4 * sin(k * 2.1), 0, 0, 0, 1, 1.3, 1))


@asset("crop_fruit_orchard", RP, note="vườn cây ăn trái (orange variant): 6 fruit trees in two rows (mango, longan, citrus crowns) with orange fruit, 5 x 4.4 m")
def crop_fruit_orchard(A):
    _orchard(A, "#e8902a", ("citrus", "mango", "longan"))


@asset("crop_fruit_orchard_red", RP, note="vườn cây ăn trái (red variant): 6 trees in two rows (longan, mango, citrus crowns) with red fruit (lychee/mận style)")
def crop_fruit_orchard_red(A):
    _orchard(A, "#c4302b", ("longan", "citrus", "mango"))


@asset("crop_fruit_orchard_yellow", RP, note="vườn cây ăn trái (yellow variant): 6 trees in two rows (mango, citrus, longan crowns) with yellow fruit")
def crop_fruit_orchard_yellow(A):
    _orchard(A, "#d9d24a", ("mango", "longan", "citrus"))


@asset("crop_dragonfruit", RP, note="thanh long: 4 concrete posts 1.8 m with a crown of cactus stems and pink fruit, Bình Thuận / Long An")
def crop_dragonfruit(A):
    _dragon(A)



@asset("crop_vegetables", RP, note="rau: three raised beds ~4 x 1 m with rows of leafy greens (3 shades)")
def crop_vegetables(A):
    for i, c in enumerate(["#4f9a3c", "#7ab648", "#3f8a3a"]):
        z = -1.4 + i * 1.4
        rbxy(A, 4.2, 0.2, 1.0, 0, 0, z, "#8a6a4a")
        for k in range(8):
            A.add(blob(0.2, 5, 3), c, M(-1.75 + 0.5 * k, 0.32, z, 0, k, 0, 1, 0.8, 1))
            A.add(blob(0.14, 5, 3), c, M(-1.75 + 0.5 * k + 0.12, 0.38, z + 0.2, 0, 0, 0, 1, 0.8, 1))


@asset("crop_fields_gold", RP, note="lúa chín: four stepped terraces of ripe golden rice, ~6 x 5 m, rising away from the viewer")
def crop_fields_gold(A):
    cols = ["#d9b43a", "#c9a232", "#e0c24a"]
    for i in range(4):
        w = 6.0 - i * 0.9
        z = -1.8 + i * 1.3
        rbxy(A, w, 0.3, 1.6, 0, i * 0.55, z, "#8a7a4a")
        rbxy(A, w - 0.3, 0.22, 1.3, 0, i * 0.55 + 0.3, z, cols[i % 3])
        for k in range(int(w / 0.5) - 1):
            A.add(cone(0.18, 0.5, 4), "#d9b43a", M(-w / 2 + 0.5 + 0.5 * k, i * 0.55 + 0.77, z, 0, k, 0, 1, 1, 0.7))


@asset("crop_pepper", RP, note="hồ tiêu: a row of 4 pepper vines climbing 3.5 m poles, dark green foliage, Tây Nguyên / Gia Lai")
def crop_pepper(A):
    rbxy(A, 4.4, 0.08, 1.6, 0, 0, 0, "#8a6a4a")
    for i in range(4):
        x = -1.6 + i * 1.07
        A.add(box(0.2, 3.5, 0.2), "#9a948a", M(x, 1.75, 0))
        A.add(cyl(0.3, 0.2, 3.0, 6), "#2f6a30", M(x, 1.9, 0))
        for k in range(5):
            A.add(blob(0.3, 5, 3), "#3a7a38", M(x + 0.15 * sin(k * 2.3), 0.9 + k * 0.5, 0.15 * cos(k * 2.3), 0, 0, 0, 1, 0.9, 1))


# ---------------------------------------------------------------- fires --------------------------------------------
def _tongue(A, x, z, h, r, yaw, curl, y=0.08):
    """A curling flame of 3 stacked teardrops: yellow core at the base, orange middle, red tip, each bent further."""
    px, py = x, y
    for rs, hs, col in ((1.0, 0.42, "#ffd83a"), (0.78, 0.38, "#ff8a1a"), (0.5, 0.34, "#ff3a10")):
        H, rr = h * hs, r * rs
        A.add(lathe([(0.0, 0.0), (rr, H * 0.3), (rr * 0.8, H * 0.7), (0.0, H * 1.25)], 5), col, M(px, py, z, 0, yaw, -curl * 0.0 + 0))
        px += sin(curl) * H * 0.5 * cos(yaw)
        py += H * 0.5
        curl *= 1.6


def _bed(A, rnd, rad, n):
    rcy(A, rad, rad * 1.1, 0.06, 0, 0, 0, "#2a2622", 9)  # burnt patch
    for _ in range(n):
        a, d = rnd.uniform(0, 6.28), rnd.uniform(0, rad * 0.8)
        A.add(blob(rnd.uniform(0.07, 0.14), 4, 2), rnd.choice(["#ff6a1a", "#ff4a10", "#ffb02a"]), M(sin(a) * d, 0.1, cos(a) * d, 0, 0, 0, 1, 0.6, 1))


@asset("fx_fire_a", RP, note="lửa A: burning field, 4 curling flame tongues (yellow core, orange, red tips) over glowing embers and a burnt patch, ~1.5 m")
def fx_fire_a(A):
    rnd = random.Random(1)
    _bed(A, rnd, 0.9, 6)
    for x, z, h, r, yaw, c in ((0, 0, 1.4, 0.3, 0.3, 0.5), (0.45, 0.2, 0.95, 0.23, 2.0, -0.6), (-0.4, 0.15, 1.05, 0.24, 4.0, 0.7), (0.05, -0.5, 0.8, 0.2, 1.0, -0.4)):
        _tongue(A, x, z, h, r, yaw, c)


@asset("fx_fire_b", RP, note="lửa B: forest fire, one tall column of flame ~2 m with a bent tip and 4 small tongues around, embers and char")
def fx_fire_b(A):
    rnd = random.Random(2)
    _bed(A, rnd, 0.8, 5)
    _tongue(A, 0, 0, 2.0, 0.38, 0.8, 0.9)
    for k in range(4):
        a = k * 1.57 + 0.4
        _tongue(A, sin(a) * 0.55, cos(a) * 0.55, 0.7 + 0.15 * (k % 2), 0.17, a, 0.5 * (-1) ** k)


@asset("fx_fire_c", RP, note="lửa C: stubble/grass fire, a low line of 7 small flickering flames ~0.9 m over a long burnt strip with embers")
def fx_fire_c(A):
    rnd = random.Random(3)
    rbxy(A, 3.2, 0.06, 1.2, 0, 0, 0, "#2a2622")
    for _ in range(5):
        A.add(blob(rnd.uniform(0.06, 0.12), 4, 2), rnd.choice(["#ff6a1a", "#ff4a10", "#ffb02a"]), M(rnd.uniform(-1.5, 1.5), 0.08, rnd.uniform(-0.5, 0.5), 0, 0, 0, 1, 0.6, 1))
    for i in range(7):
        _tongue(A, -1.4 + i * 0.47, rnd.uniform(-0.25, 0.25), rnd.uniform(0.55, 0.95), 0.15, rnd.uniform(0, 6), rnd.uniform(-0.7, 0.7))



# ---------------------------------------------------------------- life metadata ------------------------------------
def _rg_life(name, cls, regions, where, sticker, months=None, **kw):
    LIFE[name] = {"cls": cls, "regions": regions, "where": where, "months": months, "hours": None, "weather": None,
                  "group": None, "share": kw.get("share", 0.3), "sticker": sticker}


NM, HL, CC, RR, SE, MK = "north_mountains", "highlands", "central_coast", "red_river", "south_east", "mekong"
_rg_life("house_stilt_muong", "building", [NM], ["village", "highland"], None)
_rg_life("house_trinh_tuong", "building", [NM], ["highland", "village"], None, share=0.1)
_rg_life("house_ba_gian", "building", [RR], ["village"], None, share=0.4)
_rg_life("house_vuon_nambo", "building", [MK, SE], ["village"], None)
_rg_life("house_floating", "building", [MK], ["river", "port"], None, share=0.15)
_rg_life("choi_vit", "building", [MK, RR], ["field", "wetland"], None, months=[5, 6, 7, 8, 9, 10], share=0.2)
_rg_life("rap_cuoi", "building", None, ["village", "town"], None, months=[1, 2, 10, 11, 12], share=0.1)
_rg_life("san_phoi_lua", "building", [RR, MK], ["village", "field"], None, months=[5, 6, 10, 11], share=0.2)
_rg_life("house_stilt", "building", [NM], ["village", "highland"], ["r", "stilt", 0])
_rg_life("house_stilt_long", "building", [HL], ["village", "highland"], ["r", "stilt", 1])
_rg_life("house_rong", "building", [HL], ["village", "highland"], ["r", "rong", 0], share=0.1)
_rg_life("house_ruong", "building", [CC], ["village", "town"], ["r", "ruong", 0], share=0.1)
_rg_life("house_phoco", "building", [CC], ["town", "city"], ["r", "phoco", 0], share=0.15)
_rg_life("house_phoco_hn", "building", [RR], ["city"], ["r", "phoco", 1], share=0.2)
_rg_life("house_cap4", "building", None, ["village", "town"], None, share=0.5)
_rg_life("house_tube_new", "building", None, ["city", "town"], None, share=0.4)
_rg_life("house_mekong", "building", [MK], ["river", "village"], None, share=0.3)
_rg_life("house_hmong", "building", [NM], ["highland", "village"], None, share=0.2)
_rg_life("crop_cassava", "plant", [HL, SE, CC], ["field"], ["n", "cassava", 0], months=[3, 4, 5, 6, 7, 8, 9, 10, 11])
_rg_life("crop_maize", "plant", [NM, HL, CC], ["field", "highland"], ["n", "maize", 0], months=[3, 4, 5, 6])
_rg_life("crop_maize_ripe", "plant", [NM, HL, CC], ["field", "highland"], ["n", "maize", 1], months=[7, 8, 9, 10])
_rg_life("crop_fruit_orchard", "plant", [MK, SE], ["field", "village"], ["n", "tropical_fruit", 0], months=[4, 5, 6, 7, 8])
_rg_life("crop_fruit_orchard_red", "plant", [MK, SE, RR], ["field", "village"], ["n", "tropical_fruit", 1], months=[5, 6, 7])
_rg_life("crop_fruit_orchard_yellow", "plant", [MK, SE], ["field", "village"], ["n", "tropical_fruit", 2], months=[3, 4, 5, 6])
_rg_life("crop_dragonfruit", "plant", [SE, MK], ["field"], None, months=[5, 6, 7, 8, 9, 10])
_rg_life("crop_vegetables", "plant", None, ["field", "village", "town"], ["n", "vegetables", 0])
_rg_life("crop_fields_gold", "plant", [RR, MK, NM], ["field"], ["n", "fields_gold", 0], months=[5, 6, 10, 11])
_rg_life("crop_pepper", "plant", [HL, SE], ["plantation", "field", "highland"], None)
for _i, _n in enumerate(("fx_fire_a", "fx_fire_b", "fx_fire_c")):
    _rg_life(_n, "prop", None, ["field", "forest"], ["n", "fire", _i], months=[1, 2, 3, 4, 5, 10, 11, 12])


# paints: instance paint pairs [A, B], first = default (tinted parts render white without one)
_ROOF = [["#a8512f", "#a8512f"], ["#6a6a6a", "#6a6a6a"], ["#8a3a2a", "#8a3a2a"]]
_THATCH = [["#c9a65a", "#c9a65a"], ["#a88a52", "#a88a52"], ["#7a6a40", "#7a6a40"]]
_WALL = [["#e6d9bd", "#4f7a3a"], ["#e8c84a", "#a8512f"], ["#d8e0e8", "#2f6a9a"], ["#e8b8a8", "#6a6a6a"]]
for _n, _p in (("house_stilt", _THATCH), ("house_stilt_long", _THATCH), ("house_stilt_muong", _ROOF), ("house_ruong", [["#4f4440", "#4f4440"], ["#6a4a3a", "#6a4a3a"]]),
               ("house_phoco", [["#e2b13c", "#e2b13c"], ["#efe4c2", "#efe4c2"], ["#d99a2e", "#d99a2e"]]),
               ("house_phoco_hn", [["#e2b13c", "#e2b13c"], ["#d8c8a0", "#d8c8a0"], ["#c8a888", "#c8a888"]]),
               ("house_cap4", _WALL), ("house_tube_new", [["#e8c84a", "#2f6a9a"], ["#d8e0e8", "#d3262a"], ["#e8b8a8", "#4f7a3a"], ["#cfe0c0", "#e8902a"]]),
               ("house_hmong", [["#a88a62", "#a88a62"], ["#8a6a48", "#8a6a48"]]), ("house_trinh_tuong", [["#a88a62", "#a88a62"], ["#8a6a48", "#8a6a48"]]),
               ("house_ba_gian", [["#e6d9bd", "#e6d9bd"], ["#d8c8a0", "#d8c8a0"], ["#c8c0b0", "#c8c0b0"]]),
               ("house_vuon_nambo", _ROOF), ("house_floating", [["#9a9a9a", "#9a9a9a"], ["#a8512f", "#a8512f"], ["#3a7a9a", "#3a7a9a"]]),
               ("rap_cuoi", [["#d3262a", "#f4f0e8"], ["#2f6a9a", "#f4f0e8"], ["#e8902a", "#f4f0e8"], ["#8a4a9a", "#f4f0e8"]])):
    LIFE[_n]["paints"] = _p
