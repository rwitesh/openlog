import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import {
  LIVE_WAVEFORM_BAR_COUNT,
  liveWaveformLevels,
  WAVEFORM_BAR_COUNT,
  waveformHeights,
} from "@/services/audio";
import { clampRatio } from "@/shared/utils/duration";
import { useTheme } from "@/theme";

interface AudioWaveformProps {
  /** Bar heights normalized to 0–1. */
  levels?: number[];
  /** Seed for the static waveform when levels are not provided. */
  seed?: string;
  /** Playback progress from 0–1 (highlights played portion). */
  progress?: number;
  height?: number;
  /** Live recording mode — no progress tint, just levels. */
  variant?: "playback" | "live";
}

export function AudioWaveform({
  levels,
  seed = "waveform",
  progress = 0,
  height = 28,
  variant = "playback",
}: AudioWaveformProps) {
  const { colors } = useTheme().theme;
  const count = variant === "live" ? LIVE_WAVEFORM_BAR_COUNT : WAVEFORM_BAR_COUNT;

  const bars = useMemo(() => {
    const raw = levels?.length ? liveWaveformLevels(levels, count) : waveformHeights(seed, count);
    return raw.map((level, slot) => ({
      key: `bar-${slot}`,
      level,
    }));
  }, [levels, count, seed]);

  const clamped = clampRatio(progress);
  const isLive = variant === "live";

  // Without pointerEvents, a touch reports its position inside one bar, not in the whole waveform.
  return (
    <View style={[styles.wrap, { height }]} pointerEvents="none">
      {bars.map((bar, index) => {
        const active = !isLive && (index + 1) / bars.length <= clamped;

        return (
          <View
            key={bar.key}
            style={[
              styles.bar,
              {
                height: Math.max(3, bar.level * height),
                backgroundColor: isLive || active ? colors.marker : colors.textTertiary,
                opacity: isLive ? 0.55 + bar.level * 0.45 : active ? 1 : 0.5,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    // Bars span the full width so that a seek tap lands on the bar under the finger.
    justifyContent: "space-between",
    gap: 3,
    minWidth: 0,
    overflow: "hidden",
  },
  bar: {
    flex: 1,
    borderRadius: 2,
    minWidth: 2,
    maxWidth: 6,
  },
});
