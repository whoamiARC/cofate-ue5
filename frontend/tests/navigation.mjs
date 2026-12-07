import assert from "node:assert/strict";
import { dormRoute } from "../src/world/navigation.ts";
for (const a of [
  [-3.65, 1.83],
  [3.65, -2.48],
  [-4.34, 0],
]) {
  for (const b of [
    [3.65, -0.87],
    [-3.65, 2.58],
    [0, -2.95],
  ]) {
    const path = dormRoute(a, b);
    assert.deepEqual(path.at(-1), b);
    assert.equal(path[0][1], a[1]);
    assert.equal(path[1][1], b[1]);
    assert.ok(Math.max(Math.abs(path[0][0]), Math.abs(path[1][0])) <= 1.86);
  }
}
assert.deepEqual(dormRoute([0, 0], [0, 0]), []);
