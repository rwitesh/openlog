import Feather from "@expo/vector-icons/Feather";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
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
import { hasLocalContentForImport } from "@/services/backup/import";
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
} from "@/services/googleDrive/drive";
import {
  BackupIntegrityError,
  fromBase64,
  WrongBackupSecretError,
} from "@/services/googleDrive/format";
import {
  cancelDriveRestore,
  type DriveBackupListing,
  restoreFromDrive,
  unlockDriveBackup,
} from "@/services/googleDrive/restore";
import {
  type AutomaticBackup,
  type DriveActivity,
  loadDataKey,
  updateDriveConfig,
  useDriveActivity,
  useDriveBackupConfig,
} from "@/services/googleDrive/state";
import { openPaywall } from "@/services/purchases/plusActions";
import { usePlusStatus } from "@/services/purchases/purchases";
import { Sheet, ThemedText } from "@/shared/components";
import { PlusTag } from "@/shared/components/PlusTag";
import { formatBytes } from "@/shared/utils/appInfo";
import { reportError } from "@/shared/utils/devLog";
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

type Flow =
  | { step: "idle" }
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

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function isCancelled(error: unknown): boolean {
  return error instanceof DriveBackupError && error.code === "cancelled";
}

function messageFor(error: unknown, fallback: string): string {
  if (error instanceof DriveBackupError || error instanceof WrongBackupSecretError)
    return error.message;
  if (error instanceof BackupIntegrityError) return error.message;
  return fallback;
}

function activityText(activity: DriveActivity): string | null {
  if (activity.kind === "backup") {
    if (activity.phase === "checking")
      return `Checking files (${activity.done} of ${activity.total})`;
    if (activity.phase === "uploading")
      return `Uploading files (${activity.done} of ${activity.total})`;
    if (activity.phase === "finishing") return "Saving the backup";
    return "Preparing the backup";
  }
  if (activity.kind === "restore") {
    if (activity.phase === "downloading") {
      return `Downloading files (${activity.done} of ${activity.total})`;
    }
    if (activity.phase === "restoring") return "Restoring your timeline";
    return "Reading the backup";
  }
  return null;
}

/** The Google Drive group of the Data & backup screen, with its setup and restore sheets. */
export function DriveBackupSection() {
  const { theme } = useTheme();
  const { colors } = theme;
  const config = useDriveBackupConfig();
  const activity = useDriveActivity();
  const [flow, setFlow] = useState<Flow>({ step: "idle" });
  // Which control waits for Google or for a new backup header.
  const [connecting, setConnecting] = useState<"setup" | "restore" | "encryption" | null>(null);
  const hasPlus = usePlusStatus() === "active";
  const availability = getDriveBackupAvailability();
  const running = activity.kind !== "idle";
  const progress = activityText(activity);

  if (availability !== "available") {
    return (
      <SettingsGroup label="GOOGLE DRIVE">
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

  const backUpNow = async () => {
    const run = async () => {
      try {
        await runDriveBackup({ trigger: "manual" });
      } catch (error) {
        if (isCancelled(error)) return;
        Alert.alert("Can’t back up", messageFor(error, "The backup did not finish. Try again."));
      }
    };
    // Google Drive keeps a few backups, so an empty one can push a real one out.
    if (await hasLocalContentForImport()) {
      await run();
      return;
    }
    Alert.alert("Your timeline is empty", "A new backup can push older backups off Google Drive.", [
      { text: "Cancel", style: "cancel" },
      { text: "Back up", onPress: () => void run() },
    ]);
  };

  /**
   * Null opens the account chooser. Returns false when the person closed a Google screen or the
   * connection failed.
   */
  const startSetup = async (accountEmail: string | null = null): Promise<boolean> => {
    if (connecting || running) return false;
    setConnecting("setup");
    try {
      const { session, existing } = await connectForDriveBackup({ accountEmail });
      if (!existing) {
        setFlow({ step: "setup", session, change: false });
        return true;
      }
      const latest = existing.snapshots[0];
      const continueBackup = async () => {
        setConnecting("setup");
        try {
          // This device already holds the key of the backup that it wrote to.
          const stored =
            existing.header.encryption && config.backupId === existing.header.backupId
              ? await loadDataKey()
              : null;
          if (existing.header.encryption && !stored) {
            setFlow({ step: "unlock", session, listing: existing, snapshot: null });
            return;
          }
          await resumeBackup({
            session,
            listing: existing,
            dataKey: stored ? fromBase64(stored) : null,
          });
        } catch (error) {
          reportError("driveBackup:continue", error);
          Alert.alert("Can’t turn on backup", "Try again.");
        } finally {
          setConnecting(null);
        }
      };
      const cancel = { text: "Cancel", style: "cancel" } as const;
      const keep = { text: "Continue", onPress: () => void continueBackup() };
      if (latest) {
        Alert.alert(
          "Backup found",
          `Backup from ${formatDate(latest.createdAt)}. Back up to it, or restore it?`,
          [
            cancel,
            {
              text: "Restore",
              onPress: () => setFlow({ step: "pick", session, listing: existing }),
            },
            keep,
          ]
        );
      } else {
        Alert.alert("Backup found", "The backup is empty. Back up to it?", [cancel, keep]);
      }
      return true;
    } catch (error) {
      if (isCancelled(error)) return false;
      reportError("driveBackup:connect", error);
      Alert.alert("Can’t connect", messageFor(error, "Check your connection, then try again."));
      return false;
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

  // Drive backup is part of OpenLog+. Restore stays free, so nobody is locked out of a backup.
  const turnOn = async () => {
    if (!hasPlus && !(await openPaywall("settings"))) return;
    await startSetup();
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

  /** Null uses the backup account when backup is on, and opens the account chooser when it is off. */
  const startRestore = async (accountEmail: string | null = null) => {
    if (connecting || running) return;
    setConnecting("restore");
    try {
      const { session, existing } = await connectForDriveBackup({
        accountEmail: accountEmail ?? (config.enabled ? config.accountEmail : null),
      });
      if (!existing || existing.snapshots.length === 0) {
        Alert.alert("No backup found", `${session.accountEmail} has no OpenLog backup.`, [
          { text: "OK", style: "cancel" },
          {
            text: "Use another account",
            onPress: () => void restoreFromAnotherAccount(session.accountEmail),
          },
        ]);
        return;
      }
      setFlow({ step: "pick", session, listing: existing });
    } catch (error) {
      if (isCancelled(error)) return;
      reportError("driveBackup:connect", error);
      Alert.alert("Can’t connect", messageFor(error, "Check your connection, then try again."));
    } finally {
      setConnecting(null);
    }
  };

  const restoreFromAnotherAccount = async (current: string | null) => {
    setFlow({ step: "idle" });
    try {
      await startRestore(await chooseDriveAccount(current));
    } catch (error) {
      if (isCancelled(error)) return;
      reportError("driveBackup:chooseAccount", error);
      Alert.alert("Can’t connect", messageFor(error, "Try again."));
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
      try {
        const { entries, backupResumed } = await restoreFromDrive({
          session,
          listing,
          snapshot,
          dataKey,
        });
        await syncDriveBackupSchedule();
        const restored = `${entries.toLocaleString()} ${entries === 1 ? "entry" : "entries"} restored.`;
        Alert.alert(
          "Restore complete",
          backupResumed
            ? `${restored} OpenLog now backs up to this Google account.`
            : `${restored} Drive backup is off. Turn it on to back up this device.`
        );
      } catch (error) {
        if (isCancelled(error)) {
          Alert.alert("Restore stopped", "Your timeline did not change.");
          return;
        }
        reportError("driveBackup:restore", error);
        Alert.alert(
          "Can’t restore",
          `${messageFor(error, "The restore did not finish.")} Your timeline did not change.`
        );
      }
    };
    const replaces = await hasLocalContentForImport();
    Alert.alert(
      "Restore this backup?",
      replaces
        ? `Backup from ${formatDate(createdAt)}.\n\nIt replaces your current timeline. You can’t undo this.`
        : `Backup from ${formatDate(createdAt)}.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Restore", style: replaces ? "destructive" : "default", onPress: () => void run() },
      ]
    );
  };

  const changeEncryption = (encrypt: boolean) => {
    if (connecting || running || !config.accountEmail) return;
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
        Alert.alert("Can’t change encryption", messageFor(error, "Try again."));
      } finally {
        setConnecting(null);
      }
    };
    Alert.alert(
      "Turn off encryption?",
      "This deletes the backup on Google Drive and makes a new one without a password.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Turn off", style: "destructive", onPress: () => void decrypt() },
      ]
    );
  };

  const switchAccount = async () => {
    const previous = config.accountEmail;
    if (connecting || running || !previous) return;
    let chosen: string;
    try {
      chosen = await chooseDriveAccount(previous);
    } catch (error) {
      if (isCancelled(error)) return;
      reportError("driveBackup:chooseAccount", error);
      Alert.alert("Can’t switch account", messageFor(error, "Try again."));
      return;
    }
    if (chosen === previous) return;
    const run = async () => {
      try {
        await turnOffDriveBackup({ deleteFromDrive: false });
        await syncDriveBackupSchedule();
      } catch (error) {
        reportError("driveBackup:switchAccount", error);
        Alert.alert("Can’t switch account", messageFor(error, "Try again."));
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
        await turnOffDriveBackup({ deleteFromDrive });
        await syncDriveBackupSchedule();
      } catch (error) {
        reportError("driveBackup:turnOff", error);
        Alert.alert(
          deleteFromDrive ? "Can’t delete the backup" : "Can’t turn off Google Drive backup",
          messageFor(error, deleteFromDrive ? "Try again when you are online." : "Try again.")
        );
      }
    };
    Alert.alert("Turn off Google Drive backup?", "Keep the backup on Google Drive, or delete it?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          Alert.alert(
            "Delete the backup?",
            "This deletes the backup on Google Drive. You can’t undo this.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: () => void stop(true) },
            ]
          ),
      },
      { text: "Keep", onPress: () => void stop(false) },
    ]);
  };

  const statusLine = (() => {
    if (!config.lastBackup) return "No backup yet";
    return `Last backup ${formatDate(config.lastBackup.at)} · ${formatBytes(config.lastBackup.bytes)}`;
  })();

  const stopBadge = (onStop: () => void, label: string) => (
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
  const spinner = <ActivityIndicator size="small" color={colors.marker} />;
  const backupBadge =
    activity.kind === "backup" ? stopBadge(cancelDriveBackup, "Stop backup") : undefined;
  const restoreBadge =
    activity.kind !== "restore"
      ? connecting === "restore"
        ? spinner
        : undefined
      : activity.phase === "restoring"
        ? spinner
        : stopBadge(cancelDriveRestore, "Stop restore");

  return (
    <>
      <SettingsGroup label="GOOGLE DRIVE">
        <ToggleRow
          label="Back up to Google Drive"
          subtitle={
            connecting === "setup"
              ? "Connecting to Google"
              : config.enabled
                ? undefined
                : "Saves to a hidden folder in your Google Drive"
          }
          value={config.enabled}
          badge={hasPlus ? undefined : <PlusTag />}
          disabled={running || connecting !== null}
          onValueChange={(on) => (on ? void turnOn() : turnOff())}
        />
        {config.enabled ? (
          <>
            <SettingsRow
              icon="cloud"
              title="Back up now"
              subtitle={activity.kind === "backup" && progress ? progress : statusLine}
              badge={backupBadge}
              showChevron={false}
              onPress={() => {
                if (!running && !connecting) void backUpNow();
              }}
            />
            {config.lastError ? (
              <ThemedText style={[styles.caption, { color: colors.destructive }]}>
                {`Last attempt failed: ${config.lastError.message}`}
              </ThemedText>
            ) : null}
            <SettingsRow
              icon="user"
              title="Google account"
              subtitle={config.accountEmail ?? "Not connected"}
              showChevron={!running && !connecting}
              onPress={switchAccount}
            />
            <ToggleRow
              label="Encrypt with a password"
              subtitle={connecting === "encryption" ? "Making a new backup" : undefined}
              value={config.encrypted}
              disabled={running || connecting !== null}
              onValueChange={changeEncryption}
            />
            <SettingsRow
              icon="clock"
              title="Automatic backup"
              subtitle={AUTOMATIC_LABELS[config.automatic]}
              onPress={() => setFlow({ step: "automatic" })}
            />
            <ToggleRow
              label="Back up on Wi-Fi only"
              subtitle="Applies to every backup"
              value={config.wifiOnly}
              onValueChange={(wifiOnly) => updateDriveConfig({ wifiOnly })}
            />
          </>
        ) : null}
        <SettingsRow
          icon="rotate-ccw"
          title="Restore from Google Drive"
          subtitle={activity.kind === "restore" && progress ? progress : "Choose a backup"}
          badge={restoreBadge}
          showChevron={!running && !connecting}
          onPress={() => void startRestore()}
        />
      </SettingsGroup>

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

      <Sheet visible={flow.step === "pick"} onClose={() => setFlow({ step: "idle" })}>
        {flow.step === "pick" ? (
          <SnapshotPicker
            listing={flow.listing}
            accountEmail={flow.session.accountEmail ?? ""}
            onChangeAccount={() => void restoreFromAnotherAccount(flow.session.accountEmail)}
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

function SheetTitle({ title, body }: { title: string; body?: string }) {
  const { theme } = useTheme();
  return (
    <View style={styles.titleBlock}>
      <ThemedText weight="semibold" style={[typography.settingLabel, { color: theme.colors.text }]}>
        {title}
      </ThemedText>
      {body ? (
        <ThemedText style={[styles.body, { color: theme.colors.textSecondary }]}>{body}</ThemedText>
      ) : null}
    </View>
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

function SheetActions({
  busy,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  busy: boolean;
  confirmLabel?: string;
  onCancel?: () => void;
  onConfirm?: () => void;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  return (
    <View style={styles.actions}>
      {onCancel ? (
        <Pressable
          onPress={onCancel}
          disabled={busy}
          style={({ pressed }) => [styles.action, pressed && press]}
          accessibilityRole="button"
        >
          <ThemedText weight="medium" style={{ color: colors.textSecondary }}>
            Cancel
          </ThemedText>
        </Pressable>
      ) : (
        <View />
      )}
      {busy ? (
        <ActivityIndicator size="small" color={colors.marker} style={styles.action} />
      ) : !onConfirm ? null : (
        <Pressable
          onPress={onConfirm}
          style={({ pressed }) => [styles.action, pressed && press]}
          accessibilityRole="button"
        >
          <ThemedText weight="medium" style={{ color: colors.accent }}>
            {confirmLabel}
          </ThemedText>
        </Pressable>
      )}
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
        Alert.alert("Passwords do not match", "Type the same password two times.");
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
        messageFor(error, "Check your connection, then try again.")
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
            : "The backup goes to a hidden folder in your Google Drive."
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
          <ThemedText style={[styles.body, { color: colors.destructive }]}>
            If you lose the password and the recovery code, nobody can open the backup.
          </ThemedText>
        </>
      ) : (
        <ThemedText style={[styles.body, { color: colors.textSecondary }]}>
          Without encryption, anyone with access to your Google account can read the backup.
        </ThemedText>
      )}
      <SheetActions
        busy={busy}
        confirmLabel={change ? "Save" : "Turn on"}
        onCancel={onCancel}
        onConfirm={() => void submit()}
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
        body="If you forget the password, use this code. OpenLog shows it only once."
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
      <SheetActions busy={false} confirmLabel="I saved it" onConfirm={onDone} />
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
            styles.snapshotRow,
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
        body={`Backups in ${accountEmail}. OpenLog keeps the last 7.`}
      />
      {listing.snapshots.map(({ file, createdAt }, index) => (
        <Pressable
          key={file.id}
          onPress={() => onPick(file)}
          style={({ pressed }) => [
            styles.snapshotRow,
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
      <SheetActions busy={false} onCancel={onCancel} />
    </View>
  );
}

function UnlockForm({
  onCancel,
  onSubmit,
}: {
  onCancel: () => void;
  onSubmit: (secret: string) => Promise<void>;
}) {
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!secret.trim() || busy) return;
    setBusy(true);
    try {
      await onSubmit(secret);
    } catch (error) {
      if (!(error instanceof WrongBackupSecretError)) reportError("driveBackup:unlock", error);
      Alert.alert("Can’t open the backup", messageFor(error, "Try again."));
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
      <SheetActions
        busy={busy}
        confirmLabel="Continue"
        onCancel={onCancel}
        onConfirm={() => void submit()}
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
  titleBlock: {
    gap: space.xs,
  },
  body: {
    fontSize: typography.caption.fontSize,
    lineHeight: typography.caption.lineHeight,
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
  snapshotRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: metrics.btnLg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  action: {
    minHeight: metrics.btnLg,
    justifyContent: "center",
    paddingHorizontal: space.xs,
  },
});
