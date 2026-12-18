import { Directory, File, FileMode, Paths } from "expo-file-system";
import * as FileSystem from "expo-file-system/legacy";
import { defaultDatabaseDirectory } from "expo-sqlite";
import { strFromU8, Unzip, UnzipInflate, UnzipPassThrough } from "fflate";

import { notifyStoreReload } from "@/modules/entry/store/EntryStore";
import { runDb } from "@/services/db/database";
import { mediaNameKey } from "@/services/db/validation";
import { discardAllDrafts } from "@/services/drafts/store";
import { mediaDirectory } from "@/services/media/storage";
import { logDevWarning, reportError } from "@/shared/utils/devLog";
import {
  acquireImportGate,
  assertBackupCounts,
  assertBackupManifest,
  assertBackupMediaReferences,
  assertBackupTimelineData,
  BACKUP_LIMITS,
  BACKUP_YIELD_BYTES,
  calculateRequiredImportBytes,
  extractMediaFilename,
  releaseImportGate,
  validateArchivePath,
  waitForExportGate,
} from "../utils";
import {
  type BackupTimelineData,
  type ImportBackupOptions,
  type ImportBackupResult,
  MANIFEST_FILENAME,
  TIMELINE_DATA_FILENAME,
} from "../utils/types";
import { replaceTimelineData } from "./timeline";

function getExistingTimelineDiskBytes(): number {
  let bytes = 0;
  try {
    if (defaultDatabaseDirectory) {
      const dbDirUri = defaultDatabaseDirectory.startsWith("file://")
        ? defaultDatabaseDirectory
        : `file://${defaultDatabaseDirectory}`;
      for (const suffix of ["", "-wal", "-shm"] as const) {
        const file = new File(dbDirUri, `app.db${suffix}`);
        if (file.exists) bytes += file.info().size ?? 0;
      }
    }
  } catch {
    // ignore
  }
  try {
    const mediaDir = mediaDirectory();
    if (mediaDir.exists) {
      for (const item of mediaDir.list()) {
        if (item instanceof File && item.exists) {
          bytes += item.info().size ?? 0;
        }
      }
    }
  } catch {
    // ignore
  }
  return bytes;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function deleteLiveMedia(filenames: readonly string[]): void {
  const directory = mediaDirectory();
  for (const filename of filenames) {
    try {
      const file = new File(directory, filename);
      if (file.exists) file.delete();
    } catch (error) {
      reportError("backup:deleteLiveMedia", error);
    }
  }
}

/**
 * Moves staged media beside the live files and returns the names it added.
 * Media files are immutable and UUID-named, so an existing name already holds that file.
 */
async function publishStagedMedia({
  stagedMedia,
  mediaNames,
  replaceLiveMedia,
}: Pick<StagedRestoreInput, "stagedMedia" | "mediaNames" | "replaceLiveMedia">): Promise<string[]> {
  const live = mediaDirectory();
  live.create({ idempotent: true, intermediates: true });
  const added: string[] = [];
  try {
    for (const filename of mediaNames) {
      const destination = new File(live, filename);
      const staged = new File(stagedMedia, filename);
      if (destination.exists) {
        if (replaceLiveMedia && staged.exists) await staged.move(destination, { overwrite: true });
        continue;
      }
      await staged.move(destination);
      added.push(filename);
    }
    for (const filename of mediaNames) {
      if (!new File(live, filename).exists) {
        throw new Error("Import media verification failed.");
      }
    }
  } catch (error) {
    deleteLiveMedia(added);
    throw error;
  }
  return added;
}

/** Removes media the restored timeline does not use. Best effort: leftovers are only unreferenced files. */
function pruneReplacedMedia(mediaNames: ReadonlySet<string>): void {
  try {
    const live = mediaDirectory();
    if (!live.exists) return;
    const kept = new Set([...mediaNames].map(mediaNameKey));
    const replaced = live
      .list()
      .filter((item) => item instanceof File && !kept.has(mediaNameKey(item.name)))
      .map((item) => item.name);
    deleteLiveMedia(replaced);
  } catch (error) {
    reportError("backup:pruneReplacedMedia", error);
  }
}

export interface StagedRestoreInput {
  /** Holds each file in mediaNames that the live media lacks, already checked. */
  stagedMedia: Directory;
  /** Already validated with assertBackupTimelineData. */
  timeline: BackupTimelineData;
  mediaNames: ReadonlySet<string>;
  /** A staged file then replaces a live file of the same name, for a live file that is damaged. */
  replaceLiveMedia?: boolean;
}

/**
 * Replaces the local timeline with a staged backup. Every restore goes through here.
 * The caller holds the import gate. Existing content is only removed after the new rows commit.
 */
export async function commitStagedRestore({
  stagedMedia,
  timeline,
  mediaNames,
  replaceLiveMedia,
}: StagedRestoreInput): Promise<void> {
  assertBackupMediaReferences(timeline.entries, mediaNames);
  const addedMedia = await publishStagedMedia({ stagedMedia, mediaNames, replaceLiveMedia });
  try {
    await runDb((db) => replaceTimelineData(db, timeline));
  } catch (error) {
    deleteLiveMedia(addedMedia);
    throw error;
  }
  pruneReplacedMedia(mediaNames);
  // Drafts were written against the replaced timeline.
  await discardAllDrafts().catch((error) => reportError("backup:importDrafts", error));

  for (const notify of [notifyStoreReload, notifyTimelineRestored]) {
    try {
      notify();
    } catch (error) {
      reportError("backup:importReload", error);
    }
  }
}

const timelineRestoredListeners = new Set<() => void>();

/** Runs the listener after a restore replaces the timeline. */
export function subscribeTimelineRestored(listener: () => void): () => void {
  timelineRestoredListeners.add(listener);
  return () => {
    timelineRestoredListeners.delete(listener);
  };
}

function notifyTimelineRestored(): void {
  for (const listener of timelineRestoredListeners) listener();
}

export async function hasTimelineEntries(): Promise<boolean> {
  return runDb(async (db) => {
    const row = await db.getFirstAsync<{ count: number }>("SELECT COUNT(*) AS count FROM entries");
    return (row?.count ?? 0) > 0;
  });
}

/** True when Import needs the explicit destructive confirmation. */
export async function hasLocalContentForImport(): Promise<boolean> {
  if (await hasTimelineEntries()) return true;
  const media = mediaDirectory();
  return media.exists && media.list().some((item) => item instanceof File && item.exists);
}

/**
 * Validates and stages a backup before it replaces local content in-session.
 */
export async function importBackupArchive(
  fileUri: string,
  options?: ImportBackupOptions
): Promise<ImportBackupResult> {
  const sourceFile = new File(fileUri);
  if (!sourceFile.exists) throw new Error("Selected backup file does not exist.");
  const archiveBytes = sourceFile.info().size ?? 0;
  if (archiveBytes > BACKUP_LIMITS.archiveBytes) {
    throw new Error("Backup file is too large to import.");
  }
  if (options?.signal?.aborted) throw new Error("Import cancelled");
  if (
    options?.expectedArchiveBytes !== undefined &&
    options.expectedArchiveBytes !== archiveBytes
  ) {
    throw new Error(
      "The selected backup file was modified after inspection. Select the file again."
    );
  }

  const existingTimelineBytes = getExistingTimelineDiskBytes();
  const requiredBytes = calculateRequiredImportBytes({
    archiveBytes,
    existingTimelineBytes,
    uncompressedBytes: options?.uncompressedBytes,
    expectedArchiveBytes: options?.expectedArchiveBytes,
  });

  let freeBytes: number | null = null;
  try {
    if (typeof FileSystem.getFreeDiskStorageAsync === "function") {
      freeBytes = await FileSystem.getFreeDiskStorageAsync();
    }
  } catch {
    // Storage check is unsupported on web or test environments.
  }
  if (typeof freeBytes === "number" && freeBytes > 0) {
    if (freeBytes < requiredBytes) {
      throw new Error(
        "Insufficient storage to import backup. OpenLog requires free space for staging."
      );
    }
  }

  await waitForExportGate();
  acquireImportGate();

  const manifestChunks: Uint8Array[] = [];
  const timelineChunks: Uint8Array[] = [];
  let failure: Error | null = null;
  let totalUncompressed = 0;
  let manifestBytes = 0;
  let timelineBytes = 0;
  let mediaCount = 0;
  let stagingDir: Directory | null = null;
  // A cancelled or failed read stops before the member's final chunk, so its handle is closed here.
  const openMediaHandles = new Set<ReturnType<File["open"]>>();
  const paths = new Set<string>();
  const mediaNames = new Set<string>();
  const normalizedMediaNames = new Set<string>();

  try {
    stagingDir = new Directory(Paths.cache, `openlog-import-${Date.now()}`);
    stagingDir.create({ idempotent: true, intermediates: true });
    const stagingMediaDir = new Directory(stagingDir, "incoming-media");
    stagingMediaDir.create({ intermediates: true });

    const unzipper = new Unzip();
    unzipper.register(UnzipInflate);
    unzipper.register(UnzipPassThrough);

    unzipper.onfile = (member) => {
      if (failure) return;
      if (options?.signal?.aborted) {
        failure = new Error("Import cancelled");
        return;
      }

      try {
        validateArchivePath(member.name, paths);
      } catch (err) {
        failure = err instanceof Error ? err : new Error(String(err));
        return;
      }

      paths.add(member.name);
      if (member.originalSize !== undefined && member.originalSize > BACKUP_LIMITS.memberBytes) {
        failure = new Error("Invalid backup file: archive member is too large.");
        return;
      }

      let mediaHandle: ReturnType<File["open"]> | null = null;
      let memberBytes = 0;
      const closeMediaHandle = () => {
        if (!mediaHandle) return;
        openMediaHandles.delete(mediaHandle);
        mediaHandle.close();
        mediaHandle = null;
      };

      try {
        if (member.name.startsWith("media/")) {
          const filename = extractMediaFilename(member.name);
          const filenameKey = mediaNameKey(filename);
          if (normalizedMediaNames.has(filenameKey)) {
            throw new Error("Invalid backup file: duplicate media filename.");
          }
          normalizedMediaNames.add(filenameKey);
          mediaNames.add(filename);
          mediaCount++;
          if (mediaCount > BACKUP_LIMITS.media) {
            throw new Error("Invalid backup file: too many media files.");
          }
          const destination = new File(stagingMediaDir, filename);
          destination.create({ overwrite: true });
          mediaHandle = destination.open(FileMode.WriteOnly);
          openMediaHandles.add(mediaHandle);
        }
      } catch (error) {
        failure = error instanceof Error ? error : new Error(String(error));
        return;
      }

      member.ondata = (error, chunk, final) => {
        if (error) {
          failure = error instanceof Error ? error : new Error(String(error));
          closeMediaHandle();
          return;
        }
        if (options?.signal?.aborted) {
          failure = new Error("Import cancelled");
          closeMediaHandle();
          return;
        }
        memberBytes += chunk.length;
        totalUncompressed += chunk.length;
        if (
          memberBytes > BACKUP_LIMITS.memberBytes ||
          totalUncompressed > BACKUP_LIMITS.uncompressedBytes
        ) {
          failure = new Error("Invalid backup file: archive expands beyond the import limit.");
          closeMediaHandle();
          return;
        }

        try {
          if (member.name === MANIFEST_FILENAME) {
            manifestBytes += chunk.length;
            if (manifestBytes > BACKUP_LIMITS.manifestBytes) {
              throw new Error("Invalid backup manifest: manifest data too large.");
            }
            manifestChunks.push(chunk);
          } else if (member.name === TIMELINE_DATA_FILENAME) {
            timelineBytes += chunk.length;
            if (timelineBytes > BACKUP_LIMITS.timelineDataBytes) {
              throw new Error("Invalid backup data: timeline data too large.");
            }
            timelineChunks.push(chunk);
          } else if (mediaHandle) {
            mediaHandle.writeBytes(chunk);
          }
          if (final) {
            closeMediaHandle();
          }
        } catch (writeError) {
          failure = writeError instanceof Error ? writeError : new Error(String(writeError));
          closeMediaHandle();
        }
      };
      member.start();
    };

    const input = sourceFile.open(FileMode.ReadOnly);
    try {
      const size = input.size ?? 0;
      let read = 0;
      let bytesSinceYield = 0;
      while (read < size) {
        if (failure) throw failure;
        if (options?.signal?.aborted) throw new Error("Import cancelled");
        const chunk = input.readBytes(Math.min(256 * 1024, size - read));
        if (chunk.length === 0) break;
        read += chunk.length;
        options?.onProgress?.(read, size);
        unzipper.push(chunk, read === size);
        bytesSinceYield += chunk.length;
        if (bytesSinceYield >= BACKUP_YIELD_BYTES) {
          bytesSinceYield = 0;
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
    } finally {
      input.close();
    }

    if (failure) throw failure;
    if (!paths.has(MANIFEST_FILENAME) || manifestChunks.length === 0) {
      throw new Error(`Invalid backup file: ${MANIFEST_FILENAME} missing.`);
    }
    if (!paths.has(TIMELINE_DATA_FILENAME) || timelineChunks.length === 0) {
      throw new Error(`Invalid backup file: ${TIMELINE_DATA_FILENAME} missing.`);
    }

    let rawManifest: unknown;
    try {
      rawManifest = JSON.parse(strFromU8(concat(manifestChunks)));
    } catch {
      throw new Error("Invalid backup manifest: malformed JSON.");
    }
    assertBackupManifest(rawManifest);

    let rawTimeline: unknown;
    try {
      rawTimeline = JSON.parse(strFromU8(concat(timelineChunks)));
    } catch {
      throw new Error("Invalid backup data: malformed JSON.");
    }
    assertBackupTimelineData(rawTimeline);

    assertBackupCounts({ manifest: rawManifest, timeline: rawTimeline, mediaCount });
    if (options?.counts) {
      if (
        options.counts.entry !== rawManifest.counts.entry ||
        options.counts.media !== rawManifest.counts.media
      ) {
        throw new Error("Backup counts do not match the expected counts.");
      }
    }
    if (options?.signal?.aborted) throw new Error("Import cancelled");

    await commitStagedRestore({
      stagedMedia: stagingMediaDir,
      timeline: rawTimeline,
      mediaNames,
    });
    return { importedCount: rawTimeline.entries.length };
  } catch (error) {
    throw error instanceof Error ? error : new Error("The import could not be completed.");
  } finally {
    for (const handle of openMediaHandles) {
      try {
        handle.close();
      } catch (error) {
        logDevWarning("backup:importMediaHandle", error);
      }
    }
    if (stagingDir?.exists) {
      try {
        stagingDir.delete();
      } catch (error) {
        logDevWarning("backup:importStagingCleanup", error);
      }
    }
    releaseImportGate();
  }
}
