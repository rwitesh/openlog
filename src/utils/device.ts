import { getFreeDiskStorageAsync } from "expo-file-system/legacy";
import { reportError } from "@/utils/devLog";
import { formatBytes } from "@/utils/format";

/** Kept free for the database journal and the system. */
const SAFETY_BYTES = 50 * 1024 * 1024;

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
