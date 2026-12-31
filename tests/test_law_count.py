"""How tools/law_count.mjs counts. The count itself over 30 simulated minutes: test_node.py test_thirty_minutes, beside the other node tests."""
import pathlib
import shutil
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


@unittest.skipUnless(shutil.which("node"), "no node")
class LawCount(unittest.TestCase):
    def test_whom_it_brakes_for(self):
        """One that brakes for b counts, whatever it brakes at; one behind somebody else, with b long gone, does not."""
        r = subprocess.run(["node", "--input-type=module", "-e", """
import assert from "node:assert"; import { brakesFor } from "./tools/law_count.mjs";
const a = (o) => ({ x: 0, y: 0, h: 0, len: 2, w: 0.7, atLine: false, eases: null, stuckOn: null, ...o }), b = (x, y) => ({ x, y, len: 2, w: 0.7 }), far = b(24, 2.2);
assert(!brakesFor(a(), far)); assert(!brakesFor(a({ stuckOn: b(3, 0) }), far)); assert(brakesFor(a({ stuckOn: b(3, 0), atLine: true }), far)); assert(brakesFor(a({ atLine: true }), far));
assert(brakesFor(a({ eases: far }), far)); assert(brakesFor(a({ stuckOn: far }), far)); assert(brakesFor(a(), b(6, 0.5)));
"""], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr[-2000:])

    def test_rear_out_of_a_junction(self):
        """Behind a mere bend the way counts on from the junction before it; at a junction from the junction itself."""
        r = subprocess.run(["node", "--input-type=module", "-e", """
import assert from "node:assert"; import { rearOut } from "./tools/law_count.mjs"; import { stopLine } from "./web/js/core/traffic.js";
const E = (id, a, b, len, ...pts) => ({ id, a, b, len, pts, oneway: 0, lanes: 1 }), edges = [E(0, 0, 1, 12, 0, 0, 12, 0), E(1, 1, 2, 24, 12, 0, 36, 0), E(2, 0, 3, 50, 0, 0, -50, 0), E(3, 0, 4, 50, 0, 0, 0, 50)], g = { edges, nodes: [{ e: [0, 2, 3] }, { e: [0, 1] }, { e: [1] }, { e: [2] }, { e: [3] }] };
const at = (id, s) => rearOut(g, { e: edges[id], dir: 1, s, len: 2 }), L = stopLine(g, 0, 0);
assert(L > 3 && L < 11); assert(at(1, 2.2)); assert(!at(0, L + 0.9)); assert(at(0, L + 1.1)); edges[0].len = L - 3; assert(!at(1, 3.9)); assert(at(1, 4.1));
"""], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr[-2000:])


if __name__ == "__main__":
    unittest.main()
