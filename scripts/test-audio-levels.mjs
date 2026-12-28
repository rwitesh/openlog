import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeLevelsBox,
  encodeLevelsBox,
  levelsFromMetering,
  resampleLevels,
} from "../src/components/audio/levels.ts";

test("levelsFromMetering draws silence low, quiet parts lower, and loud parts tall", () => {
  const metering = [-160, -160, -52.04, -52.04, -40, -40];
  const levels = levelsFromMetering(metering, 3).map((level) => Math.round(level * 100) / 100);
  assert.deepEqual(levels, [0, 0.5, 1]);
});

test("levelsFromMetering fills a recording shorter than its bars, and missing moments", () => {
  const metering = [-20];
  metering[3] = -20;
  assert.deepEqual(levelsFromMetering(metering, 8), Array(8).fill(1));
});

test("levels survive the box in the recording's file", () => {
  const levels = [0, 0.2, 0.6, 1];
  const box = encodeLevelsBox(levels);
  assert.deepEqual(decodeLevelsBox(box), levels);
  assert.equal(Buffer.from(box).readUInt32BE(0), box.length);
  assert.equal(decodeLevelsBox(new Uint8Array(box.length)), null);
});

test("resampleLevels keeps a short loud sound when there are fewer bars", () => {
  assert.deepEqual(resampleLevels([0.1, 0.9, 0.2, 0.1], 2), [0.9, 0.2]);
});
