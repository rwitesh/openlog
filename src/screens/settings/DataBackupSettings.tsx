import { useFocusEffect } from "@react-navigation/native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";

import { analytics } from "@/config/analytics";
import { measureTimelineStorage, type TimelineStorage, useEntries } from "@/modules/entry";
import { tagColors } from "@/modules/entry/utils/TagColors";
import {
  confirmDestructive,
  SettingsGroup,
  SettingsRow,
  SettingsScreenScroll,
} from "@/modules/settings";
import {
  type ArchiveCounts,
  cancelActiveBackup,
  cancelActiveImport,
  copyBackupToDirectory,
  exportBackupArchive,
  hasLocalContentForImport,
  type InspectBackupResult,
  importBackupArchive,
  inspectBackupArchive,
  MissingBackupMediaError,
  pickBackupArchiveFile,
  pickBackupDestinationDirectory,
  setExportController,
  setImportController,
  useBackupStatus,
} from "@/services/backup";
import { getDriveConfig } from "@/services/googleDrive/state";
import {
  dismissBackupProgressNotification,
  notifyBackupError,
  notifyBackupExportComplete,
  notifyBackupImportComplete,
  notifyBackupProgress,
} from "@/services/notifications";
import { ThemedText } from "@/shared/components/ThemedText";
import { logDevWarning, reportError } from "@/shared/utils";
import { formatBytes } from "@/shared/utils/appInfo";
import { press, radius, space, typography, useTheme } from "@/theme";
import { DriveBackupSection } from "./DriveBackupSection";

const IMPORT_FAILURE_MESSAGE =
  "Your timeline did not change. Check the file and your storage, then try again.";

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

/** Data & backup category screen: Google Drive backup, local backup, and storage. */
export function DataBackupSettingsScreen() {
  const { theme } = useTheme();
  const { colors } = theme;
  const { clearAll } = useEntries();
  const { isExporting, isImporting } = useBackupStatus();
  const storage = useTimelineStorage(isImporting);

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

    void notifyBackupProgress("Saving the backup", "Preparing the backup");

    try {
      const result = await exportBackupArchive({
        signal: controller.signal,
        onProgress: (processed, total, phase) => {
          const isEntriesPhase = phase === "entries";
          const step = isEntriesPhase ? 1 : 10;
          if (processed % step !== 0 && processed !== total) return;
          const body = isEntriesPhase
            ? "Saving your entries"
            : `Saving files (${processed.toLocaleString()} of ${total.toLocaleString()})`;
          void notifyBackupProgress("Saving the backup", body);
        },
      });

      if (controller.signal.aborted) return;

      if (targetDir) {
        try {
          await copyBackupToDirectory(result.fileUri, result.filename, targetDir);
        } catch (copyErr) {
          reportError("backup:copyToDirectory", copyErr);
          const isAvailable = await Sharing.isAvailableAsync();
          if (isAvailable) {
            await Sharing.shareAsync(result.fileUri, {
              mimeType: "application/octet-stream",
              UTI: "public.archive",
            });
            try {
              new File(result.fileUri).delete();
            } catch {
              // ignore
            }
          } else {
            throw copyErr;
          }
        }
      } else if (useShareFallback) {
        const isAvailable = await Sharing.isAvailableAsync();
        if (isAvailable) {
          await Sharing.shareAsync(result.fileUri, {
            mimeType: "application/octet-stream",
            UTI: "public.archive",
          });
          try {
            new File(result.fileUri).delete();
          } catch {
            // ignore
          }
        } else {
          throw new Error("No storage destination available on this device.");
        }
      }

      const entryCount = result.counts.entry;
      analytics.capture("backup_exported", {
        entry_count: entryCount,
        byte_size: result.byteSize,
      });

      void notifyBackupExportComplete(entryCount, result.byteSize);

      Alert.alert(
        "Backup saved",
        `${entryCount.toLocaleString()} ${entryCount === 1 ? "entry" : "entries"} saved.`,
        [{ text: "Done" }]
      );
    } catch (error) {
      if (controller.signal.aborted) {
        void dismissBackupProgressNotification();
        return;
      }
      const missingMedia = error instanceof MissingBackupMediaError;
      // The export already reported the missing media.
      if (!missingMedia) reportError("backup:export", error);
      analytics.capture("backup_export_failed");
      const message = missingMedia ? error.message : "Check your storage, then try again.";
      void notifyBackupError("Can’t back up", message);
      Alert.alert("Can’t back up", message);
    } finally {
      setExportController(null);
    }
  };

  const handleCancelExport = () => {
    cancelActiveBackup();
    void dismissBackupProgressNotification();
  };

  const executeImport = async (
    fileUri: string,
    counts?: ArchiveCounts,
    uncompressedBytes?: number,
    expectedArchiveBytes?: number
  ) => {
    const controller = new AbortController();
    setImportController(controller);

    void notifyBackupProgress("Restoring the backup", "Reading the backup");

    try {
      let lastPercent = -1;
      const result = await importBackupArchive(fileUri, {
        signal: controller.signal,
        onProgress: (processedBytes, totalBytes) => {
          const percent = totalBytes > 0 ? Math.floor((processedBytes / totalBytes) * 100) : 100;
          if (percent === lastPercent) return;
          lastPercent = percent;
          void notifyBackupProgress("Restoring the backup", `Reading the backup (${percent}%)`);
        },
        counts,
        uncompressedBytes,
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

      void dismissBackupProgressNotification();
      void notifyBackupImportComplete(importedCount);

      Alert.alert(
        "Restore complete",
        `${importedCount.toLocaleString()} ${importedCount === 1 ? "entry" : "entries"} restored.`,
        [{ text: "Done" }]
      );
    } catch (error) {
      if (controller.signal.aborted) {
        analytics.capture("backup_import_cancelled", {
          byte_size: expectedArchiveBytes ?? null,
        });
        void dismissBackupProgressNotification();
        Alert.alert("Restore stopped", "Your timeline did not change.");
        return;
      }
      reportError("backup:import", error);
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
      const message = IMPORT_FAILURE_MESSAGE;
      void notifyBackupError("Can’t restore", message);
      Alert.alert("Can’t restore", message);
    } finally {
      setImportController(null);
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
    if (isImporting || isExporting) return;

    let fileUri: string | null = null;
    try {
      fileUri = await pickBackupArchiveFile();
    } catch (_error) {
      Alert.alert("Can’t open the file", "Choose another backup file.");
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
      Alert.alert(
        "Can’t open the backup",
        "This file is damaged or incomplete. Choose another backup file."
      );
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
    const entryLabel = `${preview.counts.entry.toLocaleString()} ${preview.counts.entry === 1 ? "entry" : "entries"}`;
    const startImport = () =>
      void executeImport(fileUri, preview.counts, preview.uncompressedBytes, preview.archiveBytes);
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
      alreadyHasContent
        ? `${entryLabel} from ${dateStr}.\n\nIt replaces your current timeline. You can’t undo this.`
        : `${entryLabel} from ${dateStr}.`,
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

  const handleCancelImport = () => {
    cancelActiveImport();
    void dismissBackupProgressNotification();
  };

  const confirmDeleteTimeline = () =>
    confirmDestructive(
      "Delete timeline data?",
      `This deletes all entries, tags, photos, videos, voice notes, and files on this phone. You can’t undo this.\n\n${
        getDriveConfig().enabled
          ? "Your backups stay, but OpenLog keeps only the last 7 on Google Drive. New backups replace the old ones."
          : "Your backups stay."
      }`,
      "Delete",
      async () => {
        await clearAll();
        storage.refresh();
      }
    );

  return (
    <SettingsScreenScroll>
      <DriveBackupSection />

      <SettingsGroup label="LOCAL BACKUP">
        <SettingsRow
          icon="upload"
          title="Save a local backup"
          subtitle={
            isExporting ? "Saving the backup" : "Saves a backup file to a folder you choose"
          }
          badge={
            isExporting ? (
              <View style={styles.inFlightRow}>
                <ActivityIndicator size="small" color={colors.marker} />
                <Pressable
                  onPress={handleCancelExport}
                  hitSlop={8}
                  style={({ pressed }) => [styles.cancelBtn, pressed && press]}
                  accessibilityRole="button"
                  accessibilityLabel="Stop backup"
                >
                  <ThemedText
                    style={[typography.caption, { color: colors.destructive, fontWeight: "600" }]}
                  >
                    Stop
                  </ThemedText>
                </Pressable>
              </View>
            ) : undefined
          }
          showChevron={!isExporting}
          onPress={() => {
            if (!isExporting) void handleExport();
          }}
        />

        <SettingsRow
          icon="download"
          title="Restore a local backup"
          subtitle={isImporting ? "Restoring the backup" : "Opens a backup file"}
          badge={
            isImporting ? (
              <View style={styles.inFlightRow}>
                <ActivityIndicator size="small" color={colors.marker} />
                <Pressable
                  onPress={handleCancelImport}
                  hitSlop={8}
                  style={({ pressed }) => [styles.cancelBtn, pressed && press]}
                  accessibilityRole="button"
                  accessibilityLabel="Stop restore"
                >
                  <ThemedText
                    style={[typography.caption, { color: colors.destructive, fontWeight: "600" }]}
                  >
                    Stop
                  </ThemedText>
                </Pressable>
              </View>
            ) : undefined
          }
          showChevron={!isImporting}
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
