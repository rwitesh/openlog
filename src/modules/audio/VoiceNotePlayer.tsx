import Feather from "@expo/vector-icons/Feather";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/shared/components/ThemedText";
import { metrics, press, radius, space, typography, useTheme } from "@/theme";
import { readNoteLevels } from "./noteLevels";
import { usePlayback } from "./usePlayback";
import { Waveform } from "./Waveform";

const DRAG_SLOP = 4;
const ACCESSIBILITY_STEP_MS = 5000;

interface VoiceNotePlayerProps {
  uri: string;
  /** Text shown in place of the time, such as the progress of a transcription. */
  caption?: string;
  /** Buttons after the waveform. The time then moves below the waveform to make room. */
  actions?: ReactNode;
}

/** Plays a recording. Tap its waveform to jump, or drag along it to scrub. */
export function VoiceNotePlayer({ uri, caption, actions }: VoiceNotePlayerProps) {
  const { colors } = useTheme().theme;
  const playback = usePlayback(uri);
  const { isPlaying, toggle } = playback;
  const stacked = actions !== undefined;

  const time = (
    <ThemedText
      style={[
        typography.caption,
        styles.time,
        { color: colors.textSecondary },
        !stacked && styles.timeBeside,
      ]}
    >
      {caption ?? playback.timeLabel}
    </ThemedText>
  );

  return (
    <View
      style={[
        styles.wrap,
        { backgroundColor: colors.surfaceMuted, borderColor: colors.separator },
        stacked && styles.wrapStacked,
      ]}
    >
      <Pressable
        onPress={toggle}
        hitSlop={space.xs}
        style={({ pressed }) => [
          styles.playBtn,
          { backgroundColor: colors.marker },
          pressed && press,
        ]}
        accessibilityLabel={isPlaying ? "Pause audio" : "Play audio"}
        accessibilityRole="button"
      >
        <Feather name={isPlaying ? "pause" : "play"} size={metrics.iconSm} color="#FFFFFF" />
      </Pressable>

      <View style={styles.track}>
        <SeekBar uri={uri} playback={playback} touchHeight={stacked ? 36 : 48} />
        {stacked ? time : null}
      </View>

      {stacked ? actions : time}
    </View>
  );
}

interface SeekBarProps {
  uri: string;
  playback: ReturnType<typeof usePlayback>;
  /** The touch area is taller than the bars. */
  touchHeight: number;
}

function SeekBar({ uri, playback, touchHeight }: SeekBarProps) {
  const levels = useMemo(() => readNoteLevels(uri), [uri]);
  const [width, setWidth] = useState(0);
  const latest = useRef({ playback, width });
  latest.current = { playback, width };

  // The tap belongs to the Pressable. Only a sideways drag is taken from it, so a vertical drag
  // still scrolls the timeline.
  const pan = useMemo(() => {
    // `locationX` changes its origin when the finger leaves the view, so only the start uses it.
    let startX = 0;
    const ratioAt = (dx: number) => (startX + dx) / Math.max(1, latest.current.width);
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) =>
        Math.abs(dx) > DRAG_SLOP && Math.abs(dx) > Math.abs(dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: ({ nativeEvent }) => {
        startX = nativeEvent.locationX;
      },
      onPanResponderMove: (_, { dx }) => latest.current.playback.scrubTo(ratioAt(dx)),
      onPanResponderRelease: (_, { dx }) => latest.current.playback.seekTo(ratioAt(dx)),
      onPanResponderTerminate: () => latest.current.playback.cancelScrub(),
    });
  }, []);

  const { totalMs, progress, timeLabel, seekTo } = playback;
  const step = totalMs > 0 ? ACCESSIBILITY_STEP_MS / totalMs : 0;

  return (
    <View {...pan.panHandlers}>
      <Pressable
        onPress={(event) => {
          if (width > 0) seekTo(event.nativeEvent.locationX / width);
        }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={[styles.touch, { height: touchHeight }]}
        accessibilityLabel="Seek audio"
        accessibilityRole="adjustable"
        accessibilityValue={{ text: timeLabel }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) =>
          seekTo(progress + (nativeEvent.actionName === "increment" ? step : -step))
        }
      >
        <Waveform levels={levels} progress={progress} />
      </Pressable>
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
    paddingVertical: space.xs,
  },
  wrapStacked: { paddingVertical: space.sm },
  playBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  track: { flex: 1, minWidth: 0 },
  touch: { justifyContent: "center" },
  time: { fontVariant: ["tabular-nums"] },
  timeBeside: { minWidth: 48, textAlign: "right", fontSize: typography.timestamp.fontSize },
});
