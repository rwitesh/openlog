import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { File } from "expo-file-system";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Linking } from "react-native";
import { analytics } from "@/config/analytics";
import { reportError } from "@/shared/utils/devLog";
import { RECORDING_OPTIONS, RECORDING_POLL_MS } from "./constants";
import { meteringToLevel } from "./levels";
import { saveNoteLevels } from "./noteLevels";
import { useAudioCoordinator } from "./usePlayback";

const MAX_LIVE_SAMPLES = 48;

/** Shorter takes are dropped: they are a tap, and on Android their file can be broken. */
export const MIN_TAKE_MS = 600;

export function deleteTake(uri: string) {
  const file = new File(uri);
  if (file.exists) file.delete();
}

/**
 * Asks for the microphone if it is not allowed yet. When the system can no longer ask, an alert
 * offers the settings instead. Resolves true when the microphone is allowed.
 */
export async function requestMicrophone(): Promise<boolean> {
  const { granted, canAskAgain } = await requestRecordingPermissionsAsync();
  if (!granted && !canAskAgain) {
    Alert.alert("Microphone is off", "Allow OpenLog to use the microphone in the phone settings.", [
      { text: "Cancel", style: "cancel" },
      { text: "Open settings", onPress: () => void Linking.openSettings() },
    ]);
  }
  return granted;
}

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
  const mountedRef = useRef(true);
  const togglingRef = useRef(false);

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
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** Resolves true when a take is recording. If it cannot start, the person is told why. */
  const start = useCallback(async (): Promise<boolean> => {
    try {
      if (!(await requestMicrophone())) return false;

      coordinator.pauseAll();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      setRecordedUri(undefined);
      setRecordedDurationMs(undefined);
      samplesRef.current = [];
      meteringRef.current = [];
      setLiveLevels([]);

      // Without options, iOS records each take over the file of the one before.
      await recorder.prepareToRecordAsync(RECORDING_OPTIONS);
      recorder.record();
    } catch (error) {
      // An unmount releases the recorder, and then a start that is not finished fails.
      if (!mountedRef.current) return false;
      reportError("audio:startRecording", error);
      // Android cannot prepare a recorder again until it is stopped.
      await recorder.stop().catch(() => {});
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      Alert.alert("Couldn’t start recording", "Try again.");
      return false;
    }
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
    if (trackAnalytics) {
      analytics.capture("audio_recording_stopped", { duration_ms: status.durationMillis });
    }
    return { uri: recorder.uri, durationMs: status.durationMillis };
  }, [recorder, trackAnalytics]);

  /** The file of the take in progress. Read it while recording: an unmount releases the recorder. */
  const currentUri = useCallback(() => recorder.uri, [recorder]);

  const clear = useCallback(() => {
    setRecordedUri(undefined);
    setRecordedDurationMs(undefined);
    samplesRef.current = [];
    setLiveLevels([]);
  }, []);

  /** Starts a take, or stops it and publishes it as `recordedUri`. */
  const toggle = useCallback(async () => {
    // The polled state is late, so a fast second tap must not start the recorder again.
    if (togglingRef.current) return;
    togglingRef.current = true;
    try {
      if (!recorder.getStatus().isRecording) {
        await start();
        return;
      }
      const take = await stop();
      if (!take) return;
      if (take.durationMs < MIN_TAKE_MS) {
        deleteTake(take.uri);
        clear();
        return;
      }
      setRecordedUri(take.uri);
      setRecordedDurationMs(take.durationMs);
    } finally {
      togglingRef.current = false;
    }
  }, [recorder, start, stop, clear]);

  /** Stop the recorder and discard the take without publishing its URI. */
  const cancel = useCallback(async () => {
    try {
      if (recorder.getStatus().isRecording) {
        await recorder.stop();
        if (recorder.uri) deleteTake(recorder.uri);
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
