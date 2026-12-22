import assert from "node:assert/strict";
import test from "node:test";
import { rowItemWidth } from "../src/modules/entry/utils/rowItemWidth.ts";

const timeline = { edgeInset: 0, gap: 8, preferred: 150 };

test("part of the next photo shows when a row scrolls", () => {
  // The timeline row on a small phone, a large phone, and a tablet.
  assert.equal(rowItemWidth({ ...timeline, rowWidth: 241, count: 10 }), 179);
  assert.equal(rowItemWidth({ ...timeline, rowWidth: 353, count: 10 }), 146);
  assert.equal(rowItemWidth({ ...timeline, rowWidth: 689, count: 10 }), 152);
});

test("photos that fit fill the row", () => {
  assert.equal(rowItemWidth({ ...timeline, rowWidth: 353, count: 2 }), 172);
});

test("a row uses the preferred width until it is measured", () => {
  assert.equal(rowItemWidth({ ...timeline, rowWidth: 0, count: 10 }), 150);
});
