import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

const stored = { text: null };
globalThis.__resultsFile = stored;

const fakes = {
  "expo-file-system": `
    const stored = globalThis.__resultsFile;
    export const Paths = { document: "" };
    export class File {
      get exists() { return stored.text !== null; }
      textSync() { return stored.text; }
      write(text) { stored.text = text; }
    }`,
  react: "export const useSyncExternalStore = () => {};",
  "@/shared/utils/devLog": "export function logDevWarning() {} export function reportError() {}",
};
const hooks = `
const fakes = ${JSON.stringify(fakes)};
export async function resolve(specifier, context, next) {
  if (specifier in fakes) return { url: "fake:" + specifier, shortCircuit: true };
  return next(specifier, context);
}
export async function load(url, context, next) {
  if (url.startsWith("fake:")) return { format: "module", source: fakes[url.slice(5)], shortCircuit: true };
  return next(url, context);
}`;
register(`data:text/javascript,${encodeURIComponent(hooks)}`);

let launches = 0;
/** Loads the module again, as when Android stops the app and the person opens it later. */
const launchApp = () => import(`../src/services/backup/utils/status.ts?launch=${++launches}`);

test.beforeEach(() => {
  stored.text = null;
});

test("a finished restore is still known after the app starts again", async () => {
  const done = { state: "done", at: Date.now(), entries: 3 };
  (await launchApp()).setBackupResult("driveRestore", done);
  const app = await launchApp();
  assert.deepEqual(app.getBackupResult("driveRestore"), done);
  assert.equal(app.getBackupResult("localRestore"), undefined);
});

test("work that stopped with the app is reported as failed", async () => {
  const app = await launchApp();
  for (const operation of ["localBackup", "localRestore", "driveRestore"]) {
    app.setBackupResult(operation, { state: "running", at: Date.now() });
    assert.equal(app.getBackupResult(operation).state, "running");
  }
  const restarted = await launchApp();
  for (const operation of ["localBackup", "localRestore", "driveRestore"]) {
    const result = restarted.getBackupResult(operation);
    assert.equal(result.state, "failed");
    assert.equal(result.message, "Try again.");
  }
});

test("a stop and an old failure are not shown again later", async () => {
  const app = await launchApp();
  const eightDaysAgo = Date.now() - 8 * 24 * 60 * 60 * 1000;
  app.setBackupResult("driveRestore", { state: "stopped" });
  app.setBackupResult("localRestore", { state: "failed", at: eightDaysAgo, message: "Old." });
  app.setBackupResult("localBackup", { state: "failed", at: Date.now(), message: "New." });
  const restarted = await launchApp();
  assert.equal(restarted.getBackupResult("driveRestore"), undefined);
  assert.equal(restarted.getBackupResult("localRestore"), undefined);
  assert.equal(restarted.getBackupResult("localBackup").message, "New.");
});

test("a damaged results file does not stop the app", async () => {
  stored.text = "{";
  assert.equal((await launchApp()).getBackupResult("localBackup"), undefined);
});
