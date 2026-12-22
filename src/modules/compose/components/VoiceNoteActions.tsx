import Feather from "@expo/vector-icons/Feather";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { PlusTag } from "@/shared/components/PlusTag";
import { ThemedText } from "@/shared/components/ThemedText";
import { metrics, press, radius, space, useTheme } from "@/theme";

interface VoiceNoteActionsProps {
  onRemove?: () => void;
  /** Shows a button that writes the voice note as text. */
  onTranscribe?: () => void;
  /** Marks the button as an OpenLog+ feature for people without it. */
  transcribeLocked?: boolean;
  /** Shows a spinner in place of the transcribe button. */
  transcribing: boolean;
}

/** The composer's buttons for a voice note. */
export function VoiceNoteActions({
  onRemove,
  onTranscribe,
  transcribeLocked = false,
  transcribing,
}: VoiceNoteActionsProps) {
  const { colors } = useTheme().theme;

  return (
    <>
      {transcribing ? (
        <View style={styles.removeBtn}>
          <ActivityIndicator size="small" color={colors.marker} />
        </View>
      ) : onTranscribe ? (
        <Pressable
          onPress={onTranscribe}
          hitSlop={space.xs}
          style={({ pressed }) => [
            styles.transcribeBtn,
            { borderColor: colors.separator },
            pressed && press,
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            transcribeLocked ? "Transcribe voice note, OpenLog+ feature" : "Transcribe voice note"
          }
        >
          <Feather name="type" size={metrics.iconXs} color={colors.textSecondary} />
          <ThemedText weight="medium" style={[styles.transcribeText, { color: colors.text }]}>
            Transcribe
          </ThemedText>
          {transcribeLocked ? <PlusTag /> : null}
        </Pressable>
      ) : null}

      {onRemove ? (
        <Pressable
          onPress={onRemove}
          hitSlop={space.sm}
          style={({ pressed }) => [styles.removeBtn, pressed && press]}
          accessibilityLabel="Remove voice note"
          accessibilityRole="button"
        >
          <Feather name="x" size={metrics.iconSm} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  transcribeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  transcribeText: { fontSize: 13, lineHeight: 18 },
  removeBtn: {
    width: metrics.btnSm,
    height: metrics.btnSm,
    alignItems: "center",
    justifyContent: "center",
  },
});
