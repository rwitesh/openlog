import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { useCallback, useEffect, useRef, useState } from "react";
import { analytics } from "@/config/analytics";
import { RECORDING_OPTIONS, RECORDING_POLL_MS } from "./constants";
import { meteringToLevel } from "./levels";
import { saveNoteLevels } from "./noteLevels";
import { useAudioCoordinator } from "./usePlayback";

const MAX_LIVE_SAMPLES = 48;

/**
 * One recorder. `trackAnalytics: false` keeps its takes out of the voice note events, for
 * recordings that are not kept, such as dictation.
 */
export function useRecording({ trackAnalytics = true }: { trackAnalytics?: boolean } = {}) {
  const coordinator = useAudioCoordinator();
  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, RECORDING_POLL_MS);

  const [recordedUri, setRecordedUri] = useState<string | undefined>();
  const [recordedDurationMs, setRecordedDurationMs] = useState<number | undefined>();
  const [liveLevels, setLiveLevels] = useState<number[]>([]);
  const samplesRef = useRef<number[]>([]);
  /** The dB value of the whole take, one per poll interval of recorded time. */
  const meteringRef = useRef<number[]>([]);

  useEffect(() => {
    const { isRecording, metering, durationMillis } = recorderState;
    if (!isRecording) return;

    if (metering !== undefined) {
      meteringRef.current[Math.floor(durationMillis / RECORDING_POLL_MS)] = metering;
    }
    const level = meteringToLevel(metering);
    samplesRef.current.push(level);
    if (samplesRef.current.length > MAX_LIVE_SAMPLES) {
      samplesRef.current.shift();
    }
    setLiveLevels([...samplesRef.current]);
  }, [recorderState]);

  useEffect(() => {
    return () => {
      try {
        if (recorder.getStatus().isRecording) {
          void recorder.stop();
        }
      } catch {
        // Handle might already be disposed
      }
    };
  }, [recorder]);

  const start = useCallback(async (): Promise<boolean> => {
    const { granted } = await requestRecordingPermissionsAsync();
    if (!granted) return false;

    coordinator.pauseAll();
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    setRecordedUri(undefined);
    setRecordedDurationMs(undefined);
    samplesRef.current = [];
    meteringRef.current = [];
    setLiveLevels([]);

    await recorder.prepareToRecordAsync();
    recorder.record();
    if (trackAnalytics) analytics.capture("audio_recording_started");
    return true;
  }, [coordinator, recorder, trackAnalytics]);

  /** Stops the take. Resolves to its file and length, or undefined when nothing was recorded. */
  const stop = useCallback(async (): Promise<{ uri: string; durationMs: number } | undefined> => {
    const status = recorder.getStatus();
    await recorder.stop();
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});

    if (!recorder.uri) return undefined;
    saveNoteLevels(recorder.uri, meteringRef.current);
    setRecordedUri(recorder.uri);
    setRecordedDurationMs(status.durationMillis);
    if (trackAnalytics) {
      analytics.capture("audio_recording_stopped", { duration_ms: status.durationMillis });
    }
    return { uri: recorder.uri, durationMs: status.durationMillis };
  }, [recorder, trackAnalytics]);

  /** The file of the take in progress. Read it while recording: an unmount releases the recorder. */
  const currentUri = useCallback(() => recorder.uri, [recorder]);

  const toggle = useCallback(async () => {
    if (recorderState.isRecording) await stop();
    else await start();
  }, [recorderState.isRecording, start, stop]);

  const clear = useCallback(() => {
    setRecordedUri(undefined);
    setRecordedDurationMs(undefined);
    samplesRef.current = [];
    setLiveLevels([]);
  }, []);

  /** Stop the recorder and discard the take without publishing its URI. */
  const cancel = useCallback(async () => {
    try {
      if (recorder.getStatus().isRecording) {
        await recorder.stop();
      }
    } catch {
      // Handle might already be disposed
    }
    clear();
  }, [recorder, clear]);

  const durationMs = recorderState.isRecording
    ? recorderState.durationMillis
    : (recordedDurationMs ?? 0);

  return {
    isRecording: recorderState.isRecording,
    durationMs,
    liveLevels,
    recordedUri,
    recordedDurationMs,
    start,
    stop,
    currentUri,
    toggle,
    clear,
    cancel,
  };
}
