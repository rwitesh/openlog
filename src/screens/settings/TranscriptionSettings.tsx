import Feather from "@expo/vector-icons/Feather";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { analytics } from "@/config/analytics";
import {
  confirmDestructive,
  SettingsGroup,
  SettingsRow,
  SettingsScreenScroll,
} from "@/modules/settings";
import { openPaywall } from "@/services/purchases/plusActions";
import { usePlusStatus } from "@/services/purchases/purchases";
import {
  formatModelSize,
  TRANSCRIPTION_MODELS,
  type TranscriptionModel,
} from "@/services/transcription/catalog";
import {
  downloadTranscriptionModel,
  type ModelStatus,
  removeTranscriptionModel,
  setActiveTranscriptionModel,
  stopTranscriptionModelDownload,
  useTranscriptionModels,
} from "@/services/transcription/model";
import { ThemedText } from "@/shared/components/ThemedText";
import { reportError } from "@/shared/utils/devLog";
import { press, radius, space, typography, useTheme } from "@/theme";

function modelSubtitle(model: TranscriptionModel, state: ModelStatus): string {
  switch (state.status) {
    case "missing":
      return `${model.summary} · ${formatModelSize(model)}`;
    case "downloading":
      return `Downloading ${state.percent}% of ${formatModelSize(model)}`;
    case "verifying":
      return "Checking the download";
    case "ready":
      return model.summary;
    case "failed":
      return "Download failed. Tap to try again.";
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
  const { activeId, statuses } = useTranscriptionModels();
  const downloadingId = TRANSCRIPTION_MODELS.find((model) => {
    const { status } = statuses[model.id];
    return status === "downloading" || status === "verifying";
  })?.id;

  /** The only dialog for a downloaded model: Cancel and Remove sit at opposite ends. */
  const confirmRemove = (model: TranscriptionModel) => {
    confirmDestructive(
      `Remove ${model.name}?`,
      `By ${model.maker} · ${model.license}. This frees ${formatModelSize(model)}.`,
      "Remove",
      async () => {
        try {
          await removeTranscriptionModel(model.id);
        } catch (error) {
          reportError("transcription:removeModel", error);
          Alert.alert("Couldn’t remove", "Try again.");
        }
      }
    );
  };

  const handleModelPress = async (model: TranscriptionModel) => {
    const { status } = statuses[model.id];
    if (status === "ready") {
      // A tap switches to a downloaded model. Tapping the model in use offers to remove it.
      if (model.id === activeId) {
        confirmRemove(model);
        return;
      }
      setActiveTranscriptionModel(model.id).catch((error) =>
        reportError("transcription:setActiveModel", error)
      );
      return;
    }
    if (status !== "missing" && status !== "failed") return;
    if (downloadingId) {
      Alert.alert("One download at a time", "Wait for the other model to finish, or stop it.");
      return;
    }
    if (!hasPlus && !(await openPaywall("settings"))) return;
    analytics.capture("voice_model_download_started", { model: model.id });
    await downloadTranscriptionModel(model.id);
  };

  const modelBadge = (model: TranscriptionModel) => {
    const { status } = statuses[model.id];
    if (status === "downloading" || status === "verifying") {
      return (
        <View style={styles.badgeRow}>
          <ActivityIndicator size="small" color={colors.marker} />
          {status === "downloading" ? (
            <Pressable
              onPress={stopTranscriptionModelDownload}
              hitSlop={8}
              style={({ pressed }) => pressed && press}
              accessibilityRole="button"
              accessibilityLabel={`Stop downloading ${model.name}`}
            >
              <ThemedText weight="medium" style={{ color: colors.marker }}>
                Stop
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
      );
    }
    if (status === "ready" && model.id === activeId) {
      return (
        <View
          style={[styles.activePill, { borderColor: colors.success }]}
          accessibilityLabel="In use"
        >
          <View style={[styles.activeDot, { backgroundColor: colors.success }]} />
          <ThemedText weight="medium" style={[styles.activeText, { color: colors.success }]}>
            In use
          </ThemedText>
        </View>
      );
    }
    if (status === "ready") return null;
    return <Feather name="download" size={18} color={colors.textTertiary} />;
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
            onPress={() => void openPaywall("settings")}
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

      <SettingsGroup label="VOICE MODELS">
        {TRANSCRIPTION_MODELS.map((model) => (
          <SettingsRow
            key={model.id}
            icon="mic"
            title={model.name}
            subtitle={modelSubtitle(model, statuses[model.id])}
            badge={modelBadge(model)}
            onPress={() => void handleModelPress(model)}
            onLongPress={
              statuses[model.id].status === "ready" ? () => confirmRemove(model) : undefined
            }
            showChevron={false}
            accessibilityLabel={`${model.name} by ${model.maker}, ${modelSubtitle(model, statuses[model.id])}${model.id === activeId ? ", in use" : ""}`}
          />
        ))}
        <ThemedText style={[typography.caption, styles.caption, { color: colors.textSecondary }]}>
          Runs on your phone. Voice notes are never uploaded.
        </ThemedText>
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
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  activePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  activeDot: { width: 7, height: 7, borderRadius: 4 },
  activeText: { fontSize: 12, lineHeight: 16 },
  caption: {
    paddingHorizontal: space.xs,
  },
});
