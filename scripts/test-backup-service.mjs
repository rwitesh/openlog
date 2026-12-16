import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

const android = { started: [], updates: [], stop: null, task: null };
globalThis.__android = android;

const fakes = {
  expo: `export const requireOptionalNativeModule = () => ({
    start: (progress) => globalThis.__android.started.push(progress),
    update: (progress) => globalThis.__android.updates.push(progress),
    addListener: (_event, listener) => { globalThis.__android.stop = listener; },
  });`,
  "react-native": `export const Platform = { OS: "android" };
    export const AppRegistry = {
      registerHeadlessTask: (_key, getTask) => { globalThis.__android.task = getTask(); },
    };`,
  "@/shared/utils/devLog": "export function reportError() {}",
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
const { startBackupService } = await import("../src/services/backup/service.ts");

/** Reports whether the Android service would still run. */
async function isHeld(task) {
  const pending = Symbol("pending");
  const turn = new Promise((resolve) => setTimeout(() => resolve(pending), 0));
  return (await Promise.race([task, turn])) === pending;
}

const run = (title, onStop = () => undefined) =>
  startBackupService({ title, onStop, progress: { text: "Preparing" } });

test.beforeEach(() => {
  android.started = [];
  android.updates = [];
});

test("the service lasts until the last run ends", async () => {
  const first = run("Backup");
  const task = android.task();
  const second = run("Restore");
  first.end();
  assert.equal(await isHeld(task), true);
  second.end();
  assert.equal(await isHeld(task), false);
});

test("a run that ends before Android starts the service does not leave it running", async () => {
  run("Backup").end();
  assert.equal(await isHeld(android.task()), false);
});

test("Stop in the notification stops the run that it shows", () => {
  const stopped = [];
  const first = run("Backup", () => stopped.push("backup"));
  const second = run("Restore", () => stopped.push("restore"));
  android.stop();
  second.end();
  assert.equal(android.updates.at(-1).title, "Backup");
  android.stop();
  first.end();
  assert.deepEqual(stopped, ["restore", "backup"]);
});

test("fast progress is thinned out, but a new step always shows", () => {
  const backup = run("Backup");
  for (let done = 0; done < 100; done++) backup.update({ text: `${done}`, done, total: 100 });
  assert.ok(android.updates.length <= 2);
  backup.update({ text: "Saving the backup" });
  assert.equal(android.updates.at(-1).text, "Saving the backup");
  backup.end();
});
