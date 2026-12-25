import { File, Paths } from "expo-file-system";
import { getNetworkStateAsync, type NetworkState, NetworkStateType } from "expo-network";

import { analytics } from "@/config/analytics";
import { collectBackupSnapshot, MissingBackupMediaError } from "@/services/backup/export";
import { hasTimelineEntries } from "@/services/backup/import";
import { acquireExportGate, releaseExportGate, waitForImportGate } from "@/services/backup/utils";
import { hasPlusAccess } from "@/services/purchases/purchases";
import { formatBytes } from "@/shared/utils/appInfo";
import { reportError } from "@/shared/utils/devLog";
import { backupCrypto, hashFile, sealFile } from "./crypto";
import {
  assertPhoneSpace,
  cancelledError,
  connectDriveAccount,
  DriveBackupError,
  type DriveFile,
  type DriveSession,
  deleteAppFile,
  driveFreeBytes,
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
  sealedSize,
  snapshotBytes,
  snapshotObjectName,
  toBase64,
  toHex,
  utf8,
  WrongBackupSecretError,
} from "./format";
import { showDriveRun } from "./progress";
import {
  type DriveBackupListing,
  findDriveBackup,
  readBackupHeader,
  readSnapshot,
  SNAPSHOT_MAX_BYTES,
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

const HOUR_MS = 60 * 60 * 1000;
/**
 * Automatic runs wait this long after a success. The periodic task wakes about every 12 hours,
 * so each interval is a few hours short of a full day or week.
 */
const AUTOMATIC_INTERVAL_MS = { daily: 20 * HOUR_MS, weekly: (7 * 24 - 4) * HOUR_MS };

let activeController: AbortController | null = null;
/** True while startNewDriveBackup replaces the backup. No run may start then. */
let replacing = false;
let activeRun: Promise<unknown> | null = null;

export function cancelDriveBackup(): void {
  activeController?.abort();
}

/** Wi-Fi only applies to every backup, manual or automatic. Returns null when a backup can run. */
export async function driveNetworkProblem(wifiOnly: boolean): Promise<string | null> {
  const state = await getNetworkStateAsync();
  if (!state.isConnected) return "No internet connection.";
  return wifiOnly && !isOnWifi(state) ? WIFI_NEEDED : null;
}

const WIFI_NEEDED = "Connect to Wi-Fi.";

function isOnWifi(state: NetworkState): boolean {
  return state.type === NetworkStateType.WIFI || state.type === NetworkStateType.ETHERNET;
}

/** Stops a run that left Wi-Fi. A lost connection passes, because the request waits and retries. */
async function assertAllowedNetwork(): Promise<void> {
  if (!getDriveConfig().wifiOnly) return;
  const state = await getNetworkStateAsync();
  if (state.isConnected && !isOnWifi(state)) throw new DriveBackupError("network", WIFI_NEEDED);
}

/** The keys for this backup, or null when it is not encrypted. */
export async function loadBackupKeys(encrypted: boolean): Promise<BackupKeys | null> {
  if (!encrypted) return null;
  const stored = await loadDataKey();
  if (!stored) {
    throw new DriveBackupError(
      "auth",
      "Turn Drive backup off and on again.",
      "The data key is not on this phone."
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
  if (replacing || getDriveActivity().kind !== "idle") {
    if (trigger === "automatic") return false;
    throw new DriveBackupError("busy", "A backup or restore is already running.");
  }
  if (trigger === "automatic") {
    if (config.automatic === "off") return false;
    const interval = AUTOMATIC_INTERVAL_MS[config.automatic];
    const elapsed = config.lastBackup ? Date.now() - config.lastBackup.at : interval;
    // A last backup in the future means that the phone clock was wrong, so it does not count.
    const due = elapsed >= interval || elapsed < 0;
    if (!due) return false;
    // An empty timeline, such as a new phone, would push real backups out of Drive.
    if (!(await hasTimelineEntries())) return false;
  }

  // The activity is set before the first await, so a second run cannot start in between.
  const controller = new AbortController();
  activeController = controller;
  setDriveActivity({ kind: "backup", phase: "preparing", done: 0, total: 0 });
  // An automatic run is already an Android job. Only a run that the person started needs this.
  const endRun =
    trigger === "manual"
      ? showDriveRun({ title: "Google Drive backup", onStop: cancelDriveBackup })
      : null;
  const run = runBackup({ trigger, controller });
  activeRun = run;
  try {
    return await run;
  } finally {
    if (activeRun === run) activeRun = null;
    if (activeController === controller) activeController = null;
    setDriveActivity({ kind: "idle" });
    endRun?.();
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
  const startedAt = Date.now();
  try {
    const problem = await driveNetworkProblem(config.wifiOnly);
    if (problem) {
      if (trigger === "automatic") return false;
      throw new DriveBackupError("network", problem);
    }
    // Backups stop when OpenLog+ ends. The setup stays, so they start again with OpenLog+.
    if (!(await hasPlusAccess())) {
      if (trigger === "automatic") return false;
      throw new DriveBackupError("plus", "Google Drive backup needs OpenLog+.");
    }
    const session: DriveSession = {
      accountEmail: config.accountEmail,
      interactive: trigger === "manual",
      signal: controller.signal,
      checkNetwork: assertAllowedNetwork,
    };
    const result = await backUp({
      session,
      encrypted: config.encrypted,
      backupId: config.backupId,
    });
    updateDriveConfig({ lastBackup: result, lastError: null });
    analytics.capture("drive_backup_completed", {
      trigger,
      encrypted: config.encrypted,
      entry_count: result.entries,
      byte_size: result.bytes,
      duration_ms: Date.now() - startedAt,
    });
    return true;
  } catch (error) {
    const code = error instanceof DriveBackupError ? error.code : "unknown";
    if (controller.signal.aborted || code === "cancelled") {
      analytics.capture("drive_backup_stopped", { trigger });
    } else {
      analytics.capture("drive_backup_failed", { trigger, code });
    }
    if (controller.signal.aborted) throw cancelledError();
    const known =
      error instanceof DriveBackupError ||
      error instanceof WrongBackupSecretError ||
      error instanceof BackupIntegrityError;
    // An error without a cause is a state that the person can see, such as no Wi-Fi.
    const expected = error instanceof DriveBackupError && error.cause === undefined;
    if (!expected) reportError("driveBackup:run", error, { trigger });
    // Only messages written for people are stored and shown. Others can hold file paths.
    const message = known ? error.message : "Try again.";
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
      "Turn Drive backup off and on again.",
      "Drive holds no backup header."
    );
  }
  if (header.backupId !== input.backupId || (header.encryption !== null) !== input.encrypted) {
    throw new DriveBackupError(
      "server",
      "Turn Drive backup off and on again.",
      "The backup ID or encryption on Drive does not match."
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
    const collected = await collectBackupSnapshot({ createdAt }).catch((error) => {
      if (error instanceof MissingBackupMediaError) {
        throw new DriveBackupError("server", "An attached file is missing.");
      }
      throw error;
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

  const snapshotSize = sealedSize(utf8(JSON.stringify(snapshot)).length, keys !== null);
  if (snapshotSize > SNAPSHOT_MAX_BYTES) {
    throw new DriveBackupError("server", "Your entries have too much text for one backup.");
  }
  await assertDriveSpace({
    session,
    bytes: planMediaUploads({ media, remote }).reduce(
      (sum, item) => sum + sealedSize(item.size, keys !== null),
      snapshotSize
    ),
  });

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
  const bytes = snapshotBytes({ remote, snapshotName, media: snapshot.media });

  // The backup is complete now. A failed cleanup must not report it as failed: the next run
  // deletes what is left.
  try {
    // A new list sees snapshots that another device uploaded during this run.
    remote = await listAppFiles(session);
    await removeOldFiles({ session, keys, remote, cache });
  } catch (error) {
    if (!session.signal?.aborted) reportError("driveBackup:cleanup", error);
  }
  return { at: createdAt, bytes, entries: snapshot.manifest.counts.entry };
}

/** Stops before the uploads when Google Drive cannot hold them. An upload can still find it full. */
async function assertDriveSpace({
  session,
  bytes,
}: {
  session: DriveSession;
  bytes: number;
}): Promise<void> {
  let free: number | null = null;
  try {
    free = await driveFreeBytes(session);
  } catch (error) {
    if (session.signal?.aborted) throw cancelledError();
    // Google still refuses an upload that does not fit, so the backup can go on.
    reportError("driveBackup:freeSpace", error);
  }
  if (free !== null && free < bytes) {
    throw new DriveBackupError(
      "quota",
      `Free up ${formatBytes(bytes - free)} in your Google account, then try again.`
    );
  }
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
    if (keys) await assertPhoneSpace(item.size);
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
 * Deletes snapshots past the newest SNAPSHOTS_TO_KEEP, then media that no kept snapshot uses.
 * Media is deleted only when the media list of every kept snapshot is known.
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
export async function connectForDriveBackup(input: { accountEmail: string }): Promise<{
  session: DriveSession;
  existing: DriveBackupListing | null;
}> {
  const session: DriveSession = { accountEmail: input.accountEmail, interactive: true };
  await connectDriveAccount(session);
  return { session, existing: await findDriveBackup(session) };
}

/**
 * Snapshots first and the header last. A delete that stops partway leaves no snapshot that
 * names deleted media, and the header still opens the backup.
 */
function inDeleteOrder(files: DriveFile[]): DriveFile[] {
  const rank = (file: DriveFile) =>
    file.name === HEADER_OBJECT ? 2 : file.name.startsWith(SNAPSHOT_PREFIX) ? 0 : 1;
  return [...files].sort((a, b) => rank(a) - rank(b));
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
  if (getDriveActivity().kind === "restore") {
    throw new DriveBackupError("server", "Wait for the restore to finish.");
  }
  replacing = true;
  try {
    cancelDriveBackup();
    // A cancelled run can still finish an upload with the old keys. Wait for it.
    await activeRun?.catch(() => undefined);
    return await replaceBackup(input);
  } finally {
    replacing = false;
  }
}

async function replaceBackup(input: {
  session: DriveSession;
  password: string | null;
}): Promise<{ recoveryCode: string | null }> {
  const { session } = input;
  let headerDeleted = false;
  let anyDeleted = false;
  try {
    for (const file of inDeleteOrder(await listAppFiles(session))) {
      await deleteAppFile(session, file.id);
      anyDeleted = true;
      if (file.name === HEADER_OBJECT) headerDeleted = true;
    }
    return await writeNewBackup(input);
  } catch (error) {
    if (!headerDeleted) {
      // The next run still works with this header, but the old snapshots can be gone.
      if (anyDeleted) updateDriveConfig({ lastBackup: null });
      throw error;
    }
    await saveDataKey(null);
    resetDriveConfig();
    throw new DriveBackupError(
      "server",
      "The old backup was deleted, but the new one did not start. Turn on Google Drive backup again."
    );
  }
}

async function writeNewBackup(input: {
  session: DriveSession;
  password: string | null;
}): Promise<{ recoveryCode: string | null }> {
  const { session } = input;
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
  const encrypted = created.header.encryption !== null;
  // Backup is already on only when the person changes the encryption.
  if (getDriveConfig().enabled) {
    analytics.capture("drive_backup_encryption_changed", { encrypted });
  } else {
    analytics.capture("drive_backup_enabled", { encrypted, existing_backup: false });
  }
  updateDriveConfig({
    enabled: true,
    accountEmail: session.accountEmail,
    backupId: created.header.backupId,
    encrypted,
    lastBackup: null,
    lastError: null,
  });
  return { recoveryCode: created.recoveryCode };
}

/**
 * Backs up to a backup that is already in the account, without deleting anything.
 * The next run reads the old snapshots from Drive, because this device has no record of them.
 */
export async function continueDriveBackup(input: {
  session: DriveSession;
  listing: DriveBackupListing;
  /** The unlocked key of an encrypted backup, or null. */
  dataKey: Uint8Array | null;
}): Promise<void> {
  const { header } = input.listing;
  await saveDataKey(input.dataKey ? toBase64(input.dataKey) : null);
  writeDriveCache({ hashes: readDriveCache().hashes, snapshotMedia: {} });
  updateDriveConfig({
    enabled: true,
    accountEmail: input.session.accountEmail,
    backupId: header.backupId,
    encrypted: header.encryption !== null,
    lastBackup: null,
    lastError: null,
  });
  analytics.capture("drive_backup_enabled", {
    encrypted: header.encryption !== null,
    existing_backup: true,
  });
}

/**
 * Stops backups on this device. With deleteFromDrive, also deletes the backup in the account.
 */
export async function turnOffDriveBackup({
  deleteFromDrive,
  reason,
}: {
  deleteFromDrive: boolean;
  reason: "turned_off" | "account_switch";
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
      for (const file of inDeleteOrder(files)) await deleteAppFile(session, file.id);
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
  analytics.capture("drive_backup_disabled", { deleted_from_drive: deleteFromDrive, reason });
}
