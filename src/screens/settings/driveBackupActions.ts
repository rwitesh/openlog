import { Alert } from "react-native";
import { hasLocalContentForImport, hasTimelineEntries } from "@/services/backup/import";
import { getBackupResult, setBackupResult } from "@/services/backup/utils/status";
import { syncDriveBackupSchedule } from "@/services/googleDrive/background";
import { runDriveBackup, turnOffDriveBackup } from "@/services/googleDrive/backup";
import { DriveBackupError, type DriveFile, type DriveSession } from "@/services/googleDrive/drive";
import { driveErrorMessage, SNAPSHOTS_TO_KEEP } from "@/services/googleDrive/format";
import { type DriveBackupListing, restoreFromDrive } from "@/services/googleDrive/restore";
import {
  type AutomaticBackup,
  getDriveConfig,
  updateDriveConfig,
} from "@/services/googleDrive/state";
import { notifyBackupEnd, notifyBackupImportComplete } from "@/services/notifications";
import { openPaywall } from "@/services/purchases/plusActions";
import { confirmDestructive } from "@/utils/confirm";
import { reportError } from "@/utils/devLog";
import { formatBackupDate, restoreWarning } from "./backupRows";

export function isCancelled(error: unknown): boolean {
  return error instanceof DriveBackupError && error.code === "cancelled";
}

/** Backs up now. The row shows the result, so only a person who left gets a notification. */
export async function backUpNow(isWatching: () => boolean): Promise<void> {
  if (!(await openPaywall("settings"))) return;
  const run = async () => {
    try {
      await runDriveBackup({ trigger: "manual" });
    } catch (error) {
      if (isCancelled(error)) return;
      const message = driveErrorMessage(error);
      // A run that started stores its error, and the row shows it.
      if (error instanceof DriveBackupError && error.code === "busy")
        Alert.alert("Can’t back up", message);
      else if (!isWatching()) void notifyBackupEnd("Can’t back up", message);
    }
  };
  // Google Drive keeps a few backups, so an empty one can push a real one out.
  if (await hasTimelineEntries()) {
    await run();
    return;
  }
  Alert.alert(
    "Your timeline is empty",
    `OpenLog keeps the last ${SNAPSHOTS_TO_KEEP} backups. An empty backup can replace one that has your entries.`,
    [
      { text: "Cancel", style: "cancel" },
      { text: "Back up", onPress: () => void run() },
    ]
  );
}

/** Asks first, because a restore replaces the timeline. */
export async function confirmRestore({
  session,
  listing,
  snapshot,
  dataKey,
  isWatching,
}: {
  session: DriveSession;
  listing: DriveBackupListing;
  snapshot: DriveFile;
  dataKey: Uint8Array | null;
  isWatching: () => boolean;
}): Promise<void> {
  const config = getDriveConfig();
  const createdAt = listing.snapshots.find((item) => item.file.id === snapshot.id)?.createdAt ?? 0;
  const run = async () => {
    // An old failure must not hide the reason why this restore cannot start.
    setBackupResult("driveRestore", undefined);
    try {
      const { entries } = await restoreFromDrive({ session, listing, snapshot, dataKey });
      await syncDriveBackupSchedule();
      if (!isWatching()) void notifyBackupImportComplete(entries);
    } catch (error) {
      if (isCancelled(error)) return;
      const refused =
        error instanceof DriveBackupError && (error.code === "busy" || error.code === "plus");
      if (!refused) reportError("driveBackup:restore", error);
      const result = getBackupResult("driveRestore");
      // A restore that started stores its error, and the row shows it.
      if (result?.state !== "failed") {
        Alert.alert("Can’t restore", driveErrorMessage(error));
      } else if (!isWatching()) {
        void notifyBackupEnd("Can’t restore", `${result.message} Your timeline did not change.`);
      }
    }
  };
  const replaces = await hasLocalContentForImport();
  const startsBackup = !(config.enabled && config.backupId === listing.header.backupId);
  Alert.alert(
    "Restore this backup?",
    [
      `Backup from ${formatBackupDate(createdAt)}. ${restoreWarning(replaces)}`,
      startsBackup ? "OpenLog then backs up to this Google account." : null,
    ]
      .filter(Boolean)
      .join("\n\n"),
    [
      { text: "Cancel", style: "cancel" },
      { text: "Restore", style: replaces ? "destructive" : "default", onPress: () => void run() },
    ]
  );
}

export function setAutomatic(automatic: AutomaticBackup): void {
  updateDriveConfig({ automatic });
  void syncDriveBackupSchedule();
}

export function turnOff(): void {
  const stop = async (deleteFromDrive: boolean) => {
    try {
      await turnOffDriveBackup({ deleteFromDrive, reason: "turned_off" });
      await syncDriveBackupSchedule();
    } catch (error) {
      reportError("driveBackup:turnOff", error);
      Alert.alert(
        deleteFromDrive ? "Can’t delete the backup" : "Can’t turn off Google Drive backup",
        driveErrorMessage(error, deleteFromDrive ? "Try again when you are online." : undefined)
      );
    }
  };
  Alert.alert("Turn off Google Drive backup?", "Keep the backup on Google Drive, or delete it?", [
    { text: "Cancel", style: "cancel" },
    {
      text: "Delete",
      style: "destructive",
      onPress: () =>
        confirmDestructive({
          title: "Delete the backup?",
          message: "This deletes the backup on Google Drive. You can’t undo this.",
          confirmLabel: "Delete",
          onConfirm: () => stop(true),
        }),
    },
    { text: "Keep", onPress: () => void stop(false) },
  ]);
}
