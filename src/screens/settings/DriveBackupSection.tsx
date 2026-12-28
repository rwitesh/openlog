import Feather from "@expo/vector-icons/Feather";
import * as Clipboard from "expo-clipboard";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";

import { SettingsGroup, SettingsRow, ToggleRow } from "@/modules/settings";
import { hasLocalContentForImport, hasTimelineEntries } from "@/services/backup/import";
import {
  type BackupResult,
  getBackupResult,
  setBackupResult,
  useBackupResult,
} from "@/services/backup/utils/status";
import { syncDriveBackupSchedule } from "@/services/googleDrive/background";
import {
  cancelDriveBackup,
  connectForDriveBackup,
  continueDriveBackup,
  driveNetworkProblem,
  runDriveBackup,
  startNewDriveBackup,
  turnOffDriveBackup,
} from "@/services/googleDrive/backup";
import {
  chooseDriveAccount,
  DriveBackupError,
  type DriveFile,
  type DriveSession,
  getDriveBackupAvailability,
  listDriveAccounts,
} from "@/services/googleDrive/drive";
import {
  fromBase64,
  KnownDriveError,
  SNAPSHOTS_TO_KEEP,
  WrongBackupSecretError,
} from "@/services/googleDrive/format";
import { driveActivityText } from "@/services/googleDrive/progress";
import {
  cancelDriveRestore,
  type DriveBackupListing,
  restoreFromDrive,
  unlockDriveBackup,
} from "@/services/googleDrive/restore";
import {
  type AutomaticBackup,
  loadDataKey,
  updateDriveConfig,
  useDriveActivity,
  useDriveBackupConfig,
} from "@/services/googleDrive/state";
import { notifyBackupError, notifyBackupImportComplete } from "@/services/notifications";
import { openPaywall } from "@/services/purchases/plusActions";
import { usePlusStatus } from "@/services/purchases/purchases";
import { Sheet, SheetActions, SheetTitle, ThemedText } from "@/shared/components";
import { PlusTag } from "@/shared/components/PlusTag";
import { confirmDestructive } from "@/shared/utils/confirm";
import { reportError } from "@/shared/utils/devLog";
import { formatBytes, formatEntryCount } from "@/shared/utils/format";
import {
  FONT_SIZE,
  fontFamily,
  metrics,
  press,
  radius,
  space,
  typography,
  useTheme,
} from "@/theme";

const MIN_PASSWORD_LENGTH = 8;

const AUTOMATIC_LABELS: Record<AutomaticBackup, string> = {
  daily: "Daily",
  weekly: "Weekly",
  off: "Off",
};

/** What happens after the person picks a Google account. */
type AccountPurpose = "setup" | "restore" | "switch";

const ACCOUNT_PURPOSE_TEXT: Record<AccountPurpose, string> = {
  setup: "OpenLog backs up to the Google Drive of this account, or restores a backup from it.",
  restore: "OpenLog looks for a backup in the Google Drive of this account.",
  switch: "OpenLog saves future backups in the Google Drive of this account.",
};

type Flow =
  | { step: "idle" }
  | { step: "account"; purpose: AccountPurpose; accounts: string[]; selected: string | null }
  | {
      step: "found";
      session: DriveSession;
      listing: DriveBackupListing;
      emptyTimeline: boolean;
    }
  | { step: "setup"; session: DriveSession; change: boolean }
  | { step: "recovery"; code: string }
  | { step: "automatic" }
  | { step: "pick"; session: DriveSession; listing: DriveBackupListing }
  | {
      step: "unlock";
      session: DriveSession;
      listing: DriveBackupListing;
      /** The snapshot to restore, or null to continue backing up to this backup. */
      snapshot: DriveFile | null;
    };

export function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** The subtitle of a restore row that does not run. */
export function restoreSubtitle(result: BackupResult | undefined, fallback: string): string {
  if (result?.state === "failed") return `Restore failed. ${result.message}`;
  if (result?.state === "stopped") return "Stopped. Your timeline did not change.";
  if (result?.state !== "done") return fallback;
  return `Restored ${formatEntryCount(result.entries)} · ${formatDate(result.at)}`;
}

/** Tells the person, before a restore, what happens to the timeline on this phone. */
export function restoreWarning(replaces: boolean): string {
  return replaces
    ? "It replaces your current timeline and anything you add before it finishes. You can’t undo this."
    : "It replaces anything you add before it finishes.";
}

function isCancelled(error: unknown): boolean {
  return error instanceof DriveBackupError && error.code === "cancelled";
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
  const [flow, setFlow] = useState<Flow>({ step: "idle" });
  // Which control waits for Google or for a new backup header.
  const [connecting, setConnecting] = useState<"setup" | "restore" | "encryption" | null>(null);
  // Stops a double tap from opening the account list or the system chooser twice.
  const choosing = useRef(false);
  const plusStatus = usePlusStatus();
  // The account and the key stay saved, so backup continues when OpenLog+ is active again.
  const lapsed = config.enabled && plusStatus === "inactive";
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

  /** Shows the paywall when it must. Resolves true when OpenLog+ is active. */
  const ensurePlus = async () => plusStatus === "active" || (await openPaywall("settings"));

  const backUpNow = async () => {
    if (!(await ensurePlus())) return;
    const run = async () => {
      try {
        await runDriveBackup({ trigger: "manual" });
      } catch (error) {
        if (isCancelled(error)) return;
        const message = error instanceof KnownDriveError ? error.message : "Try again.";
        // A run that started stores its error, and the row shows it.
        if (error instanceof DriveBackupError && error.code === "busy")
          Alert.alert("Can’t back up", message);
        else if (!isWatching()) void notifyBackupError("Can’t back up", message);
      }
    };
    // Google Drive keeps a few backups, so an empty one can push a real one out.
    if (await hasTimelineEntries()) {
      await run();
      return;
    }
    Alert.alert(
      "Your timeline is empty",
      `OpenLog keeps the last ${SNAPSHOTS_TO_KEEP} backups. An empty backup can replace one that has your entries.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Back up", onPress: () => void run() },
      ]
    );
  };

  /** Returns false when the person closed a Google screen or the connection failed. */
  const startSetup = async (accountEmail: string): Promise<boolean> => {
    if (connecting || running) return false;
    setConnecting("setup");
    try {
      const { session, existing } = await connectForDriveBackup({ accountEmail });
      if (!existing) {
        setFlow({ step: "setup", session, change: false });
        return true;
      }
      if (existing.snapshots.length > 0) {
        const emptyTimeline = !(await hasTimelineEntries());
        setFlow({ step: "found", session, listing: existing, emptyTimeline });
      } else {
        Alert.alert("No backups yet", "This account has no OpenLog backups yet. Back up to it?", [
          { text: "Cancel", style: "cancel" },
          { text: "Continue", onPress: () => void continueBackup(session, existing) },
        ]);
      }
      return true;
    } catch (error) {
      if (isCancelled(error)) return false;
      reportError("driveBackup:connect", error, { purpose: "setup" });
      Alert.alert(
        "Can’t connect",
        error instanceof KnownDriveError ? error.message : "Check your connection, then try again."
      );
      return false;
    } finally {
      setConnecting(null);
    }
  };

  /** Backs up to the backup that the account already has. */
  const continueBackup = async (session: DriveSession, listing: DriveBackupListing) => {
    setConnecting("setup");
    try {
      // This device already holds the key of the backup that it wrote to.
      const stored =
        listing.header.encryption && config.backupId === listing.header.backupId
          ? await loadDataKey()
          : null;
      if (listing.header.encryption && !stored) {
        setFlow({ step: "unlock", session, listing, snapshot: null });
        return;
      }
      await resumeBackup({ session, listing, dataKey: stored ? fromBase64(stored) : null });
    } catch (error) {
      reportError("driveBackup:continue", error);
      Alert.alert("Can’t turn on backup", "Try again.");
    } finally {
      setConnecting(null);
    }
  };

  const resumeBackup = async (input: {
    session: DriveSession;
    listing: DriveBackupListing;
    dataKey: Uint8Array | null;
  }) => {
    try {
      await continueDriveBackup(input);
      await syncDriveBackupSchedule();
    } catch (error) {
      reportError("driveBackup:continue", error);
      Alert.alert("Can’t turn on backup", "Try again.");
      return;
    }
    void backUpNow();
  };

  /** Shows the accounts that OpenLog knows. With none, it goes straight to the Android chooser. */
  const chooseAccount = async (purpose: AccountPurpose, selected: string | null) => {
    if (connecting || running || choosing.current) return;
    choosing.current = true;
    try {
      const known = await listDriveAccounts();
      // An account connected before OpenLog used the system chooser can be hidden from the list.
      const accounts = selected && !known.includes(selected) ? [selected, ...known] : known;
      if (accounts.length === 0) await addAccount(purpose, selected);
      else setFlow({ step: "account", purpose, accounts, selected });
    } finally {
      choosing.current = false;
    }
  };

  // Android shows an account to OpenLog only after the person picks it in the system chooser.
  const addAccount = async (purpose: AccountPurpose, selected: string | null) => {
    setFlow({ step: "idle" });
    let chosen: string;
    try {
      chosen = await chooseDriveAccount(selected);
    } catch (error) {
      if (isCancelled(error)) return;
      reportError("driveBackup:chooseAccount", error);
      Alert.alert(
        "Can’t open your Google accounts",
        error instanceof KnownDriveError ? error.message : "Try again."
      );
      return;
    }
    await continueWithAccount(purpose, chosen);
  };

  const continueWithAccount = async (purpose: AccountPurpose, accountEmail: string) => {
    setFlow({ step: "idle" });
    if (purpose === "setup") await startSetup(accountEmail);
    else if (purpose === "restore") await startRestore(accountEmail);
    else await confirmSwitch(accountEmail);
  };

  // Drive backup and Drive restore are part of OpenLog+. Local backup and restore are free.
  const turnOn = async () => {
    if (lapsed) return backUpNow();
    if (!(await ensurePlus())) return;
    await chooseAccount("setup", null);
  };

  const openRestore = async () => {
    if (!(await ensurePlus())) return;
    if (config.enabled && config.accountEmail) await startRestore(config.accountEmail);
    else await chooseAccount("restore", null);
  };

  const finishSetup = async (session: DriveSession, password: string | null) => {
    // The old backup is deleted first, so the new one must be able to upload at once.
    const problem = await driveNetworkProblem(config.wifiOnly);
    if (problem) throw new DriveBackupError("network", problem);
    let recoveryCode: string | null;
    try {
      ({ recoveryCode } = await startNewDriveBackup({ session, password }));
    } finally {
      await syncDriveBackupSchedule();
    }
    if (recoveryCode) setFlow({ step: "recovery", code: recoveryCode });
    else {
      setFlow({ step: "idle" });
      void backUpNow();
    }
  };

  /** The only way forward for a person who lost both the password and the recovery code. */
  const confirmStartNew = (session: DriveSession) =>
    confirmDestructive({
      title: "Start a new backup?",
      message:
        "When you turn on the new backup, OpenLog deletes the old one from this account. You can’t undo this.",
      confirmLabel: "Continue",
      onConfirm: () => setFlow({ step: "setup", session, change: false }),
    });

  const startRestore = async (accountEmail: string) => {
    if (connecting || running) return;
    setConnecting("restore");
    try {
      const { session, existing } = await connectForDriveBackup({ accountEmail });
      if (!existing || existing.snapshots.length === 0) {
        Alert.alert("No backup found", `${session.accountEmail} has no OpenLog backup.`, [
          { text: "OK", style: "cancel" },
          {
            text: "Use another account",
            onPress: () => void chooseAccount("restore", session.accountEmail),
          },
        ]);
        return;
      }
      setFlow({ step: "pick", session, listing: existing });
    } catch (error) {
      if (isCancelled(error)) return;
      reportError("driveBackup:connect", error, { purpose: "restore" });
      Alert.alert(
        "Can’t connect",
        error instanceof KnownDriveError ? error.message : "Check your connection, then try again."
      );
    } finally {
      setConnecting(null);
    }
  };

  const pickSnapshot = async ({
    session,
    listing,
    snapshot,
  }: {
    session: DriveSession;
    listing: DriveBackupListing;
    snapshot: DriveFile;
  }) => {
    if (!listing.header.encryption) {
      setFlow({ step: "idle" });
      await confirmRestore({ session, listing, snapshot, dataKey: null });
      return;
    }
    // This device already holds the key of the backup that it writes to.
    const stored = config.backupId === listing.header.backupId ? await loadDataKey() : null;
    if (stored) {
      setFlow({ step: "idle" });
      await confirmRestore({ session, listing, snapshot, dataKey: fromBase64(stored) });
      return;
    }
    setFlow({ step: "unlock", session, listing, snapshot });
  };

  const confirmRestore = async ({
    session,
    listing,
    snapshot,
    dataKey,
  }: {
    session: DriveSession;
    listing: DriveBackupListing;
    snapshot: DriveFile;
    dataKey: Uint8Array | null;
  }) => {
    const createdAt =
      listing.snapshots.find((item) => item.file.id === snapshot.id)?.createdAt ?? 0;
    const run = async () => {
      // An old failure must not hide the reason why this restore cannot start.
      setBackupResult("driveRestore", undefined);
      try {
        const { entries } = await restoreFromDrive({ session, listing, snapshot, dataKey });
        await syncDriveBackupSchedule();
        if (!isWatching()) void notifyBackupImportComplete(entries);
      } catch (error) {
        if (isCancelled(error)) return;
        const refused =
          error instanceof DriveBackupError && (error.code === "busy" || error.code === "plus");
        if (!refused) reportError("driveBackup:restore", error);
        const result = getBackupResult("driveRestore");
        // A restore that started stores its error, and the row shows it.
        if (result?.state !== "failed") {
          Alert.alert(
            "Can’t restore",
            error instanceof KnownDriveError ? error.message : "Try again."
          );
        } else if (!isWatching()) {
          void notifyBackupError(
            "Can’t restore",
            `${result.message} Your timeline did not change.`
          );
        }
      }
    };
    const replaces = await hasLocalContentForImport();
    const startsBackup = !(config.enabled && config.backupId === listing.header.backupId);
    Alert.alert(
      "Restore this backup?",
      [
        `Backup from ${formatDate(createdAt)}. ${restoreWarning(replaces)}`,
        startsBackup ? "OpenLog then backs up to this Google account." : null,
      ]
        .filter(Boolean)
        .join("\n\n"),
      [
        { text: "Cancel", style: "cancel" },
        { text: "Restore", style: replaces ? "destructive" : "default", onPress: () => void run() },
      ]
    );
  };

  const changeEncryption = async (encrypt: boolean) => {
    if (connecting || running || !config.accountEmail) return;
    // This deletes the backup and makes a new one, so it must not start when no backup can run.
    if (!(await ensurePlus())) return;
    const session: DriveSession = { accountEmail: config.accountEmail, interactive: true };
    if (encrypt) {
      setFlow({ step: "setup", session, change: true });
      return;
    }
    const decrypt = async () => {
      setConnecting("encryption");
      try {
        await finishSetup(session, null);
      } catch (error) {
        if (isCancelled(error)) return;
        reportError("driveBackup:decrypt", error);
        Alert.alert(
          "Can’t change encryption",
          error instanceof KnownDriveError ? error.message : "Try again."
        );
      } finally {
        setConnecting(null);
      }
    };
    confirmDestructive({
      title: "Turn off encryption?",
      message: "This deletes the backup on Google Drive and makes a new one without a password.",
      confirmLabel: "Turn off",
      onConfirm: decrypt,
    });
  };

  const confirmSwitch = async (chosen: string) => {
    const previous = config.accountEmail;
    if (!previous || chosen === previous) return;
    if (!(await ensurePlus())) return;
    const run = async () => {
      try {
        await turnOffDriveBackup({ deleteFromDrive: false, reason: "account_switch" });
        await syncDriveBackupSchedule();
      } catch (error) {
        reportError("driveBackup:switchAccount", error);
        Alert.alert(
          "Can’t switch account",
          error instanceof KnownDriveError ? error.message : "Try again."
        );
        return;
      }
      if (!(await startSetup(chosen))) {
        Alert.alert("Google Drive backup is off", "Turn it on to choose an account.");
      }
    };
    Alert.alert(
      `Switch to ${chosen}?`,
      `Backups to ${previous} stop. That backup stays on Google Drive.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Switch", onPress: () => void run() },
      ]
    );
  };

  const setAutomatic = (automatic: AutomaticBackup) => {
    updateDriveConfig({ automatic });
    void syncDriveBackupSchedule();
  };

  const turnOff = () => {
    const stop = async (deleteFromDrive: boolean) => {
      try {
        await turnOffDriveBackup({ deleteFromDrive, reason: "turned_off" });
        await syncDriveBackupSchedule();
      } catch (error) {
        reportError("driveBackup:turnOff", error);
        Alert.alert(
          deleteFromDrive ? "Can’t delete the backup" : "Can’t turn off Google Drive backup",
          error instanceof KnownDriveError
            ? error.message
            : deleteFromDrive
              ? "Try again when you are online."
              : "Try again."
        );
      }
    };
    Alert.alert("Turn off Google Drive backup?", "Keep the backup on Google Drive, or delete it?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          confirmDestructive({
            title: "Delete the backup?",
            message: "This deletes the backup on Google Drive. You can’t undo this.",
            confirmLabel: "Delete",
            onConfirm: () => stop(true),
          }),
      },
      { text: "Keep", onPress: () => void stop(false) },
    ]);
  };

  const statusLine = (() => {
    if (config.lastError) return `Backup failed. ${config.lastError.message}`;
    if (!config.lastBackup) return "No backup yet";
    return `Last backup ${formatDate(config.lastBackup.at)} · ${formatBytes(config.lastBackup.bytes)}`;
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
          onValueChange={(on) => (on ? void turnOn() : turnOff())}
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
                if (!running && !connecting) void backUpNow();
              }}
            />
            <SettingsRow
              icon="user"
              title="Google account"
              subtitle={config.accountEmail ?? "Not connected"}
              showChevron={!running && !connecting}
              onPress={() => void chooseAccount("switch", config.accountEmail)}
            />
          </>
        ) : null}
        {showRestore ? (
          <SettingsRow
            icon="rotate-ccw"
            title="Restore from Google Drive"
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
              void openRestore();
            }}
          />
        ) : null}
        {backupOn ? (
          <SettingsRow
            icon="clock"
            title="Automatic backup"
            subtitle={AUTOMATIC_LABELS[config.automatic]}
            onPress={() => setFlow({ step: "automatic" })}
          />
        ) : null}
        {backupOn ? (
          <>
            <ToggleRow
              label="Encrypt with a password"
              subtitle={connecting === "encryption" ? "Making a new backup" : undefined}
              value={config.encrypted}
              disabled={running || connecting !== null}
              onValueChange={(encrypt) => void changeEncryption(encrypt)}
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

      <Sheet visible={flow.step === "found"} onClose={() => setFlow({ step: "idle" })}>
        {flow.step === "found" ? (
          <BackupFound
            listing={flow.listing}
            accountEmail={flow.session.accountEmail ?? ""}
            emptyTimeline={flow.emptyTimeline}
            onRestore={() =>
              setFlow({ step: "pick", session: flow.session, listing: flow.listing })
            }
            onBackUp={() => {
              setFlow({ step: "idle" });
              void continueBackup(flow.session, flow.listing);
            }}
            onCancel={() => setFlow({ step: "idle" })}
          />
        ) : null}
      </Sheet>

      <Sheet
        visible={flow.step === "setup"}
        onClose={() => setFlow({ step: "idle" })}
        keyboardBehavior="dock"
      >
        {flow.step === "setup" ? (
          <SetupForm
            change={flow.change}
            onCancel={() => setFlow({ step: "idle" })}
            onSubmit={(password) => finishSetup(flow.session, password)}
          />
        ) : null}
      </Sheet>

      <Sheet visible={flow.step === "recovery"} onClose={() => undefined}>
        {flow.step === "recovery" ? (
          <RecoveryCode
            code={flow.code}
            onDone={() => {
              setFlow({ step: "idle" });
              void backUpNow();
            }}
          />
        ) : null}
      </Sheet>

      <Sheet visible={flow.step === "automatic"} onClose={() => setFlow({ step: "idle" })}>
        {flow.step === "automatic" ? (
          <AutomaticPicker
            selected={config.automatic}
            onPick={(automatic) => {
              setFlow({ step: "idle" });
              setAutomatic(automatic);
            }}
          />
        ) : null}
      </Sheet>

      <Sheet visible={flow.step === "account"} onClose={() => setFlow({ step: "idle" })}>
        {flow.step === "account" ? (
          <AccountPicker
            accounts={flow.accounts}
            selected={flow.selected}
            body={ACCOUNT_PURPOSE_TEXT[flow.purpose]}
            onPick={(email) => void continueWithAccount(flow.purpose, email)}
            onAdd={() => void addAccount(flow.purpose, flow.selected)}
            onCancel={() => setFlow({ step: "idle" })}
          />
        ) : null}
      </Sheet>

      <Sheet visible={flow.step === "pick"} onClose={() => setFlow({ step: "idle" })}>
        {flow.step === "pick" ? (
          <SnapshotPicker
            listing={flow.listing}
            accountEmail={flow.session.accountEmail ?? ""}
            onChangeAccount={() => void chooseAccount("restore", flow.session.accountEmail)}
            onCancel={() => setFlow({ step: "idle" })}
            onPick={(snapshot) =>
              void pickSnapshot({ session: flow.session, listing: flow.listing, snapshot })
            }
          />
        ) : null}
      </Sheet>

      <Sheet
        visible={flow.step === "unlock"}
        onClose={() => setFlow({ step: "idle" })}
        keyboardBehavior="dock"
      >
        {flow.step === "unlock" ? (
          <UnlockForm
            onStartNew={flow.snapshot ? undefined : () => confirmStartNew(flow.session)}
            onCancel={() => setFlow({ step: "idle" })}
            onSubmit={async (secret) => {
              const { session, listing, snapshot } = flow;
              const dataKey = await unlockDriveBackup(listing.header, secret);
              setFlow({ step: "idle" });
              if (snapshot) await confirmRestore({ session, listing, snapshot, dataKey });
              else await resumeBackup({ session, listing, dataKey });
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}

function SecretField({
  value,
  onChange,
  placeholder,
  autoComplete,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Lets a password manager save or fill the backup password. */
  autoComplete: "new-password" | "password";
  onSubmit?: () => void;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  return (
    <View style={[styles.field, { backgroundColor: colors.surfaceMuted }]}>
      <Feather name="key" size={metrics.iconSm} color={colors.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textSecondary}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={autoComplete}
        returnKeyType="done"
        onSubmitEditing={onSubmit}
        style={[
          styles.input,
          { color: colors.text, fontFamily: fontFamily("regular", theme.fontFamily) },
        ]}
        accessibilityLabel={placeholder}
      />
    </View>
  );
}

function SetupForm({
  change,
  onCancel,
  onSubmit,
}: {
  /** True when it replaces the current backup to turn on encryption. */
  change: boolean;
  onCancel: () => void;
  onSubmit: (password: string | null) => Promise<void>;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  const [encrypt, setEncrypt] = useState(true);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (encrypt) {
      if (password.length < MIN_PASSWORD_LENGTH) {
        Alert.alert("Password too short", `Use at least ${MIN_PASSWORD_LENGTH} characters.`);
        return;
      }
      if (password !== confirm) {
        Alert.alert("Passwords do not match", "Type the same password in both fields.");
        return;
      }
    }
    setBusy(true);
    try {
      await onSubmit(encrypt ? password : null);
    } catch (error) {
      if (isCancelled(error)) return;
      reportError("driveBackup:setup", error);
      Alert.alert(
        change ? "Can’t change encryption" : "Can’t turn on backup",
        error instanceof KnownDriveError ? error.message : "Check your connection, then try again."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheet}>
      <SheetTitle
        title={change ? "Encrypt the backup" : "Back up to Google Drive"}
        body={
          change
            ? "This deletes the backup on Google Drive and makes a new one."
            : "OpenLog saves a copy of your timeline to your Google Drive."
        }
      />
      {change ? null : (
        <View style={styles.switchRow}>
          <ThemedText style={[typography.settingLabel, styles.switchLabel, { color: colors.text }]}>
            Encrypt with a password
          </ThemedText>
          <Switch
            value={encrypt}
            onValueChange={setEncrypt}
            disabled={busy}
            trackColor={{ false: colors.line, true: colors.marker }}
            thumbColor={colors.surface}
            accessibilityLabel="Encrypt with a password"
          />
        </View>
      )}
      {encrypt ? (
        <>
          <SecretField
            value={password}
            onChange={setPassword}
            placeholder={`Password, at least ${MIN_PASSWORD_LENGTH} characters`}
            autoComplete="new-password"
          />
          <SecretField
            value={confirm}
            onChange={setConfirm}
            placeholder="Type the password again"
            autoComplete="new-password"
            onSubmit={() => void submit()}
          />
          <ThemedText style={[typography.caption, { color: colors.textSecondary }]}>
            Keep this password safe. You need it to restore the backup.
          </ThemedText>
        </>
      ) : (
        <ThemedText style={[typography.caption, { color: colors.textSecondary }]}>
          Without encryption, anyone with access to your Google account can read the backup.
        </ThemedText>
      )}
      <SheetActions
        busy={busy}
        secondary={{ label: "Cancel", onPress: onCancel }}
        primary={{ label: change ? "Save" : "Turn on", onPress: () => void submit() }}
      />
    </View>
  );
}

function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const { theme } = useTheme();
  const { colors } = theme;
  const [copied, setCopied] = useState(false);
  return (
    <View style={styles.sheet}>
      <SheetTitle
        title="Save your recovery code"
        body="If you forget the password, this code opens the backup. OpenLog shows the code only once."
      />
      <View style={[styles.codeBox, { backgroundColor: colors.surfaceMuted }]}>
        <ThemedText
          selectable
          weight="semibold"
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.code, { color: colors.text }]}
        >
          {code}
        </ThemedText>
        <Pressable
          onPress={() => {
            void Clipboard.setStringAsync(code).then(() => setCopied(true));
          }}
          hitSlop={8}
          style={({ pressed }) => [styles.copyButton, pressed && press]}
          accessibilityRole="button"
          accessibilityLabel="Copy recovery code"
        >
          <Feather name={copied ? "check" : "copy"} size={metrics.iconSm} color={colors.accent} />
          <ThemedText weight="medium" style={[typography.caption, { color: colors.accent }]}>
            {copied ? "Copied" : "Copy"}
          </ThemedText>
        </Pressable>
      </View>
      <ThemedText style={[typography.caption, { color: colors.destructive }]}>
        If you lose both the password and the recovery code, nobody can open the backup.
      </ThemedText>
      <SheetActions primary={{ label: "I saved it", onPress: onDone }} />
    </View>
  );
}

function AutomaticPicker({
  selected,
  onPick,
}: {
  selected: AutomaticBackup;
  onPick: (automatic: AutomaticBackup) => void;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  const options: AutomaticBackup[] = ["daily", "weekly", "off"];
  return (
    <View style={styles.sheet}>
      <SheetTitle title="Automatic backup" />
      {options.map((option) => (
        <Pressable
          key={option}
          onPress={() => onPick(option)}
          style={({ pressed }) => [
            styles.listRow,
            { borderColor: colors.separator },
            pressed && press,
          ]}
          accessibilityRole="radio"
          accessibilityState={{ checked: option === selected }}
        >
          <ThemedText style={[typography.settingLabel, { color: colors.text }]}>
            {AUTOMATIC_LABELS[option]}
          </ThemedText>
          {option === selected ? (
            <Feather name="check" size={metrics.iconSm} color={colors.accent} />
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

function AccountPicker({
  accounts,
  selected,
  body,
  onPick,
  onAdd,
  onCancel,
}: {
  accounts: string[];
  selected: string | null;
  body: string;
  onPick: (email: string) => void;
  onAdd: () => void;
  onCancel: () => void;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  return (
    <View style={styles.sheet}>
      <SheetTitle title="Choose a Google account" body={body} />
      <View>
        {accounts.map((email) => (
          <Pressable
            key={email}
            onPress={() => onPick(email)}
            style={({ pressed }) => [
              styles.listRow,
              { borderColor: colors.separator },
              pressed && press,
            ]}
            accessibilityRole="radio"
            accessibilityState={{ checked: email === selected }}
          >
            <View style={styles.accountLabel}>
              <View style={[styles.avatar, { backgroundColor: colors.surfaceMuted }]}>
                <ThemedText weight="semibold" style={{ color: colors.textSecondary }}>
                  {email.charAt(0).toUpperCase()}
                </ThemedText>
              </View>
              <ThemedText
                numberOfLines={1}
                style={[typography.settingLabel, styles.accountEmail, { color: colors.text }]}
              >
                {email}
              </ThemedText>
            </View>
            {email === selected ? (
              <Feather name="check" size={metrics.iconSm} color={colors.accent} />
            ) : null}
          </Pressable>
        ))}
        <Pressable
          onPress={onAdd}
          style={({ pressed }) => [styles.listRow, styles.lastRow, pressed && press]}
          accessibilityRole="button"
        >
          <View style={styles.accountLabel}>
            <View style={[styles.avatar, { backgroundColor: colors.surfaceMuted }]}>
              <Feather name="plus" size={metrics.iconSm} color={colors.accent} />
            </View>
            <ThemedText weight="medium" style={[typography.settingLabel, { color: colors.accent }]}>
              Use another account
            </ThemedText>
          </View>
        </Pressable>
      </View>
      <SheetActions secondary={{ label: "Cancel", onPress: onCancel }} />
    </View>
  );
}

/** Asks what to do with the backup that the chosen account already has. */
function BackupFound({
  listing,
  accountEmail,
  emptyTimeline,
  onRestore,
  onBackUp,
  onCancel,
}: {
  listing: DriveBackupListing;
  accountEmail: string;
  emptyTimeline: boolean;
  onRestore: () => void;
  onBackUp: () => void;
  onCancel: () => void;
}) {
  const { colors } = useTheme().theme;
  const restore = { label: "Restore a backup", onPress: onRestore };
  const backUp = { label: "Back up this phone", onPress: onBackUp };
  // A phone without entries is probably new, so restore comes first.
  const choices = emptyTimeline ? [restore, backUp] : [backUp, restore];
  return (
    <View style={styles.sheet}>
      <SheetTitle
        title="Backup found"
        body={`${accountEmail} has a backup from ${formatDate(listing.snapshots[0].createdAt)}.`}
      />
      {choices.map(({ label, onPress }, index) => (
        <Pressable
          key={label}
          onPress={onPress}
          style={({ pressed }) => [
            styles.choice,
            index === 0
              ? { backgroundColor: colors.accent, borderColor: colors.accent }
              : { borderColor: colors.line },
            pressed && press,
          ]}
          accessibilityRole="button"
        >
          <ThemedText
            weight="semibold"
            style={[typography.settingLabel, { color: index === 0 ? "#FFFFFF" : colors.text }]}
          >
            {label}
          </ThemedText>
        </Pressable>
      ))}
      <ThemedText style={[typography.caption, { color: colors.textSecondary }]}>
        {`If you back up this phone, new backups replace the old ones. OpenLog keeps the last ${SNAPSHOTS_TO_KEEP}.`}
      </ThemedText>
      <SheetActions secondary={{ label: "Cancel", onPress: onCancel }} />
    </View>
  );
}

function SnapshotPicker({
  listing,
  accountEmail,
  onChangeAccount,
  onCancel,
  onPick,
}: {
  listing: DriveBackupListing;
  accountEmail: string;
  onChangeAccount: () => void;
  onCancel: () => void;
  onPick: (snapshot: DriveFile) => void;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  return (
    <View style={styles.sheet}>
      <SheetTitle
        title="Choose a backup"
        body={`Backups in ${accountEmail}. OpenLog keeps the last ${SNAPSHOTS_TO_KEEP}.`}
      />
      {listing.snapshots.map(({ file, createdAt }, index) => (
        <Pressable
          key={file.id}
          onPress={() => onPick(file)}
          style={({ pressed }) => [
            styles.listRow,
            { borderColor: colors.separator },
            pressed && press,
          ]}
          accessibilityRole="button"
        >
          <ThemedText style={[typography.settingLabel, { color: colors.text }]}>
            {formatDate(createdAt)}
          </ThemedText>
          <ThemedText style={[styles.caption, { color: colors.textSecondary }]}>
            {index === 0 ? "Latest" : ""}
          </ThemedText>
        </Pressable>
      ))}
      <Pressable
        onPress={onChangeAccount}
        hitSlop={8}
        style={({ pressed }) => [styles.copyButton, pressed && press]}
        accessibilityRole="button"
      >
        <Feather name="user" size={metrics.iconSm} color={colors.accent} />
        <ThemedText weight="medium" style={[typography.caption, { color: colors.accent }]}>
          Use another account
        </ThemedText>
      </Pressable>
      <SheetActions secondary={{ label: "Cancel", onPress: onCancel }} />
    </View>
  );
}

function UnlockForm({
  onStartNew,
  onCancel,
  onSubmit,
}: {
  /** For a person who cannot unlock the backup and wants to replace it. */
  onStartNew?: () => void;
  onCancel: () => void;
  onSubmit: (secret: string) => Promise<void>;
}) {
  const { colors } = useTheme().theme;
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!secret.trim() || busy) return;
    setBusy(true);
    try {
      await onSubmit(secret);
    } catch (error) {
      if (!(error instanceof WrongBackupSecretError)) reportError("driveBackup:unlock", error);
      Alert.alert(
        "Can’t open the backup",
        error instanceof KnownDriveError ? error.message : "Try again."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheet}>
      <SheetTitle title="Unlock the backup" body="This backup is encrypted." />
      <SecretField
        value={secret}
        onChange={setSecret}
        placeholder="Password or recovery code"
        autoComplete="password"
        onSubmit={() => void submit()}
      />
      {onStartNew ? (
        <Pressable
          onPress={onStartNew}
          disabled={busy}
          hitSlop={8}
          style={({ pressed }) => [pressed && press]}
          accessibilityRole="button"
        >
          <ThemedText weight="medium" style={[typography.caption, { color: colors.accent }]}>
            Lost the password and the recovery code? Start a new backup
          </ThemedText>
        </Pressable>
      ) : null}
      <SheetActions
        busy={busy}
        secondary={{ label: "Cancel", onPress: onCancel }}
        primary={{ label: "Continue", onPress: () => void submit() }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  caption: {
    fontSize: typography.caption.fontSize,
    lineHeight: 16,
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
  sheet: {
    gap: space.md,
  },
  choice: {
    minHeight: metrics.btnLg,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  switchLabel: {
    flex: 1,
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: metrics.btnLg,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
  },
  input: {
    flex: 1,
    paddingVertical: space.sm,
    fontSize: FONT_SIZE.lg,
  },
  codeBox: {
    borderRadius: radius.md,
    padding: space.lg,
    alignItems: "center",
    gap: space.md,
  },
  // Also the "Use another account" link.
  copyButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
  },
  code: {
    fontSize: FONT_SIZE.xl,
    letterSpacing: 1,
    textAlign: "center",
  },
  accountLabel: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  accountEmail: {
    flex: 1,
  },
  avatar: {
    width: metrics.btnSm,
    height: metrics.btnSm,
    borderRadius: metrics.btnSm / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  lastRow: {
    borderBottomWidth: 0,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: metrics.btnLg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
