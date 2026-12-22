import Feather from "@expo/vector-icons/Feather";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/shared/components/ThemedText";
import { metrics, press, radius, space, useTheme } from "@/theme";

interface TimelineHeaderProps {
  /** Adds a quiet PLUS pill to the wordmark for people with OpenLog+. */
  hasPlus?: boolean;
  onOpenPlus?: () => void;
  onOpenSearch: () => void;
  onOpenCalendar: () => void;
  onOpenSettings: () => void;
}

export function TimelineHeader({
  hasPlus = false,
  onOpenPlus,
  onOpenSearch,
  onOpenCalendar,
  onOpenSettings,
}: TimelineHeaderProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { colors } = theme;
  const topInset = insets.top + space.sm;

  return (
    <View style={styles.wrapper}>
      <View style={[styles.header, { paddingTop: topInset }]}>
        <View style={styles.brandLockup}>
          <View
            style={[
              styles.iconWrap,
              { borderColor: colors.separator, backgroundColor: colors.surface },
            ]}
          >
            <Image
              source={require("../../../../assets/icon.png")}
              style={styles.icon}
              resizeMode="cover"
            />
          </View>
          <View
            style={styles.wordmark}
            accessible
            accessibilityRole="header"
            accessibilityLabel={hasPlus ? "OpenLog+" : "OpenLog"}
          >
            <ThemedText weight="semibold" style={[styles.brandTitle, { color: colors.text }]}>
              OpenLog
            </ThemedText>
            {hasPlus ? (
              <View style={[styles.plusPill, { backgroundColor: `${colors.marker}26` }]}>
                <ThemedText style={[styles.plusText, { color: colors.marker }]}>PLUS</ThemedText>
              </View>
            ) : null}
          </View>
        </View>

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
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    zIndex: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: space.sm,
    paddingHorizontal: space.lg,
  },
  brandLockup: {
    flexDirection: "row",
    alignItems: "center",
    height: metrics.btnLg,
    gap: space.sm + 2,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  icon: {
    width: "100%",
    height: "100%",
  },
  wordmark: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  plusPill: {
    height: 18,
    paddingHorizontal: 6,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  plusText: {
    fontFamily: "BricolageGrotesque-Bold",
    fontSize: 10,
    lineHeight: 12,
    letterSpacing: 0.8,
    includeFontPadding: false,
  },
  // On a narrow screen the buttons shrink so that all of them stay visible.
  actions: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs + 2,
    height: metrics.btnLg,
  },
  iconBtn: {
    flexShrink: 1,
    width: metrics.btnLg,
    height: metrics.btnLg,
    borderRadius: metrics.btnLg / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    fontFamily: "BricolageGrotesque-Bold",
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.4,
  },
});
