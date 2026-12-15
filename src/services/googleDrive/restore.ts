import { Directory, File, Paths } from "expo-file-system";

import { commitStagedRestore } from "@/services/backup/import";
import {
  acquireImportGate,
  BACKUP_LIMITS,
  IMPORT_SAFETY_BUFFER_BYTES,
  releaseImportGate,
  waitForExportGate,
} from "@/services/backup/utils";
import { getBackupStatus } from "@/services/backup/utils/status";
import { mediaDirectory } from "@/services/media/storage";
import { hasPlusAccess } from "@/services/purchases/purchases";
import { logDevWarning, reportError } from "@/shared/utils/devLog";
import { backupCrypto, hashFile, openSealedFile } from "./crypto";
import {
  cancelledError,
  DriveBackupError,
  type DriveFile,
  type DriveSession,
  downloadAppFile,
  listAppFiles,
} from "./drive";
import {
  BackupIntegrityError,
  type BackupKeys,
  type DriveBackupHeader,
  type DriveSnapshot,
  deriveBackupKeys,
  fromUtf8,
  HEADER_OBJECT,
  openBytes,
  parseBackupHeader,
  parseSnapshot,
  parseSnapshotCreatedAt,
  planSnapshotRetention,
  toBase64,
  unlockDataKey,
} from "./format";
import {
  getDriveActivity,
  getDriveConfig,
  saveDataKey,
  setDriveActivity,
  updateDriveConfig,
} from "./state";

const HEADER_MAX_BYTES = 64 * 1024;
// The timeline limit plus room for the media list and the encryption overhead.
const SNAPSHOT_MAX_BYTES = BACKUP_LIMITS.timelineDataBytes + 32 * 1024 * 1024;

function cacheFile(name: string): File {
  return new File(
    Paths.cache,
    `drive-${Date.now()}-${Math.random().toString(36).slice(2)}-${name}`
  );
}

async function downloadBytes({
  session,
  file,
  maxBytes,
}: {
  session: DriveSession;
  file: DriveFile;
  maxBytes: number;
}): Promise<Uint8Array> {
  const temp = cacheFile("read");
  try {
    await downloadAppFile({ session, file, destination: temp, maxBytes });
    if ((temp.info().size ?? 0) > maxBytes) throw new BackupIntegrityError();
    return temp.bytesSync();
  } finally {
    if (temp.exists) temp.delete();
  }
}

/**
 * Deletes the temporary files of a backup or restore that stopped with the app. They can be large
 * and can hold decrypted media. Call it only at start, before any run can use such a file.
 */
export function deleteLeftoverDriveFiles(): void {
  const leftover = /^(drive-|openlog-drive-restore-|snapshot-)/;
  try {
    for (const item of new Directory(Paths.cache).list()) {
      if (leftover.test(item.name)) item.delete();
    }
  } catch (error) {
    reportError("driveBackup:deleteLeftovers", error);
  }
}

/** Returns null when the Drive folder holds no backup. */
export async function readBackupHeader(input: {
  session: DriveSession;
  files: readonly DriveFile[];
}): Promise<DriveBackupHeader | null> {
  const headers = input.files.filter((file) => file.name === HEADER_OBJECT);
  if (headers.length === 0) return null;
  if (headers.length > 1) throw new BackupIntegrityError("The backup header is damaged.");
  const bytes = await downloadBytes({
    session: input.session,
    file: headers[0],
    maxBytes: HEADER_MAX_BYTES,
  });
  return parseBackupHeader(fromUtf8(bytes));
}

export async function readSnapshot(input: {
  session: DriveSession;
  file: DriveFile;
  keys: BackupKeys | null;
}): Promise<DriveSnapshot> {
  const { file, keys } = input;
  const stored = await downloadBytes({
    session: input.session,
    file,
    maxBytes: SNAPSHOT_MAX_BYTES,
  });
  const expected = file.appProperties?.sha256;
  if (expected) {
    const hash = backupCrypto.createSha256();
    hash.update(stored);
    if (hash.hex() !== expected) throw new BackupIntegrityError();
  }
  const plain = keys
    ? openBytes({ crypto: backupCrypto, keys, objectName: file.name, sealed: stored })
    : stored;
  let text: string;
  try {
    text = fromUtf8(plain);
  } catch {
    throw new BackupIntegrityError();
  }
  return parseSnapshot({ crypto: backupCrypto, keys, text });
}

export interface DriveBackupListing {
  header: DriveBackupHeader;
  /** Newest first. */
  snapshots: { file: DriveFile; createdAt: number }[];
  files: DriveFile[];
}

/** Returns null when the Drive folder holds no backup. */
export async function findDriveBackup(session: DriveSession): Promise<DriveBackupListing | null> {
  const files = await listAppFiles(session);
  const header = await readBackupHeader({ session, files });
  if (!header) return null;
  const snapshots = planSnapshotRetention(files, Number.MAX_SAFE_INTEGER).keep.map((object) => ({
    file: files.find((file) => file.id === object.id) as DriveFile,
    createdAt: parseSnapshotCreatedAt(object.name) ?? 0,
  }));
  return { header, snapshots, files };
}

/** Opens the data key of an encrypted backup with its password or recovery code. */
export async function unlockDriveBackup(
  header: DriveBackupHeader,
  secret: string
): Promise<Uint8Array> {
  if (!header.encryption) throw new BackupIntegrityError("This backup is not encrypted.");
  return unlockDataKey({ crypto: backupCrypto, encryption: header.encryption, secret });
}

let restoreController: AbortController | null = null;

export function cancelDriveRestore(): void {
  restoreController?.abort();
}

/**
 * Downloads a snapshot and its media into a staging folder, checks each file against its
 * SHA-256, and then replaces the timeline through the same path as a file import. Afterwards
 * this device backs up to the restored backup, if OpenLog+ is active or backup was already on.
 */
export async function restoreFromDrive(input: {
  session: DriveSession;
  listing: DriveBackupListing;
  snapshot: DriveFile;
  /** Null when the backup is not encrypted. */
  dataKey: Uint8Array | null;
}): Promise<{ entries: number; backupResumed: boolean }> {
  const { listing, dataKey } = input;
  if (getDriveActivity().kind !== "idle") {
    throw new DriveBackupError("server", "A backup or restore is already running.");
  }
  const status = getBackupStatus();
  if (status.isExporting || status.isImporting) {
    throw new DriveBackupError("server", "Wait for the current backup or restore to finish.");
  }

  const controller = new AbortController();
  restoreController = controller;
  const session: DriveSession = { ...input.session, signal: controller.signal };
  const keys = dataKey ? deriveBackupKeys(backupCrypto, dataKey) : null;
  const staging = new Directory(Paths.cache, `openlog-drive-restore-${Date.now()}`);
  setDriveActivity({ kind: "restore", phase: "preparing", done: 0, total: 0 });
  let committed = false;
  try {
    const snapshot = await readSnapshot({ session, file: input.snapshot, keys });
    staging.create({ idempotent: true, intermediates: true });
    const stagedMedia = new Directory(staging, "media");
    stagedMedia.create();

    const live = mediaDirectory();
    const pending: typeof snapshot.media = [];
    for (const item of snapshot.media) {
      const existing = new File(live, item.name);
      // Media names are unique and files never change, so a matching local file is the same file.
      const reusable =
        existing.exists &&
        existing.info().size === item.size &&
        (await hashFile(existing, controller.signal)) === item.sha256;
      if (!reusable) pending.push(item);
    }

    const downloadBytesTotal = pending.reduce((sum, item) => sum + item.size, 0);
    const required = downloadBytesTotal * (keys ? 2 : 1) + IMPORT_SAFETY_BUFFER_BYTES;
    if (Paths.availableDiskSpace > 0 && Paths.availableDiskSpace < required) {
      throw new DriveBackupError(
        "server",
        "There is not enough free storage on this device to restore."
      );
    }

    const remoteByName = new Map<string, DriveFile>();
    for (const file of listing.files)
      if (!remoteByName.has(file.name)) remoteByName.set(file.name, file);

    for (const [index, item] of pending.entries()) {
      if (controller.signal.aborted) throw cancelledError();
      setDriveActivity({
        kind: "restore",
        phase: "downloading",
        done: index,
        total: pending.length,
      });
      const remote = remoteByName.get(item.object);
      if (!remote) {
        throw new BackupIntegrityError(
          "A file is missing from this backup. Choose another backup."
        );
      }
      const download = new File(staging, `${index}.download`);
      const target = new File(stagedMedia, item.name);
      await downloadAppFile({
        session,
        file: remote,
        destination: download,
        maxBytes: item.size + 64,
      });
      let sha256: string;
      if (keys) {
        sha256 = await openSealedFile({
          source: download,
          target,
          keys,
          objectName: item.object,
          signal: controller.signal,
        });
        download.delete();
      } else {
        sha256 = await hashFile(download, controller.signal);
        await download.move(target);
      }
      if (sha256 !== item.sha256 || (target.info().size ?? 0) !== item.size) {
        throw new BackupIntegrityError();
      }
    }

    if (controller.signal.aborted) throw cancelledError();
    setDriveActivity({ kind: "restore", phase: "restoring", done: 0, total: 0 });
    for (;;) {
      await waitForExportGate();
      try {
        acquireImportGate();
        break;
      } catch {
        // An export took the gate between the wait and the acquire. Wait for it again.
      }
    }
    try {
      await commitStagedRestore({
        stagedMedia,
        timeline: snapshot.timeline,
        mediaNames: new Set(snapshot.media.map((item) => item.name)),
        // Only missing and damaged files were downloaded, so a staged file replaces the local one.
        replaceLiveMedia: true,
      });
    } finally {
      releaseImportGate();
    }
    committed = true;

    // The timeline is now replaced. A failure from here on must not report a failed restore.
    try {
      // Without OpenLog+, the person asked only for a restore. Backup must not start by itself
      // when they get OpenLog+ later.
      if (!getDriveConfig().enabled && !(await hasPlusAccess())) {
        return { entries: snapshot.manifest.counts.entry, backupResumed: false };
      }
      // The key and the config are saved apart. With no backup ID in between, a stop there cannot
      // leave this device writing to its old backup with the new key.
      updateDriveConfig({ enabled: false, backupId: null });
      await saveDataKey(dataKey ? toBase64(dataKey) : null);
      updateDriveConfig({
        enabled: true,
        accountEmail: session.accountEmail,
        backupId: listing.header.backupId,
        encrypted: listing.header.encryption !== null,
        // The restored snapshot counts as the last backup, so the automatic interval starts at its
        // time. A snapshot older than the interval makes the next automatic run due at once.
        lastBackup: {
          at: parseSnapshotCreatedAt(input.snapshot.name) ?? 0,
          bytes: listing.files.reduce((sum, file) => sum + Number(file.size ?? 0), 0),
          entries: snapshot.manifest.counts.entry,
        },
        lastError: null,
      });
    } catch (error) {
      reportError("driveBackup:resumeAfterRestore", error);
      return { entries: snapshot.manifest.counts.entry, backupResumed: false };
    }
    return { entries: snapshot.manifest.counts.entry, backupResumed: true };
  } catch (error) {
    if (controller.signal.aborted && !committed) throw cancelledError();
    throw error;
  } finally {
    restoreController = null;
    setDriveActivity({ kind: "idle" });
    if (staging.exists) {
      try {
        staging.delete();
      } catch (error) {
        logDevWarning("driveBackup:restoreCleanup", error);
      }
    }
  }
}
