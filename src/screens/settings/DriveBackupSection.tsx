import { ActivityIndicator } from "react-native";
import { SettingsGroup, SettingsRow, ToggleRow } from "@/components/settings";
import { PlusTag } from "@/components/ui/PlusTag";
import { useBackupResult } from "@/services/backup/utils/status";
import { cancelDriveBackup } from "@/services/googleDrive/backup";
import { getDriveBackupAvailability } from "@/services/googleDrive/drive";
import { driveActivityText } from "@/services/googleDrive/progress";
import { cancelDriveRestore } from "@/services/googleDrive/restore";
import {
  updateDriveConfig,
  useDriveActivity,
  useDriveBackupConfig,
} from "@/services/googleDrive/state";
import { usePlusStatus } from "@/services/purchases/purchases";
import { useTheme } from "@/theme";
import { formatBytes } from "@/utils/format";
import { formatBackupDate, restoreSubtitle, StopBadge } from "./backupRows";
import { AUTOMATIC_LABELS } from "./DriveBackupPickers";
import { DriveBackupSheets } from "./DriveBackupSheets";
import { backUpNow, turnOff } from "./driveBackupActions";
import { useDriveBackupFlow } from "./useDriveBackupFlow";

/** The Google Drive group of the Data & backup screen, with its setup and restore sheets. */
export function DriveBackupSection({
  isWatching,
}: {
  /** False when the person left the screen, so the result of a run needs a notification. */
  isWatching: () => boolean;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  const config = useDriveBackupConfig();
  const activity = useDriveActivity();
  const restoreResult = useBackupResult("driveRestore");
  const plusStatus = usePlusStatus();
  const drive = useDriveBackupFlow(isWatching);
  const { connecting, lapsed } = drive;
  const backupOn = config.enabled && !lapsed;
  const availability = getDriveBackupAvailability();
  const running = activity.kind !== "idle";
  const progress = driveActivityText(activity);

  if (availability !== "available") {
    return (
      <SettingsGroup label="DRIVE">
        <SettingsRow
          icon="cloud-off"
          title="Google Drive backup"
          subtitle="Not available on this device"
          showChevron={false}
          onPress={() => undefined}
        />
      </SettingsGroup>
    );
  }

  const statusLine = (() => {
    if (config.lastError) return `Backup failed. ${config.lastError.message}`;
    if (!config.lastBackup) return "No backup yet";
    return `Last backup ${formatBackupDate(config.lastBackup.at)} · ${formatBytes(config.lastBackup.bytes)}`;
  })();

  const turnOnAgain =
    restoreResult?.state === "done" && restoreResult.driveBackupOff && !config.enabled;
  // While backup is off, the row shows only a restore that runs or that needs the person.
  const showRestore =
    backupOn ||
    activity.kind === "restore" ||
    connecting === "restore" ||
    restoreResult?.state === "failed" ||
    turnOnAgain;

  const spinner = <ActivityIndicator size="small" color={colors.marker} />;
  const backupBadge =
    activity.kind === "backup" ? (
      <StopBadge label="Stop backup" onStop={cancelDriveBackup} />
    ) : undefined;
  const restoreBadge =
    activity.kind !== "restore" ? (
      connecting === "restore" ? (
        spinner
      ) : undefined
    ) : activity.phase === "restoring" ? (
      spinner
    ) : (
      <StopBadge label="Stop restore" onStop={cancelDriveRestore} />
    );

  return (
    <>
      <SettingsGroup label="DRIVE">
        <ToggleRow
          label="Google Drive backup"
          subtitle={
            connecting === "setup"
              ? "Connecting to Google"
              : backupOn
                ? undefined
                : lapsed
                  ? "Stopped. Get OpenLog+ to back up again."
                  : "Back up this phone, or restore an earlier backup"
          }
          value={backupOn}
          // "unknown" hides the diamond, so it never flashes for people with OpenLog+.
          badge={plusStatus === "inactive" ? <PlusTag /> : undefined}
          disabled={running || connecting !== null}
          onValueChange={(on) => (on ? void drive.turnOn() : turnOff())}
        />
        {backupOn ? (
          <>
            <SettingsRow
              icon="cloud"
              title="Back up now"
              subtitle={activity.kind === "backup" && progress ? progress : statusLine}
              subtitleIsError={activity.kind !== "backup" && config.lastError !== null}
              badge={backupBadge}
              showChevron={false}
              onPress={() => {
                if (!running && !connecting) void backUpNow(isWatching);
              }}
            />
            <SettingsRow
              icon="user"
              title="Google account"
              subtitle={config.accountEmail ?? "Not connected"}
              showChevron={!running && !connecting}
              onPress={() => void drive.chooseAccount("switch", config.accountEmail)}
            />
          </>
        ) : null}
        {showRestore ? (
          <SettingsRow
            icon="rotate-ccw"
            title="Restore"
            subtitle={
              activity.kind === "restore" && progress
                ? progress
                : connecting === "restore"
                  ? "Connecting to Google"
                  : turnOnAgain
                    ? "Restored. Turn on Google Drive backup again."
                    : restoreSubtitle(restoreResult, "Choose a backup")
            }
            subtitleIsError={restoreResult?.state === "failed" && connecting !== "restore"}
            badge={restoreBadge}
            showChevron={!running && !connecting}
            onPress={() => {
              if (running || connecting) return;
              void drive.openRestore();
            }}
          />
        ) : null}
        {backupOn ? (
          <SettingsRow
            icon="clock"
            title="Automatic backup"
            subtitle={AUTOMATIC_LABELS[config.automatic]}
            onPress={() => drive.setFlow({ step: "automatic" })}
          />
        ) : null}
        {backupOn ? (
          <>
            <ToggleRow
              label="Encrypt with a password"
              subtitle={connecting === "encryption" ? "Making a new backup" : undefined}
              value={config.encrypted}
              disabled={running || connecting !== null}
              onValueChange={(encrypt) => void drive.changeEncryption(encrypt)}
            />
            <ToggleRow
              label="Back up on Wi-Fi only"
              subtitle="Applies to every backup"
              value={config.wifiOnly}
              onValueChange={(wifiOnly) => updateDriveConfig({ wifiOnly })}
            />
          </>
        ) : null}
      </SettingsGroup>

      <DriveBackupSheets drive={drive} isWatching={isWatching} />
    </>
  );
}
