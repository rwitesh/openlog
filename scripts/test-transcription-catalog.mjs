import assert from "node:assert/strict";
import test from "node:test";
import {
  formatModelSize,
  modelFileUrl,
  TRANSCRIPTION_MODELS,
} from "../src/services/transcription/catalog.ts";

test("every model has a unique ID that is safe as a folder name", () => {
  const ids = TRANSCRIPTION_MODELS.map((model) => model.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9.-]+$/);
});

test("every model is pinned to a commit and every file has a size and SHA-256", () => {
  for (const model of TRANSCRIPTION_MODELS) {
    assert.match(model.revision, /^[0-9a-f]{40}$/, model.id);
    assert.ok(model.files.length > 0, model.id);
    for (const file of model.files) {
      assert.match(file.sha256, /^[0-9a-f]{64}$/, `${model.id}/${file.name}`);
      assert.ok(Number.isInteger(file.bytes) && file.bytes > 0, `${model.id}/${file.name}`);
    }
  }
});

test("every model has the files its engine needs", () => {
  for (const model of TRANSCRIPTION_MODELS) {
    const names = model.files.map((file) => file.name);
    const has = (part) => names.some((name) => name.includes(part));
    assert.ok(has("encoder") && has("decoder") && has("tokens.txt"), model.id);
    if (model.engine === "nemo_transducer") assert.ok(has("joiner"), model.id);
    // Whisper reads at most 30 seconds of audio at once.
    if (model.engine === "whisper") assert.ok(model.maxSegmentSeconds <= 30, model.id);
  }
});

test("every model says how much phone memory it needs", () => {
  for (const model of TRANSCRIPTION_MODELS) {
    // A model is loaded into memory whole, and the system and other apps need memory too.
    const fileGB = model.files.reduce((total, file) => total + file.bytes, 0) / 1e9;
    assert.ok(Number.isInteger(model.minMemoryGB), model.id);
    assert.ok(model.minMemoryGB >= fileGB * 4, model.id);
  }
});

test("file URLs point at the pinned commit", () => {
  const [model] = TRANSCRIPTION_MODELS;
  assert.equal(
    modelFileUrl(model, model.files[0]),
    `https://huggingface.co/${model.repository}/resolve/${model.revision}/${model.files[0].name}`
  );
});

test("sizes read like Android storage sizes", () => {
  const sized = (bytes) => ({ files: [{ bytes }] });
  assert.equal(formatModelSize(sized(671_607_391)), "672 MB");
  assert.equal(formatModelSize(sized(1_036_613_791)), "1.0 GB");
});
