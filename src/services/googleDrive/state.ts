import { Directory, File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";

import { reportError } from "@/shared/utils/devLog";

/**
 * Drive backup state that belongs to this device only. It lives in the documents folder, which
 * Android Auto Backup leaves out, and never in the settings table, which a restore replaces.
 */
export type AutomaticBackup = "daily" | "weekly" | "off";

export interface DriveBackupConfig {
  enabled: boolean;
  accountEmail: string | null;
  /** The header id of the backup that this device writes to. */
  backupId: string | null;
  encrypted: boolean;
  wifiOnly: boolean;
  automatic: AutomaticBackup;
  lastBackup: { at: number; bytes: number; entries: number } | null;
  lastError: { at: number; message: string } | null;
}

/** Work that is safe to lose: without it the next backup hashes and downloads more. */
interface DriveBackupCache {
  hashes: Record<string, { size: number; modified: number; sha256: string }>;
  /** The media objects of each snapshot that this device wrote. */
  snapshotMedia: Record<string, string[]>;
}

export type DriveActivity =
  | { kind: "idle" }
  | {
      kind: "backup";
      phase: "preparing" | "checking" | "uploading" | "finishing";
      done: number;
      total: number;
    }
  | {
      kind: "restore";
      phase: "preparing" | "downloading" | "restoring";
      done: number;
      total: number;
    };

const DEFAULT_CONFIG: DriveBackupConfig = {
  enabled: false,
  accountEmail: null,
  backupId: null,
  encrypted: false,
  wifiOnly: true,
  automatic: "daily",
  lastBackup: null,
  lastError: null,
};

const DATA_KEY_ITEM = "drive_backup_data_key";

function stateDirectory(): Directory {
  return new Directory(Paths.document, "drive-backup");
}

function readJson<T>(name: string, fallback: T): T {
  try {
    const file = new File(stateDirectory(), name);
    if (!file.exists) return fallback;
    return { ...fallback, ...(JSON.parse(file.textSync()) as T) };
  } catch (error) {
    reportError("driveBackup:readState", error);
    return fallback;
  }
}

function writeJson(name: string, value: unknown): void {
  const directory = stateDirectory();
  directory.create({ idempotent: true, intermediates: true });
  // Write a new file, then move it over the old one, so an interruption keeps one whole copy.
  const temp = new File(directory, `${name}.tmp`);
  temp.write(JSON.stringify(value));
  temp.moveSync(new File(directory, name), { overwrite: true });
}

let config: DriveBackupConfig | null = null;
let activity: DriveActivity = { kind: "idle" };
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function getDriveConfig(): DriveBackupConfig {
  if (!config) {
    const stored = readJson("config.json", DEFAULT_CONFIG);
    const automatic = ["daily", "weekly", "off"].includes(stored.automatic)
      ? stored.automatic
      : DEFAULT_CONFIG.automatic;
    config = { ...stored, automatic };
  }
  return config;
}

export function updateDriveConfig(patch: Partial<DriveBackupConfig>): DriveBackupConfig {
  config = { ...getDriveConfig(), ...patch };
  writeJson("config.json", config);
  notify();
  return config;
}

export function resetDriveConfig(): void {
  const { wifiOnly, automatic } = getDriveConfig();
  config = { ...DEFAULT_CONFIG, wifiOnly, automatic };
  writeJson("config.json", config);
  writeJson("cache.json", { hashes: {}, snapshotMedia: {} });
  notify();
}

export function readDriveCache(): DriveBackupCache {
  return readJson("cache.json", { hashes: {}, snapshotMedia: {} });
}

export function writeDriveCache(cache: DriveBackupCache): void {
  writeJson("cache.json", cache);
}

export function getDriveActivity(): DriveActivity {
  return activity;
}

export function setDriveActivity(next: DriveActivity): void {
  activity = next;
  notify();
}

export function subscribeDriveBackup(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDriveBackupConfig(): DriveBackupConfig {
  return useSyncExternalStore(subscribeDriveBackup, getDriveConfig);
}

export function useDriveActivity(): DriveActivity {
  return useSyncExternalStore(subscribeDriveBackup, getDriveActivity);
}

/** The key stays on this device. The Android backup rules leave SecureStore out. */
export async function saveDataKey(key: string | null): Promise<void> {
  if (key === null) await SecureStore.deleteItemAsync(DATA_KEY_ITEM);
  else await SecureStore.setItemAsync(DATA_KEY_ITEM, key);
}

export async function loadDataKey(): Promise<string | null> {
  return SecureStore.getItemAsync(DATA_KEY_ITEM);
}
