import unittest


class Canary(unittest.TestCase):
    def test_fails_on_purpose(self):
        self.fail("CI proof: this PR must not merge")
