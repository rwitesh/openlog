import Feather from "@expo/vector-icons/Feather";
import { StyleSheet, View } from "react-native";
import { TimelineRail } from "@/components/timeline/TimelineRail";
import { ThemedText } from "@/components/ui/ThemedText";
import { radius, space, useEntryPreferences, useTheme } from "@/theme";

// Stable mock timestamp for predictable preview rendering (15th of the month).
const MOCK_DAY_TS = 1715767200000;

/**
 * Live timeline preview — two mock entries rendered through the REAL
 * TimelineRail, so every appearance preference (theme colors, timeline
 * style & density, timestamp/location details, typography)
 * is reflected instantly while editing. Fixed height keeps the layout
 * stable when density toggles change content height.
 */
export function LiveThemePreview() {
  const { colors } = useTheme().theme;

  return (
    <View
      style={[
        styles.outerContainer,
        { backgroundColor: colors.background, borderColor: colors.separator },
      ]}
      accessibilityLabel="Live preview of timeline appearance"
    >
      <View style={styles.feedPreview}>
        {/* Entry 1: opens the day with the date marker. */}
        <TimelineRail dayTs={MOCK_DAY_TS} showDate isFirst={false} isLast={false}>
          <PreviewEntry
            time="10:42 AM"
            place="Kyoto, Japan"
            text="Morning light filters through paper screens. Quiet tea before writing."
          />
        </TimelineRail>

        {/* Entry 2: same day, connected by the sub-marker dot. */}
        <TimelineRail dayTs={MOCK_DAY_TS} showDate={false} isFirst={false} isLast>
          <PreviewEntry
            time="03:15 PM"
            place="Kamo River"
            text="Walking along the riverbank as blossoms drift across the water."
          />
        </TimelineRail>
      </View>
    </View>
  );
}

function PreviewEntry({ time, place, text }: { time: string; place: string; text: string }) {
  const { colors, typography } = useTheme().theme;
  const { showTimestamp, showLocation, timelineDensity } = useEntryPreferences();
  const isCompact = timelineDensity === "compact";
  return (
    <>
      <View style={[styles.headerRow, isCompact && styles.headerRowCompact]}>
        <View style={styles.meta}>
          {showTimestamp ? (
            <ThemedText weight="medium" style={[styles.metaText, { color: colors.textSecondary }]}>
              {time}
            </ThemedText>
          ) : null}
          {showTimestamp && showLocation ? (
            <ThemedText style={[styles.metaDot, { color: colors.textTertiary }]}>·</ThemedText>
          ) : null}
          {showLocation ? (
            <ThemedText
              style={[styles.locationText, { color: colors.textSecondary }]}
              numberOfLines={1}
            >
              {place}
            </ThemedText>
          ) : null}
        </View>

        <Feather name="more-vertical" size={16} color={colors.textTertiary} />
      </View>

      <ThemedText style={[typography.entryText, { color: colors.text }]}>{text}</ThemedText>
    </>
  );
}

const styles = StyleSheet.create({
  outerContainer: {
    height: 232,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    paddingVertical: space.md,
    paddingLeft: space.md,
    paddingRight: space.lg,
  },
  feedPreview: {
    width: "100%",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: space.xs + 2,
    minHeight: 28,
  },
  headerRowCompact: {
    marginBottom: 2,
    minHeight: 20,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: space.sm,
    gap: space.xs + 2,
  },
  metaText: {
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
  metaDot: {
    fontSize: 12,
    lineHeight: 16,
  },
  locationText: {
    fontSize: 12,
    lineHeight: 16,
    flexShrink: 1,
  },
});
