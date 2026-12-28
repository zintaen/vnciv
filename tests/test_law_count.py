"""The simulated traffic keeps the law while one simulation runs on for 30 minutes (tools/law_count.mjs: goal 0 for each rule),
and neither its time per step nor its memory grows. Two small squares here; all the others by hand after a change to the traffic."""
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
import assert from "node:assert"; import { rearOut } from "./tools/law_count.mjs";
const E = (id, a, b, len) => ({ id, a, b, len, pts: [0, 0, len, 0], oneway: 0 }), edges = [E(0, 0, 1, 12), E(1, 1, 2, 24), E(2, 0, 3, 50), E(3, 0, 4, 50)], g = { edges, nodes: [{ e: [0, 2, 3] }, { e: [0, 1] }, { e: [1] }, { e: [2] }, { e: [3] }] };
const at = (id, s) => rearOut(g, { e: edges[id], dir: 1, s, len: 2 }, () => 9.3);
assert(at(1, 2.2)); assert(!at(0, 9)); assert(at(0, 10.4)); edges[0].len = 6; assert(!at(1, 2.2)); assert(at(1, 4.4));
"""], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr[-2000:])

    def test_thirty_minutes(self):
        r = subprocess.run(["node", "--expose-gc", "tools/law_count.mjs", "lao-cai", "da-lat"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, (r.stdout + r.stderr)[-3000:])


if __name__ == "__main__":
    unittest.main()
