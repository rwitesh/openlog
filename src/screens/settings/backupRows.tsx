import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/ui";
import type { BackupResult } from "@/services/backup/utils/status";
import { press, space, typography, useTheme } from "@/theme";
import { formatEntryCount } from "@/utils/format";

/** When a backup was made, as the backup rows show it. */
export function formatBackupDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** The subtitle of a restore row that does not run. */
export function restoreSubtitle(result: BackupResult | undefined, fallback: string): string {
  if (result?.state === "failed") return `Restore failed. ${result.message}`;
  if (result?.state === "stopped") return "Stopped. Your timeline did not change.";
  if (result?.state !== "done") return fallback;
  return `Restored ${formatEntryCount(result.entries)} · ${formatBackupDate(result.at)}`;
}

/** Tells the person, before a restore, what happens to the timeline on this phone. */
export function restoreWarning(replaces: boolean): string {
  return replaces
    ? "It replaces your current timeline and anything you add before it finishes. You can’t undo this."
    : "It replaces anything you add before it finishes.";
}

/** The badge of a row while its backup or restore runs. */
export function StopBadge({ label, onStop }: { label: string; onStop: () => void }) {
  const { colors } = useTheme().theme;
  return (
    <View style={styles.inFlightRow}>
      <ActivityIndicator size="small" color={colors.marker} />
      <Pressable
        onPress={onStop}
        hitSlop={8}
        style={({ pressed }) => [styles.cancelBtn, pressed && press]}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <ThemedText style={[typography.caption, { color: colors.destructive, fontWeight: "600" }]}>
          Stop
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  inFlightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  cancelBtn: {
    paddingHorizontal: space.xs,
    paddingVertical: 2,
  },
});
