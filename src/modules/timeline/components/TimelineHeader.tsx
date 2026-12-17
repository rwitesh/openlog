import { Image, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/shared/components/ThemedText";
import { metrics, radius, space, useTheme } from "@/theme";
import { HeaderIconActions } from "./HeaderIconActions";

interface TimelineHeaderProps {
  /** Adds a quiet PLUS pill to the wordmark for people with OpenLog+. */
  hasPlus?: boolean;
  onOpenPlus?: () => void;
  onOpenSearch: () => void;
  onOpenCalendar: () => void;
  onOpenSettings: () => void;
  onLayout?: (height: number) => void;
}

export function TimelineHeader({
  hasPlus = false,
  onOpenPlus,
  onOpenSearch,
  onOpenCalendar,
  onOpenSettings,
  onLayout,
}: TimelineHeaderProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { colors } = theme;
  const topInset = insets.top + space.sm;

  return (
    <View
      onLayout={onLayout ? (e) => onLayout(e.nativeEvent.layout.height) : undefined}
      style={styles.wrapper}
    >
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

        <HeaderIconActions
          colors={colors}
          onOpenPlus={onOpenPlus}
          onOpenSearch={onOpenSearch}
          onOpenCalendar={onOpenCalendar}
          onOpenSettings={onOpenSettings}
        />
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
  brandTitle: {
    fontFamily: "BricolageGrotesque-Bold",
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.4,
  },
});
