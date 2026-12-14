import Feather from "@expo/vector-icons/Feather";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { Toolbar } from "@/shared/components/Toolbar";
import { metrics, press, space, useTheme } from "@/theme";
import type { DictationPhase } from "../hooks/useDictation";
import { MAX_ATTACHMENTS, MAX_IMAGES } from "../types";
import { DictateButton } from "./DictateButton";
import { DictationBar } from "./DictationBar";
import { LiveRecordingBar } from "./LiveRecordingBar";

interface FooterBarProps {
  imageCount: number;
  attachmentCount: number;
  isRecording: boolean;
  canSave: boolean;
  recordingDurationMs: number;
  recordingLevels?: number[];
  dictation: {
    phase: DictationPhase;
    hint: string | null;
    durationMs: number;
    levels: number[];
    /** No OpenLog+: the button shows PLUS and opens the paywall. */
    locked: boolean;
  };
  onDictateBegin: () => void;
  onDictateEnd: (cancelled: boolean) => void;
  onPickImage: () => void;
  onPickAttachments: () => void;
  onToggleRecording: () => void;
  onSave: () => void;
}

export function ComposeFooterBar({
  imageCount,
  attachmentCount,
  isRecording,
  canSave,
  recordingDurationMs,
  recordingLevels,
  dictation,
  onDictateBegin,
  onDictateEnd,
  onPickImage,
  onPickAttachments,
  onToggleRecording,
  onSave,
}: FooterBarProps) {
  const { colors, motion } = useTheme().theme;
  const imagesFull = imageCount >= MAX_IMAGES;
  const attachmentsFull = attachmentCount >= MAX_ATTACHMENTS;
  const [cancelArmed, setCancelArmed] = useState(false);
  const dictating = dictation.phase !== "idle";

  // While dictating, the left tools fold away and the dictation bar takes their place, so the
  // Dictate button under the finger stays where it is.
  const fold = useRef(new Animated.Value(0)).current;
  const [toolsWidth, setToolsWidth] = useState<number | null>(null);
  const [toolsHidden, setToolsHidden] = useState(false);
  useEffect(() => {
    if (dictating) setToolsHidden(true);
    const animation = Animated.timing(fold, {
      toValue: dictating ? 1 : 0,
      duration: motion.level === "reduced" ? 0 : 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (finished && !dictating) setToolsHidden(false);
    });
    return () => animation.stop();
  }, [dictating, fold, motion.level]);

  return (
    <Toolbar>
      <Animated.View
        pointerEvents={dictating ? "none" : "auto"}
        accessibilityElementsHidden={toolsHidden}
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
                disabled={imagesFull}
                hitSlop={space.sm}
                style={({ pressed }) => [
                  styles.toolBtn,
                  imagesFull && styles.toolBtnDisabled,
                  pressed && press,
                ]}
                accessibilityLabel="Add photo"
              >
                <Feather
                  name="image"
                  size={metrics.iconMd}
                  color={imagesFull ? colors.textTertiary : colors.textSecondary}
                />
              </Pressable>

              <Pressable
                onPress={onPickAttachments}
                disabled={attachmentsFull}
                hitSlop={space.sm}
                style={({ pressed }) => [
                  styles.toolBtn,
                  attachmentsFull && styles.toolBtnDisabled,
                  pressed && press,
                ]}
                accessibilityLabel="Attach file"
              >
                <Feather
                  name="paperclip"
                  size={metrics.iconMd}
                  color={attachmentsFull ? colors.textTertiary : colors.textSecondary}
                />
              </Pressable>
            </>
          ) : null}

          <Pressable
            onPress={onToggleRecording}
            hitSlop={space.sm}
            style={({ pressed }) => [
              styles.toolBtn,
              isRecording && { backgroundColor: colors.destructive },
              pressed && press,
            ]}
            accessibilityLabel={isRecording ? "Stop recording" : "Record audio"}
          >
            <Feather
              name={isRecording ? "square" : "mic"}
              size={metrics.iconMd}
              color={isRecording ? colors.background : colors.textSecondary}
            />
          </Pressable>
        </View>
      </Animated.View>

      {isRecording ? (
        <View style={styles.recording}>
          <LiveRecordingBar
            isRecording={isRecording}
            durationMs={recordingDurationMs}
            levels={recordingLevels ?? []}
          />
        </View>
      ) : dictating || dictation.hint ? (
        <View style={styles.recording}>
          <DictationBar
            phase={dictation.phase}
            cancelArmed={cancelArmed}
            durationMs={dictation.durationMs}
            levels={dictation.levels}
            hint={dictation.hint}
          />
        </View>
      ) : (
        <View style={styles.spacer} />
      )}

      {!isRecording ? (
        <DictateButton
          listening={dictation.phase === "listening"}
          disabled={dictation.phase === "writing"}
          locked={dictation.locked}
          cancelArmed={cancelArmed}
          onBegin={onDictateBegin}
          onEnd={onDictateEnd}
          onCancelArmedChange={setCancelArmed}
        />
      ) : null}

      <Pressable
        onPress={onSave}
        disabled={!canSave}
        hitSlop={space.sm}
        style={({ pressed }) => [
          styles.sendBtn,
          canSave && { backgroundColor: colors.marker },
          pressed && canSave && press,
        ]}
        accessibilityLabel="Save entry"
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
  sendBtn: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  recording: {
    flex: 1,
  },
  spacer: {
    flex: 1,
  },
});
