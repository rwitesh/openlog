import { unlink } from "@dr.pogodin/react-native-fs";
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from "expo-audio";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { analytics } from "@/config/analytics";
import { useRecording } from "@/services/audio";
import { unlockPlus } from "@/services/purchases/purchases";
import { useTranscriptionModels } from "@/services/transcription/model";
import {
  releaseTranscriber,
  TranscriptionModelMissingError,
  transcribeAudio,
  warmTranscriber,
} from "@/services/transcription/transcription";
import { reportError } from "@/shared/utils/devLog";
import {
  alertModelMissing,
  alertPaywallFailed,
  alertPurchasesUnavailable,
  alertTranscriptionFailed,
} from "./transcriptionAlerts";

/** Shorter holds are taken as a tap, not speech. */
const MIN_HOLD_MS = 600;
/** Longer talks belong in a voice note. Dictation stops here by itself. */
export const MAX_DICTATION_MS = 120_000;
/** How long a hint such as "Hold to talk" stays. */
const HINT_MS = 2_500;

export type DictationPhase = "idle" | "listening" | "writing";

function deleteClip(uri: string) {
  const path = uri.startsWith("file://") ? decodeURIComponent(uri.slice("file://".length)) : uri;
  unlink(path).catch(() => {});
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
  const startedRef = useRef(false);
  /** Set when the button is let go; `cancelled` when the finger slid away first. */
  const releaseRef = useRef<{ cancelled: boolean } | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const moveTo = useCallback((next: DictationPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const showHint = useCallback((text: string) => {
    clearTimeout(hintTimer.current);
    setHint(text);
    hintTimer.current = setTimeout(() => setHint(null), HINT_MS);
  }, []);

  /** Ends the take. A cancelled or very short take is dropped without transcribing. */
  const finish = useCallback(
    async (cancelled: boolean) => {
      // Let go while the recorder is still starting: `begin` finishes once it has started.
      if (phaseRef.current !== "listening" || !startedRef.current) return;
      startedRef.current = false;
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
        if (text) onText(text);
        else showHint("No words heard");
      } catch (error) {
        if (error instanceof TranscriptionModelMissingError) alertModelMissing(onModelMissing);
        else {
          reportError("dictation:transcribe", error);
          alertTranscriptionFailed();
        }
      } finally {
        deleteClip(take.uri);
        moveTo("idle");
      }
    },
    [moveTo, onModelMissing, onText, recording, showHint]
  );

  /** Starts a take when the button is pressed. */
  const begin = useCallback(async () => {
    if (phaseRef.current !== "idle") return;
    releaseRef.current = null;
    startedRef.current = false;

    if (!plusActive) {
      try {
        const access = await unlockPlus({ source: "dictation" });
        if (access === "unavailable") alertPurchasesUnavailable();
      } catch (error) {
        reportError("dictation:paywall", error);
        alertPaywallFailed();
      }
      // A new purchase does not start a take: the person holds the button again.
      return;
    }
    if (!modelReady) {
      alertModelMissing(onModelMissing);
      return;
    }

    // The permission prompt would land in the middle of a hold, so the first hold only asks.
    const permission = await getRecordingPermissionsAsync().catch(() => null);
    if (!permission?.granted) {
      const asked = await requestRecordingPermissionsAsync().catch(() => null);
      if (asked?.granted) showHint("Now hold to talk");
      else if (asked && !asked.canAskAgain) {
        Alert.alert(
          "Microphone is off",
          "Allow OpenLog to use the microphone in Android settings."
        );
      }
      return;
    }

    moveTo("listening");
    // The model loads while the person talks, so the words come soon after they let go.
    warmTranscriber();
    let started = false;
    try {
      started = await recording.start();
    } catch (error) {
      reportError("dictation:start", error);
    }
    if (!started) {
      moveTo("idle");
      Alert.alert("Microphone is off", "Allow OpenLog to use the microphone in Android settings.");
      return;
    }
    startedRef.current = true;
    analytics.capture("dictation_started");
    // The button may have been let go while the recorder was starting.
    const release = releaseRef.current as { cancelled: boolean } | null;
    if (release) void finish(release.cancelled);
  }, [finish, modelReady, moveTo, onModelMissing, plusActive, recording, showHint]);

  /** Ends the take when the button is let go. `cancelled` when the finger slid away first. */
  const end = useCallback(
    (cancelled: boolean) => {
      releaseRef.current = { cancelled };
      void finish(cancelled);
    },
    [finish]
  );

  // Long talks stop by themselves and are written down.
  useEffect(() => {
    if (phase === "listening" && recording.durationMs >= MAX_DICTATION_MS) void finish(false);
  }, [phase, recording.durationMs, finish]);

  // Leaving the composer drops a take in progress and frees the model.
  const cancelRecording = recording.cancel;
  useEffect(
    () => () => {
      clearTimeout(hintTimer.current);
      void cancelRecording();
      void releaseTranscriber();
    },
    [cancelRecording]
  );

  return {
    phase,
    hint,
    durationMs: recording.durationMs,
    levels: recording.liveLevels,
    begin,
    end,
  };
}
