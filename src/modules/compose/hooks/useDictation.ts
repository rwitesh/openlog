import { getRecordingPermissionsAsync } from "expo-audio";
import { useCallback, useEffect, useRef, useState } from "react";
import { analytics } from "@/config/analytics";
import { deleteTake, MIN_TAKE_MS, requestMicrophone, useRecording } from "@/modules/audio";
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

/** Longer talks belong in a voice note. Dictation stops here by itself. */
const MAX_DICTATION_MS = 120_000;
const HINT_MS = 2_500;

export type DictationPhase = "idle" | "listening" | "writing";
export type Dictation = ReturnType<typeof useDictation>;

interface Press {
  released: boolean;
  cancelled: boolean;
  /** The edit was left, so the words must not reach the text. */
  discarded: boolean;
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
  const pressRef = useRef<Press>({ released: true, cancelled: false, discarded: false });
  // The recorder is released before this hook unmounts and then cannot name its file.
  const clipRef = useRef<string | null>(null);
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

  const dropClip = useCallback(() => {
    if (clipRef.current) deleteTake(clipRef.current);
    clipRef.current = null;
  }, []);

  /** A cancelled or very short take is dropped without transcribing. */
  const finish = useCallback(
    async (cancelled: boolean) => {
      // While the recorder is still starting, `begin` finishes the take once it has started.
      if (phaseRef.current !== "listening" || startingRef.current) return;
      moveTo("writing");
      const press = pressRef.current;
      const wanted = () => mountedRef.current && !press.discarded;
      const take = await recording.stop().catch((error: unknown) => {
        reportError("dictation:stop", error);
        return undefined;
      });
      recording.clear();
      if (!take) {
        dropClip();
        scheduleTranscriberRelease();
        moveTo("idle");
        return;
      }
      if (cancelled || take.durationMs < MIN_TAKE_MS) {
        deleteTake(take.uri);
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
        if (!wanted()) return;
        if (text) onTextRef.current(text);
        else showHint("No words heard");
      } catch (error) {
        if (error instanceof TranscriptionModelMissingError) {
          if (wanted()) alertModelMissing(onModelMissingRef.current);
        } else {
          reportError("dictation:transcribe", error);
          if (wanted()) alertTranscriptionFailed();
        }
      } finally {
        deleteTake(take.uri);
        moveTo("idle");
      }
    },
    [dropClip, moveTo, recording, showHint]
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
      if (await requestMicrophone().catch(() => false)) showHint("Now hold to talk");
      return false;
    }
    if (!mountedRef.current) return false;

    moveTo("listening");
    // The model loads while the person talks, so the words come soon after they let go.
    warmTranscriber();
    const started = await recording.start();
    clipRef.current = mountedRef.current ? recording.currentUri() : null;
    if (!started || !mountedRef.current) {
      dropClip();
      moveTo("idle");
      scheduleTranscriberRelease();
      return false;
    }
    analytics.capture("dictation_started");
    return true;
  }, [dropClip, modelReady, moveTo, plusActive, recording, showHint]);

  /** Called when the button is pressed. */
  const begin = useCallback(async () => {
    if (phaseRef.current !== "idle" || startingRef.current) return;
    startingRef.current = true;
    const press: Press = { released: false, cancelled: false, discarded: false };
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

  /** Drops the take in progress and its words, for when the edit is left. */
  const discard = useCallback(() => {
    pressRef.current.discarded = true;
    end(true);
  }, [end]);

  useEffect(() => {
    if (phase === "listening" && recording.durationMs >= MAX_DICTATION_MS) void finish(false);
  }, [phase, recording.durationMs, finish]);

  // Leaving the composer drops a take in progress and frees the model.
  useEffect(
    () => () => {
      mountedRef.current = false;
      clearTimeout(hintTimer.current);
      // A take that is being written is still read. `finish` deletes its clip.
      if (phaseRef.current === "listening") dropClip();
      void releaseTranscriber();
    },
    [dropClip]
  );

  return {
    phase,
    hint,
    durationMs: recording.durationMs,
    levels: recording.liveLevels,
    locked: !plusActive,
    begin,
    end,
    discard,
  };
}
