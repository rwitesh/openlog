import {
  ActivityIndicator,
  Modal,
  Pressable,
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAppLocked } from "@/services/auth";
import { metrics, press, radius, space, typography, useTheme } from "@/theme";
import { useKeyboardInset } from "./Layout";
import { ThemedText } from "./ThemedText";

/** Page left visible above a keyboard-docked sheet, so the context it belongs to never disappears. */
const DOCKED_PEEK = space.xxxl * 3;

interface SheetProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** "bottom" slides up like a drawer; "center" is a dialog card; "top" anchors top-left like a dropdown. */
  placement?: "bottom" | "center" | "top";
  animationType?: "slide" | "fade";
  paddingBottom?: number;
  /** Docks a bottom sheet directly above the keyboard. Use for sheets containing text inputs. */
  keyboardBehavior?: "none" | "dock";
  sheetStyle?: StyleProp<ViewStyle>;
}

/** Modal surface with a backdrop — a bottom drawer, dialog card, or dropdown. */
export function Sheet({
  visible,
  onClose,
  children,
  placement = "bottom",
  animationType,
  paddingBottom,
  keyboardBehavior = "none",
  sheetStyle,
}: SheetProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { colors } = theme;
  const window = useWindowDimensions();
  const isBottom = placement === "bottom";
  const keyboard = useKeyboardInset();
  const appLocked = useAppLocked();

  const resolvedAnimation = animationType ?? (isBottom ? "slide" : "fade");
  const docksToKeyboard = isBottom && keyboardBehavior === "dock" && keyboard.visible;
  const bottomPad = paddingBottom ?? (docksToKeyboard ? 0 : insets.bottom + space.lg);
  // A docked card must fit in the viewport above the keyboard, rather than retain a
  // height calculated for the full screen and shift its header out of view.
  const dockedSpace = Math.max(0, window.height - keyboard.offset - insets.top);
  // The peek gives way on short screens so fixed sheet content still fits above the keyboard.
  const dockedMaxHeight = dockedSpace - Math.min(DOCKED_PEEK, dockedSpace * 0.2);

  return (
    <Modal
      visible={visible && !appLocked}
      transparent
      animationType={resolvedAnimation}
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View
        style={[
          styles.overlay,
          placement === "center" && styles.overlayCenter,
          placement === "top" && styles.overlayTop,
        ]}
      >
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />

        <View
          style={[
            isBottom ? styles.bottomCard : placement === "top" ? styles.topCard : styles.centerCard,
            { backgroundColor: colors.surface },
            sheetStyle,
            docksToKeyboard && { marginBottom: keyboard.offset, maxHeight: dockedMaxHeight },
          ]}
        >
          {isBottom ? <View style={[styles.handle, { backgroundColor: colors.line }]} /> : null}
          {children}
          {isBottom && bottomPad > 0 ? <View style={{ height: bottomPad }} /> : null}
        </View>
      </View>
    </Modal>
  );
}

/** The heading of a sheet: a title and an optional short explanation. */
export function SheetTitle({ title, body }: { title: string; body?: string }) {
  const { colors } = useTheme().theme;
  return (
    <View style={styles.titleBlock}>
      <ThemedText weight="semibold" style={[typography.settingLabel, { color: colors.text }]}>
        {title}
      </ThemedText>
      {body ? (
        <ThemedText style={[styles.body, { color: colors.textSecondary }]}>{body}</ThemedText>
      ) : null}
    </View>
  );
}

interface SheetAction {
  label: string;
  onPress: () => void;
  destructive?: boolean;
}

/**
 * The text buttons at the foot of a sheet. The secondary action sits on the left and the primary
 * on the right. While `busy`, a spinner replaces the primary action and the secondary is disabled.
 */
export function SheetActions({
  busy = false,
  secondary,
  primary,
}: {
  busy?: boolean;
  secondary?: SheetAction;
  primary?: SheetAction;
}) {
  const { colors } = useTheme().theme;
  const button = (action: SheetAction, color: string) => (
    <Pressable
      onPress={action.onPress}
      disabled={busy}
      style={({ pressed }) => [styles.action, pressed && press]}
      accessibilityRole="button"
    >
      <ThemedText
        weight="medium"
        style={{ color: action.destructive ? colors.destructive : color }}
      >
        {action.label}
      </ThemedText>
    </Pressable>
  );
  return (
    <View style={styles.actions}>
      {secondary ? button(secondary, colors.textSecondary) : <View />}
      {busy ? (
        <ActivityIndicator size="small" color={colors.marker} style={styles.action} />
      ) : primary ? (
        button(primary, colors.accent)
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  titleBlock: {
    gap: space.xs,
  },
  body: {
    fontSize: typography.caption.fontSize,
    lineHeight: typography.caption.lineHeight,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  action: {
    minHeight: metrics.btnLg,
    justifyContent: "center",
    paddingHorizontal: space.xs,
  },
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  overlayCenter: {
    justifyContent: "center",
    paddingHorizontal: space.xl,
  },
  overlayTop: {
    justifyContent: "flex-start",
    alignItems: "flex-start",
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  bottomCard: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
  },
  centerCard: {
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.md,
  },
  topCard: {
    borderRadius: radius.md,
    borderTopLeftRadius: 0,
    paddingHorizontal: space.lg,
    paddingTop: space.xs,
    paddingBottom: space.sm,
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: space.xs,
    borderRadius: space.xs / 2,
    marginBottom: space.md,
  },
});
