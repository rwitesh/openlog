import { Directory, File, FileMode, Paths } from "expo-file-system";

import { notifyStoreReload } from "@/modules/entry/store/EntryStore";
import { runDb } from "@/services/db/database";
import { mediaNameKey } from "@/services/db/validation";
import { discardAllDrafts } from "@/services/drafts/store";
import { mediaDirectory } from "@/services/media/storage";
import { phoneSpaceProblem } from "@/shared/utils/device";
import { logDevWarning, reportError } from "@/shared/utils/devLog";
import {
  acquireImportGate,
  assertBackupCounts,
  assertBackupManifest,
  assertBackupMediaReferences,
  assertBackupTimelineData,
  BACKUP_LIMITS,
  BackupLimitError,
  extractMediaFilename,
  releaseImportGate,
  restoreBytes,
  waitForExportGate,
} from "../utils";
import {
  type BackupTimelineData,
  type ImportBackupOptions,
  type ImportBackupResult,
  MANIFEST_FILENAME,
  TIMELINE_DATA_FILENAME,
} from "../utils/types";
import { readArchiveMember, readArchiveMembers, readArchiveText } from "./archive";
import { replaceTimelineData } from "./timeline";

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

  try {
    notifyStoreReload();
  } catch (error) {
    reportError("backup:importReload", error);
  }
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
  if (options?.signal?.aborted) throw new Error("Import cancelled");
  if (
    options?.expectedArchiveBytes !== undefined &&
    options.expectedArchiveBytes !== archiveBytes
  ) {
    throw new Error(
      "The selected backup file was modified after inspection. Select the file again."
    );
  }

  await waitForExportGate();
  acquireImportGate();

  let stagingDir: Directory | null = null;
  let input: ReturnType<File["open"]> | null = null;
  try {
    input = sourceFile.open(FileMode.ReadOnly);
    const members = readArchiveMembers(input);
    const manifestMember = members.find((member) => member.name === MANIFEST_FILENAME);
    const timelineMember = members.find((member) => member.name === TIMELINE_DATA_FILENAME);
    if (!manifestMember) throw new Error(`Invalid backup file: ${MANIFEST_FILENAME} missing.`);
    if (!timelineMember) throw new Error(`Invalid backup file: ${TIMELINE_DATA_FILENAME} missing.`);

    const media = members.filter((member) => member.name.startsWith("media/"));
    const mediaNames = new Set(media.map((member) => extractMediaFilename(member.name)));
    if (new Set([...mediaNames].map(mediaNameKey)).size !== media.length) {
      throw new Error("Invalid backup file: duplicate media filename.");
    }

    const spaceProblem = await phoneSpaceProblem(
      restoreBytes({
        mediaBytes: media.reduce((sum, member) => sum + member.size, 0),
        timelineBytes: timelineMember.size,
      })
    );
    if (spaceProblem) throw new BackupLimitError(spaceProblem);

    let read = 0;
    const source = {
      handle: input,
      signal: options?.signal,
      onRead: (bytes: number) => {
        read += bytes;
        options?.onProgress?.(read, archiveBytes);
      },
    };
    const manifestText = await readArchiveText({
      ...source,
      member: manifestMember,
      maxBytes: BACKUP_LIMITS.manifestBytes,
    });
    const timelineText = await readArchiveText({
      ...source,
      member: timelineMember,
      maxBytes: BACKUP_LIMITS.timelineDataBytes,
    });

    let rawManifest: unknown;
    try {
      rawManifest = JSON.parse(manifestText);
    } catch {
      throw new Error("Invalid backup manifest: malformed JSON.");
    }
    assertBackupManifest(rawManifest);

    let rawTimeline: unknown;
    try {
      rawTimeline = JSON.parse(timelineText);
    } catch {
      throw new Error("Invalid backup data: malformed JSON.");
    }
    assertBackupTimelineData(rawTimeline);

    assertBackupCounts({ manifest: rawManifest, timeline: rawTimeline, mediaCount: media.length });
    if (options?.counts) {
      if (
        options.counts.entry !== rawManifest.counts.entry ||
        options.counts.media !== rawManifest.counts.media
      ) {
        throw new Error("Backup counts do not match the expected counts.");
      }
    }

    stagingDir = new Directory(Paths.cache, `openlog-import-${Date.now()}`);
    stagingDir.create({ idempotent: true, intermediates: true });
    const stagingMediaDir = new Directory(stagingDir, "incoming-media");
    stagingMediaDir.create({ intermediates: true });
    for (const member of media) {
      if (options?.signal?.aborted) throw new Error("Import cancelled");
      const destination = new File(stagingMediaDir, extractMediaFilename(member.name));
      destination.create({ overwrite: true });
      const output = destination.open(FileMode.WriteOnly);
      try {
        await readArchiveMember({
          ...source,
          member,
          onChunk: (chunk) => output.writeBytes(chunk),
        });
      } finally {
        output.close();
      }
    }
    if (options?.signal?.aborted) throw new Error("Import cancelled");
    options?.onProgress?.(archiveBytes, archiveBytes);

    await commitStagedRestore({
      stagedMedia: stagingMediaDir,
      timeline: rawTimeline,
      mediaNames,
    });
    return { importedCount: rawTimeline.entries.length };
  } catch (error) {
    throw error instanceof Error ? error : new Error("The import could not be completed.");
  } finally {
    input?.close();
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
