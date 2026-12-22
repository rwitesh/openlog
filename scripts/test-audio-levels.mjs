import assert from "node:assert/strict";
import test from "node:test";
import { findWavData, levelsFromPcm, resampleLevels } from "../src/modules/audio/levels.ts";

test("levelsFromPcm draws silence low, quiet parts lower, and loud parts tall", () => {
  const samples = new Int16Array(96_000);
  samples.fill(2000, 32_000, 64_000);
  samples.fill(8000, 64_000);
  const levels = levelsFromPcm({
    sampleCount: samples.length,
    barCount: 3,
    read: (start, length) => samples.subarray(start, start + length),
  });
  assert.deepEqual(levels, [0, 0.5, 1]);
});

test("levelsFromPcm reads a small, fixed amount of a long recording", () => {
  let total = 0;
  levelsFromPcm({
    sampleCount: 3600 * 16_000,
    barCount: 48,
    read: (_, length) => {
      total += length;
      return new Int16Array(length);
    },
  });
  assert.equal(total, 48 * 16 * 512);
});

test("findWavData skips the chunks before the samples", () => {
  const bytes = Buffer.alloc(64);
  bytes.write("RIFF", 0);
  bytes.write("WAVE", 8);
  bytes.write("fmt ", 12);
  bytes.writeUInt32LE(16, 16);
  bytes.write("LIST", 36);
  bytes.writeUInt32LE(3, 40);
  bytes.write("data", 48);
  bytes.writeUInt32LE(1000, 52);
  assert.deepEqual(findWavData(bytes), { offset: 56, size: 1000 });
  assert.equal(findWavData(Buffer.from("not a wav file")), null);
});

test("resampleLevels keeps a short loud sound when there are fewer bars", () => {
  assert.deepEqual(resampleLevels([0.1, 0.9, 0.2, 0.1], 2), [0.9, 0.2]);
});
