import Feather from "@expo/vector-icons/Feather";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, View } from "react-native";

import { metrics, press, space, type ThemeColors } from "@/theme";

interface HeaderIconActionsProps {
  colors: ThemeColors;
  /** Shown only to people without OpenLog+. Opens the OpenLog+ paywall. */
  onOpenPlus?: () => void;
  onOpenSearch: () => void;
  onOpenCalendar: () => void;
  onOpenSettings: () => void;
}

export function HeaderIconActions({
  colors,
  onOpenPlus,
  onOpenSearch,
  onOpenCalendar,
  onOpenSettings,
}: HeaderIconActionsProps) {
  return (
    <View style={styles.actions}>
      {onOpenPlus ? (
        <Pressable
          onPress={onOpenPlus}
          hitSlop={space.sm}
          style={({ pressed }) => [styles.iconBtn, pressed && press]}
          accessibilityLabel="Get OpenLog+"
          accessibilityRole="button"
        >
          <Ionicons name="diamond-outline" size={metrics.iconMd} color={colors.marker} />
        </Pressable>
      ) : null}

      <Pressable
        onPress={onOpenSearch}
        hitSlop={space.sm}
        style={({ pressed }) => [styles.iconBtn, pressed && press]}
        accessibilityLabel="Search"
        accessibilityRole="button"
      >
        <Feather name="search" size={metrics.iconMd} color={colors.text} />
      </Pressable>

      <Pressable
        onPress={onOpenCalendar}
        hitSlop={space.sm}
        style={({ pressed }) => [styles.iconBtn, pressed && press]}
        accessibilityLabel="Calendar"
        accessibilityRole="button"
      >
        <Feather name="calendar" size={metrics.iconMd} color={colors.text} />
      </Pressable>

      <Pressable
        onPress={onOpenSettings}
        hitSlop={space.sm}
        style={({ pressed }) => [styles.iconBtn, pressed && press]}
        accessibilityLabel="Settings"
        accessibilityRole="button"
      >
        <Feather name="settings" size={metrics.iconMd} color={colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs + 2,
    height: metrics.btnLg,
  },
  iconBtn: {
    width: metrics.btnLg,
    height: metrics.btnLg,
    borderRadius: metrics.btnLg / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
