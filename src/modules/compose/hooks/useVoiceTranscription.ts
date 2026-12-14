import { useRef, useState } from "react";
import { Alert } from "react-native";
import { analytics } from "@/config/analytics";
import { openPaywall } from "@/services/purchases/plusActions";
import {
  TranscriptionModelMissingError,
  transcribeAudio,
} from "@/services/transcription/transcription";
import { reportError } from "@/shared/utils/devLog";

export function alertModelMissing(onOpenSettings: () => void) {
  Alert.alert(
    "Download the voice model",
    "Transcription runs on this phone. Download the voice model once to use it.",
    [
      { text: "Not now", style: "cancel" },
      { text: "Open settings", onPress: onOpenSettings },
    ]
  );
}

export function alertTranscriptionFailed() {
  Alert.alert("Couldn’t transcribe", "Try again. If it fails again, restart the app.");
}

/**
 * Turns a voice note into text on the device and gives the text to `onText`.
 * Transcription is part of OpenLog+, so the paywall shows first when it is not active.
 */
export function useVoiceTranscription({
  onText,
  onModelMissing,
}: {
  onText: (text: string) => void;
  onModelMissing: () => void;
}) {
  const [transcribing, setTranscribing] = useState<{ uri: string; progress: number } | null>(null);
  // State updates land after a render, so a second fast tap is stopped by the ref instead.
  const busyRef = useRef(false);

  const transcribe = async (uri: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      if (!(await openPaywall("voice_note"))) return;

      setTranscribing({ uri, progress: 0 });
      const text = await transcribeAudio({
        uri,
        onProgress: (progress) => setTranscribing({ uri, progress }),
      });
      analytics.capture("voice_note_transcribed", { has_speech: text.length > 0 });
      if (text) onText(text);
      else Alert.alert("No speech found", "This voice note has no words to write down.");
    } catch (error) {
      if (error instanceof TranscriptionModelMissingError) {
        alertModelMissing(onModelMissing);
        return;
      }
      reportError("transcription:transcribe", error);
      analytics.capture("voice_note_transcription_failed");
      alertTranscriptionFailed();
    } finally {
      busyRef.current = false;
      setTranscribing(null);
    }
  };

  return { transcribing, transcribe };
}
