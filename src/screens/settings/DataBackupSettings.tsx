import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";

import { analytics } from "@/config/analytics";
import { useEntries } from "@/modules/entry";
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
import {
  dismissBackupProgressNotification,
  notifyBackupError,
  notifyBackupExportComplete,
  notifyBackupImportComplete,
  notifyBackupProgress,
} from "@/services/notifications";
import { ThemedText } from "@/shared/components/ThemedText";
import { logDevWarning, reportError } from "@/shared/utils";
import { press, space, typography, useTheme } from "@/theme";
import { DriveBackupSection } from "./DriveBackupSection";

const IMPORT_FAILURE_MESSAGE =
  "Import couldn’t complete, and your current timeline was not changed. Check the backup file and available storage, then try again.";

/** Data & backup category screen: Google Drive backup, backup files, and storage management. */
export function DataBackupSettingsScreen() {
  const { theme } = useTheme();
  const { colors } = theme;
  const { clearAll } = useEntries();
  const { isExporting, isImporting } = useBackupStatus();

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

    void notifyBackupProgress("Saving backup", "Preparing your backup");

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
          void notifyBackupProgress("Saving backup", body);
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
      const message = missingMedia
        ? error.message
        : "Couldn’t save your backup. Check your storage and try again.";
      void notifyBackupError("Backup failed", message);
      Alert.alert("Backup failed", message);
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

    void notifyBackupProgress("Importing backup", "Extracting files...");

    try {
      let lastPercent = -1;
      const result = await importBackupArchive(fileUri, {
        signal: controller.signal,
        onProgress: (processedBytes, totalBytes) => {
          const percent = totalBytes > 0 ? Math.floor((processedBytes / totalBytes) * 100) : 100;
          if (percent === lastPercent) return;
          lastPercent = percent;
          void notifyBackupProgress("Importing backup", `Extracting files (${percent}%)`);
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
        "Import complete",
        `${importedCount.toLocaleString()} ${importedCount === 1 ? "entry" : "entries"} imported.`,
        [{ text: "Done" }]
      );
    } catch (error) {
      if (controller.signal.aborted) {
        analytics.capture("backup_import_cancelled", {
          byte_size: expectedArchiveBytes ?? null,
        });
        void dismissBackupProgressNotification();
        Alert.alert("Import cancelled", "Import did not complete.");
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
      void notifyBackupError("Import failed", message);
      Alert.alert("Can’t import backup", message);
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
      Alert.alert("Couldn’t open file", "Unable to read the selected file.");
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
        "Can’t open backup",
        "This backup file appears to be corrupted or incomplete. Select a different backup file."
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
      "Import backup?",
      alreadyHasContent
        ? `${entryLabel} from ${dateStr}.\n\nImporting will permanently delete your current entries and media, then add the backup. This cannot be undone.`
        : `${entryLabel} from ${dateStr}.`,
      [
        { text: "Cancel", style: "cancel", onPress: cancelImport },
        {
          text: "Import",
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

  const confirmDeleteEntries = () =>
    confirmDestructive(
      "Delete all entries?",
      "This permanently removes every entry and its attached media. This cannot be undone.",
      "Delete",
      clearAll
    );

  return (
    <SettingsScreenScroll>
      <DriveBackupSection />

      <SettingsGroup label="DATA BACKUP">
        <SettingsRow
          icon="upload"
          title="Export"
          subtitle={isExporting ? "Saving your backup" : "Save your timeline to a backup file"}
          badge={
            isExporting ? (
              <View style={styles.inFlightRow}>
                <ActivityIndicator size="small" color={colors.marker} />
                <Pressable
                  onPress={handleCancelExport}
                  hitSlop={8}
                  style={({ pressed }) => [styles.cancelBtn, pressed && press]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel export"
                >
                  <ThemedText
                    style={[typography.caption, { color: colors.destructive, fontWeight: "600" }]}
                  >
                    Cancel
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
          title="Import"
          subtitle={
            isImporting ? "Importing backup" : "Replace your current timeline with a backup"
          }
          badge={
            isImporting ? (
              <View style={styles.inFlightRow}>
                <ActivityIndicator size="small" color={colors.marker} />
                <Pressable
                  onPress={handleCancelImport}
                  hitSlop={8}
                  style={({ pressed }) => [styles.cancelBtn, pressed && press]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel import"
                >
                  <ThemedText
                    style={[typography.caption, { color: colors.destructive, fontWeight: "600" }]}
                  >
                    Cancel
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
        <Pressable
          onPress={confirmDeleteEntries}
          style={({ pressed }) => [styles.deleteBtn, pressed && press]}
          accessibilityRole="button"
          accessibilityLabel="Delete all entries permanently"
        >
          <ThemedText style={[typography.settingLabel, { color: colors.destructive }]}>
            Delete all entries
          </ThemedText>
        </Pressable>
      </SettingsGroup>
    </SettingsScreenScroll>
  );
}

const styles = StyleSheet.create({
  deleteBtn: {
    paddingVertical: space.sm,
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
