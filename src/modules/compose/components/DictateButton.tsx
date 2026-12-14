import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useRef } from "react";
import { type GestureResponderEvent, StyleSheet, View } from "react-native";
import { ThemedText } from "@/shared/components/ThemedText";
import { metrics, useTheme } from "@/theme";

/** How far the finger must slide away to cancel a take. */
const CANCEL_DISTANCE = 60;

interface DictateButtonProps {
  listening: boolean;
  disabled: boolean;
  /** Shows the PLUS tag: a press opens the paywall instead of listening. */
  locked: boolean;
  cancelArmed: boolean;
  onBegin: () => void;
  onEnd: (cancelled: boolean) => void;
  onCancelArmedChange: (armed: boolean) => void;
}

/**
 * Hold to dictate. It uses the responder system instead of Pressable, so a finger that slides
 * away can cancel the take.
 */
export function DictateButton({
  listening,
  disabled,
  locked,
  cancelArmed,
  onBegin,
  onEnd,
  onCancelArmedChange,
}: DictateButtonProps) {
  const { colors } = useTheme().theme;
  const origin = useRef({ x: 0, y: 0 });
  const armed = useRef(false);

  const setArmed = (next: boolean) => {
    if (armed.current === next) return;
    armed.current = next;
    onCancelArmedChange(next);
  };

  const release = (cancelled: boolean) => {
    const wasArmed = armed.current;
    setArmed(false);
    onEnd(cancelled || wasArmed);
  };

  const active = listening && !cancelArmed;
  const iconColor = active ? "#FFFFFF" : cancelArmed ? colors.destructive : colors.textSecondary;

  return (
    <View
      onStartShouldSetResponder={() => !disabled}
      // Keep the press when the finger slides over other views.
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event: GestureResponderEvent) => {
        origin.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
        setArmed(false);
        onBegin();
      }}
      onResponderMove={(event: GestureResponderEvent) => {
        const dx = event.nativeEvent.pageX - origin.current.x;
        const dy = event.nativeEvent.pageY - origin.current.y;
        setArmed(Math.hypot(dx, dy) > CANCEL_DISTANCE);
      }}
      onResponderRelease={() => release(false)}
      onResponderTerminate={() => release(true)}
      style={[
        styles.button,
        active && { backgroundColor: colors.marker, transform: [{ scale: 1.12 }] },
        disabled && styles.disabled,
      ]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={locked ? "Dictate, OpenLog+ feature" : "Dictate"}
      accessibilityHint="Hold and talk. Let go to write the words down."
    >
      <MaterialIcons
        name={cancelArmed ? "close" : "graphic-eq"}
        size={metrics.iconMd}
        color={iconColor}
      />
      {locked ? (
        <View style={[styles.tag, { backgroundColor: colors.background }]}>
          <ThemedText weight="medium" style={[styles.tagText, { color: colors.marker }]}>
            PLUS
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

const SIZE = 40;

const styles = StyleSheet.create({
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.45 },
  tag: {
    position: "absolute",
    top: -4,
    right: -8,
    borderRadius: 6,
    paddingHorizontal: 3,
  },
  tagText: { fontSize: 9, lineHeight: 12, letterSpacing: 0.5 },
});
