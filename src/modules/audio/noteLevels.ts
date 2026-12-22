import { File, FileMode } from "expo-file-system";
import { logDevWarning } from "@/shared/utils/devLog";
import { WAVEFORM_BAR_COUNT } from "./constants";
import { decodeLevelsBox, encodeLevelsBox, levelsBoxBytes, levelsFromMetering } from "./levels";

/*
 * The levels are stored at the end of the recording's own file, so every copy of it has them:
 * a draft, a saved entry, and a backup.
 */

/** Adds the waveform to a finished recording. If this fails, the recording is still complete. */
export function saveNoteLevels(uri: string, metering: readonly number[]): void {
  if (metering.length === 0) return;
  try {
    const handle = new File(uri).open(FileMode.Append);
    try {
      handle.writeBytes(encodeLevelsBox(levelsFromMetering(metering, WAVEFORM_BAR_COUNT)));
    } finally {
      handle.close();
    }
  } catch (error) {
    logDevWarning("audio:saveNoteLevels", error);
  }
}

/** Bar heights (0–1) of a recording, or null when it has none. Older recordings have none. */
export function readNoteLevels(uri: string): number[] | null {
  try {
    const file = new File(uri);
    const boxBytes = levelsBoxBytes(WAVEFORM_BAR_COUNT);
    if (!file.exists || file.size < boxBytes) return null;
    const handle = file.open(FileMode.ReadOnly);
    try {
      handle.offset = file.size - boxBytes;
      return decodeLevelsBox(handle.readBytes(boxBytes));
    } finally {
      handle.close();
    }
  } catch {
    return null;
  }
}
