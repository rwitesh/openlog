import assert from "node:assert/strict";
import test from "node:test";
import { upcomingWithin } from "../src/components/timeline/upcoming.ts";

const now = new Date(2026, 11, 18, 21, 0).getTime();
const inDays = (days) => ({ id: `d${days}`, createdAt: now + days * 24 * 60 * 60 * 1000 });
const ids = (entries) => entries.map((entry) => entry.id);

test("upcoming within keeps tomorrow through the next 7 days, in order", () => {
  const upcoming = [inDays(30), inDays(7), inDays(6), inDays(1)];
  assert.deepEqual(ids(upcomingWithin({ upcoming, now, days: 7 })), ["d7", "d6", "d1"]);
  const dayEight = new Date(2026, 11, 26, 0, 0).getTime();
  assert.deepEqual(upcomingWithin({ upcoming: [{ createdAt: dayEight }], now, days: 7 }), []);
});
