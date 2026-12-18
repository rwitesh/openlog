import assert from "node:assert/strict";
import test from "node:test";
import { entrySummary, upcomingWithin } from "../src/modules/timeline/utils/upcoming.ts";
import { formatSoonWhen } from "../src/shared/utils/dates.ts";

const now = new Date(2026, 11, 18, 21, 0).getTime();
const inDays = (days) => ({ id: `d${days}`, createdAt: now + days * 24 * 60 * 60 * 1000 });
const ids = (entries) => entries.map((entry) => entry.id);

test("upcoming within keeps tomorrow through the next 7 days, in order", () => {
  const upcoming = [inDays(30), inDays(7), inDays(6), inDays(1)];
  assert.deepEqual(ids(upcomingWithin({ upcoming, now, days: 7 })), ["d7", "d6", "d1"]);
  const dayEight = new Date(2026, 11, 26, 0, 0).getTime();
  assert.deepEqual(upcomingWithin({ upcoming: [{ createdAt: dayEight }], now, days: 7 }), []);
});

test("entry summary uses the first line of text, else the kind of content", () => {
  const empty = { images: [], audios: [], attachments: [] };
  assert.equal(
    entrySummary({ ...empty, text: "\n  Call the bank  \nabout the card" }),
    "Call the bank"
  );
  assert.equal(entrySummary({ ...empty, images: ["a.jpg"] }), "Photo");
  assert.equal(entrySummary({ ...empty, audios: ["a.m4a"] }), "Recording");
  assert.equal(entrySummary(empty), "Entry");
});

test("soon labels name the day plainly", () => {
  const at = (days, hour) => new Date(2026, 11, 18 + days, hour, 30).getTime();
  assert.equal(formatSoonWhen(at(0, 22), now), "Today · 10:30 PM");
  assert.equal(formatSoonWhen(at(1, 9), now), "Tomorrow · 9:30 AM");
  assert.equal(formatSoonWhen(at(3, 9), now), "Mon · 9:30 AM");
  assert.equal(formatSoonWhen(at(30, 9), now), "Jan 17 · 9:30 AM");
});
