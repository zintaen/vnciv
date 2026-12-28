"""What may never be broken (pipeline/build/game_kept.py)."""
import unittest

from pipeline.build import game_city as G, game_kept as K

LON, LAT = 106.7, 10.77


class Kept(unittest.TestCase):
    def test_houses_in_the_grounds_at_the_point_and_at_the_landmark_are_kept_and_no_other(self):
        kx, ky = G.scene_scale("x", LAT)
        box = lambda x, y: [10, 0, x, y, x + 8, y, x + 8, y + 8, x, y + 8]
        rows = [box(0, 0), box(100, 0), box(200, 0), box(-200, -200)]
        scene = dict(id="x", origin=dict(lon=LON, lat=LAT), half_m=500, buildings=rows, buildings_ms=[box(20, 20), box(300, 300)],
                     landmarks=[dict(x=204, y=4, kind="museum")])
        ll = lambda q: [(LON + x / kx, LAT + y / ky) for x, y in q]
        found = [("worship", ll([(-10, -10), (40, -10), (40, 40), (-10, 40)]), False), ("government", ll([(104, 6)]), False),
                 ("heritage", ll([(-300, 300)]), False)]
        got = K.mark(scene, found)
        self.assertEqual((scene["kept"]["b"], scene["kept"]["ms"]), ([0, 1, 1], [0]))
        self.assertEqual(scene["kept"]["ground"], [[-10, -10, 40, -10, 40, 40, -10, 40], [-305, 295, -295, 295, -295, 305, -305, 305]])
        self.assertEqual((got["buildings"], got["grounds"], got["landmark"], got["point, no building"]), (4, 2, 1, 1))

    def test_what_the_tags_say(self):
        self.assertEqual(K.kind(dict(building="pagoda")), "worship")
        self.assertEqual(K.kind(dict(historic="citadel")), "heritage")
        self.assertEqual(K.kind(dict(office="government")), "government")
        self.assertEqual([K.kind(t) for t in (dict(amenity="school"), {"amenity": "school", "operator:type": "private"}, dict(landuse="cemetery"),
                                              dict(historic="memorial"), dict(building="yes"))], ["government", None, "cemetery", "monument", None])
        self.assertIsNone(K.kind(dict(building="yes", historic="no", amenity="cafe")))


if __name__ == "__main__":
    unittest.main()
