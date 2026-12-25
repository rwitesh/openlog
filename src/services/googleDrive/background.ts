import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";

import { reportError } from "@/shared/utils/devLog";
import { runDriveBackup } from "./backup";
import { getDriveBackupAvailability } from "./drive";
import { deleteLeftoverBackupFiles } from "./restore";
import { getDriveConfig } from "./state";

const DRIVE_BACKUP_TASK = "openlog-drive-backup";
// WorkManager runs the task about this often. runDriveBackup skips runs that are not due yet.
const TASK_INTERVAL_MINUTES = 12 * 60;

// Android can start the app without UI to run the task, so the task is defined when the bundle loads.
TaskManager.defineTask(DRIVE_BACKUP_TASK, async () => {
  try {
    await runDriveBackup({ trigger: "automatic" });
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    // runDriveBackup stores the error for the Data & backup screen.
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Prepares Drive backup when the bundle loads, with or without UI. */
export function startDriveBackups(): void {
  deleteLeftoverBackupFiles();
  void syncDriveBackupSchedule();
}

/** Registers or removes the periodic task so that it matches the Drive backup setting. */
export async function syncDriveBackupSchedule(): Promise<void> {
  try {
    const { enabled, automatic } = getDriveConfig();
    const wanted = enabled && automatic !== "off" && getDriveBackupAvailability() === "available";
    const registered = await TaskManager.isTaskRegisteredAsync(DRIVE_BACKUP_TASK);
    if (wanted && !registered) {
      await BackgroundTask.registerTaskAsync(DRIVE_BACKUP_TASK, {
        minimumInterval: TASK_INTERVAL_MINUTES,
      });
    } else if (!wanted && registered) {
      await BackgroundTask.unregisterTaskAsync(DRIVE_BACKUP_TASK);
    }
  } catch (error) {
    reportError("driveBackup:schedule", error);
  }
}
