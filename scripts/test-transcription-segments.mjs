import assert from "node:assert/strict";
import test from "node:test";
import { splitAtPauses } from "../src/services/transcription/segments.ts";

const RATE = 100;

/** Builds audio from [seconds, amplitude] parts. */
function audio(parts) {
  const out = [];
  for (const [seconds, amplitude] of parts) {
    for (let i = 0; i < seconds * RATE; i++) out.push(i % 2 ? amplitude : -amplitude);
  }
  return Float32Array.from(out);
}

test("splitAtPauses", async (t) => {
  await t.test("keeps short audio as one range", () => {
    const samples = audio([[5, 0.5]]);
    assert.deepEqual(splitAtPauses({ samples, sampleRate: RATE, maxSeconds: 10 }), [
      { start: 0, end: samples.length },
    ]);
  });

  await t.test("cuts long audio inside the pause near the limit", () => {
    const samples = audio([
      [8, 0.5],
      [1, 0],
      [8, 0.5],
    ]);
    const ranges = splitAtPauses({ samples, sampleRate: RATE, maxSeconds: 10 });
    assert.equal(ranges.length, 2);
    const cut = ranges[0].end;
    assert.ok(cut >= 8 * RATE && cut <= 9 * RATE, `cut at ${cut} is not inside the pause`);
    assert.equal(ranges[1].start, cut);
    assert.equal(ranges[1].end, samples.length);
  });

  await t.test("never makes a range longer than the limit", () => {
    const samples = audio([[35, 0.5]]);
    const ranges = splitAtPauses({ samples, sampleRate: RATE, maxSeconds: 10 });
    for (const { start, end } of ranges) assert.ok(end - start <= 10 * RATE);
    assert.equal(ranges.at(-1).end, samples.length);
  });

  await t.test("drops silent ranges", () => {
    const silent = audio([[25, 0]]);
    assert.deepEqual(splitAtPauses({ samples: silent, sampleRate: RATE, maxSeconds: 10 }), []);
  });
});
