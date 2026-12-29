import Feather from "@expo/vector-icons/Feather";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useEffect, useRef, useState } from "react";
import { Animated, type GestureResponderEvent, Pressable, StyleSheet, View } from "react-native";
import { PlusTag } from "@/components/ui/PlusTag";
import { Toolbar } from "@/components/ui/Toolbar";
import { metrics, press, space, useTheme } from "@/theme";
import { LiveRecordingBar, type RecordingBarStatus } from "./LiveRecordingBar";
import type { Dictation } from "./useDictation";

/** How far the finger must slide away from the Dictate button to cancel a take. */
const CANCEL_DISTANCE = 60;

interface FooterBarProps {
  addingPhotos: boolean;
  isRecording: boolean;
  canSave: boolean;
  recordingDurationMs: number;
  recordingLevels?: number[];
  dictation: Dictation;
  showDictate: boolean;
  onPickImage: () => void;
  onPickAttachments: () => void;
  onToggleRecording: () => void;
  onSave: () => void;
}

export function ComposeFooterBar({
  addingPhotos,
  isRecording,
  canSave,
  recordingDurationMs,
  recordingLevels,
  dictation,
  showDictate,
  onPickImage,
  onPickAttachments,
  onToggleRecording,
  onSave,
}: FooterBarProps) {
  const { colors, motion } = useTheme().theme;
  const [cancelArmed, setCancelArmed] = useState(false);
  const dictating = dictation.phase !== "idle";

  // While dictating, the left tools fold away and the strip takes their place, so the
  // Dictate button under the finger stays where it is.
  const fold = useRef(new Animated.Value(0)).current;
  const [toolsWidth, setToolsWidth] = useState<number | null>(null);
  const [toolsHidden, setToolsHidden] = useState(false);
  useEffect(() => {
    if (dictating) setToolsHidden(true);
    const animation = Animated.timing(fold, {
      toValue: dictating ? 1 : 0,
      duration: motion.fast,
      easing: motion.easeOut,
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (finished && !dictating) setToolsHidden(false);
    });
    return () => animation.stop();
  }, [dictating, fold, motion.fast, motion.easeOut]);

  const status: RecordingBarStatus | null = isRecording
    ? { kind: "recording", durationMs: recordingDurationMs, levels: recordingLevels ?? [] }
    : dictation.phase === "listening"
      ? {
          kind: "recording",
          durationMs: dictation.durationMs,
          levels: dictation.levels,
          cancelArmed,
        }
      : dictation.phase === "writing"
        ? { kind: "writing" }
        : dictation.hint
          ? { kind: "hint", text: dictation.hint }
          : null;

  return (
    <Toolbar>
      <Animated.View
        pointerEvents={dictating ? "none" : "auto"}
        importantForAccessibility={toolsHidden ? "no-hide-descendants" : "auto"}
        style={[
          styles.toolsClip,
          toolsHidden &&
            toolsWidth !== null && {
              width: fold.interpolate({ inputRange: [0, 1], outputRange: [toolsWidth, 0] }),
              marginRight: fold.interpolate({ inputRange: [0, 1], outputRange: [0, -space.xs] }),
            },
          {
            opacity: fold.interpolate({
              inputRange: [0, 0.6],
              outputRange: [1, 0],
              extrapolate: "clamp",
            }),
          },
        ]}
      >
        <View
          style={styles.tools}
          onLayout={(event) => {
            // Measured at rest only: while folding, the width is the animation's.
            if (!toolsHidden) setToolsWidth(event.nativeEvent.layout.width);
          }}
        >
          {!isRecording ? (
            <>
              <Pressable
                onPress={onPickImage}
                disabled={addingPhotos}
                hitSlop={space.sm}
                style={({ pressed }) => [
                  styles.toolBtn,
                  addingPhotos && styles.toolBtnDisabled,
                  pressed && press,
                ]}
                accessibilityLabel="Add photo"
                accessibilityRole="button"
              >
                <Feather
                  name="image"
                  size={metrics.iconMd}
                  color={addingPhotos ? colors.textTertiary : colors.textSecondary}
                />
              </Pressable>

              <Pressable
                onPress={onPickAttachments}
                disabled={addingPhotos}
                hitSlop={space.sm}
                style={({ pressed }) => [
                  styles.toolBtn,
                  addingPhotos && styles.toolBtnDisabled,
                  pressed && press,
                ]}
                accessibilityLabel="Attach file"
                accessibilityRole="button"
              >
                <Feather
                  name="paperclip"
                  size={metrics.iconMd}
                  color={addingPhotos ? colors.textTertiary : colors.textSecondary}
                />
              </Pressable>
            </>
          ) : null}

          <Pressable
            onPress={onToggleRecording}
            disabled={addingPhotos}
            hitSlop={space.sm}
            style={({ pressed }) => [
              styles.toolBtn,
              isRecording && { backgroundColor: colors.destructive },
              addingPhotos && styles.toolBtnDisabled,
              pressed && press,
            ]}
            accessibilityLabel={isRecording ? "Stop recording" : "Record audio"}
            accessibilityRole="button"
          >
            <Feather
              name={isRecording ? "square" : "mic"}
              size={metrics.iconMd}
              color={isRecording ? colors.background : colors.textSecondary}
            />
          </Pressable>
        </View>
      </Animated.View>

      <View style={styles.strip}>{status ? <LiveRecordingBar status={status} /> : null}</View>

      {showDictate && !isRecording ? (
        <DictateButton
          dictation={dictation}
          cancelArmed={cancelArmed}
          onCancelArmedChange={setCancelArmed}
        />
      ) : null}

      <Pressable
        onPress={onSave}
        disabled={!canSave}
        hitSlop={space.sm}
        style={({ pressed }) => [
          styles.toolBtn,
          canSave && { backgroundColor: colors.marker },
          pressed && canSave && press,
        ]}
        accessibilityLabel="Save entry"
        accessibilityRole="button"
      >
        <Feather
          name="arrow-up"
          size={metrics.iconMd + 2}
          color={canSave ? "#FFFFFF" : colors.textTertiary}
        />
      </Pressable>
    </Toolbar>
  );
}

/**
 * Hold to dictate. It uses the responder system instead of Pressable, so a finger that slides
 * away can cancel the take.
 */
function DictateButton({
  dictation,
  cancelArmed,
  onCancelArmedChange,
}: {
  dictation: Dictation;
  cancelArmed: boolean;
  onCancelArmedChange: (armed: boolean) => void;
}) {
  const { colors } = useTheme().theme;
  const origin = useRef({ x: 0, y: 0 });
  const armed = useRef(false);
  const writing = dictation.phase === "writing";
  const active = dictation.phase === "listening" && !cancelArmed;

  const setArmed = (next: boolean) => {
    if (armed.current === next) return;
    armed.current = next;
    onCancelArmedChange(next);
  };

  const release = (cancelled: boolean) => {
    const wasArmed = armed.current;
    setArmed(false);
    dictation.end(cancelled || wasArmed);
  };

  return (
    <View
      onStartShouldSetResponder={() => !writing}
      // Keep the press when the finger slides over other views.
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event: GestureResponderEvent) => {
        origin.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
        setArmed(false);
        void dictation.begin();
      }}
      onResponderMove={(event: GestureResponderEvent) => {
        const dx = event.nativeEvent.pageX - origin.current.x;
        const dy = event.nativeEvent.pageY - origin.current.y;
        setArmed(Math.hypot(dx, dy) > CANCEL_DISTANCE);
      }}
      onResponderRelease={() => release(false)}
      onResponderTerminate={() => release(true)}
      style={[
        styles.toolBtn,
        active && { backgroundColor: colors.marker, transform: [{ scale: 1.12 }] },
        writing && styles.toolBtnDisabled,
      ]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={dictation.locked ? "Dictate, OpenLog+ feature" : "Dictate"}
      accessibilityHint="Hold and talk. Let go to write the words down."
    >
      <MaterialIcons
        name={cancelArmed ? "close" : "graphic-eq"}
        size={metrics.iconMd}
        color={active ? "#FFFFFF" : cancelArmed ? colors.destructive : colors.textSecondary}
      />
      {dictation.locked ? (
        <PlusTag style={[styles.plusBadge, { backgroundColor: colors.surface }]} />
      ) : null}
    </View>
  );
}

const BUTTON_SIZE = 40;

const styles = StyleSheet.create({
  toolsClip: {
    overflow: "hidden",
  },
  tools: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    alignSelf: "flex-start",
  },
  toolBtn: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  toolBtnDisabled: {
    opacity: 0.45,
  },
  strip: {
    flex: 1,
  },
  // A small disc of the bar color keeps the diamond clear of the button icon below it.
  plusBadge: {
    position: "absolute",
    top: 0,
    right: 0,
    padding: 2,
    borderRadius: 999,
  },
});
