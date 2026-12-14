import { File, Paths } from "expo-file-system";
import { getNetworkStateAsync, NetworkStateType } from "expo-network";

import { collectBackupSnapshot } from "@/services/backup/export";
import {
  acquireExportGate,
  assertBackupExportSizeLimits,
  releaseExportGate,
  waitForImportGate,
} from "@/services/backup/utils";
import { reportError } from "@/shared/utils/devLog";
import { backupCrypto, hashFile, sealFile } from "./crypto";
import {
  cancelledError,
  connectDriveAccount,
  DriveBackupError,
  type DriveFile,
  type DriveSession,
  deleteAppFile,
  getDriveBackupAvailability,
  listAppFiles,
  revokeDriveAccess,
  timelineChangedError,
  uploadAppFile,
} from "./drive";
import {
  BackupIntegrityError,
  type BackupKeys,
  createBackupHeader,
  createSnapshot,
  type DriveSnapshot,
  deriveBackupKeys,
  fromBase64,
  HEADER_OBJECT,
  mediaObjectName,
  planMediaRemoval,
  planMediaUploads,
  planSnapshotRetention,
  SNAPSHOT_PREFIX,
  type SnapshotMedia,
  sealBytes,
  snapshotObjectName,
  toBase64,
  toHex,
  utf8,
  WrongBackupSecretError,
} from "./format";
import {
  type DriveBackupListing,
  findDriveBackup,
  readBackupHeader,
  readSnapshot,
} from "./restore";
import {
  getDriveActivity,
  getDriveConfig,
  loadDataKey,
  readDriveCache,
  resetDriveConfig,
  saveDataKey,
  setDriveActivity,
  updateDriveConfig,
  writeDriveCache,
} from "./state";

export type BackupTrigger = "automatic" | "manual";

/** Automatic runs wait this long after a success, so the periodic task backs up about once a day. */
const AUTOMATIC_INTERVAL_MS = 20 * 60 * 60 * 1000;

let activeController: AbortController | null = null;
let activeRun: Promise<unknown> | null = null;

export function cancelDriveBackup(): void {
  activeController?.abort();
}

async function isAllowedNetwork(wifiOnly: boolean): Promise<boolean> {
  const state = await getNetworkStateAsync();
  if (!state.isConnected) return false;
  if (!wifiOnly) return true;
  return state.type === NetworkStateType.WIFI || state.type === NetworkStateType.ETHERNET;
}

/** The keys for this backup, or null when it is not encrypted. */
export async function loadBackupKeys(encrypted: boolean): Promise<BackupKeys | null> {
  if (!encrypted) return null;
  const stored = await loadDataKey();
  if (!stored) {
    throw new DriveBackupError(
      "auth",
      "The backup key is missing. Turn Drive backup off and on again."
    );
  }
  return deriveBackupKeys(backupCrypto, fromBase64(stored));
}

/**
 * Backs up the timeline to Drive. Media goes first and the snapshot last, so a stopped run
 * never leaves a snapshot that points to media that is not on Drive. The next run uploads
 * only the media that is still missing.
 * Returns false when an automatic run was skipped.
 */
export async function runDriveBackup({ trigger }: { trigger: BackupTrigger }): Promise<boolean> {
  const config = getDriveConfig();
  if (!config.enabled || getDriveBackupAvailability() !== "available") return false;
  if (getDriveActivity().kind !== "idle") {
    if (trigger === "automatic") return false;
    throw new DriveBackupError("server", "A backup or restore is already running.");
  }
  if (trigger === "automatic") {
    const due = !config.lastBackup || Date.now() - config.lastBackup.at >= AUTOMATIC_INTERVAL_MS;
    if (!due) return false;
  }

  // The activity is set before the first await, so a second run cannot start in between.
  const controller = new AbortController();
  activeController = controller;
  setDriveActivity({ kind: "backup", phase: "preparing", done: 0, total: 0 });
  const run = runBackup({ trigger, controller });
  activeRun = run;
  try {
    return await run;
  } finally {
    if (activeRun === run) activeRun = null;
    if (activeController === controller) activeController = null;
    setDriveActivity({ kind: "idle" });
  }
}

async function runBackup({
  trigger,
  controller,
}: {
  trigger: BackupTrigger;
  controller: AbortController;
}): Promise<boolean> {
  const config = getDriveConfig();
  if (trigger === "automatic" && !(await isAllowedNetwork(config.wifiOnly))) return false;
  try {
    const session: DriveSession = {
      accountEmail: config.accountEmail,
      interactive: trigger === "manual",
      signal: controller.signal,
    };
    const result = await backUp({
      session,
      encrypted: config.encrypted,
      backupId: config.backupId,
    });
    updateDriveConfig({ lastBackup: result, lastError: null });
    return true;
  } catch (error) {
    if (controller.signal.aborted) throw cancelledError();
    const known =
      error instanceof DriveBackupError ||
      error instanceof WrongBackupSecretError ||
      error instanceof BackupIntegrityError;
    if (!known) reportError("driveBackup:run", error);
    // Only messages written for people are stored and shown. Others can hold file paths.
    const message = known ? error.message : "The backup did not finish.";
    updateDriveConfig({ lastError: { at: Date.now(), message } });
    throw error;
  }
}

async function backUp(input: {
  session: DriveSession;
  encrypted: boolean;
  backupId: string | null;
}): Promise<{ at: number; bytes: number; entries: number }> {
  const { session } = input;
  const keys = await loadBackupKeys(input.encrypted);
  let remote = await listAppFiles(session);
  const header = await readBackupHeader({ session, files: remote });
  if (!header) {
    throw new DriveBackupError(
      "server",
      "The backup on Google Drive is gone. Turn Drive backup off and on again."
    );
  }
  if (header.backupId !== input.backupId || (header.encryption !== null) !== input.encrypted) {
    throw new DriveBackupError(
      "server",
      "Another device replaced the backup on Google Drive. Turn Drive backup off and on again."
    );
  }

  const createdAt = Date.now();
  const cache = readDriveCache();
  let snapshot: DriveSnapshot;

  // The gate keeps media files in place while they are listed and hashed. It opens before the
  // uploads, which can take hours, so a delete or an import does not wait for them. A file that
  // goes away after this ends the run without a snapshot.
  for (;;) {
    await waitForImportGate();
    try {
      acquireExportGate();
      break;
    } catch {
      // An import took the gate between the wait and the acquire. Wait for it again.
    }
  }
  let media: SnapshotMedia[];
  const filesByObject = new Map<string, File>();
  try {
    const collected = await collectBackupSnapshot({ createdAt });
    const mediaSizes = collected.mediaFiles.map((file) => file.info().size ?? 0);
    assertBackupExportSizeLimits({
      manifestBytes: utf8(JSON.stringify(collected.manifest)).length,
      timelineBytes: utf8(JSON.stringify(collected.timeline)).length,
      mediaBytes: mediaSizes,
    });

    media = [];
    const hashes: typeof cache.hashes = {};
    for (const [index, file] of collected.mediaFiles.entries()) {
      setDriveActivity({
        kind: "backup",
        phase: "checking",
        done: index,
        total: collected.mediaFiles.length,
      });
      const info = file.info();
      const size = info.size ?? 0;
      const modified = info.modificationTime ?? 0;
      const cached = cache.hashes[file.name];
      // Media files do not change after they are saved. A changed size or time still hashes again.
      const sha256 =
        cached && cached.size === size && cached.modified === modified
          ? cached.sha256
          : await hashFile(file, session.signal);
      hashes[file.name] = { size, modified, sha256 };
      const object = mediaObjectName({ crypto: backupCrypto, keys, name: file.name, sha256 });
      media.push({ name: file.name, sha256, size, object });
      filesByObject.set(object, file);
    }
    cache.hashes = hashes;
    writeDriveCache(cache);
    snapshot = createSnapshot({
      manifest: collected.manifest,
      timeline: collected.timeline,
      media,
    });
  } finally {
    releaseExportGate();
  }

  remote = await uploadMissingMedia({ session, keys, media, filesByObject, remote });
  // Another device that writes to this backup can delete media while this run uploads. A new
  // list just before the snapshot catches that, so the snapshot never names a missing file.
  remote = await uploadMissingMedia({
    session,
    keys,
    media,
    filesByObject,
    remote: await listAppFiles(session),
  });

  setDriveActivity({ kind: "backup", phase: "finishing", done: 0, total: 0 });
  const snapshotName = snapshotObjectName(createdAt, toHex(backupCrypto.randomBytes(4)));
  const plain = utf8(JSON.stringify(snapshot));
  const stored = keys
    ? sealBytes({ crypto: backupCrypto, keys, objectName: snapshotName, plaintext: plain })
    : plain;
  const sha = backupCrypto.createSha256();
  sha.update(stored);
  const temp = new File(Paths.cache, `${snapshotName}.upload`);
  temp.write(stored);
  try {
    const uploaded = await uploadAppFile({
      session,
      source: temp,
      name: snapshotName,
      appProperties: { sha256: sha.hex() },
    });
    remote = [...remote, uploaded];
  } finally {
    if (temp.exists) temp.delete();
  }
  cache.snapshotMedia[snapshotName] = snapshot.media.map((item) => item.object);
  writeDriveCache(cache);

  // A new list sees snapshots that another device uploaded during this run.
  await removeOldFiles({ session, keys, remote: await listAppFiles(session), cache });
  const finalFiles = await listAppFiles(session);
  const bytes = finalFiles.reduce((sum, file) => sum + Number(file.size ?? 0), 0);
  return { at: createdAt, bytes, entries: snapshot.manifest.counts.entry };
}

async function uploadMissingMedia(input: {
  session: DriveSession;
  keys: BackupKeys | null;
  media: SnapshotMedia[];
  filesByObject: Map<string, File>;
  remote: DriveFile[];
}): Promise<DriveFile[]> {
  const { session, keys } = input;
  let remote = input.remote;
  const uploads = planMediaUploads({ media: input.media, remote });
  for (const [index, item] of uploads.entries()) {
    if (session.signal?.aborted) throw cancelledError();
    setDriveActivity({ kind: "backup", phase: "uploading", done: index, total: uploads.length });
    const source = input.filesByObject.get(item.object);
    if (!source?.exists) throw timelineChangedError();
    const body = keys
      ? await sealFile({ source, keys, objectName: item.object, signal: session.signal })
      : source;
    try {
      const uploaded = await uploadAppFile({ session, source: body, name: item.object });
      remote = [...remote, uploaded];
    } finally {
      if (body !== source && body.exists) body.delete();
    }
  }
  return remote;
}

/**
 * Deletes snapshots past the newest seven, then media that no kept snapshot uses. Media is
 * deleted only when the media list of every kept snapshot is known.
 */
async function removeOldFiles(input: {
  session: DriveSession;
  keys: BackupKeys | null;
  remote: DriveFile[];
  cache: ReturnType<typeof readDriveCache>;
}): Promise<void> {
  const { session, keys, remote, cache } = input;
  const retention = planSnapshotRetention(remote);
  for (const object of retention.remove) {
    await deleteAppFile(session, object.id);
    delete cache.snapshotMedia[object.name];
  }

  const referenced = new Set<string>();
  for (const kept of retention.keep) {
    let objects = cache.snapshotMedia[kept.name];
    if (!objects) {
      try {
        const file = remote.find((item) => item.id === kept.id);
        if (!file) return;
        const snapshot = await readSnapshot({ session, file, keys });
        objects = snapshot.media.map((item) => item.object);
        cache.snapshotMedia[kept.name] = objects;
      } catch (error) {
        reportError("driveBackup:readKeptSnapshot", error);
        writeDriveCache(cache);
        return;
      }
    }
    for (const object of objects) referenced.add(object);
  }
  for (const name of Object.keys(cache.snapshotMedia)) {
    if (!retention.keep.some((object) => object.name === name)) delete cache.snapshotMedia[name];
  }
  writeDriveCache(cache);

  for (const object of planMediaRemoval({ remote, referenced, now: Date.now() })) {
    if (session.signal?.aborted) throw cancelledError();
    await deleteAppFile(session, object.id);
  }
}

/** Opens the Google screen, then reports the backup that the chosen account already holds. */
export async function connectForDriveBackup(): Promise<{
  session: DriveSession;
  existing: DriveBackupListing | null;
}> {
  const session: DriveSession = { accountEmail: null, interactive: true };
  await connectDriveAccount(session);
  return { session, existing: await findDriveBackup(session) };
}

/**
 * Starts a new backup in the chosen account. It first deletes any old OpenLog backup there:
 * the caller asks the person before it calls this with an account that has one.
 */
export async function startNewDriveBackup(input: {
  session: DriveSession;
  /** Null turns encryption off. */
  password: string | null;
}): Promise<{ recoveryCode: string | null }> {
  const { session } = input;
  for (const file of await listAppFiles(session)) await deleteAppFile(session, file.id);
  const created = await createBackupHeader({
    crypto: backupCrypto,
    password: input.password,
    now: Date.now(),
  });
  const temp = new File(Paths.cache, `drive-header-${Date.now()}.json`);
  temp.write(JSON.stringify(created.header));
  try {
    await uploadAppFile({ session, source: temp, name: HEADER_OBJECT });
  } finally {
    if (temp.exists) temp.delete();
  }
  await saveDataKey(created.dataKey ? toBase64(created.dataKey) : null);
  writeDriveCache({ hashes: readDriveCache().hashes, snapshotMedia: {} });
  updateDriveConfig({
    enabled: true,
    accountEmail: session.accountEmail,
    backupId: created.header.backupId,
    encrypted: created.header.encryption !== null,
    lastBackup: null,
    lastError: null,
  });
  return { recoveryCode: created.recoveryCode };
}

/**
 * Stops backups on this device. With deleteFromDrive, also deletes the backup in the account.
 * Snapshots go first and the header last. A delete that stops partway leaves no snapshot that
 * names deleted media, and the header still opens the backup.
 */
export async function turnOffDriveBackup({
  deleteFromDrive,
}: {
  deleteFromDrive: boolean;
}): Promise<void> {
  cancelDriveBackup();
  // A cancelled run can still finish an upload. Wait for it, so the delete sees that file.
  await activeRun?.catch(() => undefined);
  const { accountEmail } = getDriveConfig();
  if (deleteFromDrive && accountEmail) {
    const session: DriveSession = { accountEmail, interactive: true };
    // A run that starts during the delete would upload files that the list below misses.
    updateDriveConfig({ enabled: false });
    try {
      const files = await listAppFiles(session);
      const rank = (file: DriveFile) =>
        file.name === HEADER_OBJECT ? 2 : file.name.startsWith(SNAPSHOT_PREFIX) ? 0 : 1;
      const ordered = [...files].sort((a, b) => rank(a) - rank(b));
      for (const file of ordered) await deleteAppFile(session, file.id);
    } catch (error) {
      updateDriveConfig({ enabled: true });
      throw error;
    }
    await revokeDriveAccess(accountEmail).catch((error) =>
      reportError("driveBackup:revoke", error)
    );
  }
  await saveDataKey(null);
  resetDriveConfig();
}
