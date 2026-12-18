import assert from "node:assert/strict";
import test from "node:test";
import { upcomingPreview } from "../src/modules/timeline/utils/upcoming.ts";

const now = new Date(2026, 11, 18, 21, 0).getTime();
const inDays = (days) => ({ id: `d${days}`, createdAt: now + days * 24 * 60 * 60 * 1000 });
const ids = (entries) => entries.map((entry) => entry.id);

test("upcoming preview keeps the soonest entries of the next week, newest first", () => {
  const upcoming = [inDays(30), inDays(6), inDays(5), inDays(3), inDays(1)];
  assert.deepEqual(ids(upcomingPreview(upcoming, now)), ["d5", "d3", "d1"]);
});

test("upcoming preview shows only the next entry when the week is empty", () => {
  const upcoming = [inDays(40), inDays(12)];
  assert.deepEqual(ids(upcomingPreview(upcoming, now)), ["d12"]);
});

test("upcoming preview is empty when nothing is upcoming", () => {
  assert.deepEqual(upcomingPreview([], now), []);
});
