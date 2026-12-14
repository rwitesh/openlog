import { Alert } from "react-native";

/** Shared by voice note transcription and dictation. */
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

export function alertPaywallFailed() {
  Alert.alert("Couldn’t open OpenLog+", "Check your connection and try again.");
}

export function alertPurchasesUnavailable() {
  Alert.alert("OpenLog+ is not available", "This version of the app cannot make purchases.");
}
