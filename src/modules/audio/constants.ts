import { RecordingPresets } from "expo-audio";

/** Polling interval for recording state updates (ms). */
export const RECORDING_POLL_MS = 100;

/** Polling interval for playback progress updates (ms). */
export const PLAYBACK_POLL_MS = 100;

/** Levels saved in each recording, and the bars in its waveform. A change makes old ones unreadable. */
export const WAVEFORM_BAR_COUNT = 48;

/** Bars shown while recording (fewer = less visual noise). */
export const LIVE_WAVEFORM_BAR_COUNT = 18;

/** Recording preset with metering enabled for live level visualization. */
export const RECORDING_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  isMeteringEnabled: true,
};
