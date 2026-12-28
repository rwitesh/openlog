import Feather from "@expo/vector-icons/Feather";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { analytics } from "@/config/analytics";
import { SettingsGroup, SettingsRow, SettingsScreenScroll } from "@/modules/settings";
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
  modelSpaceProblem,
  removeTranscriptionModel,
  setActiveTranscriptionModel,
  stopTranscriptionModelDownload,
  useTranscriptionModels,
} from "@/services/transcription/model";
import { Sheet, SheetActions, SheetTitle, ThemedText } from "@/shared/components";
import { PlusTag } from "@/shared/components/PlusTag";
import { confirmDestructive } from "@/shared/utils/confirm";
import { hasPhoneMemory, isBatteryLow } from "@/shared/utils/device";
import { reportError } from "@/shared/utils/devLog";
import { metrics, press, space, typography, useTheme } from "@/theme";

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
 * Voice transcription category. Without OpenLog+, a tap on a model opens the paywall.
 * Downloaded models stay on the phone after OpenLog+ ends, and people can still remove them.
 */
export function TranscriptionSettingsScreen() {
  const { colors } = useTheme().theme;
  const hasPlus = usePlusStatus() === "active";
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
    confirmDestructive({
      title: `Remove ${model.name}?`,
      message: `This frees ${formatModelSize(model)}. You can download it again later.`,
      confirmLabel: "Remove",
      onConfirm: async () => {
        try {
          await removeTranscriptionModel(model.id);
        } catch (error) {
          reportError("transcription:removeModel", error);
          Alert.alert("Couldn’t remove the model", "Try again.");
        }
      },
    });
  };

  const activateModel = (model: TranscriptionModel) => {
    setActiveTranscriptionModel(model.id).catch((error) =>
      reportError("transcription:setActiveModel", error)
    );
  };

  // Without OpenLog+, no model is in use: every model row shows the OpenLog+ diamond.
  const inUseId = hasPlus ? activeId : null;

  // The row does not change during the checks, so a second tap must not start them again.
  const checking = useRef(false);

  const startDownload = (model: TranscriptionModel) => {
    analytics.capture("voice_model_download_started", { model: model.id });
    void downloadTranscriptionModel(model.id);
  };

  const prepareDownload = async (model: TranscriptionModel) => {
    if (!hasPlus && !(await openPaywall("settings"))) return;
    if (checking.current) return;
    checking.current = true;
    try {
      const spaceProblem = await modelSpaceProblem(model);
      if (spaceProblem) {
        Alert.alert("Not enough space", spaceProblem);
      } else if (await isBatteryLow()) {
        Alert.alert(
          "Battery is low",
          "This is a large download. Charge your phone first, or download it now.",
          [
            { text: "Cancel", style: "cancel" },
            { text: "Download anyway", onPress: () => startDownload(model) },
          ]
        );
      } else {
        startDownload(model);
      }
    } finally {
      checking.current = false;
    }
  };

  const handleModelPress = async (model: TranscriptionModel) => {
    const { status } = statuses[model.id];
    if (status === "downloading" || status === "verifying") return;
    if (status === "ready") {
      if (!hasPlus && !(await openPaywall("settings"))) return;
      // A tap switches to a downloaded model. Tapping the model in use shows its details.
      // After a purchase, the model that was active stays active, with no sheet.
      if (model.id === inUseId) setDetailsId(model.id);
      else if (model.id !== activeId) activateModel(model);
      return;
    }
    if (downloadingId) {
      Alert.alert(
        "One download at a time",
        "Another model is downloading. Wait for it to finish, or stop it first."
      );
      return;
    }
    // Before the paywall, so people know about the limit before they pay.
    if (!hasPhoneMemory(model.recommendedMemoryGB)) {
      Alert.alert(
        "This model may not work well",
        `${model.name} works best on phones with ${model.recommendedMemoryGB} GB of memory or more. On this phone, it may be slow or not work properly.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Download anyway", onPress: () => void prepareDownload(model) },
        ]
      );
      return;
    }
    await prepareDownload(model);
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
    if (!hasPlus) return <PlusTag />;
    if (status === "ready" && model.id === inUseId) {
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
            accessibilityLabel={`${model.name}, ${modelSubtitle(model, statuses[model.id])}${model.id === inUseId ? ", in use" : ""}${hasPlus ? "" : ", OpenLog+ feature"}`}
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
            inUse={details.id === inUseId}
            hasPlus={hasPlus}
            canDownload={downloadingId === undefined}
            onStop={stopTranscriptionModelDownload}
            onClose={() => setDetailsId(null)}
            onRemove={() => confirmRemove(details)}
            onUse={() => {
              setDetailsId(null);
              void handleModelPress(details);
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
  hasPlus,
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
  hasPlus: boolean;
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
  const showPlusNote = status === "ready" && !hasPlus;
  const close = { label: "Close", onPress: onClose };
  const actions = (() => {
    switch (status) {
      case "ready":
        // Remove is never gated, so people can free the space after OpenLog+ ends.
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
        {showPlusNote ? (
          <View style={styles.point}>
            <Ionicons name="diamond-outline" size={metrics.iconSm} color={colors.marker} />
            <ThemedText
              style={[typography.caption, styles.pointText, { color: colors.textSecondary }]}
            >
              You need OpenLog+ to use it. It stays on your phone until you remove it.
            </ThemedText>
          </View>
        ) : null}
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
