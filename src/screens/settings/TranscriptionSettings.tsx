import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { analytics } from "@/config/analytics";
import {
  confirmDestructive,
  SettingsGroup,
  SettingsRow,
  SettingsScreenScroll,
} from "@/modules/settings";
import { managePlus, restorePlus, unlockPlus, usePlusStatus } from "@/services/purchases/purchases";
import {
  downloadTranscriptionModel,
  type ModelState,
  removeTranscriptionModel,
  stopTranscriptionModelDownload,
  TRANSCRIPTION_MODEL_LABEL,
  TRANSCRIPTION_MODEL_SIZE_LABEL,
  useTranscriptionModelState,
} from "@/services/transcription/transcription";
import { ThemedText } from "@/shared/components/ThemedText";
import { reportError } from "@/shared/utils/devLog";
import { press, radius, space, typography, useTheme } from "@/theme";

function modelSubtitle(state: ModelState): string {
  switch (state.status) {
    case "checking":
      return "Checking";
    case "missing":
      return `Download once · ${TRANSCRIPTION_MODEL_SIZE_LABEL}`;
    case "downloading":
      return `Downloading ${state.percent}%`;
    case "verifying":
      return "Checking the download";
    case "ready":
      return "Ready on this phone";
    case "failed":
      return "Download failed. Tap to try again.";
  }
}

async function openPaywall(): Promise<boolean> {
  try {
    const access = await unlockPlus({ source: "settings" });
    if (access === "unavailable") {
      Alert.alert("OpenLog+ is not available", "This version of the app cannot make purchases.");
    }
    return access === "unlocked";
  } catch (error) {
    reportError("purchases:paywall", error);
    Alert.alert("Couldn’t open OpenLog+", "Check your connection and try again.");
    return false;
  }
}

async function restore() {
  try {
    const restored = await restorePlus();
    Alert.alert(
      restored ? "OpenLog+ restored" : "Nothing to restore",
      restored
        ? "Your purchase is active on this phone."
        : "No OpenLog+ purchase was found for this Google account."
    );
  } catch (error) {
    reportError("purchases:restore", error);
    Alert.alert("Couldn’t restore", "Check your connection and try again.");
  }
}

/**
 * Voice transcription category. People without OpenLog+ see what the feature does and can
 * subscribe here; the model downloads only after they have access.
 */
export function TranscriptionSettingsScreen() {
  const { colors } = useTheme().theme;
  const plusStatus = usePlusStatus();
  const hasPlus = plusStatus === "active";
  const modelState = useTranscriptionModelState();

  const handleModelPress = async () => {
    if (modelState.status === "ready") {
      confirmDestructive(
        "Remove voice model?",
        "This frees about 670 MB of storage. Download it again to transcribe voice notes.",
        "Remove",
        async () => {
          try {
            await removeTranscriptionModel();
          } catch (error) {
            reportError("transcription:removeModel", error);
            Alert.alert("Couldn’t remove", "Try again.");
          }
        }
      );
      return;
    }
    if (modelState.status !== "missing" && modelState.status !== "failed") return;
    if (!hasPlus && !(await openPaywall())) return;
    analytics.capture("voice_model_download_started");
    await downloadTranscriptionModel();
  };

  return (
    <SettingsScreenScroll>
      {hasPlus ? null : (
        <View
          style={[styles.intro, { backgroundColor: colors.surface, borderColor: colors.separator }]}
        >
          <ThemedText weight="medium" style={[styles.introTag, { color: colors.marker }]}>
            OPENLOG+
          </ThemedText>
          <ThemedText weight="semibold" style={[typography.settingLabel, { color: colors.text }]}>
            Turn voice notes into text
          </ThemedText>
          <ThemedText style={[typography.caption, { color: colors.textSecondary }]}>
            Tap Transcribe on a voice note, and its words appear in the entry. Search then finds
            them like any other text.
          </ThemedText>
          <Pressable
            onPress={() => void openPaywall()}
            style={({ pressed }) => [
              styles.introButton,
              { backgroundColor: colors.marker },
              pressed && press,
            ]}
            accessibilityRole="button"
          >
            <ThemedText weight="semibold" style={styles.introButtonText}>
              Get OpenLog+
            </ThemedText>
          </Pressable>
        </View>
      )}

      <SettingsGroup label="VOICE MODEL">
        <SettingsRow
          icon="mic"
          title={TRANSCRIPTION_MODEL_LABEL}
          subtitle={modelSubtitle(modelState)}
          badge={
            modelState.status === "downloading" ? (
              <View style={styles.inFlightRow}>
                <ActivityIndicator size="small" color={colors.marker} />
                <Pressable
                  onPress={stopTranscriptionModelDownload}
                  hitSlop={8}
                  style={({ pressed }) => pressed && press}
                  accessibilityRole="button"
                  accessibilityLabel="Stop download"
                >
                  <ThemedText weight="medium" style={{ color: colors.marker }}>
                    Stop
                  </ThemedText>
                </Pressable>
              </View>
            ) : undefined
          }
          onPress={() => void handleModelPress()}
          showChevron={false}
        />
        <ThemedText style={[typography.caption, styles.caption, { color: colors.textSecondary }]}>
          Transcription runs on this phone, so your voice notes are never uploaded. The model reads
          25 European languages, including English. NVIDIA made it available under CC BY 4.0.
        </ThemedText>
      </SettingsGroup>

      <SettingsGroup label="SUBSCRIPTION">
        {hasPlus ? (
          <SettingsRow
            icon="star"
            title="OpenLog+ is active"
            subtitle="Manage your subscription"
            onPress={() => {
              managePlus().catch((error) => reportError("purchases:customerCenter", error));
            }}
          />
        ) : null}
        <SettingsRow
          icon="rotate-ccw"
          title="Restore purchases"
          subtitle="Use OpenLog+ that you bought before"
          onPress={() => void restore()}
          showChevron={false}
        />
      </SettingsGroup>
    </SettingsScreenScroll>
  );
}

const styles = StyleSheet.create({
  intro: {
    marginHorizontal: space.xl,
    marginBottom: space.lg,
    padding: space.lg,
    gap: space.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  introTag: { fontSize: 11, letterSpacing: 0.8 },
  introButton: {
    alignSelf: "flex-start",
    marginTop: space.xs,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.sm,
  },
  introButtonText: { color: "#FFFFFF" },
  inFlightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  caption: {
    paddingHorizontal: space.xs,
  },
});
