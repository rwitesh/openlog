import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Alert } from "react-native";
import { analytics } from "@/config/analytics";
import {
  BackupLimitError,
  cancelActiveBackup,
  cancelActiveImport,
  copyBackupToDirectory,
  exportBackupArchive,
  getBackupResult,
  getBackupStatus,
  hasLocalContentForImport,
  type InspectBackupResult,
  importBackupArchive,
  inspectBackupArchive,
  isPhoneFolder,
  MissingBackupMediaError,
  pickBackupArchiveFile,
  pickBackupDestinationDirectory,
  setBackupResult,
  setExportController,
  setImportController,
} from "@/services/backup";
import { startBackupService } from "@/services/backup/service";
import { getDriveActivity } from "@/services/googleDrive/state";
import {
  notifyBackupEnd,
  notifyBackupExportComplete,
  notifyBackupImportComplete,
} from "@/services/notifications";
import { logDevWarning, reportError } from "@/utils/devLog";
import { formatEntryCount } from "@/utils/format";
import { restoreWarning } from "./backupRows";

function isBackupBusy(): boolean {
  const { isExporting, isImporting } = getBackupStatus();
  return isExporting || isImporting;
}

function pickedFileSize(uri: string): number | null {
  try {
    const file = new File(uri);
    return file.exists ? file.size : null;
  } catch {
    return null;
  }
}

/** The picker copies the chosen file to the cache. Only that copy may be deleted. */
function deletePickedFile(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists && file.uri.includes(Paths.cache.uri)) file.delete();
  } catch (error) {
    logDevWarning("settings:deletePickedFile", error);
  }
}

/** Exports the timeline to a folder that the person chooses. The row shows the result. */
export async function exportLocalBackup(isWatching: () => boolean): Promise<void> {
  if (isBackupBusy()) return;

  // 1. Pick destination folder FIRST
  let targetDir = null;
  let useShareFallback = false;
  try {
    targetDir = await pickBackupDestinationDirectory();
    if (!targetDir) return; // User cancelled
  } catch (err) {
    logDevWarning("settings:pickExportDir", err);
    useShareFallback = true;
  }

  const controller = new AbortController();
  setExportController(controller);
  const previous = getBackupResult("localBackup");
  setBackupResult("localBackup", { state: "running", at: Date.now() });

  const service = startBackupService({
    title: "Local backup",
    onStop: cancelActiveBackup,
    progress: { text: "Preparing the backup" },
  });

  let exported: File | null = null;
  try {
    const result = await exportBackupArchive({
      signal: controller.signal,
      copiesToPhone: targetDir !== null && isPhoneFolder(targetDir),
      onProgress: (processed, total, phase) => {
        service.update(
          phase === "entries"
            ? { text: "Saving your entries" }
            : {
                text: `Saving files (${processed.toLocaleString()} of ${total.toLocaleString()})`,
                done: processed,
                total,
              }
        );
      },
    });

    exported = new File(result.fileUri);
    if (controller.signal.aborted) throw new Error("Backup cancelled");

    if (targetDir) {
      await copyBackupToDirectory(result.fileUri, result.filename, targetDir);
    } else if (useShareFallback) {
      const isAvailable = await Sharing.isAvailableAsync();
      if (isAvailable) {
        await Sharing.shareAsync(result.fileUri, {
          mimeType: "application/octet-stream",
          UTI: "public.archive",
        });
      } else {
        throw new Error("No storage destination available on this device.");
      }
    }

    const entryCount = result.counts.entry;
    analytics.capture("backup_exported", {
      entry_count: entryCount,
      byte_size: result.byteSize,
    });

    setBackupResult("localBackup", {
      state: "done",
      at: Date.now(),
      entries: entryCount,
      bytes: result.byteSize,
    });
    if (!isWatching()) void notifyBackupExportComplete(entryCount, result.byteSize);
  } catch (error) {
    if (controller.signal.aborted) {
      setBackupResult("localBackup", previous);
      return;
    }
    const missingMedia = error instanceof MissingBackupMediaError;
    const overLimit = error instanceof BackupLimitError;
    // The export already reported the missing media.
    if (!missingMedia && !overLimit) reportError("backup:export", error);
    analytics.capture("backup_export_failed");
    const message = missingMedia
      ? "An attached file is missing."
      : overLimit
        ? error.message
        : "Check the space in the folder, or choose another folder.";
    setBackupResult("localBackup", { state: "failed", at: Date.now(), message });
    if (!isWatching()) void notifyBackupEnd("Can’t back up", message);
  } finally {
    try {
      if (exported?.exists) exported.delete();
    } catch (error) {
      logDevWarning("settings:cleanupExportTemp", error);
    }
    setExportController(null);
    service.end();
  }
}

async function restoreLocalBackup({
  fileUri,
  preview,
  isWatching,
}: {
  fileUri: string;
  preview: InspectBackupResult;
  isWatching: () => boolean;
}): Promise<void> {
  const { counts, archiveBytes } = preview;
  const controller = new AbortController();
  setImportController(controller);
  setBackupResult("localRestore", { state: "running", at: Date.now() });

  const service = startBackupService({
    title: "Local restore",
    onStop: cancelActiveImport,
    progress: { text: "Reading the backup" },
  });

  try {
    let lastPercent = -1;
    const { importedCount } = await importBackupArchive(fileUri, {
      signal: controller.signal,
      onProgress: (processedBytes, totalBytes) => {
        const percent = totalBytes > 0 ? Math.floor((processedBytes / totalBytes) * 100) : 100;
        if (percent === lastPercent) return;
        lastPercent = percent;
        service.update(
          percent < 100
            ? { text: `Reading the backup (${percent}%)`, done: percent, total: 100 }
            : { text: "Restoring your timeline", canStop: false }
        );
      },
      counts,
      expectedArchiveBytes: archiveBytes,
    });

    analytics.capture("backup_imported", {
      entry_count: importedCount,
      byte_size: archiveBytes,
    });

    setBackupResult("localRestore", { state: "done", at: Date.now(), entries: importedCount });
    if (!isWatching()) void notifyBackupImportComplete(importedCount);
  } catch (error) {
    if (controller.signal.aborted) {
      analytics.capture("backup_import_cancelled", {
        byte_size: archiveBytes,
      });
      setBackupResult("localRestore", { state: "stopped" });
      return;
    }
    const overLimit = error instanceof BackupLimitError;
    if (!overLimit) reportError("backup:import", error);
    analytics.capture("backup_import_failed", { byte_size: archiveBytes });
    const message = overLimit ? error.message : "Check the file, then try again.";
    setBackupResult("localRestore", { state: "failed", at: Date.now(), message });
    if (!isWatching())
      void notifyBackupEnd("Can’t restore", `${message} Your timeline did not change.`);
  } finally {
    setImportController(null);
    service.end();
    deletePickedFile(fileUri);
  }
}

/** Asks for a backup file, then asks again before it replaces the timeline. */
export async function importLocalBackup(isWatching: () => boolean): Promise<void> {
  if (isBackupBusy() || getDriveActivity().kind === "restore") return;
  // The person saw the failure and tries again.
  if (getBackupResult("localRestore")?.state === "failed")
    setBackupResult("localRestore", undefined);

  let fileUri: string | null = null;
  try {
    fileUri = await pickBackupArchiveFile();
  } catch {
    Alert.alert(
      "Can’t open the file",
      "Choose another backup file, or free up storage on this phone."
    );
    return;
  }

  if (!fileUri) return;

  let preview: InspectBackupResult;
  try {
    preview = await inspectBackupArchive(fileUri);
  } catch (error) {
    reportError("backup:inspect", error);
    analytics.capture("backup_inspect_failed", { byte_size: pickedFileSize(fileUri) });
    Alert.alert("Can’t open the backup", "Choose another backup file.");
    deletePickedFile(fileUri);
    return;
  }

  const dateStr = new Date(preview.createdAt).toLocaleDateString(undefined, {
    dateStyle: "medium",
  });
  const alreadyHasContent = await hasLocalContentForImport();
  Alert.alert(
    "Restore this backup?",
    `${formatEntryCount(preview.counts.entry)} from ${dateStr}. ${restoreWarning(alreadyHasContent)}`,
    [
      { text: "Cancel", style: "cancel", onPress: () => deletePickedFile(fileUri) },
      {
        text: "Restore",
        style: alreadyHasContent ? "destructive" : "default",
        onPress: () => void restoreLocalBackup({ fileUri, preview, isWatching }),
      },
    ]
  );
}
