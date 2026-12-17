import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";

import { logDevWarning, reportError } from "@/shared/utils/devLog";

export interface BackupStatus {
  isExporting: boolean;
  isImporting: boolean;
}

let activeExportController: AbortController | null = null;
let activeImportController: AbortController | null = null;
const backupStatusListeners = new Set<() => void>();
let cachedStatus: BackupStatus = { isExporting: false, isImporting: false };

function notifyBackupStatusChange() {
  for (const listener of backupStatusListeners) {
    listener();
  }
}

export function getBackupStatus(): BackupStatus {
  const isExporting = activeExportController !== null;
  const isImporting = activeImportController !== null;
  if (cachedStatus.isExporting !== isExporting || cachedStatus.isImporting !== isImporting) {
    cachedStatus = { isExporting, isImporting };
  }
  return cachedStatus;
}

export function subscribeBackupStatus(listener: () => void): () => void {
  backupStatusListeners.add(listener);
  return () => {
    backupStatusListeners.delete(listener);
  };
}

/**
 * Hook to reactively observe if a backup export or import operation is in flight.
 */
export function useBackupStatus(): BackupStatus {
  return useSyncExternalStore(subscribeBackupStatus, getBackupStatus);
}

export function setExportController(controller: AbortController | null): void {
  activeExportController = controller;
  notifyBackupStatusChange();
}

export function setImportController(controller: AbortController | null): void {
  activeImportController = controller;
  notifyBackupStatusChange();
}

export function cancelActiveBackup(): boolean {
  if (activeExportController) {
    activeExportController.abort();
    activeExportController = null;
    notifyBackupStatusChange();
    return true;
  }
  return false;
}

export function cancelActiveImport(): boolean {
  if (activeImportController) {
    activeImportController.abort();
    activeImportController = null;
    notifyBackupStatusChange();
    return true;
  }
  return false;
}

/** Drive backup is not here: it keeps its last backup and error with its own setup. */
export type BackupOperation = "localBackup" | "localRestore" | "driveRestore";

export type BackupResult =
  | { state: "running"; at: number }
  | {
      state: "done";
      at: number;
      entries: number;
      bytes?: number;
      /** The restore finished, but this device could not go on with its Drive backup. */
      driveBackupOff?: boolean;
    }
  | { state: "stopped" }
  | { state: "failed"; at: number; message: string };

type BackupResults = Partial<Record<BackupOperation, BackupResult>>;

const FAILURE_SHOWN_MS = 7 * 24 * 60 * 60 * 1000;

const OPERATIONS: BackupOperation[] = ["localBackup", "localRestore", "driveRestore"];

let results: BackupResults | null = null;

// A file and not the settings table, because a restore replaces that table.
function resultsFile(): File {
  return new File(Paths.document, "backup-results.json");
}

/**
 * Nothing can still run when the app starts, so a stored "running" result is work that stopped
 * with the app. Old failures and stops are not news anymore.
 */
function loadResults(): BackupResults {
  const loaded: BackupResults = {};
  try {
    const file = resultsFile();
    if (!file.exists) return loaded;
    const stored = JSON.parse(file.textSync()) as BackupResults;
    for (const operation of OPERATIONS) {
      const result = stored[operation];
      if (!result || result.state === "stopped") continue;
      if (result.state !== "done" && Date.now() - result.at > FAILURE_SHOWN_MS) continue;
      if (result.state === "running") {
        loaded[operation] = { state: "failed", at: result.at, message: "Try again." };
        reportError("backup:interrupted", new Error("The app stopped during the work."), {
          operation,
        });
      } else loaded[operation] = result;
    }
  } catch (error) {
    logDevWarning("backup:readResults", error);
  }
  return loaded;
}

/** How the last run ended. It stays after the person leaves the screen or the app stops. */
export function getBackupResult(operation: BackupOperation): BackupResult | undefined {
  results ??= loadResults();
  return results[operation];
}

export function setBackupResult(
  operation: BackupOperation,
  result: BackupResult | undefined
): void {
  results = { ...(results ?? loadResults()), [operation]: result };
  try {
    resultsFile().write(JSON.stringify(results));
  } catch (error) {
    // The result is only information, so it must not fail a backup or a restore.
    logDevWarning("backup:writeResults", error);
  }
  notifyBackupStatusChange();
}

export function useBackupResult(operation: BackupOperation): BackupResult | undefined {
  return useSyncExternalStore(subscribeBackupStatus, () => getBackupResult(operation));
}
