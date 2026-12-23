# Part "service" (pack service): the places a player goes back to: the commune health station, the ward police post and
# the phở shop, true size, each with a walkable ground floor. Origin = the middle of the front doorway on the ground, the
# yard and the street toward +z. Executed inside vnkit_d.py's namespace (the regional part's _rt, _rm, _r_* helpers too).
# After photographs (Wikimedia Commons): Trạm Y tế xã Sơn Trung (CC BY-SA 3.0) and xã Minh Tân (CC BY-SA 4.0), Công an
# phường Cửa Nam (CC0) and phường Ba Đồn (CC BY-SA 3.0), a phở shop on phố Nguyễn Lương Bằng, Hải Dương (CC BY-SA 4.0); shapes only, no photograph is used.
# SERVICE[name] goes to the kit.json entry:
#   windows [[x, y, z, w, h, ry]…] (panes lit at night, _sv_win), signs [{at: [x, y, z], ry?, size: [w, h], bg, frame?, mark?, lines: [[text, colour, share of the height]…]}] (the game
#         writes them, social/hubs3d.js: the boards here are blank), solid [[x0, z0, x1, z1]…] wall lines (m), flag [x, z,
#         pole height], steam [x, y, z]. The ground each takes and the parking bay: hubs3d.js PLACES.
SV = "service"
MINT, MINTD, CREAM, OCHRE, TRIMW = "#a9dcc6", "#6fb79c", "#e9d6a0", "#ecd08a", "#f3f1ea"


def _sv_wall(A, x0, z0, x1, z1, y0, h, col, holes=(), band="son_ngoai_that", sheet="modern", t=0.2):
    """A wall along x or z with openings [(from, to, sill, head)] metres along it: the boxes round them."""
    alongx = abs(x1 - x0) >= abs(z1 - z0)
    a, b = (min(x0, x1), max(x0, x1)) if alongx else (min(z0, z1), max(z0, z1))

    def bx(u0, u1, v0, v1):
        if u1 - u0 < 0.01 or v1 - v0 < 0.01:
            return
        c = (u0 + u1) / 2
        w, l, x, z = (u1 - u0, t, c, z0) if alongx else (t, u1 - u0, x0, c)  # noqa: E741
        _rt(A, w, v1 - v0, l, x, y0 + v0, z, col, band, sheet)
    at = a
    for u0, u1, v0, v1 in sorted(holes):
        bx(at, u0, 0, h)
        bx(u0, u1, 0, v0)
        bx(u0, u1, v1, h)
        at = u1
    bx(at, b, 0, h)


def _sv_floor(A, x0, x1, z0, z1, y, col, band, sheet, row):
    """Paving laid in rows as deep as the texture band, so the tiles keep their size (one box would stretch it)."""
    n = max(1, round((z1 - z0) / row))
    d = (z1 - z0) / n
    for k in range(n):
        _rt(A, x1 - x0, 0.03, d, (x0 + x1) / 2, y - 0.03, z0 + (k + 0.5) * d, col, band, sheet)


def _sv_lit(A, x, y0, z, w, h, ry=0.0):
    """The game lights this pane at night (SERVICE windows)."""
    SERVICE[A.name].setdefault("windows", []).append([round(v, 3) for v in (x, y0 + h / 2, z, w, h, ry)])


def _sv_win(A, x, y0, z, w, h, ry=0.0, bars=False, frame="alu", lit=True):
    """An aluminium sliding window with a sill and, if bars, a painted steel grille; lit: the game lights it at night."""
    m = M(x, y0, z, 0, ry, 0)
    A.add(box(w, h, 0.03), "#4f6f80", m @ M(0, h / 2, -0.03), rough=0.08, metal=0.1)
    if lit:
        _sv_lit(A, x, y0, z, w, h, ry)
    for dx in (-w / 2, 0, w / 2):
        A.add(box(0.05, h, 0.07), frame, m @ M(dx, h / 2, 0))
    for dy in (0, h * 0.72, h):
        A.add(box(w + 0.05, 0.05, 0.07), frame, m @ M(0, dy, 0))
    A.add(box(w + 0.24, 0.07, 0.2), TRIMW, m @ M(0, -0.06, 0.06), bev=0.01)
    A.add(box(w + 0.30, 0.09, 0.42), TRIMW, m @ M(0, h + 0.14, 0.16), bev=0.01)
    if bars:
        for k in range(1, int(w / 0.14)):
            A.add(box(0.014, h, 0.014), "#d8dcde", m @ M(-w / 2 + k * 0.14, h / 2, 0.08))
        for dy in (0.12, h / 2, h - 0.12):
            A.add(box(w, 0.025, 0.02), "#d8dcde", m @ M(0, dy, 0.08))


def _sv_pillar(A, x, z, h, col, w=0.46):
    _rt(A, w, h, w, x, 0, z, col, "son_ngoai_that", "modern", bev=0.012)
    for y in (0.45, 0.95, 1.45, 1.95):
        if y < h - 0.4:
            _rm(A, w + 0.012, 0.025, w + 0.012, x, y, z, "#8d7c58")
    _rt(A, w + 0.14, 0.10, w + 0.14, x, h, z, col, "phao_chi_cornice", "indochine", bev=0.012)
    _rt(A, w + 0.22, 0.07, w + 0.22, x, h + 0.10, z, col, "phao_chi_cornice", "indochine", bev=0.012)


def _sv_fence(A, x0, z0, x1, z1, col, h=1.0, base=0.55, bar="#3f6f5a"):
    """A masonry kerb wall with a railing of square bars and spear heads."""
    L, ry = hypot(x1 - x0, z1 - z0), -atan2(z1 - z0, x1 - x0)
    m = M((x0 + x1) / 2, 0, (z0 + z1) / 2, 0, ry, 0)
    A.add_trim(box(L, base, 0.2), col, {"band": "son_ngoai_that", "sheet": "modern"}, m @ M(0, base / 2, 0))
    A.add(box(L, 0.05, 0.26), TRIMW, m @ M(0, base + 0.025, 0), bev=0.008)
    n = max(2, int(L / 0.14))
    for k in range(n + 1):
        dx = -L / 2 + L * k / n
        A.add(box(0.018, h, 0.018), bar, m @ M(dx, base + 0.05 + h / 2, 0))
        A.add(cone(0.02, 0.07, 4), bar, m @ M(dx, base + 0.08 + h, 0))
    for y in (0.16, h - 0.1):
        A.add(box(L, 0.03, 0.03), bar, m @ M(0, base + 0.05 + y, 0))


def _sv_leaf(A, x, z, w, h, ry, cross=False, bar="#d3d8da"):
    """One steel gate leaf hinged at (x, z), closed along +x, turned by ry."""
    m = M(x, 0.08, z, 0, ry, 0)
    for dx in (0.02, w):
        A.add(box(0.05, h, 0.05), bar, m @ M(dx, h / 2, 0))
    for y in (0.03, h * 0.38, h):
        A.add(box(w, 0.05, 0.04), bar, m @ M(w / 2, y, 0))
    A.add(box(w - 0.05, h * 0.34, 0.012), bar, m @ M(w / 2, h * 0.2, 0))
    for k in range(1, int(w / 0.12)):
        A.add(box(0.016, h * 0.62, 0.016), bar, m @ M(k * 0.12, h * 0.69, 0))
    if cross:
        A.add(box(0.40, 0.13, 0.03), "#d42a2a", m @ M(w / 2, h * 0.66, 0.02))
        A.add(box(0.13, 0.40, 0.034), "#d42a2a", m @ M(w / 2, h * 0.66, 0.02))


def _sv_tube(A, x, y, z, w=1.2, ry=0.0):
    """A ceiling fluorescent batten (lit at night)."""
    A.add(box(w + 0.05, 0.04, 0.09), "#e9ecec", M(x, y + 0.03, z, 0, ry, 0))
    A.add(cyl(0.02, 0.02, w, 6), "glass_lamp", M(x, y - 0.012, z, 0, ry, pi / 2) if not ry else M(x, y - 0.012, z, pi / 2, 0, 0))


def _sv_fan(A, x, y, z):
    A.add(cyl(0.012, 0.012, 0.42, 5), "#e9ecec", M(x, y - 0.21, z))
    A.add(cyl(0.10, 0.12, 0.09, 10), "#e9ecec", M(x, y - 0.46, z))
    for k in range(3):
        A.add(box(0.12, 0.012, 0.56), "#dfe4e4", M(x, y - 0.47, z, 0, k * 2 * pi / 3, 0) @ M(0, 0, 0.38, 0, 0, 0.12))


def _sv_ac(A, x, y, z, ry=0.0):
    m = M(x, y, z, 0, ry, 0)
    A.add(box(0.80, 0.54, 0.28), "#e2e3df", m @ M(0, 0.27, 0.14), bev=0.012, rough=0.5)
    A.add(cyl(0.21, 0.21, 0.02, 14), "#3a3d40", m @ M(-0.12, 0.27, 0.285, pi / 2, 0, 0))
    for r in (0.07, 0.14, 0.20):
        A.add(lathe([(r, 0), (r + 0.012, 0), (r + 0.012, 0.012), (r, 0.012), (r, 0)], 14), "#c9cbc7", m @ M(-0.12, 0.27, 0.29, pi / 2, 0, 0))
    for dx in (-0.28, 0.28):
        A.add(box(0.03, 0.03, 0.34), "steel_dark", m @ M(dx, -0.02, 0.17))


def _sv_pot(A, x, z, r=0.24, h=0.42, tall=0.8, col="#d9d6cc", seed=1):
    """A glazed pot with a leafy shrub: blades fanned round a stem."""
    import random
    rnd = random.Random(seed)
    A.add(lathe([(r * 0.62, 0), (r * 0.98, h * 0.7), (r * 1.06, h * 0.92), (r * 1.06, h), (r * 0.9, h), (0, h * 0.94)], 14), col, M(x, 0.03, z), rough=0.35)
    for k in range(26):
        L = tall * rnd.uniform(0.55, 1.0)
        A.add(loft([[(-0.008, 0, 0), (0.008, 0, 0), (0, 0.006, 0)], [(-0.045, L * 0.28, L * 0.55), (0.045, L * 0.28, L * 0.55), (0, L * 0.28 + 0.012, L * 0.55)],
                    [(-0.004, L * 0.12, L), (0.004, L * 0.12, L), (0, L * 0.12 + 0.004, L)]]), rnd.choice(["#3f7a3a", "#4f8a3e", "#35682f", "#5e9a48"]),
              M(x, h + rnd.uniform(0.0, tall * 0.55), z, -rnd.uniform(0.2, 1.1), 0, 0) if k == 0 else M(x, h + rnd.uniform(0.0, tall * 0.55), z, 0, k * 2.4, 0) @ M(0, 0, 0, -rnd.uniform(0.1, 0.9), 0, 0), rough=0.45)


def _sv_table(A, x, z, w=1.15, l=0.68, H=0.72, col="#a8602e"):  # noqa: E741
    _rt(A, w, 0.045, l, x, H - 0.045, z, col, "go_lim", "heritage", bev=0.008)
    for sx in (-1, 1):
        for sz in (-1, 1):
            _rm(A, 0.05, H - 0.045, 0.05, x + sx * (w / 2 - 0.07), 0.04, z + sz * (l / 2 - 0.07), "#7a4522")
    _rm(A, w - 0.16, 0.06, l - 0.14, x, H - 0.11, z, "#7a4522")


def _sv_condiments(A, x, y, z):
    A.add(cyl(0.035, 0.04, 0.15, 10), "#c8302a", M(x, y + 0.075, z), rough=0.3)
    A.add(cone(0.02, 0.06, 8), "#c8302a", M(x, y + 0.18, z), rough=0.3)
    A.add(cyl(0.03, 0.03, 0.17, 10), "#d9822a", M(x + 0.09, y + 0.085, z + 0.02), rough=0.25)
    A.add(cyl(0.045, 0.04, 0.12, 10), "steel", M(x - 0.10, y + 0.06, z))
    for k in range(9):
        A.add(box(0.006, 0.23, 0.006), "#c9a068", M(x - 0.10 + 0.02 * cos(k * 2.2), y + 0.15, z + 0.02 * sin(k * 2.2), 0.09 * sin(k), 0, 0.09 * cos(k)))
    A.add(lathe([(0.03, 0), (0.075, 0.035), (0.07, 0.04), (0, 0.02)], 12), "ceramic_white", M(x + 0.02, y, z - 0.13))
    for k in range(4):
        A.add(blob(0.018, 6, 4), "#7ea83a", M(x + 0.02 + 0.025 * cos(k * 1.6), y + 0.04, z - 0.13 + 0.025 * sin(k * 1.6)))


def _sv_bowl(A, x, y, z, full=True):
    A.add(lathe([(0.045, 0), (0.05, 0.012), (0.105, 0.075), (0.102, 0.082), (0.095, 0.072), (0, 0.055)], 16), "ceramic_white", M(x, y, z))
    if full:
        A.add(cyl(0.094, 0.09, 0.012, 16), "#a87a42", M(x, y + 0.066, z), rough=0.12)
        for k in range(7):
            A.add(box(0.05, 0.006, 0.012), ["#eee7d6", "#8a4f3a", "#4f8a3e"][k % 3], M(x + 0.045 * cos(k * 2.4), y + 0.076, z + 0.045 * sin(k * 2.4), 0, k * 1.3, 0))


# --- Trạm y tế --------------------------------------------------------------------------------------------------------
@asset("svc_clinic", SV, wear=0.10, note="trạm y tế phường: a two-storey health station 12.4 x 8 m, mint-green walls, two hipped wings of red tile either side of a "
       "glazed upper gallery, a round pediment with the red cross, a walkable reception with an examination bay, a brick yard, a railing and a gate under a "
       "blank name board, a bay for the ambulance; origin at the front door, the street toward +z")
def svc_clinic(A):
    F1, F2, Z0, ZF = 3.45, 3.35, -6.6, 1.4  # storeys, back wall, the wings' front
    top = F1 + F2
    _rt(A, 14.4, 0.60, 15.0, 0, -0.61, 0.7, "#b9b2a4", "son_ngoai_that", "modern")  # the fill under the yard
    _sv_floor(A, -7.2, 7.2, ZF, 8.2, 0.02, "#e9ddd4", "gach_bat_trang", "heritage", 1.2)
    _sv_floor(A, -6.05, 6.05, Z0, ZF, 0.05, "#dfe6e2", "gach_op_granite", "modern", 1.2)
    # ground floor: the hall (6 x 6.4 m) open to an examination room in the right wing; the left wing is closed
    _sv_wall(A, -6.2, Z0, 6.2, Z0, 0.04, top, MINT, holes=[(-2.2, -1.0, 1.0, 2.3), (1.0, 2.2, 1.0, 2.3)])
    for x in (-1.6, 1.6):
        _sv_win(A, x, 1.04, Z0 + 0.02, 1.2, 1.3, ry=pi, bars=True)
    for sx in (-1, 1):
        _sv_wall(A, sx * 6.2, Z0, sx * 6.2, ZF, 0.04, top, MINT, holes=[(-3.2, -1.8, 1.0, 2.3)])
        _sv_win(A, sx * 6.22, 1.04, -2.5, 1.4, 1.3, ry=sx * pi / 2, bars=True)
        _sv_win(A, sx * 6.32, F1 + 1.0, -2.5, 1.4, 1.35, ry=sx * pi / 2, lit=False)
        _sv_wall(A, sx * 3.0, ZF, sx * 6.2, ZF, 0.04, top, MINT, holes=[(sx * 4.6 - 0.75, sx * 4.6 + 0.75, 0.95, 2.35)])
        _sv_win(A, sx * 4.6, 0.99, ZF + 0.03, 1.5, 1.4, bars=True)
        _sv_win(A, sx * 4.6, F1 + 0.95, ZF + 0.12, 1.5, 1.5, lit=sx > 0)
        _rt(A, 3.3, 0.10, 0.06, sx * 4.6, 0.62, ZF + 0.11, MINTD, "son_ngoai_that", "modern")
        for px in (3.0, 6.2):  # the darker corner bands of the wings
            _rt(A, 0.42, top, 0.05, sx * (px + (0.16 if px < 4 else -0.16)), 0.04, ZF + 0.11, MINTD, "son_ngoai_that", "modern")
    _sv_wall(A, -3.0, Z0, -3.0, ZF, 0.04, F1, "#eef3ee", holes=[(-1.9, -1.0, 0, 2.1)])
    _r_door(A, -3.02, 0.04, -1.45, 0.05, 0.05)
    _rm(A, 0.05, 2.06, 0.88, -3.0, 0.04, -1.45, "#a9b3b0")
    _sv_wall(A, 3.0, Z0, 3.0, ZF, 0.04, F1, "#eef3ee", holes=[(-5.4, -0.6, 0, 2.5)])
    _sv_wall(A, -3.0, 0, 3.0, 0, 0.04, F1, "#b98672", holes=[(-2.75, -1.75, 0.95, 2.35), (-1.45, 1.45, 0, 2.55), (1.75, 2.75, 0.95, 2.35)], t=0.16)
    for x in (-2.25, 2.25):
        _sv_win(A, x, 0.99, 0.02, 1.0, 1.4, bars=True)
    for sx in (-1, 1):  # the folding steel doors, pushed open
        for k in range(7):
            _rm(A, 0.02, 2.45, 0.14, sx * (1.42 - k * 0.045), 0.05, 0.12, "#c9ced0")
    # interior skirting and the lower wall painted green, as in every health station
    for x, w in ((-2.2, 1.5), (2.2, 1.5)):
        _rt(A, w, 1.2, 0.02, x, 0.05, -0.09, "#8fcbb0", "son_ngoai_that", "modern")
    _rt(A, 12.0, 1.2, 0.02, 0, 0.05, Z0 + 0.12, "#8fcbb0", "son_ngoai_that", "modern")
    _rt(A, 12.4, 0.16, 8.0, 0, F1 - 0.02, -2.6, TRIMW, "son_ngoai_that", "modern")  # the slab: the hall's ceiling
    # first floor: the glazed gallery between the wings
    _rt(A, 6.0, 0.85, 0.14, 0, F1 + 0.14, 0.72, TRIMW, "son_ngoai_that", "modern")
    for k in range(6):
        _sv_win(A, -2.5 + k, F1 + 1.05, 0.72, 0.94, 1.75, lit=k > 2)
    _rt(A, 6.0, 0.50, 0.14, 0, F1 + 2.86, 0.72, TRIMW, "son_ngoai_that", "modern")
    for x in (-1.75, 1.75):  # the porch columns
        A.add(cyl(0.13, 0.13, F1 - 0.05, 16), TRIMW, M(x, F1 / 2, ZF - 0.12))
        _rt(A, 0.4, 0.16, 0.4, x, 0.03, ZF - 0.12, TRIMW, "phao_chi_plinth", "indochine", bev=0.01)
        _rt(A, 0.36, 0.12, 0.36, x, F1 - 0.24, ZF - 0.12, TRIMW, "phao_chi_cornice", "indochine", bev=0.01)
    _rt(A, 6.0, 0.42, 0.24, 0, F1 - 0.30, ZF - 0.08, TRIMW, "son_ngoai_that", "modern")
    # the eaves: a deep white cornice, then the roofs
    _rt(A, 12.9, 0.34, 8.5, 0, top, -2.6, TRIMW, "phao_chi_cornice", "indochine", bev=0.03)
    _r_roof(A, 11.6, 6.4, 1.45, top + 0.34, over=0.35, band="ngoi", sheet="arch_trim", col="#c98672", hp=True, z=-3.2, rows=3, rafters=False, ridge_col="#a8482f")
    for sx in (-1, 1):
        _r_roof(A, 3.4, 3.2, 1.0, top + 0.34, over=0.30, band="ngoi", sheet="arch_trim", col="#c98672", hp=True, x=sx * 4.6, z=0.0, rows=2, rafters=False, ridge_col="#a8482f")
    n = 14  # the round pediment
    arc = [(-1.05, 0.0)] + [(-1.05 * cos(pi * k / n), 0.35 + 1.05 * sin(pi * k / n)) for k in range(n + 1)] + [(1.05, 0.0)]
    A.add(loft([[(x, top + 0.30 + y, 0.95) for x, y in arc], [(x, top + 0.30 + y, 1.15) for x, y in arc]]), TRIMW, rough=0.8)
    A.add(loft([[(x * 0.86, top + 0.36 + y * 0.9, 1.15) for x, y in arc], [(x * 0.86, top + 0.36 + y * 0.9, 1.17) for x, y in arc]]), MINT, rough=0.8)
    A.add(box(0.72, 0.22, 0.06), "#c9222a", M(0, top + 1.00, 1.20), rough=0.35)
    A.add(box(0.22, 0.72, 0.062), "#c9222a", M(0, top + 1.00, 1.20), rough=0.35)
    # rainwater pipes, outdoor units
    for x in (-3.12, 3.12):
        A.add(cyl(0.045, 0.045, top, 8), "#d9dedb", M(x, top / 2 + 0.03, ZF + 0.14))
    _sv_ac(A, -5.8, F1 + 0.35, ZF + 0.11)
    _sv_ac(A, 6.3, 2.6, -4.6, ry=pi / 2)
    # name board on the porch
    _rm(A, 4.0, 0.58, 0.06, 0, F1 - 0.38, ZF + 0.06, "#20489a", bev=0.01)
    # reception
    _rt(A, 2.3, 1.02, 0.55, -1.25, 0.04, -4.2, "#dfe7e4", "gach_op_granite", "modern", bev=0.01)
    _rm(A, 2.4, 0.04, 0.68, -1.25, 1.06, -4.2, "#5b8f7c", bev=0.01)
    _rm(A, 0.46, 0.30, 0.03, -1.0, 1.20, -4.25, "#26292c")
    _rm(A, 0.10, 0.12, 0.10, -1.0, 1.10, -4.27, "#26292c")
    _rm(A, 0.30, 0.03, 0.22, -1.9, 1.10, -4.15, "#f4f3ee")
    for k, (w, h) in enumerate(((0.95, 1.95), (0.95, 1.95))):  # white steel medicine cabinets with glass doors
        x = -2.35 + k
        _rm(A, w, h, 0.42, x, 0.05, -6.25, "#eceeec", bev=0.008)
        _rm(A, w - 0.1, h * 0.52, 0.02, x, h * 0.44, -6.03, "#8fb0b8")
        for s in range(3):
            for b in range(6):
                _rm(A, 0.09, 0.13, 0.06, x - 0.33 + b * 0.13, 0.95 + s * 0.33, -6.02, ["#e8e4da", "#d8564a", "#4f86b8", "#7fb27a"][(s + b + k) % 4])
    for x in (0.55, 1.12, 1.69, 2.26):  # the waiting chairs on a beam
        _rm(A, 0.46, 0.035, 0.42, x, 0.42, -3.1 + 2.3, "#2f74a8", bev=0.012)
        A.add(box(0.46, 0.42, 0.03), "#2f74a8", M(x, 0.70, -0.60, -0.16, 0, 0), bev=0.01)
    _rm(A, 2.2, 0.05, 0.05, 1.4, 0.36, -0.8, "steel_dark")
    for x in (0.55, 2.26):
        _rm(A, 0.05, 0.36, 0.40, x, 0.04, -0.8, "steel_dark")
    # examination bay in the right wing: bed, curtain, drip stand, stool, basin
    _rm(A, 1.95, 0.05, 0.82, 4.9, 0.60, -5.7, "#c9ced0")
    _rm(A, 1.92, 0.10, 0.80, 4.9, 0.65, -5.7, "#f3f5f3", bev=0.03)
    _rm(A, 0.42, 0.10, 0.60, 5.55, 0.74, -5.7, "#bfe0d2", bev=0.03)
    for sx in (-1, 1):
        for sz in (-1, 1):
            A.add(cyl(0.02, 0.02, 0.6, 6), "galv", M(4.9 + sx * 0.92, 0.32, -5.7 + sz * 0.36))
    A.add(cyl(0.012, 0.012, 1.9, 6), "galv", M(3.75, 0.98, -5.9))
    _rm(A, 0.14, 0.24, 0.05, 3.75, 1.66, -5.9, "#dfeef2")
    A.add(cyl(0.012, 0.012, 2.6, 6), "galv", M(4.9, 2.35, -4.75, 0, 0, pi / 2))
    for k in range(14):  # a pleated curtain, half drawn
        _rm(A, 0.10, 1.75, 0.05, 4.95 + k * 0.085, 0.58, -4.75 + 0.03 * (k % 2), "#8fc7d8")
    _rt(A, 1.3, 0.74, 0.62, 4.2, 0.04, -0.2, "#c9b48c", "go_lim", "heritage", bev=0.01)
    A.add(cyl(0.17, 0.17, 0.05, 14), "#2a2d30", M(4.2, 0.52, -0.95))
    A.add(cyl(0.025, 0.025, 0.48, 6), "chrome", M(4.2, 0.26, -0.95))
    for x, z in ((0, -1.6), (0, -4.6), (4.6, -2.2)):
        _sv_tube(A, x, F1 - 0.06, z)
    _sv_fan(A, 0, F1 - 0.02, -3.0)
    _sv_tube(A, 0, F1 - 0.34, 0.6)
    _rm(A, 0.02, 0.85, 0.60, -2.81, 1.45, -3.0, "#3f86b8")  # a health poster
    _rm(A, 0.022, 0.30, 0.50, -2.808, 1.73, -3.0, "#f1efe6")
    # yard: gate with the board, railing, sliding gate pushed back, bench, pots, tree bed
    ZG = 7.9
    for x in (-2.15, 2.15, 6.75, -7.0):
        _sv_pillar(A, x, ZG, 2.75 if abs(x) < 3 else 1.75, CREAM)
    _rm(A, 4.9, 1.02, 0.10, 0, 2.98, ZG, "#1d3f8e", bev=0.012)
    _rm(A, 4.96, 0.05, 0.14, 0, 2.94, ZG, "galv")
    for x in (-2.0, 2.0):
        _rm(A, 0.07, 1.1, 0.07, x, 2.9, ZG - 0.08, "galv")
    _sv_fence(A, -6.75, ZG, -2.4, ZG, CREAM)
    _sv_leaf(A, -1.9, ZG, 1.85, 1.7, 1.45, cross=True)
    _sv_leaf(A, 1.9, ZG, 1.85, 1.7, pi - 1.45, cross=True)
    for sx in (-1, 1):
        _sv_wall(A, sx * 7.1, ZF, sx * 7.1, ZG, 0, 1.5, CREAM, t=0.16)
        _rm(A, 0.24, 0.06, ZG - ZF, sx * 7.1, 1.5, (ZG + ZF) / 2, TRIMW)
    _rt(A, 1.5, 0.05, 0.40, -4.9, 0.42, 6.9, "#b8b2a6", "gach_op_granite", "modern", bev=0.01)
    for x in (-5.5, -4.3):
        _rm(A, 0.12, 0.40, 0.36, x, 0.03, 6.9, "#b8b2a6", bev=0.01)
    for k, (x, z) in enumerate(((-2.6, 2.0), (2.6, 2.0), (-6.4, 2.1), (-1.5, 7.2))):
        _sv_pot(A, x, z, seed=k + 3, tall=0.95, col=["#d9d6cc", "#b86a42"][k % 2])
    A.add(cyl(0.03, 0.045, 7.2, 10), "galv", M(-3.9, 3.6, 4.2))
    A.add(sphere(0.06, 10, 6), "brass", M(-3.9, 7.24, 4.2))
    _rt(A, 0.9, 0.34, 0.9, -3.9, 0.02, 4.2, "#b8b2a6", "gach_op_granite", "modern", bev=0.02)
    for z0, z1 in ((2.0, 2.0),):  # the painted bay of the ambulance
        for x in (3.25, 5.75):
            _rm(A, 0.10, 0.006, 5.6, x, 0.022, 4.75, "#f0eee4")


SERVICE["svc_clinic"] = {
    "flag": [-3.9, 4.2, 7.1],
    "solid": [[-6.2, -6.6, 6.2, -6.6], [-6.2, -6.6, -6.2, 1.4], [6.2, -6.6, 6.2, 1.4], [-6.2, 1.4, -3.0, 1.4], [3.0, 1.4, 6.2, 1.4],
              [-3.0, -6.6, -3.0, 1.4], [3.0, -6.6, 3.0, -5.4], [3.0, -0.6, 3.0, 1.4], [-3.0, 0, -1.45, 0], [1.45, 0, 3.0, 0], [-1.75, 1.28, -1.75, 1.28], [1.75, 1.28, 1.75, 1.28],
              [-2.4, -4.2, -0.1, -4.2], [-2.8, -6.2, -0.9, -6.2], [4.1, -5.7, 5.8, -5.7], [3.7, -0.2, 4.7, -0.2], [0.6, -0.8, 2.3, -0.8],
              [-7.1, 1.4, -7.1, 7.9], [7.1, 1.4, 7.1, 7.9], [-7.0, 7.9, -2.15, 7.9], [2.15, 7.9, 2.15, 7.9], [6.75, 7.9, 7.1, 7.9], [-3.9, 4.2, -3.9, 4.2], [-5.5, 6.9, -4.3, 6.9]],
    "signs": [{"at": [0, 3.49, 7.96], "size": [4.8, 0.94], "bg": "#1d3f8e", "frame": "#f4f4f0", "mark": "cross",
               "lines": [["TRUNG TÂM Y TẾ KHU VỰC", "#ffd84a", 0.17], ["TRẠM Y TẾ PHƯỜNG", "#ffffff", 0.40], ["CẤP CỨU 115 · TRỰC 24/24", "#ffffff", 0.16]]},
              {"at": [0, 3.36, 1.50], "size": [3.9, 0.50], "bg": "#20489a", "lines": [["TRẠM Y TẾ · CẤP CỨU 115", "#ffffff", 0.52]]},
              {"at": [-1.25, 2.55, -6.46], "size": [2.2, 0.36], "bg": "#f4f6f4", "lines": [["TIẾP ĐÓN · CẤP PHÁT THUỐC", "#1c6a56", 0.48]]}]}


# --- Công an phường -----------------------------------------------------------------------------------------------------
@asset("svc_police", SV, wear=0.14, note="trụ sở công an phường: a two-storey cream-ochre ward police post 9 x 6.6 m, green louvred shutters, an iron balcony, a curved pediment "
       "with a round red badge, a walkable duty hall behind a wide door, a brick forecourt, gate pillars under a blank red board, a flagpole; origin at the front "
       "door, the street toward +z")
def svc_police(A):
    F1, F2, Z0 = 3.6, 3.3, -6.6
    top = F1 + F2
    ind = dict(band="tuong_vang_kem", sheet="indochine")
    _rt(A, 10.4, 0.60, 11.6, 0, -0.61, -1.0, "#b9b2a4", "son_ngoai_that", "modern")  # the fill under the forecourt
    _sv_floor(A, -5.2, 5.2, 0, 4.8, 0.02, "#e6d2c6", "gach_bat_trang", "heritage", 1.2)
    _sv_floor(A, -4.45, 4.45, -6.55, -0.05, 0.05, "#efe9dc", "gach_bong", "indochine", 0.8)
    _sv_wall(A, -4.5, Z0, 4.5, Z0, 0.04, top, OCHRE, **ind)
    for sx in (-1, 1):
        _sv_wall(A, sx * 4.5, Z0, sx * 4.5, 0, 0.04, top, OCHRE, holes=[(-3.9, -2.7, 1.0, 2.5)], **ind)
        _r_win(A, sx * 4.52, 1.04, -3.3, 1.2, 1.5, ry=sx * pi / 2)
        _r_win(A, sx * 4.60, F1 + 0.9, -3.3, 1.1, 1.6, ry=sx * pi / 2)
    _sv_wall(A, -4.5, 0, 4.5, 0, 0.04, top, OCHRE, holes=[(-3.75, -2.25, 0.9, 2.6), (-1.3, 1.3, 0, 2.75), (2.25, 3.75, 0.9, 2.6)], **ind)
    for x in (-3.0, 3.0):
        _r_win(A, x, 0.94, 0.03, 1.5, 1.7, shut=False)
        for k in range(1, 11):
            _rm(A, 0.016, 1.7, 0.016, x - 0.75 + k * 0.136, 0.94, 0.12, "#2f6b52")
        for dy in (0.15, 0.85, 1.55):
            _rm(A, 1.5, 0.03, 0.02, x, 0.94 + dy, 0.12, "#2f6b52")
        _r_win(A, x, F1 + 0.55, 0.12, 1.15, 1.9)
        if x > 0:
            _sv_lit(A, x, F1 + 0.55, 0.12, 1.11, 1.9)
        _sv_lit(A, x, 0.94, 0.03, 1.46, 1.7)
    for sx in (-1, 1):  # corner quoins and the door's pilasters
        for k in range(12):
            _rt(A, 0.52 if k % 2 else 0.38, 0.50, 0.06, sx * (4.5 - (0.26 if k % 2 else 0.19)), 0.10 + k * 0.56, 0.12, "#f0dfae", "phao_chi_plinth", "indochine", bev=0.012)
        _rt(A, 0.24, 2.9, 0.12, sx * 1.46, 0.04, 0.12, "#f4e8c4", "phao_chi_plinth", "indochine", bev=0.012)
        A.add(box(1.15, 2.55, 0.05), "#8fa9a4", M(sx * 1.24, 1.33, 0.62, 0, sx * 1.35, 0), rough=0.08)  # the glass door leaves, open
        for dy in (0.06, 1.0, 2.55):
            A.add(box(1.17, 0.06, 0.07), "#2f6b52", M(sx * 1.24, 0.05 + dy, 0.62, 0, sx * 1.35, 0))
    # string course, balcony with its door, canopy
    _rt(A, 9.3, 0.20, 0.32, 0, F1 - 0.06, 0.10, "#f4e8c4", "phao_chi_cornice", "indochine", bev=0.02)
    _rt(A, 9.0, 0.16, 6.5, 0, F1 - 0.04, -3.3, "#f3f0e6", "son_ngoai_that", "modern")
    _rt(A, 3.4, 0.14, 1.0, 0, F1 + 0.02, 0.55, "#f4e8c4", "phao_chi_cornice", "indochine", bev=0.02)
    for x in (-1.4, 1.4):
        A.add(loft([[(x - 0.09, F1 - 0.42, 0.1), (x + 0.09, F1 - 0.42, 0.1), (x + 0.09, F1 - 0.42, 0.2), (x - 0.09, F1 - 0.42, 0.2)],
                    [(x - 0.09, F1 + 0.02, 0.1), (x + 0.09, F1 + 0.02, 0.1), (x + 0.09, F1 + 0.02, 0.9), (x - 0.09, F1 + 0.02, 0.9)]]), "#f4e8c4")
    _rt(A, 3.3, 0.92, 0.03, 0, F1 + 0.16, 1.0, "#ffffff", "lan_can_sat", "indochine")
    for sx in (-1, 1):
        _rt(A, 0.03, 0.92, 0.88, sx * 1.65, F1 + 0.16, 0.56, "#ffffff", "lan_can_sat", "indochine")
    _rm(A, 3.36, 0.05, 0.06, 0, F1 + 1.08, 1.0, "#2f3a34")
    _r_door(A, 0, F1 + 0.10, 0.12, 1.5, 2.45, band="cua_chop_xanh", sheet="indochine", frame="#2f6b52")
    # cornice, parapet, pediment with the badge
    _rt(A, 9.5, 0.22, 7.1, 0, top + 0.02, -3.3, "#f4e8c4", "phao_chi_cornice", "indochine", bev=0.03)
    for x0, z0, x1, z1 in ((-4.6, 0.1, 4.6, 0.1), (-4.6, -6.7, 4.6, -6.7), (-4.6, -6.7, -4.6, 0.1), (4.6, -6.7, 4.6, 0.1)):
        _sv_wall(A, x0, z0, x1, z1, top + 0.24, 0.62, OCHRE, t=0.16, **ind)
        L = max(abs(x1 - x0), abs(z1 - z0)) + 0.24
        _rm(A, L if z0 == z1 else 0.26, 0.07, 0.26 if z0 == z1 else L, (x0 + x1) / 2, top + 0.86, (z0 + z1) / 2, "#f4e8c4")
    n = 16
    arc = [(-1.7, 0)] + [(-1.7 + 0.35 * k / 4, 0.55 + 0.25 * sin(pi / 2 * k / 4)) for k in range(5)] + [(-1.05 * cos(pi * k / n), 0.80 + 0.85 * sin(pi * k / n)) for k in range(1, n)] + \
          [(1.35 + 0.35 * k / 4, 0.80 - 0.25 * (1 - cos(pi / 2 * k / 4))) for k in range(5)] + [(1.7, 0)]
    A.add(loft([[(x, top + 0.24 + y, 0.02) for x, y in arc], [(x, top + 0.24 + y, 0.26) for x, y in arc]]), "#f0dba0", rough=0.85)
    A.add(cyl(0.52, 0.52, 0.08, 28), "brass", M(0, top + 1.18, 0.29, pi / 2, 0, 0))
    A.add(cyl(0.45, 0.45, 0.09, 28), "#c8201c", M(0, top + 1.18, 0.295, pi / 2, 0, 0), rough=0.35)
    star = [((0.32 if k % 2 == 0 else 0.122) * sin(k * pi / 5), (0.32 if k % 2 == 0 else 0.122) * cos(k * pi / 5)) for k in range(10)]
    A.add(loft([[(x, top + 1.18 + y, 0.33) for x, y in star], [(x, top + 1.18 + y, 0.36) for x, y in star]]), "#f2c62e", flat=True, rough=0.35)
    A.add(cyl(0.05, 0.05, top, 8), "#cfc6a6", M(-4.35, top / 2, 0.20))
    _sv_ac(A, 3.9, F1 + 0.15, 0.12)
    _sv_ac(A, -4.62, 2.75, -1.2, ry=-pi / 2)
    A.add(lathe([(0.55, 0.0), (0.57, 1.1), (0.48, 1.28), (0.0, 1.32)], 16), "alu", M(2.6, top + 0.55, -4.6))
    _rm(A, 1.2, 0.32, 1.2, 2.6, top + 0.24, -4.6, "steel_dark")
    # duty hall: green dado, the duty desk behind a low counter, filing cabinets, bench, notice board, tea table
    for x0, z0, w, l in ((0, Z0 + 0.12, 8.7, 0.02), (-4.38, -3.3, 0.02, 6.3), (4.38, -3.3, 0.02, 6.3)):  # noqa: E741
        _rt(A, w, 1.1, l, x0, 0.05, z0, "#7fae94", "son_ngoai_that", "modern")
    _rt(A, 3.4, 1.05, 0.40, -1.6, 0.04, -3.4, "#c08a56", "go_lim", "heritage", bev=0.01)
    _rt(A, 3.5, 0.04, 0.56, -1.6, 1.09, -3.4, "#7a4a28", "go_lim", "heritage", bev=0.008)
    for x in (-3.1, -1.6, -0.1):
        _rm(A, 0.05, 0.75, 0.05, x, 1.13, -3.4, "alu")
    for x in (-2.35, -0.85):
        A.add(box(1.42, 0.62, 0.012), "#a9c4c4", M(x, 1.52, -3.4), rough=0.06)
    _rm(A, 3.05, 0.05, 0.06, -1.6, 1.85, -3.4, "alu")
    _rt(A, 1.5, 0.75, 0.75, -1.6, 0.04, -4.7, "#8a5a34", "go_lim", "heritage", bev=0.01)
    _rm(A, 0.50, 0.32, 0.03, -1.3, 0.92, -4.75, "#24272a")
    _rm(A, 0.18, 0.10, 0.18, -2.05, 0.79, -4.6, "#d8d6cc")
    for k in range(4):
        x = 1.1 + k * 0.92
        _rm(A, 0.90, 1.85, 0.42, x, 0.05, -6.27, "#aab4b0", bev=0.008)
        for y in (0.35, 0.80, 1.25):
            _rm(A, 0.80, 0.40, 0.02, x, y - 0.18, -6.05, "#9aa6a2")
            _rm(A, 0.14, 0.02, 0.03, x, y, -6.03, "steel_dark")
    _rt(A, 1.9, 0.05, 0.42, 3.2, 0.42, -1.0, "#a8683a", "go_lim", "heritage", bev=0.008)
    _rt(A, 1.9, 0.40, 0.04, 3.2, 0.50, -0.80, "#a8683a", "go_lim", "heritage", bev=0.008)
    for x in (2.4, 4.0):
        _rm(A, 0.06, 0.42, 0.40, x, 0.04, -1.0, "#6b4424")
    _rt(A, 0.9, 0.5, 0.55, 2.9, 0.04, -2.5, "#8a5a34", "go_lim", "heritage", bev=0.01)
    A.add(lathe([(0.05, 0), (0.09, 0.05), (0.08, 0.12), (0.03, 0.15), (0, 0.16)], 12), "ceramic_white", M(2.85, 0.54, -2.5))
    for k in range(3):
        A.add(cyl(0.03, 0.022, 0.05, 10), "ceramic_white", M(3.08 + 0.09 * (k - 1), 0.565, -2.42 + 0.05 * k))
    _rm(A, 0.03, 1.0, 1.7, 4.36, 1.35, -3.6, "#2f6b52", bev=0.005)  # the notice board
    for k in range(6):
        _rm(A, 0.034, 0.34, 0.24, 4.35, 1.46 + 0.44 * (k // 3), -4.15 + 0.52 * (k % 3), "#f3f1e8")
    for z in (-1.7, -4.9):
        _sv_tube(A, 0, F1 - 0.08, z)
    _sv_fan(A, 1.4, F1 - 0.05, -3.2)
    _sv_tube(A, 0, F1 - 0.12, 0.62)
    # forecourt: railing, gate pillars with the red board, plaque, flagpole on its base, pots
    ZG = 4.4
    for x in (-1.9, 1.9, -5.0, 5.0):
        _sv_pillar(A, x, ZG, 2.7 if abs(x) < 3 else 1.75, "#e6cf98", w=0.5)
    _rm(A, 4.4, 0.92, 0.10, 0, 2.92, ZG, "#b8161a", bev=0.012)
    _sv_fence(A, -4.75, ZG, -2.15, ZG, "#e6cf98", bar="#e2e4e0")
    _sv_fence(A, 2.15, ZG, 4.75, ZG, "#e6cf98", bar="#e2e4e0")
    _sv_leaf(A, -1.65, ZG, 1.6, 1.75, 1.5)
    _sv_leaf(A, 1.65, ZG, 1.6, 1.75, pi - 1.5)
    for sx in (-1, 1):
        _sv_wall(A, sx * 5.05, 0.1, sx * 5.05, ZG, 0, 1.5, "#e6cf98", t=0.16)
        _rm(A, 0.24, 0.06, ZG, sx * 5.05, 1.5, ZG / 2, "#f4e8c4")
    _rm(A, 0.44, 0.60, 0.04, 1.9, 1.55, ZG + 0.27, "#b8161a", bev=0.006)
    A.add(cyl(0.035, 0.05, 7.4, 10), "galv", M(-3.4, 3.7, 2.6))
    A.add(sphere(0.07, 10, 6), "brass", M(-3.4, 7.46, 2.6))
    _rt(A, 1.0, 0.36, 1.0, -3.4, 0.02, 2.6, "#c9c2b0", "gach_op_granite", "modern", bev=0.02)
    for k, (x, z) in enumerate(((-1.95, 0.75), (1.95, 0.75), (-4.55, 3.8), (4.5, 0.8))):
        _sv_pot(A, x, z, r=0.27, h=0.46, tall=1.0, col=["#e8e6de", "#2f6a8a"][k % 2], seed=k + 11)


SERVICE["svc_police"] = {
    "flag": [-3.4, 2.6, 7.3],
    "solid": [[-4.5, -6.6, 4.5, -6.6], [-4.5, -6.6, -4.5, 0], [4.5, -6.6, 4.5, 0], [-4.5, 0, -1.3, 0], [1.3, 0, 4.5, 0], [-3.3, -3.4, 0.1, -3.4], [-2.2, -4.7, -1.0, -4.7],
              [0.9, -6.2, 4.2, -6.2], [2.4, -1.0, 4.0, -1.0], [2.6, -2.5, 3.2, -2.5], [-5.05, 0.1, -5.05, 4.4], [5.05, 0.1, 5.05, 4.4], [-5.0, 4.4, -1.9, 4.4], [1.9, 4.4, 5.0, 4.4],
              [-3.4, 2.6, -3.4, 2.6]],
    "signs": [{"at": [0, 3.38, 4.46], "size": [4.3, 0.84], "bg": "#b8161a", "frame": "#f2c62e", "mark": "star", "lines": [["CÔNG AN PHƯỜNG", "#ffe04a", 0.46], ["TRỰC BAN 24/24", "#ffffff", 0.20]]},
              {"at": [0, 3.06, 0.24], "size": [2.9, 0.40], "bg": "#c4181c", "lines": [["VÌ NƯỚC QUÊN THÂN, VÌ DÂN PHỤC VỤ", "#ffe04a", 0.44]]},
              {"at": [1.9, 1.85, 4.70], "size": [0.40, 0.56], "bg": "#b8161a", "frame": "#f2c62e", "mark": "top", "lines": [["CÔNG AN", "#ffe04a", 0.13], ["PHƯỜNG", "#ffe04a", 0.13]]},
              {"at": [-1.6, 2.35, -6.46], "size": [2.6, 0.42], "bg": "#b8161a", "lines": [["TIẾP DÂN · TRỰC BAN", "#ffe04a", 0.50]]}]}


# --- Quán phở --------------------------------------------------------------------------------------------------------------
@asset("svc_pho", SV, wear=0.16, note="quán phở: a 6 x 7 m tube-house phở shop, three storeys, the ground floor open to the street under a white panel fascia and a rolled-up green "
       "shutter, a white-tiled counter with stock pots and a glass case at the front, wooden tables and benches, two low tables with plastic stools on the pavement; "
       "origin in the middle of the open front, the street toward +z")
def svc_pho(A):
    F1, F2, Z0 = 3.7, 3.2, -7.0
    top = F1 + 2 * F2
    CREAMW = "#efe6cf"
    _rt(A, 6.3, 0.60, 9.6, 0, -0.61, -2.3, "#c4b8a6", "son_ngoai_that", "modern")
    _sv_floor(A, -3.15, 3.15, 0, 2.5, 0.02, "#d2c8ba", "gach_op_granite", "modern", 1.25)
    _sv_floor(A, -2.85, 2.85, -6.9, 0, 0.05, "#f0e2d2", "gach_bong", "indochine", 0.8)
    _sv_wall(A, -3.0, Z0, 3.0, Z0, 0.04, top, CREAMW, holes=[(-2.5, -1.6, 0, 2.1)])
    _rm(A, 0.9, 2.1, 0.05, -2.05, 0.04, Z0, "#8c9a94")
    for sx in (-1, 1):
        _sv_wall(A, sx * 2.92, Z0, sx * 2.92, 0, 0.04, top, CREAMW, t=0.16)
        _rt(A, 0.40, 3.02, 0.24, sx * 2.80, 0.04, 0.02, "#f0f1ee", "gach_op_granite", "modern", bev=0.01)
        _rt(A, 0.02, 1.25, 6.7, sx * 2.82, 0.05, -3.5, "#f4f5f2", "gach_op_granite", "modern", tile=(0.6, 0.6))
    # fascia of white panels, the shutter rolled up under it
    _rt(A, 6.0, 1.15, 0.30, 0, 3.02, 0.12, "#f4f4f1", "son_ngoai_that", "modern", bev=0.012)
    for x in (-2.0, -1.0, 0, 1.0, 2.0):
        _rm(A, 0.018, 1.13, 0.012, x, 3.03, 0.275, "#aab0b0")
    _rm(A, 5.96, 0.018, 0.012, 0, 3.58, 0.275, "#aab0b0")
    _rt(A, 5.2, 0.42, 0.10, 0, 2.62, -0.02, "#4f9a7c", "cua_cuon", "modern")
    _rm(A, 5.2, 0.05, 0.12, 0, 2.60, -0.02, "steel_dark")
    _rt(A, 6.0, 0.16, 7.0, 0, F1 - 0.10, -3.5, "#f3f1ea", "son_ngoai_that", "modern")
    # two storeys above: balcony, shutters, railings
    for k in (0, 1):
        y = F1 + k * F2
        _sv_wall(A, -3.0, 0, 3.0, 0, y + 0.50, F2 - 0.50 + 0.02, "#e9c96a", t=0.18)
        _rt(A, 6.1, 0.18, 1.0, 0, y + 0.42, 0.42, "#f6efdc", "phao_chi_cornice", "indochine", bev=0.012)
        _rt(A, 5.9, 0.88, 0.03, 0, y + 0.62, 0.86, "#ffffff", "chuong_cop" if k else "lan_can_sat", "modern" if k else "indochine")
        _rm(A, 6.0, 0.05, 0.06, 0, y + 1.50, 0.86, "steel_dark")
        for sx in (-1, 1):
            _rt(A, 0.03, 0.88, 0.80, sx * 2.95, y + 0.62, 0.46, "#ffffff", "chuong_cop" if k else "lan_can_sat", "modern" if k else "indochine")
        _r_door(A, 0.9, y + 0.60, 0.10, 1.3, 2.05, band="cua_chop_xanh", sheet="indochine", frame="#2f6b52")
        _r_win(A, -1.55, y + 1.20, 0.11, 1.1, 1.35)
        _sv_lit(A, -1.55, y + 1.20, 0.11, 1.06, 1.35)
        _sv_ac(A, 2.35, y + 0.64, 0.12)
        A.add(lathe([(0.10, 0), (0.15, 0.24), (0, 0.22)], 10), "terracotta", M(-2.5, y + 0.60, 0.56))
        for j in range(10):
            A.add(box(0.05, 0.42, 0.012), ["#4f8a3e", "#3f7a3a"][j % 2], M(-2.5, y + 0.98, 0.56, 0.5 * cos(j * 2.4), j * 0.8, 0.5 * sin(j * 2.4)))
    _rt(A, 6.3, 0.20, 7.3, 0, top, -3.5, "#f6efdc", "phao_chi_cornice", "indochine", bev=0.02)
    _sv_wall(A, -3.0, 0.05, 3.0, 0.05, top + 0.2, 0.75, "#e9c96a", t=0.16)
    _rt(A, 5.9, 0.12, 3.6, 0, top + 2.3, -5.0, "#5b86a0", "ton_chong_nong", "modern")
    for x in (-2.7, 2.7):
        for z in (-3.4, -6.6):
            _rm(A, 0.07, 2.15, 0.07, x, top + 0.2, z, "galv")
    A.add(lathe([(0.55, 0.0), (0.57, 1.05), (0.48, 1.22), (0.0, 1.26)], 16), "alu", M(-1.7, top + 0.45, -1.9))
    _rm(A, 1.2, 0.26, 1.2, -1.7, top + 0.2, -1.9, "steel_dark")
    # the counter by the street: tiled front, granite top, glass case, two stock pots on the ring, bowls, meat rail
    _rt(A, 2.0, 0.86, 0.62, 1.55, 0.04, -0.75, "#f3f4f1", "gach_op_granite", "modern", tile=(0.4, 0.4), bev=0.006)
    _rt(A, 0.60, 0.86, 1.7, 2.45, 0.04, -1.85, "#f3f4f1", "gach_op_granite", "modern", tile=(0.4, 0.4), bev=0.006)
    _rm(A, 2.1, 0.04, 0.72, 1.55, 0.90, -0.75, "#3a3836", bev=0.008)
    _rm(A, 0.70, 0.04, 1.8, 2.45, 0.90, -1.88, "#3a3836", bev=0.008)
    for x, z, w, l in ((1.15, -0.42, 1.05, 0.012), (1.15, -0.92, 1.05, 0.012), (0.625, -0.67, 0.012, 0.5), (1.675, -0.67, 0.012, 0.5)):  # noqa: E741
        A.add(box(w, 0.44, l), "#b9d0d2", M(x, 1.16, z), rough=0.05)
    _rm(A, 1.09, 0.03, 0.54, 1.15, 1.38, -0.67, "alu")
    _rm(A, 1.0, 0.02, 0.46, 1.15, 1.14, -0.67, "#cdd6d6")
    for k in range(5):
        A.add(blob(0.075, 8, 5), ["#9a4a3a", "#c98a6a", "#efe9da", "#5f9a48", "#7a3a30"][k], M(0.80 + k * 0.175, 0.99, -0.67, 0, k, 0, 1.0, 0.6, 1.3))
        _rm(A, 0.13, 0.06, 0.26, 0.80 + k * 0.175, 1.16, -0.67, ["#efe9da", "#5f9a48", "#8a4438", "#efe9da", "#7ea83a"][k], bev=0.015)
    for x, z, r in ((2.45, -1.45, 0.25), (2.45, -2.25, 0.29)):
        A.add(cyl(r + 0.03, r + 0.03, 0.05, 18), "steel_dark", M(x, 0.955, z))
        A.add(lathe([(r * 0.98, 0), (r, 0.02), (r, 0.44), (r + 0.015, 0.45), (r + 0.015, 0.47), (r - 0.02, 0.47), (r - 0.02, 0.40), (0, 0.40)], 22), "steel", M(x, 0.98, z))
        A.add(cyl(r - 0.02, r - 0.02, 0.01, 22), "#b98a4e", M(x, 1.385, z), rough=0.1)
        for sx in (-1, 1):
            A.add(box(0.02, 0.03, 0.12), "steel_dark", M(x + sx * (r + 0.03), 1.33, z))
    A.add(sweep([(2.30, 1.38, -1.45), (2.18, 1.62, -1.30), (2.10, 1.74, -1.20)], 0.009, 5), "steel", None)
    for s in range(3):
        for k in range(6 - s):
            _sv_bowl(A, 1.95 + 0.17 * (s % 2), 0.94 + 0.045 * k, -0.62 - 0.21 * (s // 2), full=False)
    A.add(cyl(0.012, 0.012, 1.3, 6), "steel", M(1.2, 1.95, -0.95, 0, 0, pi / 2))
    for x in (0.7, 1.75):
        A.add(cyl(0.008, 0.008, 1.65, 5), "steel", M(x, 2.78, -0.95))
    for k in range(4):
        A.add(loft([[(-0.06, -0.42, -0.02), (0.06, -0.42, -0.02), (0.06, -0.42, 0.02), (-0.06, -0.42, 0.02)], [(-0.10, -0.2, -0.035), (0.10, -0.2, -0.035), (0.10, -0.2, 0.035), (-0.10, -0.2, 0.035)],
                    [(-0.03, 0, -0.012), (0.03, 0, -0.012), (0.03, 0, 0.012), (-0.03, 0, 0.012)]]), ["#8e3d33", "#a4574a", "#d8b48a", "#8e3d33"][k], M(0.85 + k * 0.24, 1.93, -0.95, 0, 0.4 * k, 0), rough=0.4)
    # the room: tables with benches along the left wall, one table on the right, lamps, fan, wall boards, fridge
    for z in (-3.0, -4.5, -6.0):
        _sv_table(A, -2.0, z)
        _sv_condiments(A, -2.35, 0.72, z)
        for sz in (-1, 1):
            _rt(A, 1.15, 0.04, 0.24, -2.0, 0.40, z + sz * 0.56, "#a8602e", "go_lim", "heritage", bev=0.006)
            for sx in (-1, 1):
                _rm(A, 0.05, 0.36, 0.20, -2.0 + sx * 0.48, 0.04, z + sz * 0.56, "#7a4522")
    _sv_bowl(A, -1.75, 0.72, -3.12)
    _sv_bowl(A, -2.0, 0.72, -4.40)
    for z in (-4.6, -6.0):
        _sv_table(A, 1.7, z)
        _sv_condiments(A, 2.0, 0.72, z)
        for sz in (-1, 1):
            _rt(A, 1.15, 0.04, 0.24, 1.7, 0.40, z + sz * 0.56, "#a8602e", "go_lim", "heritage", bev=0.006)
            for sx in (-1, 1):
                _rm(A, 0.05, 0.36, 0.20, 1.7 + sx * 0.48, 0.04, z + sz * 0.56, "#7a4522")
    _rm(A, 0.66, 1.85, 0.62, 2.45, 0.04, -3.35, "#d8dcdc", bev=0.02)
    A.add(box(0.012, 1.35, 0.50), "#54707a", M(2.115, 1.05, -3.35), rough=0.06)
    for s in range(4):
        for k in range(4):
            A.add(cyl(0.032, 0.032, 0.18, 8), ["#c8302a", "#d8822a", "#3a7a4a", "#efe9da"][(s + k) % 4], M(2.13, 0.58 + s * 0.30, -3.53 + k * 0.12))
    for x, z in ((-0.3, -1.8), (-0.3, -4.2), (-0.3, -6.0)):
        _sv_tube(A, x, F1 - 0.14, z)
    _sv_fan(A, -1.4, F1 - 0.10, -3.6)
    _sv_fan(A, 1.2, F1 - 0.10, -5.2)
    # two low tables with plastic stools: one just inside (the player's seat), one on the pavement
    for x, z in ((-1.75, -1.35), (-1.7, 1.15)):
        _rm(A, 0.62, 0.03, 0.62, x, 0.47, z, "#2c62ae", bev=0.01)
        for sx in (-1, 1):
            for sz in (-1, 1):
                _rm(A, 0.04, 0.44, 0.04, x + sx * 0.26, 0.04, z + sz * 0.26, "#2c62ae")
        _sv_bowl(A, x + 0.16, 0.50, z)
        A.add(cyl(0.055, 0.06, 0.20, 12), "#d8efe6", M(x - 0.14, 0.60, z + 0.10), rough=0.1)
        for sx, sz, c in ((0.56, 0, "#c8241f"), (-0.56, 0, "#c8241f"), (0, 0.56, "#c8241f"), (0, -0.56, "#2c62ae")):
            A.add(loft([[(x + sx + a * 0.17, 0.04, z + sz + b * 0.17) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))],
                        [(x + sx + a * 0.13, 0.33, z + sz + b * 0.13) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]]), c, rough=0.35)
            A.add(cyl(0.185, 0.185, 0.03, 4, pi / 4), c, M(x + sx, 0.345, z + sz), rough=0.35)
    _sv_pot(A, -2.65, 1.9, r=0.30, h=0.44, tall=1.35, col="#b86a42", seed=21)
    _sv_pot(A, 2.6, 0.75, r=0.30, h=0.44, tall=1.25, col="#2f6a8a", seed=22)


SERVICE["svc_pho"] = {
    "steam": [2.45, 1.45, -1.45],
    "solid": [[-3.0, -7.0, 3.0, -7.0], [-2.92, -7.0, -2.92, 0], [2.92, -7.0, 2.92, 0], [0.6, -0.75, 2.5, -0.75], [2.45, -1.1, 2.45, -2.7], [2.45, -3.35, 2.45, -3.35],
              [-2.5, -3.0, -1.5, -3.0], [-2.5, -4.5, -1.5, -4.5], [-2.5, -6.0, -1.5, -6.0], [1.2, -4.6, 2.2, -4.6], [1.2, -6.0, 2.2, -6.0], [-1.7, 1.15, -1.7, 1.15], [-2.65, 1.9, -2.65, 1.9]],
    "signs": [{"at": [0, 3.60, 0.30], "size": [5.6, 0.98], "bg": "#f4f4f1", "lines": [["PHỞ BÒ GIA TRUYỀN", "#c8201c", 0.58], ["TÁI · CHÍN · NẠM · GẦU · TRÀ ĐÁ", "#8a2a1e", 0.17]]},
              {"at": [0.4, 2.05, -6.88], "size": [1.7, 1.15], "bg": "#8e1f17", "frame": "#f2c62e", "lines": [["PHỞ TÁI  45.000đ", "#fff3c4", 0.15], ["PHỞ CHÍN  45.000đ", "#fff3c4", 0.15],
                                                                                                         ["PHỞ NẠM GẦU  50.000đ", "#fff3c4", 0.15], ["TRÀ ĐÁ  3.000đ", "#fff3c4", 0.15]]}]}
