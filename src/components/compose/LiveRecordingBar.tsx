import { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { Waveform } from "@/components/audio";
import { ThemedText } from "@/components/ui/ThemedText";
import { radius, space, typography, useTheme } from "@/theme";
import { formatDurationMs } from "@/utils/format";

/** The footer strip that shows the time and the levels of a recording. */
export function LiveRecordingBar({ durationMs, levels }: { durationMs: number; levels: number[] }) {
  const { colors } = useTheme().theme;
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.3, duration: 600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  return (
    <View style={[styles.wrap, { backgroundColor: colors.surfaceMuted }]}>
      <Animated.View
        style={[styles.dot, { backgroundColor: colors.destructive, opacity: pulse }]}
      />
      <ThemedText style={[typography.caption, styles.timer, { color: colors.text }]}>
        {formatDurationMs(durationMs)}
      </ThemedText>
      <View style={styles.waveform}>
        <Waveform levels={levels} variant="live" height={24} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  waveform: { flex: 1, minWidth: 0 },
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    minHeight: 34,
  },
  dot: {
    width: space.sm,
    height: space.sm,
    borderRadius: space.xs,
  },
  timer: {
    minWidth: 36,
    fontVariant: ["tabular-nums"],
  },
});
