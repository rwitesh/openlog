import { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { AudioWaveform } from "@/shared/components/AudioWaveform";
import { ThemedText } from "@/shared/components/ThemedText";
import { formatDurationMs } from "@/shared/utils/duration";
import { radius, space, typography, useTheme } from "@/theme";
import type { DictationPhase } from "../hooks/useDictation";

interface DictationBarProps {
  phase: DictationPhase;
  cancelArmed: boolean;
  durationMs: number;
  levels: number[];
  hint: string | null;
}

/** Three dots that rise in turn while the words are being written down. */
function WritingDots({ color }: { color: string }) {
  const { motion } = useTheme().theme;
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;

  useEffect(() => {
    if (motion.level === "reduced") return;
    const animation = Animated.loop(
      Animated.stagger(
        160,
        dots.map((dot) =>
          Animated.sequence([
            Animated.timing(dot, { toValue: 1, duration: 280, useNativeDriver: true }),
            Animated.timing(dot, { toValue: 0, duration: 280, useNativeDriver: true }),
          ])
        )
      )
    );
    animation.start();
    return () => animation.stop();
  }, [dots, motion.level]);

  return (
    <View style={styles.dots}>
      {dots.map((dot, index) => (
        <Animated.View
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of three dots
          key={index}
          style={[
            styles.dot,
            {
              backgroundColor: color,
              opacity: dot.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
              transform: [
                { translateY: dot.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
}

/** The footer strip for dictation: listening, writing it down, or a short hint. */
export function DictationBar({ phase, cancelArmed, durationMs, levels, hint }: DictationBarProps) {
  const { colors } = useTheme().theme;

  if (phase === "idle" && !hint) return null;

  return (
    <View style={[styles.wrap, { backgroundColor: colors.surfaceMuted }]}>
      {phase === "listening" ? (
        <>
          <ThemedText
            style={[
              typography.caption,
              styles.label,
              { color: cancelArmed ? colors.destructive : colors.text },
            ]}
          >
            {cancelArmed ? "Let go to cancel" : formatDurationMs(durationMs)}
          </ThemedText>
          {cancelArmed ? null : <AudioWaveform levels={levels} variant="live" height={24} />}
        </>
      ) : phase === "writing" ? (
        <>
          <WritingDots color={colors.marker} />
          <ThemedText style={[typography.caption, { color: colors.text }]}>
            Writing it down
          </ThemedText>
        </>
      ) : (
        <ThemedText style={[typography.caption, { color: colors.textSecondary }]}>
          {hint}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    minHeight: 34,
  },
  label: {
    minWidth: 36,
    fontVariant: ["tabular-nums"],
  },
  dots: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 24,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
