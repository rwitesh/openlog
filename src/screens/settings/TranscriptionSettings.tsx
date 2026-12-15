import Feather from "@expo/vector-icons/Feather";
import { useState } from "react";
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
import { Sheet, SheetActions, SheetTitle, ThemedText } from "@/shared/components";
import { reportError } from "@/shared/utils/devLog";
import { metrics, press, radius, space, typography, useTheme } from "@/theme";

const ON_DEVICE_NOTE = "Runs on your phone. Voice notes are never uploaded.";

function modelSubtitle(model: TranscriptionModel, state: ModelStatus): string {
  switch (state.status) {
    case "missing":
      return `${model.maker} · ${model.summary} · ${formatModelSize(model)}`;
    case "downloading":
      return `Downloading ${state.percent}% of ${formatModelSize(model)}`;
    case "verifying":
      return "Checking the download";
    case "ready":
      return `${model.maker} · ${model.summary}`;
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
  // The model whose details sheet is open. A long press opens it for any model.
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const details = TRANSCRIPTION_MODELS.find((model) => model.id === detailsId);
  const downloadingId = TRANSCRIPTION_MODELS.find((model) => {
    const { status } = statuses[model.id];
    return status === "downloading" || status === "verifying";
  })?.id;

  const confirmRemove = (model: TranscriptionModel) => {
    setDetailsId(null);
    confirmDestructive(
      `Remove ${model.name}?`,
      `This frees ${formatModelSize(model)}. You can download it again later.`,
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

  const activateModel = (model: TranscriptionModel) => {
    setActiveTranscriptionModel(model.id).catch((error) =>
      reportError("transcription:setActiveModel", error)
    );
  };

  const handleModelPress = async (model: TranscriptionModel) => {
    const { status } = statuses[model.id];
    if (status === "ready") {
      // A tap switches to a downloaded model. Tapping the model in use shows its details.
      if (model.id === activeId) setDetailsId(model.id);
      else activateModel(model);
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
            onLongPress={() => setDetailsId(model.id)}
            showChevron={false}
            accessibilityLabel={`${model.name}, ${modelSubtitle(model, statuses[model.id])}${model.id === activeId ? ", in use" : ""}`}
          />
        ))}
        <ThemedText style={[typography.caption, styles.caption, { color: colors.textSecondary }]}>
          {`${ON_DEVICE_NOTE} Touch and hold a model for details.`}
        </ThemedText>
      </SettingsGroup>

      <Sheet visible={details !== undefined} onClose={() => setDetailsId(null)}>
        {details ? (
          <ModelDetails
            model={details}
            status={statuses[details.id].status}
            inUse={details.id === activeId}
            canDownload={downloadingId === undefined}
            onStop={stopTranscriptionModelDownload}
            onClose={() => setDetailsId(null)}
            onRemove={() => confirmRemove(details)}
            onUse={() => {
              setDetailsId(null);
              activateModel(details);
            }}
            onDownload={() => {
              setDetailsId(null);
              void handleModelPress(details);
            }}
          />
        ) : null}
      </Sheet>
    </SettingsScreenScroll>
  );
}

function ModelDetails({
  model,
  status,
  inUse,
  onClose,
  onRemove,
  onUse,
  onDownload,
  onStop,
  canDownload,
}: {
  model: TranscriptionModel;
  status: ModelStatus["status"];
  inUse: boolean;
  canDownload: boolean;
  onStop: () => void;
  onClose: () => void;
  onRemove: () => void;
  onUse: () => void;
  onDownload: () => void;
}) {
  const { colors } = useTheme().theme;
  const facts: { icon: keyof typeof Feather.glyphMap; text: string }[] = [
    {
      icon: "hard-drive",
      text:
        status === "ready"
          ? `Uses ${formatModelSize(model)} on your phone`
          : `Download size: ${formatModelSize(model)}`,
    },
    { icon: "file-text", text: `License: ${model.license}` },
    { icon: "lock", text: ON_DEVICE_NOTE },
  ];
  const close = { label: "Close", onPress: onClose };
  const actions = (() => {
    switch (status) {
      case "ready":
        return {
          secondary: { label: "Remove", onPress: onRemove, destructive: true },
          primary: inUse ? close : { label: "Use", onPress: onUse },
        };
      case "downloading":
        return { secondary: close, primary: { label: "Stop", onPress: onStop, destructive: true } };
      case "verifying":
        return { secondary: close };
      case "missing":
      case "failed":
        // One download at a time, so another model's download hides this button.
        return {
          secondary: close,
          primary: canDownload ? { label: "Download", onPress: onDownload } : undefined,
        };
    }
  })();

  return (
    <View style={styles.details}>
      <SheetTitle title={model.name} body={`By ${model.maker}${inUse ? " · In use" : ""}`} />
      <View style={styles.points}>
        {model.highlights.map((text) => (
          <View key={text} style={styles.point}>
            <View style={styles.bulletBox}>
              <View style={[styles.bullet, { backgroundColor: colors.textSecondary }]} />
            </View>
            <ThemedText style={[typography.caption, styles.pointText, { color: colors.text }]}>
              {text}
            </ThemedText>
          </View>
        ))}
      </View>
      <View style={styles.points}>
        {facts.map(({ icon, text }) => (
          <View key={text} style={styles.point}>
            <Feather name={icon} size={metrics.iconSm} color={colors.textSecondary} />
            <ThemedText
              style={[typography.caption, styles.pointText, { color: colors.textSecondary }]}
            >
              {text}
            </ThemedText>
          </View>
        ))}
      </View>
      <SheetActions {...actions} />
    </View>
  );
}

const styles = StyleSheet.create({
  details: { gap: space.md },
  points: { gap: space.sm },
  point: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  pointText: { flex: 1 },
  bulletBox: {
    width: metrics.iconSm,
    height: typography.caption.lineHeight,
    alignItems: "center",
    justifyContent: "center",
  },
  bullet: { width: 5, height: 5, borderRadius: 2.5 },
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
