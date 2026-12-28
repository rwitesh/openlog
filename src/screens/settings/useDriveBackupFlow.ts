import { useRef, useState } from "react";
import { Alert } from "react-native";
import { syncDriveBackupSchedule } from "@/services/googleDrive/background";
import {
  connectForDriveBackup,
  continueDriveBackup,
  driveNetworkProblem,
  startNewDriveBackup,
  turnOffDriveBackup,
} from "@/services/googleDrive/backup";
import {
  chooseDriveAccount,
  DriveBackupError,
  type DriveFile,
  type DriveSession,
  listDriveAccounts,
} from "@/services/googleDrive/drive";
import { driveErrorMessage, fromBase64 } from "@/services/googleDrive/format";
import { type DriveBackupListing, unlockDriveBackup } from "@/services/googleDrive/restore";
import { loadDataKey, useDriveActivity, useDriveBackupConfig } from "@/services/googleDrive/state";
import { openPaywall } from "@/services/purchases/plusActions";
import { usePlusStatus } from "@/services/purchases/purchases";
import { confirmDestructive } from "@/utils/confirm";
import { reportError } from "@/utils/devLog";
import { backUpNow, confirmRestore, isCancelled } from "./driveBackupActions";

/** What happens after the person picks a Google account. */
type AccountPurpose = "setup" | "restore" | "switch";

export const ACCOUNT_PURPOSE_TEXT: Record<AccountPurpose, string> = {
  setup: "OpenLog backs up to the Google Drive of this account, or restores a backup from it.",
  restore: "OpenLog looks for a backup in the Google Drive of this account.",
  switch: "OpenLog saves future backups in the Google Drive of this account.",
};

type Flow =
  | { step: "idle" }
  | { step: "account"; purpose: AccountPurpose; accounts: string[]; selected: string | null }
  | { step: "found"; session: DriveSession; listing: DriveBackupListing }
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

export type DriveBackupFlow = ReturnType<typeof useDriveBackupFlow>;

/** The steps that set up, switch, unlock, or restore a Google Drive backup, one sheet at a time. */
export function useDriveBackupFlow(isWatching: () => boolean) {
  const config = useDriveBackupConfig();
  const running = useDriveActivity().kind !== "idle";
  const [flow, setFlow] = useState<Flow>({ step: "idle" });
  // Which control waits for Google or for a new backup header.
  const [connecting, setConnecting] = useState<"setup" | "restore" | "encryption" | null>(null);
  // Stops a double tap from opening the account list or the system chooser twice.
  const choosing = useRef(false);
  // While a sheet deletes, creates, or opens a backup, closing it would hide the result, and the
  // result can be a recovery code that OpenLog shows only once.
  const sheetBusy = useRef(false);
  const plusStatus = usePlusStatus();
  // The account and the key stay saved, so backup continues when OpenLog+ is active again.
  const lapsed = config.enabled && plusStatus === "inactive";

  const close = () => {
    if (!sheetBusy.current) setFlow({ step: "idle" });
  };

  const whileSheetBusy = async (work: () => Promise<void>) => {
    // An app lock removes the form, and a new one does not know that the work still runs.
    if (sheetBusy.current) return;
    sheetBusy.current = true;
    try {
      await work();
    } finally {
      sheetBusy.current = false;
    }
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
        setFlow({ step: "found", session, listing: existing });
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
        driveErrorMessage(error, "Check your connection, then try again.")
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
    void backUpNow(isWatching);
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
      Alert.alert("Can’t open your Google accounts", driveErrorMessage(error));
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
    if (lapsed) return backUpNow(isWatching);
    if (!(await openPaywall("settings"))) return;
    await chooseAccount("setup", null);
  };

  const openRestore = async () => {
    if (!(await openPaywall("settings"))) return;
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
      void backUpNow(isWatching);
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
        driveErrorMessage(error, "Check your connection, then try again.")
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
      await confirmRestore({ session, listing, snapshot, dataKey: null, isWatching });
      return;
    }
    // This device already holds the key of the backup that it writes to.
    const stored = config.backupId === listing.header.backupId ? await loadDataKey() : null;
    if (stored) {
      setFlow({ step: "idle" });
      await confirmRestore({ session, listing, snapshot, dataKey: fromBase64(stored), isWatching });
      return;
    }
    setFlow({ step: "unlock", session, listing, snapshot });
  };

  const changeEncryption = async (encrypt: boolean) => {
    if (connecting || running || !config.accountEmail) return;
    // This deletes the backup and makes a new one, so it must not start when no backup can run.
    if (!(await openPaywall("settings"))) return;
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
        Alert.alert("Can’t change encryption", driveErrorMessage(error));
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
    if (!(await openPaywall("settings"))) return;
    const run = async () => {
      try {
        await turnOffDriveBackup({ deleteFromDrive: false, reason: "account_switch" });
        await syncDriveBackupSchedule();
      } catch (error) {
        reportError("driveBackup:switchAccount", error);
        Alert.alert("Can’t switch account", driveErrorMessage(error));
        return;
      }
      if (!(await startSetup(chosen))) {
        Alert.alert("Google Drive backup is off", "Turn it on to choose an account.");
      }
    };
    Alert.alert(
      `Switch to ${chosen}?`,
      `Backups to ${previous} stop. That backup stays on Google Drive. Backup stays off until you finish the setup.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Switch", onPress: () => void run() },
      ]
    );
  };

  const unlock = (
    { session, listing, snapshot }: Extract<Flow, { step: "unlock" }>,
    secret: string
  ) =>
    whileSheetBusy(async () => {
      const dataKey = await unlockDriveBackup(listing.header, secret);
      setFlow({ step: "idle" });
      if (snapshot) await confirmRestore({ session, listing, snapshot, dataKey, isWatching });
      else await resumeBackup({ session, listing, dataKey });
    });

  return {
    flow,
    setFlow,
    connecting,
    lapsed,
    close,
    turnOn,
    openRestore,
    changeEncryption,
    chooseAccount,
    addAccount,
    continueWithAccount,
    continueBackup,
    pickSnapshot,
    confirmStartNew,
    finishSetup: (session: DriveSession, password: string | null) =>
      whileSheetBusy(() => finishSetup(session, password)),
    unlock,
  };
}
