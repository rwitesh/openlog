import Feather from "@expo/vector-icons/Feather";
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
  runDriveBackup,
  startNewDriveBackup,
  turnOffDriveBackup,
} from "@/services/googleDrive/backup";
import {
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
  type DriveActivity,
  loadDataKey,
  updateDriveConfig,
  useDriveActivity,
  useDriveBackupConfig,
} from "@/services/googleDrive/state";
import { Sheet, ThemedText } from "@/shared/components";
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

type Flow =
  | { step: "idle" }
  | { step: "setup"; session: DriveSession }
  | { step: "recovery"; code: string }
  | { step: "pick"; session: DriveSession; listing: DriveBackupListing }
  | { step: "unlock"; session: DriveSession; listing: DriveBackupListing; snapshot: DriveFile };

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
  const [connecting, setConnecting] = useState(false);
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
    try {
      await runDriveBackup({ trigger: "manual" });
    } catch (error) {
      if (isCancelled(error)) return;
      Alert.alert("Backup failed", messageFor(error, "The backup did not finish. Try again."));
    }
  };

  const startSetup = async () => {
    if (connecting || running) return;
    setConnecting(true);
    try {
      const { session, existing } = await connectForDriveBackup();
      if (!existing) {
        setFlow({ step: "setup", session });
        return;
      }
      const latest = existing.snapshots[0];
      Alert.alert(
        "Backup found",
        latest
          ? `${session.accountEmail} has an OpenLog backup from ${formatDate(latest.createdAt)}.`
          : `${session.accountEmail} has an empty OpenLog backup.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Replace",
            style: "destructive",
            onPress: () =>
              Alert.alert(
                "Replace the backup?",
                "This permanently deletes the OpenLog backup in this Google account.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Replace",
                    style: "destructive",
                    onPress: () => setFlow({ step: "setup", session }),
                  },
                ]
              ),
          },
          { text: "Restore", onPress: () => setFlow({ step: "pick", session, listing: existing }) },
        ]
      );
    } catch (error) {
      if (isCancelled(error)) return;
      reportError("driveBackup:connect", error);
      Alert.alert("Can’t connect", messageFor(error, "OpenLog cannot connect to Google Drive."));
    } finally {
      setConnecting(false);
    }
  };

  const finishSetup = async (session: DriveSession, password: string | null) => {
    const { recoveryCode } = await startNewDriveBackup({ session, password });
    await syncDriveBackupSchedule();
    if (recoveryCode) setFlow({ step: "recovery", code: recoveryCode });
    else {
      setFlow({ step: "idle" });
      void backUpNow();
    }
  };

  const startRestore = async () => {
    if (connecting || running) return;
    setConnecting(true);
    try {
      const { session, existing } = await connectForDriveBackup();
      if (!existing || existing.snapshots.length === 0) {
        Alert.alert("No backup found", `${session.accountEmail} has no OpenLog backup.`);
        return;
      }
      setFlow({ step: "pick", session, listing: existing });
    } catch (error) {
      if (isCancelled(error)) return;
      reportError("driveBackup:connect", error);
      Alert.alert("Can’t connect", messageFor(error, "OpenLog cannot connect to Google Drive."));
    } finally {
      setConnecting(false);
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
          Alert.alert("Restore stopped", "OpenLog did not change your timeline.");
          return;
        }
        reportError("driveBackup:restore", error);
        Alert.alert(
          "Can’t restore",
          `${messageFor(error, "The restore did not finish.")} OpenLog did not change your timeline.`
        );
      }
    };
    const replaces = await hasLocalContentForImport();
    Alert.alert(
      "Restore this backup?",
      replaces
        ? `Backup from ${formatDate(createdAt)}.\n\nThe restore permanently deletes your current entries and media. Then it adds the backup. You cannot undo this.`
        : `Backup from ${formatDate(createdAt)}.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Restore", style: replaces ? "destructive" : "default", onPress: () => void run() },
      ]
    );
  };

  const turnOff = () => {
    const stop = async (deleteFromDrive: boolean) => {
      try {
        await turnOffDriveBackup({ deleteFromDrive });
        await syncDriveBackupSchedule();
      } catch (error) {
        reportError("driveBackup:turnOff", error);
        Alert.alert(
          deleteFromDrive ? "Can’t delete the backup" : "Can’t turn off Drive backup",
          messageFor(error, deleteFromDrive ? "Try again when you are online." : "Try again.")
        );
      }
    };
    Alert.alert(
      "Turn off Drive backup?",
      "OpenLog stops all backups to Google Drive. You can keep the backup there or delete it.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete backup",
          style: "destructive",
          onPress: () =>
            Alert.alert(
              "Delete the backup?",
              "This permanently deletes the OpenLog backup from Google Drive.",
              [
                { text: "Cancel", style: "cancel" },
                { text: "Delete", style: "destructive", onPress: () => void stop(true) },
              ]
            ),
        },
        { text: "Keep backup", onPress: () => void stop(false) },
      ]
    );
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
    activity.kind === "backup"
      ? stopBadge(cancelDriveBackup, "Stop backup")
      : connecting
        ? spinner
        : undefined;
  const restoreBadge =
    activity.kind === "restore" ? stopBadge(cancelDriveRestore, "Stop restore") : undefined;

  return (
    <>
      <SettingsGroup label="GOOGLE DRIVE">
        {config.enabled ? (
          <>
            <SettingsRow
              icon="cloud"
              title="Back up now"
              subtitle={activity.kind === "backup" && progress ? progress : statusLine}
              badge={backupBadge}
              showChevron={false}
              onPress={() => {
                if (!running) void backUpNow();
              }}
            />
            <View style={styles.details}>
              <ThemedText style={[styles.caption, { color: colors.textSecondary }]}>
                {`${config.accountEmail ?? "Google account"} · ${config.encrypted ? "Encrypted with your password" : "Not encrypted"}`}
              </ThemedText>
              {config.lastError ? (
                <ThemedText style={[styles.caption, { color: colors.destructive }]}>
                  {`Last attempt failed: ${config.lastError.message}`}
                </ThemedText>
              ) : null}
            </View>
            <ToggleRow
              label="Back up on Wi-Fi only"
              subtitle="Automatic backups run about once a day."
              value={config.wifiOnly}
              onValueChange={(wifiOnly) => updateDriveConfig({ wifiOnly })}
            />
          </>
        ) : (
          <SettingsRow
            icon="cloud"
            title="Back up to Google Drive"
            subtitle="Off. The backup goes to a hidden OpenLog folder in your Google account."
            badge={connecting ? spinner : undefined}
            onPress={() => void startSetup()}
          />
        )}
        <SettingsRow
          icon="rotate-ccw"
          title="Restore from Google Drive"
          subtitle={
            activity.kind === "restore" && progress
              ? progress
              : "Replace your timeline with a Drive backup"
          }
          badge={restoreBadge}
          showChevron={!running}
          onPress={() => void startRestore()}
        />
        {config.enabled ? (
          <Pressable
            onPress={turnOff}
            disabled={running}
            style={({ pressed }) => [styles.textButton, pressed && press]}
            accessibilityRole="button"
          >
            <ThemedText style={[typography.settingLabel, { color: colors.destructive }]}>
              Turn off Drive backup
            </ThemedText>
          </Pressable>
        ) : null}
      </SettingsGroup>

      <Sheet
        visible={flow.step === "setup"}
        onClose={() => setFlow({ step: "idle" })}
        keyboardBehavior="dock"
      >
        {flow.step === "setup" ? (
          <SetupForm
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

      <Sheet visible={flow.step === "pick"} onClose={() => setFlow({ step: "idle" })}>
        {flow.step === "pick" ? (
          <SnapshotPicker
            listing={flow.listing}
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
              const dataKey = await unlockDriveBackup(flow.listing.header, secret);
              setFlow({ step: "idle" });
              await confirmRestore({
                session: flow.session,
                listing: flow.listing,
                snapshot: flow.snapshot,
                dataKey,
              });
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
  secure = true,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  secure?: boolean;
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
        secureTextEntry={secure}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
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
  onCancel,
  onSubmit,
}: {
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
        "Can’t turn on backup",
        messageFor(error, "OpenLog cannot connect to Google Drive.")
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheet}>
      <SheetTitle
        title="Back up to Google Drive"
        body="OpenLog backs up to a hidden folder in your Google account. Only OpenLog can open this folder."
      />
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
      {encrypt ? (
        <>
          <SecretField value={password} onChange={setPassword} placeholder="Backup password" />
          <SecretField
            value={confirm}
            onChange={setConfirm}
            placeholder="Type the password again"
            onSubmit={() => void submit()}
          />
          <ThemedText style={[styles.body, { color: colors.destructive }]}>
            If you forget this password and lose the recovery code, nobody can restore the backup.
            OpenLog cannot reset the password.
          </ThemedText>
        </>
      ) : (
        <ThemedText style={[styles.body, { color: colors.textSecondary }]}>
          Without encryption, a person with access to your Google account can read the backup.
        </ThemedText>
      )}
      <SheetActions
        busy={busy}
        confirmLabel="Turn on"
        onCancel={onCancel}
        onConfirm={() => void submit()}
      />
    </View>
  );
}

function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const { theme } = useTheme();
  const { colors } = theme;
  return (
    <View style={styles.sheet}>
      <SheetTitle
        title="Save your recovery code"
        body="The recovery code restores the backup if you forget the password. OpenLog shows it only this one time. Write it down and keep it in a safe place."
      />
      <View style={[styles.codeBox, { backgroundColor: colors.surfaceMuted }]}>
        <ThemedText selectable weight="semibold" style={[styles.code, { color: colors.text }]}>
          {code}
        </ThemedText>
      </View>
      <SheetActions busy={false} confirmLabel="I saved it" onConfirm={onDone} />
    </View>
  );
}

function SnapshotPicker({
  listing,
  onCancel,
  onPick,
}: {
  listing: DriveBackupListing;
  onCancel: () => void;
  onPick: (snapshot: DriveFile) => void;
}) {
  const { theme } = useTheme();
  const { colors } = theme;
  return (
    <View style={styles.sheet}>
      <SheetTitle title="Choose a backup" body="OpenLog keeps the last 7 backups." />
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
  const { theme } = useTheme();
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
      <SheetTitle
        title="Enter the backup password"
        body="This backup is encrypted. Enter its password or its recovery code."
      />
      <SecretField
        value={secret}
        onChange={setSecret}
        placeholder="Password or recovery code"
        onSubmit={() => void submit()}
      />
      <ThemedText style={[styles.body, { color: theme.colors.textSecondary }]}>
        Without the password or the recovery code, nobody can open this backup.
      </ThemedText>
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
  details: {
    gap: 2,
    paddingVertical: space.xs,
  },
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
  textButton: {
    paddingVertical: space.sm,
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
