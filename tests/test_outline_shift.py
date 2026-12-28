import importlib.util
import unittest


@unittest.skipUnless(importlib.util.find_spec("scipy"), "needs scipy")
class OutlineShift(unittest.TestCase):
    def test_a_known_shift_is_found(self):
        from pipeline import outline_shift
        outline_shift.demo()

    @unittest.skipUnless(importlib.util.find_spec("shapely"), "needs shapely")
    def test_a_notable_building_and_its_second_witness(self):
        from pipeline import notable
        notable.demo()
