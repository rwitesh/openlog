import assert from "node:assert/strict";
import test from "node:test";
import { decodeLevelsBox, encodeLevelsBox } from "../src/components/audio/levels.ts";

test("levels survive the box in the recording's file", () => {
  const levels = [0, 0.2, 0.6, 1];
  const box = encodeLevelsBox(levels);
  assert.deepEqual(decodeLevelsBox(box), levels);
  assert.equal(Buffer.from(box).readUInt32BE(0), box.length);
  assert.equal(decodeLevelsBox(new Uint8Array(box.length)), null);
});
