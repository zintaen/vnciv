"""Houses over mapped water (pipeline/build/shore_houses.py): they stand there on posts; only a lone machine outline in open water
that the raster was read at and shows empty is left out."""
import numpy as np

from pipeline.build.game_city import mapped_twice, sea_and_isles, seaward
from pipeline.build.game_streets import Lines
from pipeline.build.shore_houses import KEPT, LEFT, LONE, STANDS, mark, missing_isles, off_dry_land, over_water, thin


def lines(*rings, attr=0):
    L = Lines()
    for r in rings:
        L.add(r, attr)
    L.freeze()
    return L


def box(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def marked(names, seen, **sets):
    G = {"water": lines(box(100, 100, 300, 200)), "land": lines(box(200, 100, 230, 200)), **sets}
    for k in list(G):
        G[k + "_x"], G[k + "_y"] = np.array(G[k].lon), np.array(G[k].lat)
    got, listed = mark(G, names, 1.0, lambda x, y: (x, y), seen=seen)
    return {k: v.tolist() for k, v in got.items()}, listed


EMPTY = lambda x, y: (x < 0, x == x)  # noqa: E731  (the raster read, no building)
NONE = lambda x, y: (x < 0, x < 0)  # noqa: E731  (no file of it here)
BUILT = lambda x, y: (x == x, x == x)  # noqa: E731


def test_mark():
    """Partly over the water: on posts, whole, whatever the raster says; on land or an islet: nothing."""
    ms = lines(box(110, 90, 118, 106), box(210, 120, 220, 130), box(20, 20, 30, 30))
    for seen in (EMPTY, NONE, BUILT):
        assert marked(("ms", "bld"), seen, ms=ms, bld=lines(box(150, 95, 160, 105))) == ({"ms": [STANDS, 0, 0], "bld": [STANDS]}, [])


def test_the_turtle_tower_stays():
    tower = lines(box(150, 150, 156, 156), attr={"historic": "monument"})  # (its islet is no land of the map's)
    assert marked(("bld", "ms"), EMPTY, bld=tower, ms=lines()) == ({"bld": [0], "ms": []}, [])
    assert marked(("bld", "ms"), EMPTY, bld=lines(box(150, 150, 156, 156), attr={}), ms=lines())[0]["bld"] == [STANDS]
    assert marked(("bld", "ms"), EMPTY, bld=lines(box(96, 150, 106, 160), attr={"historic": "yes"}), ms=lines())[0]["bld"] == [STANDS]  # (partly over: posts)


def test_a_stilt_house_without_a_raster_stays_whole():
    assert marked(("bld", "ms"), NONE, bld=lines(), ms=lines(box(140, 120, 146, 126))) == ({"bld": [], "ms": [STANDS]}, [("ms", 143.0, 123.0, KEPT)])


def test_only_a_lone_machine_outline_the_raster_shows_empty_is_left_out():
    sets = dict(bld=lines(), ms=lines(box(140, 120, 146, 126), box(160, 120, 170, 130)), gob=lines(box(161, 121, 170, 130)))
    got, listed = marked(("bld", "ms", "gob"), EMPTY, **sets)
    assert got == {"bld": [], "ms": [LONE, STANDS], "gob": [STANDS]} and listed == [("ms", 143.0, 123.0, LEFT)]
    assert marked(("bld", "ms", "gob"), BUILT, **sets) == ({"bld": [], "ms": [STANDS, STANDS], "gob": [STANDS]}, [])


def test_the_sea():
    G = dict(water=lines(), land=lines(), coast=lines([(-50, 600), (850, 600)]), ms=lines(box(50, 590, 60, 610), box(400, 590, 410, 610), box(400, 500, 410, 510), box(400, 700, 410, 710)))
    for k in list(G):
        G[k + "_x"], G[k + "_y"] = np.array(G[k].lon), np.array(G[k].lat)
    assert mark(G, ("ms",), 1.0, lambda x, y: (x, y), seen=EMPTY)[0]["ms"].tolist() == [STANDS, STANDS, 0, LONE]


def test_a_square_out_at_sea_is_water():
    L = lines([(-5000, 100), (5000, 100)])  # (land on the left: north; the sea south of it)
    X, Y = np.array(L.lon), np.array(L.lat)
    assert seaward(L, X, Y, [(0, 2), (1, -2), (3, -9), (2, 40)], 800) == {(1, -2), (3, -9)}
    full, isle = [(-9, -9), (9, -9), (9, 9), (-9, 9)], [(0, 0), (2, 0), (2, 2), (0, 2), (0, 0)]
    assert sea_and_isles([], 9) == ([], []) and sea_and_isles([], 9, True) == ([full], [])
    assert sea_and_isles([isle], 9) == ([full], [isle[:-1]])
    assert sea_and_isles([[(-9, 0), (9, 0)]], 9, False)[1] == []


def test_dry_ground_in_the_sea_is_counted():
    import importlib.util
    from pathlib import Path
    s = importlib.util.spec_from_file_location("sea_tiles", Path(__file__).parents[1] / "tools/sea_tiles.py")
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)
    land = [(np.array(r, float), np.array(r, float).min(0), np.array(r, float).max(0)) for r in ([(-9, -9), (2, -9), (2, 9), (-9, 9)],)]  # (the west half of square 0/0)
    sea = [[10, -400, 400, -400, 400, 400, 10, 400]]
    assert m.dry_in_sea({"water": sea}, 0, 0, land) == 0 and abs(m.dry_in_sea({}, 0, 0, land) - 360 * 800) < 20000


def test_an_islands_ring_may_begin_inside_the_square():
    p = [(0, 5), (0, -5), (-10, -5)], [(-10, 5), (0, 5)]  # (land on the left: the island reaches in from the west edge, its ring begins at (0, 5))
    whole = [(-10, 5), (0, 5), (0, -5), (-10, -5)]
    for w in ([*p], [*p][::-1]):
        assert sea_and_isles(w, 10) == sea_and_isles([whole], 10)
    assert sea_and_isles([whole], 10)[0]


def test_an_island_the_extract_has_not_comes_from_the_map():
    same = lambda x, y: (np.asarray(x, float), np.asarray(y, float))
    ring = [(0, 0), (1, 0), (1, 1), (0, 1)]  # (y down: clockwise on the ground)
    got = missing_isles(np.array([20.]), np.array([20.]), [ring, [(20, 20), (21, 20), (21, 21)]], same, same)
    assert len(got) == 1 and got[0][0] == got[0][-1]
    assert sea_and_isles([[(x, -y) for x, y in got[0]]], 10)[1]  # (y up again: an isle, land on its left)


def test_a_house_mapped_twice_is_drawn_once():
    sq = lambda x, w: [(x, 0), (x + w, 0), (x + w, 20), (x, 20)]
    L = Lines()
    for r, t in ((sq(0, 20), {}), (sq(1, 20), {"height": "60"}), (sq(100, 20), {"height": "12"}), (sq(101, 20), {"building:levels": "20"}),
                 (sq(200, 20), {"@d": "2020-01"}), (sq(200, 21), {"@d": "2024-01"}), (sq(300, 40), {}), (sq(300, 20), {})):
        L.add(r, t)
    L.freeze()
    assert mapped_twice(L, L.lon, L.lat) == {0, 4}  # (a base and its tower stay, and a wing beside its house)


def test_a_river_lines_width_puts_a_house_on_posts_but_never_leaves_it_out():
    river = lines([(0, 40), (80, 40), (80, 90)], attr=10)  # 5 m a side: no water area here at all
    sets = dict(rivers=river, bld=lines(box(20, 42, 28, 50), box(20, 60, 28, 68)), ms=lines(box(40, 37, 46, 43), box(77, 37, 83, 43)))
    assert marked(("bld", "ms"), EMPTY, water=lines(), land=lines(), **sets) == ({"bld": [STANDS, 0], "ms": [STANDS, STANDS]}, [])
    from pipeline.build.game_city import over_water_rows
    row = [100, 1, 20, 42, 28, 42, 28, 50, 20, 50]
    assert over_water_rows([row], [], [], 1500, [[10, 0, 40, 80, 40]]) == ({0}, set())
    assert over_water_rows([row], [], [], 1500, [[0, 0, 40, 80, 40]]) == (set(), set())  # (no width mapped: a line, not water)


def load_tests(loader, tests, pattern):  # (the suite runs unittest, which does not see plain functions)
    import unittest
    return unittest.TestSuite(unittest.FunctionTestCase(f) for n, f in list(globals().items()) if n.startswith("test_"))


def test_a_ring_thinned_to_a_window_covers_the_same():
    a = np.linspace(0, 2 * np.pi, 4000, endpoint=False)
    R = np.stack([np.cos(a), np.sin(a)], 1) * (300 + 200 * np.sin(7 * a))[:, None]
    for x, y in ((0, 0), (250, 0), (-300, -300), (90, -420), (900, 900)):
        t = thin(R, (x - 1, y - 1), (x + 101, y + 101))
        house = [np.array(box(x, y, x + 100, y + 100), float)]
        got = [over_water(house, W, [], x, y, 100)[0].tolist() for W in ([R], [t] if len(t) > 2 else [])]
        assert got[0] == got[1] and len(t) < len(R)

    def test_a_square_well_inside_the_2d_land_is_never_sea(self):
        r = np.array([(0, 0), (40, 0), (40, 40), (0, 40)], float)
        land = [(r, r.min(0), r.max(0), 1600)]
        squares = {(5, 5), (9, 5), (20, 5)}  # middles 18 and 2 units inside, and one out at sea
        self.assertEqual(off_dry_land(squares, land), {(20, 5)})
        self.assertEqual(off_dry_land(squares, land, deep=3), {(9, 5), (20, 5)})
