import Feather from "@expo/vector-icons/Feather";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useState } from "react";
import { AppState, Pressable, StyleSheet } from "react-native";
import { SettingsGroup, SettingsRow, SettingsScreenScroll } from "@/components/settings";
import { ThemedText } from "@/components/ui/ThemedText";
import {
  cancelActiveBackup,
  cancelActiveImport,
  useBackupResult,
  useBackupStatus,
} from "@/services/backup";
import { clearAll } from "@/services/entries/EntryStore";
import { SNAPSHOTS_TO_KEEP } from "@/services/googleDrive/format";
import { getDriveConfig, useDriveActivity } from "@/services/googleDrive/state";
import { areNotificationsOff, openNotificationSettings } from "@/services/notifications";
import { usePlusVisible } from "@/services/purchases/purchases";
import { metrics, press, space, typography, useTheme } from "@/theme";
import { confirmDestructive } from "@/utils/confirm";
import { formatBytes } from "@/utils/format";
import { formatBackupDate, restoreSubtitle, StopBadge } from "./backupRows";
import { DriveBackupSection } from "./DriveBackupSection";
import { exportLocalBackup, importLocalBackup } from "./localBackup";
import { StorageUsage, useTimelineStorage } from "./StorageUsage";

/** Checks again when the person comes back from the phone settings. */
function useNotificationsOff(): boolean {
  const [off, setOff] = useState(false);
  useFocusEffect(
    useCallback(() => {
      const refresh = () => void areNotificationsOff().then(setOff);
      refresh();
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") refresh();
      });
      return () => subscription.remove();
    }, [])
  );
  return off;
}

// A run outlives the screen that started it, so this is not state of one screen.
let screenFocused = false;

/** True while the person can see a result in its row. Otherwise, it needs a notification. */
function isWatching(): boolean {
  return screenFocused && AppState.currentState === "active";
}

/** Data & backup category screen: Google Drive backup (OpenLog+), local backup, and storage. */
export function DataBackupSettingsScreen() {
  const { theme } = useTheme();
  const { colors } = theme;
  const { isExporting, isImporting } = useBackupStatus();
  const driveRestoring = useDriveActivity().kind === "restore";
  const backupResult = useBackupResult("localBackup");
  const restoreResult = useBackupResult("localRestore");
  const storage = useTimelineStorage(isImporting || driveRestoring);
  const notificationsOff = useNotificationsOff();
  const plusVisible = usePlusVisible();
  useFocusEffect(
    useCallback(() => {
      screenFocused = true;
      return () => {
        screenFocused = false;
      };
    }, [])
  );

  const confirmDeleteTimeline = () =>
    confirmDestructive({
      title: "Delete timeline data?",
      message: `This deletes your whole timeline on this phone. You can’t undo this.\n\n${
        getDriveConfig().enabled
          ? `Your backups stay, but OpenLog keeps only the last ${SNAPSHOTS_TO_KEEP} on Google Drive. New backups replace the old ones.`
          : "Your backups stay."
      }`,
      confirmLabel: "Delete",
      onConfirm: async () => {
        await clearAll();
        storage.refresh();
      },
    });

  return (
    <SettingsScreenScroll>
      {notificationsOff ? (
        <Pressable
          onPress={() => void openNotificationSettings()}
          hitSlop={space.sm}
          style={({ pressed }) => [styles.notificationNote, pressed && press]}
          accessibilityRole="button"
          accessibilityHint="Opens the phone settings"
        >
          <Feather name="bell-off" size={metrics.iconSm} color={colors.destructive} />
          <ThemedText
            style={[typography.caption, styles.notificationText, { color: colors.destructive }]}
          >
            Notifications are off. Tap to turn them on.
          </ThemedText>
        </Pressable>
      ) : null}

      {plusVisible ? <DriveBackupSection isWatching={isWatching} /> : null}

      <SettingsGroup label="LOCAL BACKUP">
        <SettingsRow
          icon="upload"
          title="Export"
          subtitle={
            isExporting
              ? "Saving the backup"
              : backupResult?.state === "done"
                ? `Last backup ${formatBackupDate(backupResult.at)} · ${formatBytes(backupResult.bytes ?? 0)}`
                : backupResult?.state === "failed"
                  ? `Backup failed. ${backupResult.message}`
                  : "Saves a backup file to a folder you choose"
          }
          subtitleIsError={!isExporting && backupResult?.state === "failed"}
          badge={
            isExporting ? <StopBadge label="Stop backup" onStop={cancelActiveBackup} /> : undefined
          }
          showChevron={!isExporting}
          onPress={() => {
            if (!isExporting) void exportLocalBackup(isWatching);
          }}
        />

        <SettingsRow
          icon="download"
          title="Import"
          subtitle={
            isImporting
              ? "Restoring the backup"
              : restoreSubtitle(restoreResult, "Restores your timeline from a backup file")
          }
          subtitleIsError={!isImporting && restoreResult?.state === "failed"}
          badge={
            isImporting ? <StopBadge label="Stop restore" onStop={cancelActiveImport} /> : undefined
          }
          showChevron={!isImporting && !driveRestoring}
          onPress={() => {
            if (!isImporting) void importLocalBackup(isWatching);
          }}
        />
      </SettingsGroup>

      <SettingsGroup label="STORAGE">
        <StorageUsage usage={storage.usage} />
        <Pressable
          onPress={confirmDeleteTimeline}
          hitSlop={{ top: space.sm }}
          style={({ pressed }) => [styles.deleteBtn, pressed && press]}
          accessibilityRole="button"
          accessibilityHint="Deletes all entries, tags, and attachments on this phone"
        >
          <ThemedText style={[typography.settingLabel, { color: colors.destructive }]}>
            Delete timeline data
          </ThemedText>
        </Pressable>
      </SettingsGroup>
    </SettingsScreenScroll>
  );
}

const styles = StyleSheet.create({
  notificationNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginHorizontal: space.xl,
    marginBottom: space.lg,
  },
  notificationText: {
    flexShrink: 1,
  },
  deleteBtn: {
    paddingBottom: space.sm,
  },
});
