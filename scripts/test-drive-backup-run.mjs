import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

// The real backup and restore code runs end to end against an in-memory phone (files and SQLite)
// and an in-memory Google Drive, so a test can stop a run at any Drive request.
const phone = { files: new Map(), dirs: new Set(), network: "WIFI" };
const drive = {
  files: new Map(),
  nextId: 1,
  clock: 0,
  requests: [],
  failAt: null,
  onRequest: null,
  plus: true,
  uploads: new Map(),
};
globalThis.__phone = phone;
globalThis.__drive = drive;
globalThis.__md5 = (bytes) => createHash("md5").update(bytes).digest("hex");

const fakeFileSystem = `
const fs = globalThis.__phone;
const join = (parts) => parts
  .map((part) => (typeof part === "string" ? part : part.uri))
  .reduce((base, part) => (base ? base.replace(/\\/$/, "") + "/" + part.replace(/^\\//, "") : part), "");
export const FileMode = { ReadOnly: "r", WriteOnly: "w" };
export const UploadType = { BINARY_CONTENT: 0 };
export class Directory {
  constructor(...parts) { this.uri = join(parts); }
  get exists() { return fs.dirs.has(this.uri); }
  create() { fs.dirs.add(this.uri); }
  delete() {
    const prefix = this.uri + "/";
    for (const uri of [...fs.files.keys()]) if (uri.startsWith(prefix)) fs.files.delete(uri);
    for (const uri of [...fs.dirs]) if (uri === this.uri || uri.startsWith(prefix)) fs.dirs.delete(uri);
  }
  list() {
    const prefix = this.uri + "/";
    const isChild = (uri) => uri.startsWith(prefix) && !uri.slice(prefix.length).includes("/");
    return [
      ...[...fs.files.keys()].filter(isChild).map((uri) => new File(uri)),
      ...[...fs.dirs].filter(isChild).map((uri) => new Directory(uri)),
    ];
  }
  get name() { return this.uri.slice(this.uri.lastIndexOf("/") + 1); }
}
export class File {
  constructor(...parts) { this.uri = join(parts); }
  get name() { return this.uri.slice(this.uri.lastIndexOf("/") + 1); }
  get exists() { return fs.files.has(this.uri); }
  get size() { return fs.files.get(this.uri)?.length ?? 0; }
  info(options) {
    const bytes = fs.files.get(this.uri);
    if (!bytes) return { exists: false };
    return { exists: true, size: bytes.length, modificationTime: 1, md5: options?.md5 ? globalThis.__md5(bytes) : undefined };
  }
  create() { fs.files.set(this.uri, new Uint8Array(0)); }
  write(data) { fs.files.set(this.uri, typeof data === "string" ? new TextEncoder().encode(data) : data); }
  textSync() { return new TextDecoder().decode(fs.files.get(this.uri)); }
  bytesSync() { return fs.files.get(this.uri); }
  delete() { fs.files.delete(this.uri); }
  // The native move runs on another thread, so the file is not there until the promise resolves.
  async move(destination, options) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    this.moveSync(destination, options);
  }
  moveSync(destination, options) {
    if (destination.exists && !options?.overwrite) throw new Error("The destination exists.");
    fs.files.set(destination.uri, fs.files.get(this.uri));
    fs.files.delete(this.uri);
    this.uri = destination.uri;
  }
  open() {
    const uri = this.uri;
    return {
      offset: 0,
      readBytes(length) {
        const chunk = fs.files.get(uri).slice(this.offset, this.offset + length);
        this.offset += chunk.length;
        return chunk;
      },
      writeBytes(chunk) { fs.files.set(uri, new Uint8Array(Buffer.concat([fs.files.get(uri), chunk]))); },
      close() {},
    };
  }
  static async downloadFileAsync(url, destination) {
    const id = /files\\/([^?]+)/.exec(url)[1];
    globalThis.__driveRequest("download " + globalThis.__drive.files.get(id)?.name);
    const file = globalThis.__drive.files.get(id);
    if (!file) throw new Error("status: 404");
    fs.files.set(destination.uri, file.bytes);
  }
}
export class UploadTask {
  constructor(source, url) { this.source = source; this.url = url; }
  async uploadAsync() {
    const meta = globalThis.__drive.uploads.get(this.url);
    globalThis.__driveRequest("upload " + meta.name);
    const file = globalThis.__driveStore({ ...meta, bytes: fs.files.get(this.source.uri) });
    return { status: 200, body: JSON.stringify(file) };
  }
}
export const Paths = {
  document: new Directory("file:///documents"),
  cache: new Directory("file:///cache"),
  availableDiskSpace: 1e12,
};
`;

const fakeExpo = `
export const requireOptionalNativeModule = () => ({
  authorizeAsync: async ({ scopes }) => ({ accessToken: "token", grantedScopes: scopes }),
  clearTokenAsync: async () => {},
  revokeAccessAsync: async () => {},
});
`;

const hooks = `
import { existsSync } from "node:fs";
const root = ${JSON.stringify(new URL("../src/", import.meta.url).href)};
const fakes = {
  expo: ${JSON.stringify(fakeExpo)},
  react: "export const useSyncExternalStore = () => {};",
  "react-native": "export const Platform = { OS: 'android' };",
  "react-native-quick-crypto": 'export * from "node:crypto"; export { Buffer } from "node:buffer";',
  "expo-file-system": ${JSON.stringify(fakeFileSystem)},
  "expo-file-system/legacy": "export {};",
  "expo-network": "export const NetworkStateType = { WIFI: 'WIFI', ETHERNET: 'ETHERNET' }; export async function getNetworkStateAsync() { return { isConnected: true, type: globalThis.__phone.network }; }",
  "expo-secure-store": "const items = new Map(); export async function setItemAsync(k, v) { items.set(k, v); } export async function getItemAsync(k) { return items.get(k) ?? null; } export async function deleteItemAsync(k) { items.delete(k); }",
  "expo-sqlite": "export const defaultDatabaseDirectory = null;",
  "@/services/db/database": "export async function runDb(fn) { return fn(globalThis.__driveTestDb); }",
  "@/services/purchases/purchases": "export async function hasPlusAccess() { return globalThis.__drive.plus; }",
  "@/modules/entry/store/EntryStore": "export function notifyStoreReload() {}",
  "@/services/drafts/store": "export async function discardAllDrafts() {}",
  "@/services/db/settings": "export function notifySettingsReplaced() {}",
  "@/shared/utils/appInfo": "export const APP_VERSION = '1.0.0';",
  "@/shared/utils/devLog": "export function reportError() {} export function logDevWarning() {}",
};
function moduleUrl(base) {
  return existsSync(new URL(base + ".ts")) ? base + ".ts" : base + "/index.ts";
}
export async function resolve(specifier, context, next) {
  if (specifier in fakes) return { url: "fake:" + specifier, shortCircuit: true };
  if (specifier.startsWith("@/")) return { url: moduleUrl(root + specifier.slice(2)), shortCircuit: true };
  if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL?.startsWith(root)) {
    return { url: moduleUrl(new URL(specifier, context.parentURL).href), shortCircuit: true };
  }
  return next(specifier, context);
}
export async function load(url, context, next) {
  if (url.startsWith("fake:")) return { format: "module", source: fakes[url.slice(5)], shortCircuit: true };
  return next(url, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(hooks)}`);

/** Counts a Drive request. From failAt on, every request fails, as when the app stops. */
globalThis.__driveRequest = (name) => {
  drive.requests.push(name);
  drive.onRequest?.(name);
  // The client retries network errors with long waits, but it never retries a SyntaxError.
  if (drive.failAt !== null && drive.requests.length >= drive.failAt) throw new SyntaxError("stop");
};
globalThis.__driveStore = ({ name, appProperties, bytes }) => {
  const id = String(drive.nextId++);
  const file = {
    id,
    name,
    appProperties,
    bytes,
    createdTime: new Date(++drive.clock).toISOString(),
  };
  drive.files.set(id, file);
  return publicFile(file);
};
function publicFile({ bytes, ...file }) {
  return { ...file, size: String(bytes.length), md5Checksum: globalThis.__md5(bytes) };
}
globalThis.fetch = async (url, init = {}) => {
  const { pathname } = new URL(url);
  if (init.method === "POST") {
    const meta = JSON.parse(init.body);
    globalThis.__driveRequest(`start ${meta.name}`);
    const session = `https://upload.test/${drive.uploads.size}`;
    drive.uploads.set(session, meta);
    return new Response(null, { status: 200, headers: { Location: session } });
  }
  if (init.method === "DELETE") {
    const id = pathname.split("/").at(-1);
    globalThis.__driveRequest(`delete ${drive.files.get(id)?.name}`);
    drive.files.delete(id);
    return new Response(null, { status: 204 });
  }
  globalThis.__driveRequest("list");
  return Response.json({ files: [...drive.files.values()].map(publicFile) });
};

const sql = new DatabaseSync(":memory:");
globalThis.__driveTestDb = {
  execAsync: async (source) => sql.exec(source),
  runAsync: async (source, ...params) => sql.prepare(source).run(...params.flat()),
  getFirstAsync: async (source, ...params) => sql.prepare(source).get(...params.flat()) ?? null,
  getAllAsync: async (source, ...params) => sql.prepare(source).all(...params.flat()),
  withTransactionAsync: async (task) => {
    sql.exec("BEGIN");
    try {
      await task();
      sql.exec("COMMIT");
    } catch (error) {
      sql.exec("ROLLBACK");
      throw error;
    }
  },
};
const { initializeDatabaseSchema } = await import("../src/services/db/schema.ts");
await initializeDatabaseSchema(globalThis.__driveTestDb);
const { runDriveBackup, startNewDriveBackup } = await import(
  "../src/services/googleDrive/backup.ts"
);
const { deleteLeftoverDriveFiles, findDriveBackup, restoreFromDrive, unlockDriveBackup } =
  await import("../src/services/googleDrive/restore.ts");
const { getDriveConfig, resetDriveConfig, updateDriveConfig } = await import(
  "../src/services/googleDrive/state.ts"
);

const PASSWORD = "garden-notes-2026";
const session = () => ({ accountEmail: "person@example.com", interactive: true });
const MEDIA = "file:///documents/media/";

function addEntry(id, text, media) {
  phone.dirs.add(MEDIA.slice(0, -1));
  phone.files.set(MEDIA + media, new TextEncoder().encode(`${media} `.repeat(50)));
  sql
    .prepare(
      "INSERT INTO entries (id, created_at, updated_at, text, images) VALUES (?, 1, 1, ?, ?)"
    )
    .run(id, text, JSON.stringify([media]));
}

function timeline() {
  const entries = sql.prepare("SELECT id, text, images FROM entries ORDER BY id").all();
  const media = [...phone.files]
    .filter(([uri]) => uri.startsWith(MEDIA))
    .map(([uri, bytes]) => [uri, Buffer.from(bytes).toString()])
    .sort();
  return JSON.stringify({ entries, media });
}

function clearTimeline() {
  sql.exec("DELETE FROM entries; DELETE FROM tags; DELETE FROM settings;");
  for (const uri of [...phone.files.keys()]) if (uri.startsWith(MEDIA)) phone.files.delete(uri);
}

function snapshotNames() {
  return [...drive.files.values()]
    .map((file) => file.name)
    .filter((name) => /^snapshot/.test(name));
}

async function restoreNewest(password = PASSWORD) {
  const listing = await findDriveBackup(session());
  const dataKey = listing.header.encryption
    ? await unlockDriveBackup(listing.header, password)
    : null;
  return restoreFromDrive({
    session: session(),
    listing,
    snapshot: listing.snapshots[0].file,
    dataKey,
  });
}

/** Runs the task once for each Drive request it makes, stopped at that request. */
async function stopAtEachRequest({ prepare, task, check }) {
  for (let stopAt = 1; ; stopAt++) {
    await prepare();
    drive.requests = [];
    drive.failAt = stopAt;
    const failed = await task().then(
      () => false,
      () => true
    );
    drive.failAt = null;
    await check({ stopAt, failed });
    if (!failed) return stopAt;
  }
}

test.beforeEach(() => {
  clearTimeline();
  phone.files.clear();
  phone.dirs.clear();
  drive.files.clear();
  drive.requests = [];
  drive.failAt = null;
  drive.onRequest = null;
  drive.plus = true;
  phone.network = "WIFI";
  resetDriveConfig();
});

for (const password of [PASSWORD, null]) {
  const label = password ? "encrypted" : "plain";

  test(`a ${label} backup restores every entry and file on an empty phone`, async () => {
    addEntry("a", "secret words", "a.jpg");
    addEntry("b", null, "b.m4a");
    const before = timeline();
    await startNewDriveBackup({ session: session(), password });
    assert.equal(await runDriveBackup({ trigger: "manual" }), true);
    if (password) {
      for (const { bytes } of drive.files.values()) {
        assert.doesNotMatch(Buffer.from(bytes).toString("latin1"), /secret words|a\.jpg/);
      }
    }

    clearTimeline();
    assert.equal((await restoreNewest(password)).entries, 2);
    assert.equal(timeline(), before);
  });
}

test("a backup stopped at any request leaves the last good backup restorable", async () => {
  let good;
  await stopAtEachRequest({
    prepare: async () => {
      clearTimeline();
      drive.files.clear();
      addEntry("a", "first", "a.jpg");
      good = timeline();
      // Without encryption, because the key derivation is slow on purpose.
      await startNewDriveBackup({ session: session(), password: null });
      await runDriveBackup({ trigger: "manual" });
      addEntry("b", "second", "b.jpg");
    },
    task: () => runDriveBackup({ trigger: "manual" }),
    check: async ({ stopAt }) => {
      const full = timeline();
      const saved = snapshotNames().length;
      await restoreNewest();
      // The new snapshot counts only once it is complete. Before that, the old one restores.
      assert.equal(timeline(), saved === 2 ? full : good, `stopped at request ${stopAt}`);
    },
  });
});

test("a restore stopped at any request leaves the timeline and its files as they were", async () => {
  addEntry("old", "in the backup", "old.jpg");
  addEntry("old2", "in the backup", "old2.jpg");
  const backedUp = timeline();
  await startNewDriveBackup({ session: session(), password: null });
  await runDriveBackup({ trigger: "manual" });
  let current;
  await stopAtEachRequest({
    prepare: async () => {
      clearTimeline();
      addEntry("new", "only on this phone", "new.jpg");
      current = timeline();
    },
    task: () => restoreNewest(),
    check: async ({ stopAt, failed }) => {
      assert.equal(timeline(), failed ? current : backedUp, `stopped at request ${stopAt}`);
      assert.deepEqual(
        [...phone.files.keys()].filter((uri) => uri.startsWith("file:///cache/")),
        []
      );
    },
  });
});

test("a restore rejects a damaged or missing file and keeps the timeline", async () => {
  addEntry("a", "words", "a.jpg");
  await startNewDriveBackup({ session: session(), password: PASSWORD });
  await runDriveBackup({ trigger: "manual" });
  const media = [...drive.files.values()].find((file) => file.name.startsWith("media-"));
  clearTimeline();
  addEntry("new", "only on this phone", "new.jpg");
  const current = timeline();

  const whole = media.bytes;
  media.bytes = whole.slice(0, -1);
  await assert.rejects(restoreNewest(), /damaged/);
  media.bytes = whole.with(40, whole[40] ^ 1);
  await assert.rejects(restoreNewest(), /damaged/);
  drive.files.delete(media.id);
  await assert.rejects(restoreNewest(), /missing/);
  await assert.rejects(restoreNewest("wrong password"), /not correct/);
  assert.equal(timeline(), current);
});

test("Drive keeps the last 7 backups and the files that they use", async () => {
  await startNewDriveBackup({ session: session(), password: PASSWORD });
  addEntry("gone", "deleted later", "gone.jpg");
  await runDriveBackup({ trigger: "manual" });
  sql.exec("DELETE FROM entries");
  phone.files.delete(`${MEDIA}gone.jpg`);
  addEntry("kept", "stays", "kept.jpg");
  const mediaCount = () =>
    [...drive.files.values()].filter((file) => file.name.startsWith("media-")).length;
  for (let run = 2; run <= 7; run++) await runDriveBackup({ trigger: "manual" });
  assert.equal(snapshotNames().length, 7);
  assert.equal(mediaCount(), 2);

  await runDriveBackup({ trigger: "manual" });
  assert.equal(snapshotNames().length, 7);
  assert.equal(mediaCount(), 1);
  const current = timeline();
  clearTimeline();
  await restoreNewest();
  assert.equal(timeline(), current);
});

test("backups stop when OpenLog+ ends, start again with it, and restore always works", async () => {
  addEntry("a", "words", "a.jpg");
  const before = timeline();
  await startNewDriveBackup({ session: session(), password: PASSWORD });
  await runDriveBackup({ trigger: "manual" });
  updateDriveConfig({ lastBackup: { ...getDriveConfig().lastBackup, at: 0 } });

  drive.plus = false;
  drive.requests = [];
  assert.equal(await runDriveBackup({ trigger: "automatic" }), false);
  await assert.rejects(runDriveBackup({ trigger: "manual" }), /needs OpenLog\+/);
  assert.deepEqual(drive.requests, []);
  assert.equal(getDriveConfig().enabled, true);
  clearTimeline();
  await restoreNewest();
  assert.equal(timeline(), before);

  updateDriveConfig({ lastBackup: { ...getDriveConfig().lastBackup, at: 0 } });
  drive.plus = true;
  assert.equal(await runDriveBackup({ trigger: "automatic" }), true);
  assert.equal(snapshotNames().length, 2);
});

test("an automatic run never backs up a timeline without entries, even with stray files", async () => {
  await startNewDriveBackup({ session: session(), password: null });
  addEntry("a", "words", "a.jpg");
  sql.exec("DELETE FROM entries");
  assert.equal(await runDriveBackup({ trigger: "automatic" }), false);
  assert.deepEqual(snapshotNames(), []);
});

test("a wrong phone clock does not stop backups or remove the newest one", async (t) => {
  addEntry("a", "words", "a.jpg");
  await startNewDriveBackup({ session: session(), password: null });
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2040, 0, 1) });
  for (let run = 1; run <= 7; run++) await runDriveBackup({ trigger: "manual" });
  t.mock.timers.setTime(Date.UTC(2027, 0, 1));

  addEntry("b", "after the clock was right", "b.jpg");
  const current = timeline();
  assert.equal(await runDriveBackup({ trigger: "automatic" }), true);
  clearTimeline();
  await restoreNewest(null);
  assert.equal(timeline(), current);
});

test("a restore repairs a damaged file on the phone", async () => {
  addEntry("a", "words", "a.jpg");
  const before = timeline();
  await startNewDriveBackup({ session: session(), password: null });
  await runDriveBackup({ trigger: "manual" });
  phone.files.set(`${MEDIA}a.jpg`, new Uint8Array(3));
  await restoreNewest(null);
  assert.equal(timeline(), before);
});

test("a Wi-Fi only backup stops when the phone leaves Wi-Fi", async () => {
  addEntry("a", "words", "a.jpg");
  addEntry("b", "words", "b.jpg");
  await startNewDriveBackup({ session: session(), password: null });
  drive.requests = [];
  drive.onRequest = (name) => {
    if (name.startsWith("upload media-")) phone.network = "CELLULAR";
  };
  await assert.rejects(runDriveBackup({ trigger: "manual" }), /Connect to Wi-Fi/);
  assert.equal(drive.requests.filter((name) => name.startsWith("upload")).length, 1);
});

test("a failed cleanup after the snapshot still counts as a backup", async () => {
  addEntry("a", "words", "a.jpg");
  await startNewDriveBackup({ session: session(), password: null });
  drive.requests = [];
  drive.onRequest = (name) => {
    if (name.startsWith("upload snapshot-")) drive.failAt = drive.requests.length + 1;
  };
  assert.equal(await runDriveBackup({ trigger: "manual" }), true);
  assert.equal(getDriveConfig().lastError, null);
  assert.equal(snapshotNames().length, 1);
});

test("the start of the app deletes the files of a run that stopped with it", () => {
  const cache = "file:///cache/";
  phone.dirs.add(`${cache}openlog-drive-restore-1`);
  for (const name of ["openlog-drive-restore-1/0.download", "drive-seal-1", "snapshot-1.upload"]) {
    phone.files.set(cache + name, new Uint8Array(1));
  }
  phone.files.set(`${cache}other.ttf`, new Uint8Array(1));
  deleteLeftoverDriveFiles();
  const cached = [...phone.files.keys()].filter((uri) => uri.startsWith(cache));
  assert.deepEqual(cached, [`${cache}other.ttf`]);
});
