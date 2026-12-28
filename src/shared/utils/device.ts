import * as Battery from "expo-battery";
import * as Device from "expo-device";
import { getFreeDiskStorageAsync } from "expo-file-system/legacy";
import { reportError } from "@/shared/utils/devLog";
import { formatBytes } from "@/shared/utils/format";

/** Kept free for the database journal and the system. */
const SAFETY_BYTES = 50 * 1024 * 1024;
const LOW_BATTERY_LEVEL = 0.2;

/**
 * Returns what to tell the person when the phone cannot take this many more bytes, or null.
 * An unknown amount of free space counts as enough: the write then fails and changes nothing.
 */
export async function phoneSpaceProblem(bytes: number): Promise<string | null> {
  let free: number;
  try {
    free = await getFreeDiskStorageAsync();
  } catch (error) {
    reportError("device:freeSpace", error);
    return null;
  }
  const missing = bytes + SAFETY_BYTES - free;
  return missing > 0 ? `Free up ${formatBytes(missing)} on this phone, then try again.` : null;
}

/**
 * Whether the phone was sold with at least this much memory. The system keeps a part for itself,
 * so a phone reports less than that, and 80% is enough.
 */
export function hasPhoneMemory(gigabytes: number): boolean {
  return Device.totalMemory === null || Device.totalMemory >= gigabytes * 0.8e9;
}

/** Whether the battery is low and the phone is not connected to power. */
export async function isBatteryLow(): Promise<boolean> {
  try {
    const { batteryLevel, batteryState } = await Battery.getPowerStateAsync();
    const unplugged = batteryState === Battery.BatteryState.UNPLUGGED;
    return unplugged && batteryLevel >= 0 && batteryLevel < LOW_BATTERY_LEVEL;
  } catch (error) {
    reportError("device:battery", error);
    return false;
  }
}
