"""The Basis transcoder glue must not build code with eval/new Function: the page's CSP has 'wasm-unsafe-eval' only."""
import unittest
from pathlib import Path

JS = Path(__file__).resolve().parent.parent / "web/assets/game/basis/basis_transcoder.js"


class BasisNoEval(unittest.TestCase):
    def test_no_dynamic_code(self):
        s = JS.read_text()
        for bad in ("newFunc(Function", "new Function", "eval(", 'Function("return this")'):
            self.assertNotIn(bad, s, f"basis_transcoder.js builds code with {bad}")


if __name__ == "__main__":
    unittest.main()
