import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./play-release-notes.mjs", import.meta.url));

test("the notes use the language of the store listing", () => {
  const outputDir = mkdtempSync(join(tmpdir(), "play-notes-"));
  try {
    execFileSync(process.execPath, [script, "1.4.8", outputDir]);
    assert.deepEqual(readdirSync(outputDir), ["whatsnew-en-GB"]);
  } finally {
    rmSync(outputDir, { recursive: true });
  }
});
