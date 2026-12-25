import { Directory, File, Paths } from "expo-file-system";

import { analytics } from "@/config/analytics";
import { commitStagedRestore } from "@/services/backup/import";
import {
  acquireImportGate,
  BACKUP_LIMITS,
  releaseImportGate,
  restoreBytes,
  waitForExportGate,
} from "@/services/backup/utils";
import { getBackupStatus, setBackupResult } from "@/services/backup/utils/status";
import { mediaDirectory } from "@/services/media/storage";
import { hasPlusAccess } from "@/services/purchases/purchases";
import { logDevWarning, reportError } from "@/shared/utils/devLog";
import { backupCrypto, hashFile, openSealedFile } from "./crypto";
import {
  assertPhoneSpace,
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
  snapshotBytes,
  toBase64,
  unlockDataKey,
} from "./format";
import { showDriveRun } from "./progress";
import {
  getDriveActivity,
  getDriveConfig,
  saveDataKey,
  setDriveActivity,
  updateDriveConfig,
} from "./state";

const HEADER_MAX_BYTES = 64 * 1024;
/** A snapshot is read whole, so memory limits it. It holds the text and a list of the media. */
export const SNAPSHOT_MAX_BYTES = BACKUP_LIMITS.timelineDataBytes + 32 * 1024 * 1024;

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
export function deleteLeftoverBackupFiles(): void {
  const leftover = /^(drive-|openlog-drive-restore-|openlog-backup-|openlog-import-|snapshot-)/;
  try {
    for (const item of new Directory(Paths.cache).list()) {
      if (leftover.test(item.name)) item.delete();
    }
    // The file picker copies a backup here first. Other picked files can belong to a draft.
    const picked = new Directory(Paths.cache, "DocumentPicker");
    if (picked.exists) {
      for (const item of picked.list()) if (item.name.endsWith(".openlog")) item.delete();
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
  if (headers.length > 1)
    throw new BackupIntegrityError(
      "OpenLog can’t open this backup.",
      "Drive holds more than one header."
    );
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
    if (hash.hex() !== expected) {
      throw new BackupIntegrityError(undefined, "Snapshot SHA-256 mismatch.");
    }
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
 * this device backs up to the restored backup. Drive restore is part of OpenLog+.
 */
export async function restoreFromDrive(input: {
  session: DriveSession;
  listing: DriveBackupListing;
  snapshot: DriveFile;
  /** Null when the backup is not encrypted. */
  dataKey: Uint8Array | null;
}): Promise<{ entries: number }> {
  const { listing, dataKey } = input;
  const startedAt = Date.now();
  // This comes before the busy check, so a second run cannot start between that check and the start.
  if (!(await hasPlusAccess())) {
    throw new DriveBackupError("plus", "Google Drive restore needs OpenLog+.");
  }
  if (getDriveActivity().kind !== "idle") {
    throw new DriveBackupError("busy", "A backup or restore is already running.");
  }
  const status = getBackupStatus();
  if (status.isExporting || status.isImporting) {
    throw new DriveBackupError("busy", "Wait for the current backup or restore to finish.");
  }

  const controller = new AbortController();
  restoreController = controller;
  const session: DriveSession = { ...input.session, signal: controller.signal };
  const keys = dataKey ? deriveBackupKeys(backupCrypto, dataKey) : null;
  const staging = new Directory(Paths.cache, `openlog-drive-restore-${Date.now()}`);
  setDriveActivity({ kind: "restore", phase: "preparing", done: 0, total: 0 });
  setBackupResult("driveRestore", { state: "running", at: Date.now() });
  const endRun = showDriveRun({ title: "Google Drive restore", onStop: cancelDriveRestore });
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

    const sizes = pending.map((item) => item.size);
    // An encrypted file is on the phone twice until it is open. Files are opened one at a time.
    const largest = keys ? sizes.reduce((max, size) => Math.max(max, size), 0) : 0;
    await assertPhoneSpace(
      restoreBytes({
        mediaBytes: sizes.reduce((sum, size) => sum + size, largest),
        timelineBytes: Number(input.snapshot.size ?? 0),
      })
    );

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
        throw new BackupIntegrityError(undefined, "A media file is not on Drive.");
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
        throw new BackupIntegrityError(undefined, "Media SHA-256 or size mismatch.");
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
    const done = {
      state: "done",
      at: Date.now(),
      entries: snapshot.manifest.counts.entry,
    } as const;
    setBackupResult("driveRestore", done);
    analytics.capture("drive_restore_completed", {
      encrypted: keys !== null,
      entry_count: done.entries,
      duration_ms: Date.now() - startedAt,
    });

    // The timeline is now replaced. A failure from here on must not report a failed restore.
    try {
      const wasEnabled = getDriveConfig().enabled;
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
          bytes: snapshotBytes({
            remote: listing.files,
            snapshotName: input.snapshot.name,
            media: snapshot.media,
          }),
          entries: done.entries,
        },
        lastError: null,
      });
      if (!wasEnabled) {
        analytics.capture("drive_backup_enabled", {
          encrypted: listing.header.encryption !== null,
          existing_backup: true,
        });
      }
    } catch (error) {
      reportError("driveBackup:resumeAfterRestore", error);
      setBackupResult("driveRestore", { ...done, driveBackupOff: true });
    }
    return { entries: done.entries };
  } catch (error) {
    const cancelled = error instanceof DriveBackupError && error.code === "cancelled";
    const stopped = !committed && (cancelled || controller.signal.aborted);
    if (stopped) analytics.capture("drive_restore_stopped");
    else {
      analytics.capture("drive_restore_failed", {
        code: error instanceof DriveBackupError ? error.code : "unknown",
      });
    }
    const known = error instanceof DriveBackupError || error instanceof BackupIntegrityError;
    // Only messages written for people are stored and shown. Others can hold file paths.
    const message = known ? error.message : "Try again.";
    setBackupResult(
      "driveRestore",
      stopped
        ? { state: "stopped" }
        : {
            state: "failed",
            at: Date.now(),
            message,
          }
    );
    throw stopped ? cancelledError() : error;
  } finally {
    restoreController = null;
    setDriveActivity({ kind: "idle" });
    endRun();
    if (staging.exists) {
      try {
        staging.delete();
      } catch (error) {
        logDevWarning("driveBackup:restoreCleanup", error);
      }
    }
  }
}
