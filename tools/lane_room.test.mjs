// node tools/lane_room.test.mjs: a street with no room between the houses is closed; an underpass too, until the scene draws the way under the house.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const { drawnRoom, roomOf } = await import(pathToFileURL(new URL("lane_room.mjs", import.meta.url).pathname));
const edge = (o) => ({ cls: 4, a: 0, b: 1, pts: [0, 0, 40, 0], cum: [0, 40], len: 40, oneway: 0, lanesF: 0, lanesB: 0, width: 0, flags: 0, layer: 0, osm: 7, row: 0, ...o });
const house = (y0, y1) => [6, 1, 10, y0, 30, y0, 30, y1, 10, y1], over = [house(-9, 9)];
const f = (e, h, open, flags = { tunnel: 16, covered: 8192 }) => { const q = roomOf({ edges: [edge(e)] }, h, [], open, flags); return [q.room[0], q.closed[0]?.[1]]; };
assert.deepEqual(f({}, over), [1, "no room"]);
assert.deepEqual(f({ flags: 16, layer: -1 }, over), [1, "underpass not drawn"]);
assert.deepEqual(f({ flags: 8192 }, over), [1, "underpass not drawn"]);
assert.deepEqual(f({ flags: 8192 }, over, [], { tunnel: 16 }), [1, "no room"], "a file that does not know the tag");
assert.deepEqual(f({ flags: 1024 }, over), [1, "no room"], "another flag");
assert.equal(f({ flags: 16, layer: -1 }, over, [7])[0], undefined, "drawn: open");
assert.equal(f({ flags: 8, layer: 1 }, over)[0], undefined, "a bridge is over it");
assert.equal(f({}, [house(-9, 0.5)])[1], undefined, "a house on the axis with room beside it: the data's fault, not closed");
assert.deepEqual(f({}, [house(1.5, 9), house(-9, -1.5)]), [20, undefined], "2 m left");
assert.throws(() => roomOf({ edges: [edge({ row: undefined })] }, [house(1.5, 9)]), /row/, "never a key \"undefined\"");
{ // what the role-play draws there, by the way and not by the edge, and the houses it keeps
  const line = (w, y0 = 0) => Object.assign([4, -20, y0, 90, y0], { w }), e = edge({ width: 6 }), d = (roads, buildings_ms = []) => drawnRoom({ roads, buildings: [], buildings_ms })(e);
  assert.equal(d([line(3)]), 3); assert.equal(d([line(3), Object.assign([4, 20, -30, 20, 30], { w: 1 })]), 3, "a street across says nothing"); assert.equal(d([line(3, 5)]), Infinity, "not drawn");
  assert.equal(d([line(3)], [house(1.25, 9)]), 2.5);
}
console.log("lane_room ok");
