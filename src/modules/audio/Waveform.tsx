import { memo, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { clampRatio } from "@/shared/utils/duration";
import { useTheme } from "@/theme";
import { LIVE_WAVEFORM_BAR_COUNT, WAVEFORM_BAR_COUNT } from "./constants";
import { resampleLevels } from "./levels";

/** Below this width, the full number of bars would run together. */
const NARROW_WIDTH = 180;

interface WaveformProps {
  /** Bar heights normalized to 0–1. Null draws even, low bars. */
  levels: readonly number[] | null;
  /** Playback progress from 0–1 (highlights played portion). */
  progress?: number;
  height?: number;
  /** Live recording mode — no progress tint, just levels. */
  variant?: "playback" | "live";
}

/** Bars for a recording or a live take. It takes the width of its parent. */
export function Waveform({
  levels,
  progress = 0,
  height = 28,
  variant = "playback",
}: WaveformProps) {
  const { colors } = useTheme().theme;
  const [width, setWidth] = useState(0);
  const isLive = variant === "live";
  const count = isLive
    ? LIVE_WAVEFORM_BAR_COUNT
    : width < NARROW_WIDTH
      ? WAVEFORM_BAR_COUNT / 2
      : WAVEFORM_BAR_COUNT;
  const bars = useMemo(() => resampleLevels(levels ?? [], count), [levels, count]);

  // Without pointerEvents, a touch reports its position inside one bar, not in the whole waveform.
  return (
    <View
      style={[styles.wrap, { height }]}
      pointerEvents="none"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <Bars
        bars={bars}
        height={height}
        color={isLive ? colors.marker : colors.textSecondary}
        dim={!isLive}
      />
      {!isLive && width > 0 ? (
        // The played part is a second set of bars, clipped to the progress.
        <View style={[styles.played, { width: clampRatio(progress) * width }]}>
          <View style={{ width, height }}>
            <Bars bars={bars} height={height} color={colors.marker} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const Bars = memo(function Bars({
  bars,
  height,
  color,
  dim = false,
}: {
  bars: number[];
  height: number;
  color: string;
  dim?: boolean;
}) {
  return (
    <View style={[styles.bars, dim && styles.dim]}>
      {bars.map((level, slot) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its position.
          key={slot}
          style={[styles.bar, { height: Math.max(3, level * height), backgroundColor: color }]}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  // Time runs left to right in every language, as the seek position does.
  wrap: { overflow: "hidden", direction: "ltr" },
  played: { position: "absolute", left: 0, top: 0, bottom: 0, overflow: "hidden" },
  // Bars span the full width so that a seek tap lands on the bar under the finger.
  bars: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 2,
  },
  dim: { opacity: 0.75 },
  bar: { flex: 1, maxWidth: 6, borderRadius: 2 },
});
