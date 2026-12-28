import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/ui/ThemedText";
import { measureTimelineStorage, type TimelineStorage } from "@/services/entries/EntryStore";
import { radius, space, tagColors, typography, useTheme } from "@/theme";
import { reportError } from "@/utils/devLog";
import { formatBytes } from "@/utils/format";

const STORAGE_PARTS: { key: keyof TimelineStorage; label: string }[] = [
  { key: "photo", label: "Photos" },
  { key: "video", label: "Videos" },
  { key: "audio", label: "Voice notes" },
  { key: "file", label: "Files" },
  { key: "text", label: "Entries and tags" },
];

/** Measures the timeline again each time the screen opens, a restore ends, or data is deleted. */
export function useTimelineStorage(busy: boolean): {
  usage: TimelineStorage | null;
  refresh: () => void;
} {
  const [usage, setUsage] = useState<TimelineStorage | null>(null);
  const refresh = useCallback(() => {
    measureTimelineStorage()
      .then(setUsage)
      .catch((error) => reportError("settings:measureStorage", error));
  }, []);
  useFocusEffect(refresh);
  useEffect(() => {
    if (!busy) refresh();
  }, [busy, refresh]);
  return { usage, refresh };
}

/** One bar split by content type, with a legend. Parts that use no space are left out. */
export function StorageUsage({ usage }: { usage: TimelineStorage | null }) {
  const { theme, isDark } = useTheme();
  const { colors } = theme;
  const partColor: Record<keyof TimelineStorage, string> = {
    photo: tagColors("amber", isDark).foreground,
    video: tagColors("violet", isDark).foreground,
    audio: tagColors("teal", isDark).foreground,
    file: tagColors("sage", isDark).foreground,
    text: colors.marker,
  };
  const total = usage ? STORAGE_PARTS.reduce((sum, { key }) => sum + usage[key], 0) : 0;
  const parts = usage ? STORAGE_PARTS.filter(({ key }) => usage[key] > 0) : [];

  return (
    <View
      style={[
        styles.storage,
        { backgroundColor: colors.surfaceMuted, borderColor: colors.separator },
      ]}
      accessible
      accessibilityLabel={
        usage
          ? `The timeline uses ${formatBytes(total)}. ${parts.map(({ key, label }) => `${label}: ${formatBytes(usage[key])}`).join(", ")}`
          : "Measuring storage"
      }
    >
      <View style={styles.storageHeader}>
        <ThemedText style={[typography.settingLabel, { color: colors.text }]}>
          Used on this phone
        </ThemedText>
        <ThemedText weight="semibold" style={[typography.settingLabel, { color: colors.text }]}>
          {usage ? formatBytes(total) : "—"}
        </ThemedText>
      </View>
      <View style={[styles.bar, { backgroundColor: colors.line }]}>
        {parts.map(({ key }) => (
          <View
            key={key}
            style={{ flex: usage ? usage[key] : 0, backgroundColor: partColor[key] }}
          />
        ))}
      </View>
      <View style={styles.legend}>
        {parts.map(({ key, label }) => (
          <View key={key} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: partColor[key] }]} />
            <ThemedText
              numberOfLines={1}
              style={[typography.caption, { color: colors.textSecondary }]}
            >
              {`${label} · ${usage ? formatBytes(usage[key]) : ""}`}
            </ThemedText>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  storage: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  storageHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  bar: {
    flexDirection: "row",
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
    gap: 2,
  },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: space.lg,
    rowGap: space.xs,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    gap: space.xs,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
