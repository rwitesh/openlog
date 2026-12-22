import { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { Waveform } from "@/modules/audio";
import { ThemedText } from "@/shared/components/ThemedText";
import { formatDurationMs } from "@/shared/utils/duration";
import { radius, space, typography, useTheme } from "@/theme";

export type RecordingBarStatus =
  | { kind: "recording"; durationMs: number; levels: number[]; cancelArmed?: boolean }
  | { kind: "writing" }
  | { kind: "hint"; text: string };

/** The footer strip: a take in progress, its words being written down, or a short hint. */
export function LiveRecordingBar({ status }: { status: RecordingBarStatus }) {
  const { colors } = useTheme().theme;
  const recording = status.kind === "recording";
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!recording) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.3, duration: 600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [recording, pulse]);

  return (
    <View style={[styles.wrap, { backgroundColor: colors.surfaceMuted }]}>
      {status.kind === "recording" ? (
        <>
          <Animated.View
            style={[styles.dot, { backgroundColor: colors.destructive, opacity: pulse }]}
          />
          {status.cancelArmed ? (
            <ThemedText style={[typography.caption, { color: colors.destructive }]}>
              Let go to cancel
            </ThemedText>
          ) : (
            <>
              <ThemedText style={[typography.caption, styles.timer, { color: colors.text }]}>
                {formatDurationMs(status.durationMs)}
              </ThemedText>
              <View style={styles.waveform}>
                <Waveform levels={status.levels} variant="live" height={24} />
              </View>
            </>
          )}
        </>
      ) : status.kind === "writing" ? (
        <>
          <WritingDots color={colors.marker} />
          <ThemedText style={[typography.caption, { color: colors.text }]}>
            Writing it down
          </ThemedText>
        </>
      ) : (
        <ThemedText style={[typography.caption, { color: colors.textSecondary }]}>
          {status.text}
        </ThemedText>
      )}
    </View>
  );
}

const DOTS = [0, 1, 2] as const;

/** Three dots that rise in turn. */
function WritingDots({ color }: { color: string }) {
  const { motion } = useTheme().theme;
  const values = useRef(DOTS.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    if (motion.level === "reduced") return;
    const animation = Animated.loop(
      Animated.stagger(
        160,
        values.map((value) =>
          Animated.sequence([
            Animated.timing(value, { toValue: 1, duration: 280, useNativeDriver: true }),
            Animated.timing(value, { toValue: 0, duration: 280, useNativeDriver: true }),
          ])
        )
      )
    );
    animation.start();
    return () => animation.stop();
  }, [values, motion.level]);

  return (
    <View style={styles.dots}>
      {DOTS.map((dot) => (
        <Animated.View
          key={dot}
          style={[
            styles.dot,
            {
              backgroundColor: color,
              opacity: values[dot].interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
              transform: [
                {
                  translateY: values[dot].interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, -space.xs],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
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
  dots: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    height: 24,
  },
  timer: {
    minWidth: 36,
    fontVariant: ["tabular-nums"],
  },
});
