import Feather from "@expo/vector-icons/Feather";
import { useFocusEffect } from "@react-navigation/native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useState } from "react";
import { Alert, AppState, Pressable, StyleSheet, View } from "react-native";
import { SettingsGroup, SettingsRow, SettingsScreenScroll } from "@/components/settings";
import { ThemedText } from "@/components/ui/ThemedText";
import { analytics } from "@/config/analytics";
import {
  type ArchiveCounts,
  BackupLimitError,
  cancelActiveBackup,
  cancelActiveImport,
  copyBackupToDirectory,
  exportBackupArchive,
  getBackupResult,
  hasLocalContentForImport,
  type InspectBackupResult,
  importBackupArchive,
  inspectBackupArchive,
  isPhoneFolder,
  MissingBackupMediaError,
  pickBackupArchiveFile,
  pickBackupDestinationDirectory,
  setBackupResult,
  setExportController,
  setImportController,
  useBackupResult,
  useBackupStatus,
} from "@/services/backup";
import { startBackupService } from "@/services/backup/service";
import {
  measureTimelineStorage,
  type TimelineStorage,
  useEntries,
} from "@/services/entries/EntryStore";
import { SNAPSHOTS_TO_KEEP } from "@/services/googleDrive/format";
import { getDriveConfig, useDriveActivity } from "@/services/googleDrive/state";
import {
  areNotificationsOff,
  notifyBackupEnd,
  notifyBackupExportComplete,
  notifyBackupImportComplete,
  openNotificationSettings,
} from "@/services/notifications";
import { metrics, press, radius, space, tagColors, typography, useTheme } from "@/theme";
import { confirmDestructive } from "@/utils/confirm";
import { logDevWarning, reportError } from "@/utils/devLog";
import { formatBytes, formatEntryCount } from "@/utils/format";
import { formatBackupDate, restoreSubtitle, restoreWarning, StopBadge } from "./backupRows";
import { DriveBackupSection } from "./DriveBackupSection";

const IMPORT_FAILURE_MESSAGE = "Check the file, then try again.";

const STORAGE_PARTS: { key: keyof TimelineStorage; label: string }[] = [
  { key: "photo", label: "Photos" },
  { key: "video", label: "Videos" },
  { key: "audio", label: "Voice notes" },
  { key: "file", label: "Files" },
  { key: "text", label: "Entries and tags" },
];

/** Measures the timeline again each time the screen opens, a restore ends, or data is deleted. */
function useTimelineStorage(busy: boolean): {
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

/** Data & backup category screen: Google Drive backup, local backup, and storage. */
export function DataBackupSettingsScreen() {
  const { theme } = useTheme();
  const { colors } = theme;
  const { clearAll } = useEntries();
  const { isExporting, isImporting } = useBackupStatus();
  const driveRestoring = useDriveActivity().kind === "restore";
  const backupResult = useBackupResult("localBackup");
  const restoreResult = useBackupResult("localRestore");
  const storage = useTimelineStorage(isImporting || driveRestoring);
  const notificationsOff = useNotificationsOff();
  useFocusEffect(
    useCallback(() => {
      screenFocused = true;
      return () => {
        screenFocused = false;
      };
    }, [])
  );

  const handleExport = async () => {
    if (isExporting || isImporting) return;

    // 1. Pick destination folder FIRST
    let targetDir = null;
    let useShareFallback = false;
    try {
      targetDir = await pickBackupDestinationDirectory();
      if (!targetDir) return; // User cancelled
    } catch (err) {
      logDevWarning("settings:pickExportDir", err);
      useShareFallback = true;
    }

    const controller = new AbortController();
    setExportController(controller);
    const previous = getBackupResult("localBackup");
    setBackupResult("localBackup", { state: "running", at: Date.now() });

    const service = startBackupService({
      title: "Local backup",
      onStop: cancelActiveBackup,
      progress: { text: "Preparing the backup" },
    });

    let exported: File | null = null;
    try {
      const result = await exportBackupArchive({
        signal: controller.signal,
        copiesToPhone: targetDir !== null && isPhoneFolder(targetDir),
        onProgress: (processed, total, phase) => {
          service.update(
            phase === "entries"
              ? { text: "Saving your entries" }
              : {
                  text: `Saving files (${processed.toLocaleString()} of ${total.toLocaleString()})`,
                  done: processed,
                  total,
                }
          );
        },
      });

      exported = new File(result.fileUri);
      if (controller.signal.aborted) throw new Error("Backup cancelled");

      if (targetDir) {
        await copyBackupToDirectory(result.fileUri, result.filename, targetDir);
      } else if (useShareFallback) {
        const isAvailable = await Sharing.isAvailableAsync();
        if (isAvailable) {
          await Sharing.shareAsync(result.fileUri, {
            mimeType: "application/octet-stream",
            UTI: "public.archive",
          });
        } else {
          throw new Error("No storage destination available on this device.");
        }
      }

      const entryCount = result.counts.entry;
      analytics.capture("backup_exported", {
        entry_count: entryCount,
        byte_size: result.byteSize,
      });

      setBackupResult("localBackup", {
        state: "done",
        at: Date.now(),
        entries: entryCount,
        bytes: result.byteSize,
      });
      if (!isWatching()) void notifyBackupExportComplete(entryCount, result.byteSize);
    } catch (error) {
      if (controller.signal.aborted) {
        setBackupResult("localBackup", previous);
        return;
      }
      const missingMedia = error instanceof MissingBackupMediaError;
      const overLimit = error instanceof BackupLimitError;
      // The export already reported the missing media.
      if (!missingMedia && !overLimit) reportError("backup:export", error);
      analytics.capture("backup_export_failed");
      const message = missingMedia
        ? "An attached file is missing."
        : overLimit
          ? error.message
          : "Check the space in the folder, or choose another folder.";
      setBackupResult("localBackup", { state: "failed", at: Date.now(), message });
      if (!isWatching()) void notifyBackupEnd("Can’t back up", message);
    } finally {
      try {
        if (exported?.exists) exported.delete();
      } catch (error) {
        logDevWarning("settings:cleanupExportTemp", error);
      }
      setExportController(null);
      service.end();
    }
  };

  const executeImport = async (
    fileUri: string,
    counts?: ArchiveCounts,
    expectedArchiveBytes?: number
  ) => {
    const controller = new AbortController();
    setImportController(controller);
    setBackupResult("localRestore", { state: "running", at: Date.now() });

    const service = startBackupService({
      title: "Local restore",
      onStop: cancelActiveImport,
      progress: { text: "Reading the backup" },
    });

    try {
      let lastPercent = -1;
      const result = await importBackupArchive(fileUri, {
        signal: controller.signal,
        onProgress: (processedBytes, totalBytes) => {
          const percent = totalBytes > 0 ? Math.floor((processedBytes / totalBytes) * 100) : 100;
          if (percent === lastPercent) return;
          lastPercent = percent;
          service.update(
            percent < 100
              ? { text: `Reading the backup (${percent}%)`, done: percent, total: 100 }
              : { text: "Restoring your timeline", canStop: false }
          );
        },
        counts,
        expectedArchiveBytes,
      });

      const importedCount = result?.importedCount ?? counts?.entry ?? 0;
      let byteSize = expectedArchiveBytes;
      if (byteSize === undefined) {
        try {
          const temp = new File(fileUri);
          if (temp.exists) byteSize = temp.size;
        } catch {
          // ignore
        }
      }

      analytics.capture("backup_imported", {
        entry_count: importedCount,
        byte_size: byteSize ?? null,
      });

      setBackupResult("localRestore", { state: "done", at: Date.now(), entries: importedCount });
      if (!isWatching()) void notifyBackupImportComplete(importedCount);
    } catch (error) {
      if (controller.signal.aborted) {
        analytics.capture("backup_import_cancelled", {
          byte_size: expectedArchiveBytes ?? null,
        });
        setBackupResult("localRestore", { state: "stopped" });
        return;
      }
      const overLimit = error instanceof BackupLimitError;
      if (!overLimit) reportError("backup:import", error);
      let byteSize = expectedArchiveBytes;
      if (byteSize === undefined) {
        try {
          const temp = new File(fileUri);
          if (temp.exists) byteSize = temp.size;
        } catch {
          // ignore
        }
      }
      analytics.capture("backup_import_failed", {
        byte_size: byteSize ?? null,
      });
      const message = overLimit ? error.message : IMPORT_FAILURE_MESSAGE;
      setBackupResult("localRestore", { state: "failed", at: Date.now(), message });
      if (!isWatching())
        void notifyBackupEnd("Can’t restore", `${message} Your timeline did not change.`);
    } finally {
      setImportController(null);
      service.end();
      try {
        const tempFile = new File(fileUri);
        if (tempFile.exists && tempFile.uri.includes(Paths.cache.uri)) {
          tempFile.delete();
        }
      } catch (cleanupErr) {
        logDevWarning("settings:cleanupImportTemp", cleanupErr);
      }
    }
  };

  const handleImport = async () => {
    if (isImporting || isExporting || driveRestoring) return;
    // The person saw the failure and tries again.
    if (restoreResult?.state === "failed") setBackupResult("localRestore", undefined);

    let fileUri: string | null = null;
    try {
      fileUri = await pickBackupArchiveFile();
    } catch (_error) {
      Alert.alert(
        "Can’t open the file",
        "Choose another backup file, or free up storage on this phone."
      );
      return;
    }

    if (!fileUri) return;

    let preview: InspectBackupResult;
    try {
      preview = await inspectBackupArchive(fileUri);
    } catch (error) {
      reportError("backup:inspect", error);
      let byteSize: number | undefined;
      try {
        const temp = new File(fileUri);
        if (temp.exists) byteSize = temp.size;
      } catch {
        // ignore
      }
      analytics.capture("backup_inspect_failed", { byte_size: byteSize ?? null });
      Alert.alert("Can’t open the backup", "Choose another backup file.");
      try {
        new File(fileUri).delete();
      } catch {
        // ignore
      }
      return;
    }

    const dateStr = new Date(preview.createdAt).toLocaleDateString(undefined, {
      dateStyle: "medium",
    });
    const startImport = () => void executeImport(fileUri, preview.counts, preview.archiveBytes);
    const cancelImport = () => {
      try {
        new File(fileUri).delete();
      } catch {
        // ignore
      }
    };
    const alreadyHasContent = await hasLocalContentForImport();
    Alert.alert(
      "Restore this backup?",
      `${formatEntryCount(preview.counts.entry)} from ${dateStr}. ${restoreWarning(alreadyHasContent)}`,
      [
        { text: "Cancel", style: "cancel", onPress: cancelImport },
        {
          text: "Restore",
          style: alreadyHasContent ? "destructive" : "default",
          onPress: startImport,
        },
      ]
    );
  };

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

      <DriveBackupSection isWatching={isWatching} />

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
            if (!isExporting) void handleExport();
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
            if (!isImporting) void handleImport();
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

/** One bar split by content type, with a legend. Parts that use no space are left out. */
function StorageUsage({ usage }: { usage: TimelineStorage | null }) {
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
  deleteBtn: {
    paddingBottom: space.sm,
  },
});
