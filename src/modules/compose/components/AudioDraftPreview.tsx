import Feather from "@expo/vector-icons/Feather";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { usePlayback } from "@/services/audio/usePlayback";
import { AudioWaveform } from "@/shared/components/AudioWaveform";
import { ThemedText } from "@/shared/components/ThemedText";
import { metrics, press, radius, space, typography, useTheme } from "@/theme";

interface DraftPreviewProps {
  uri: string;
  levels?: number[];
  onRemove?: () => void;
  /** Shows a button that writes the voice note as text. */
  onTranscribe?: () => void;
  /** Marks the button as an OpenLog+ feature for people without it. */
  transcribeLocked?: boolean;
  /** Fraction done while this note is being transcribed. */
  transcribeProgress?: number;
}

/** Inline preview of a recorded voice note inside the composer. */
export function AudioDraftPreview({
  uri,
  levels,
  onRemove,
  onTranscribe,
  transcribeLocked = false,
  transcribeProgress,
}: DraftPreviewProps) {
  const { colors } = useTheme().theme;
  const { progress, isPlaying, toggle, timeLabel } = usePlayback(uri);

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: colors.surfaceMuted,
          borderColor: colors.separator,
        },
      ]}
    >
      <Pressable
        onPress={toggle}
        style={({ pressed }) => [
          styles.playBtn,
          { backgroundColor: colors.marker },
          pressed && press,
        ]}
        accessibilityLabel={isPlaying ? "Pause preview" : "Play preview"}
      >
        <Feather name={isPlaying ? "pause" : "play"} size={metrics.iconSm} color="#FFFFFF" />
      </Pressable>

      <View style={styles.waveCol}>
        <AudioWaveform levels={levels} seed={uri} progress={progress} height={22} />
        <ThemedText style={[typography.caption, { color: colors.textSecondary }]}>
          {transcribeProgress === undefined
            ? timeLabel
            : `Transcribing ${Math.round(transcribeProgress * 100)}%`}
        </ThemedText>
      </View>

      {transcribeProgress !== undefined ? (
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
          {transcribeLocked ? (
            <ThemedText weight="medium" style={[styles.plusTag, { color: colors.marker }]}>
              PLUS
            </ThemedText>
          ) : null}
        </Pressable>
      ) : null}

      {onRemove ? (
        <Pressable
          onPress={onRemove}
          hitSlop={space.sm}
          style={({ pressed }) => [styles.removeBtn, pressed && press]}
          accessibilityLabel="Remove voice note"
        >
          <Feather name="x" size={metrics.iconSm} color={colors.textTertiary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  playBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  waveCol: {
    flex: 1,
    gap: space.xs,
    minWidth: 0,
  },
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
  plusTag: { fontSize: 10, lineHeight: 14, letterSpacing: 0.6 },
  removeBtn: {
    width: metrics.btnSm,
    height: metrics.btnSm,
    alignItems: "center",
    justifyContent: "center",
  },
});
