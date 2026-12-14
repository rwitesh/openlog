import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from "expo-audio";
import { File } from "expo-file-system";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { analytics } from "@/config/analytics";
import { useRecording } from "@/services/audio";
import { openPaywall } from "@/services/purchases/plusActions";
import { useTranscriptionModels } from "@/services/transcription/model";
import {
  releaseTranscriber,
  scheduleTranscriberRelease,
  TranscriptionModelMissingError,
  transcribeAudio,
  warmTranscriber,
} from "@/services/transcription/transcription";
import { reportError } from "@/shared/utils/devLog";
import { alertModelMissing, alertTranscriptionFailed } from "./useVoiceTranscription";

/** Shorter holds are taken as a tap, not speech. */
const MIN_HOLD_MS = 600;
/** Longer talks belong in a voice note. Dictation stops here by itself. */
const MAX_DICTATION_MS = 120_000;
const HINT_MS = 2_500;

export type DictationPhase = "idle" | "listening" | "writing";
export type Dictation = ReturnType<typeof useDictation>;

interface Press {
  released: boolean;
  cancelled: boolean;
}

function deleteClip(uri: string) {
  const file = new File(uri);
  if (file.exists) file.delete();
}

function alertMicrophoneOff() {
  Alert.alert("Microphone is off", "Allow OpenLog to use the microphone in Android settings.");
}

/**
 * Hold to dictate: records while held, then writes the words down on the device and gives them
 * to `onText`. The audio is not kept. Dictation is part of OpenLog+.
 */
export function useDictation({
  plusActive,
  onText,
  onModelMissing,
}: {
  plusActive: boolean;
  onText: (text: string) => void;
  onModelMissing: () => void;
}) {
  const recording = useRecording({ trackAnalytics: false });
  const { activeId, statuses } = useTranscriptionModels();
  const modelReady = activeId !== null && statuses[activeId]?.status === "ready";

  const [phase, setPhase] = useState<DictationPhase>("idle");
  const [hint, setHint] = useState<string | null>(null);
  // Refs, because a press can end before the state of its start has rendered.
  const phaseRef = useRef<DictationPhase>("idle");
  const startingRef = useRef(false);
  const pressRef = useRef<Press>({ released: true, cancelled: false });
  const mountedRef = useRef(true);
  const hintTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // A take can end after the screen re-rendered: it must write into the current text.
  const onTextRef = useRef(onText);
  const onModelMissingRef = useRef(onModelMissing);
  useEffect(() => {
    onTextRef.current = onText;
    onModelMissingRef.current = onModelMissing;
  });

  const moveTo = useCallback((next: DictationPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const showHint = useCallback((text: string) => {
    if (!mountedRef.current) return;
    clearTimeout(hintTimer.current);
    setHint(text);
    hintTimer.current = setTimeout(() => setHint(null), HINT_MS);
  }, []);

  /** A cancelled or very short take is dropped without transcribing. */
  const finish = useCallback(
    async (cancelled: boolean) => {
      // While the recorder is still starting, `begin` finishes the take once it has started.
      if (phaseRef.current !== "listening" || startingRef.current) return;
      moveTo("writing");
      const take = await recording.stop().catch((error: unknown) => {
        reportError("dictation:stop", error);
        return undefined;
      });
      recording.clear();
      if (!take) {
        moveTo("idle");
        return;
      }
      if (cancelled || take.durationMs < MIN_HOLD_MS) {
        deleteClip(take.uri);
        scheduleTranscriberRelease();
        if (!cancelled) showHint("Hold to talk");
        moveTo("idle");
        return;
      }

      try {
        const text = await transcribeAudio({ uri: take.uri, keepWarm: true });
        analytics.capture("dictation_finished", {
          duration_ms: take.durationMs,
          has_speech: text.length > 0,
        });
        if (!mountedRef.current) return;
        if (text) onTextRef.current(text);
        else showHint("No words heard");
      } catch (error) {
        if (error instanceof TranscriptionModelMissingError) {
          if (mountedRef.current) alertModelMissing(onModelMissingRef.current);
        } else {
          reportError("dictation:transcribe", error);
          if (mountedRef.current) alertTranscriptionFailed();
        }
      } finally {
        deleteClip(take.uri);
        moveTo("idle");
      }
    },
    [moveTo, recording, showHint]
  );

  /** Resolves true when a take is recording. */
  const startTake = useCallback(async (): Promise<boolean> => {
    if (!plusActive) {
      // A new purchase does not start a take: the person holds the button again.
      void openPaywall("dictation");
      return false;
    }
    if (!modelReady) {
      alertModelMissing(onModelMissingRef.current);
      return false;
    }
    // The permission prompt would land in the middle of a hold, so the first hold only asks.
    const permission = await getRecordingPermissionsAsync().catch(() => null);
    if (!permission?.granted) {
      const asked = await requestRecordingPermissionsAsync().catch(() => null);
      if (asked?.granted) showHint("Now hold to talk");
      else if (asked && !asked.canAskAgain) alertMicrophoneOff();
      return false;
    }
    if (!mountedRef.current) return false;

    moveTo("listening");
    // The model loads while the person talks, so the words come soon after they let go.
    warmTranscriber();
    const started = await recording.start().catch((error: unknown) => {
      reportError("dictation:start", error);
      return false;
    });
    if (!started) {
      moveTo("idle");
      scheduleTranscriberRelease();
      if (mountedRef.current) alertMicrophoneOff();
      return false;
    }
    analytics.capture("dictation_started");
    return true;
  }, [modelReady, moveTo, plusActive, recording, showHint]);

  /** Called when the button is pressed. */
  const begin = useCallback(async () => {
    if (phaseRef.current !== "idle" || startingRef.current) return;
    startingRef.current = true;
    const press: Press = { released: false, cancelled: false };
    pressRef.current = press;
    let started = false;
    try {
      started = await startTake();
    } finally {
      startingRef.current = false;
    }
    if (started && press.released) void finish(press.cancelled);
  }, [finish, startTake]);

  /** Called when the button is let go. `cancelled` when the finger slid away first. */
  const end = useCallback(
    (cancelled: boolean) => {
      pressRef.current.released = true;
      pressRef.current.cancelled = cancelled;
      void finish(cancelled);
    },
    [finish]
  );

  useEffect(() => {
    if (phase === "listening" && recording.durationMs >= MAX_DICTATION_MS) void finish(false);
  }, [phase, recording.durationMs, finish]);

  // Leaving the composer drops a take in progress and frees the model.
  const stopRecording = recording.stop;
  useEffect(
    () => () => {
      mountedRef.current = false;
      clearTimeout(hintTimer.current);
      if (phaseRef.current === "listening") {
        void stopRecording()
          .then((take) => take && deleteClip(take.uri))
          .catch(() => {});
      }
      void releaseTranscriber();
    },
    [stopRecording]
  );

  return {
    phase,
    hint,
    durationMs: recording.durationMs,
    levels: recording.liveLevels,
    locked: !plusActive,
    begin,
    end,
  };
}
