import { Sheet } from "@/components/ui";
import { useDriveBackupConfig } from "@/services/googleDrive/state";
import { RecoveryCode, SetupForm, UnlockForm } from "./DriveBackupForms";
import { AccountPicker, AutomaticPicker, BackupFound, SnapshotPicker } from "./DriveBackupPickers";
import { backUpNow, setAutomatic } from "./driveBackupActions";
import { ACCOUNT_PURPOSE_TEXT, type DriveBackupFlow } from "./useDriveBackupFlow";

/** The sheets of the Google Drive backup. The flow shows one at a time. */
export function DriveBackupSheets({
  drive,
  isWatching,
}: {
  drive: DriveBackupFlow;
  isWatching: () => boolean;
}) {
  // `close` waits for the form that works. `dismiss` is for the sheets that only offer a choice.
  const { flow, setFlow, close } = drive;
  const dismiss = () => setFlow({ step: "idle" });
  const { automatic } = useDriveBackupConfig();
  return (
    <>
      <Sheet visible={flow.step === "found"} onClose={dismiss}>
        {flow.step === "found" ? (
          <BackupFound
            listing={flow.listing}
            accountEmail={flow.session.accountEmail ?? ""}
            onRestore={() =>
              setFlow({ step: "pick", session: flow.session, listing: flow.listing })
            }
            onBackUp={() => {
              setFlow({ step: "idle" });
              void drive.continueBackup(flow.session, flow.listing);
            }}
            onCancel={dismiss}
          />
        ) : null}
      </Sheet>

      <Sheet visible={flow.step === "setup"} onClose={close} keyboardBehavior="dock">
        {flow.step === "setup" ? (
          <SetupForm
            change={flow.change}
            onCancel={close}
            onSubmit={(password) => drive.finishSetup(flow.session, password)}
          />
        ) : null}
      </Sheet>

      <Sheet visible={flow.step === "recovery"} onClose={() => undefined}>
        {flow.step === "recovery" ? (
          <RecoveryCode
            code={flow.code}
            onDone={() => {
              setFlow({ step: "idle" });
              void backUpNow(isWatching);
            }}
          />
        ) : null}
      </Sheet>

      <Sheet visible={flow.step === "automatic"} onClose={dismiss}>
        {flow.step === "automatic" ? (
          <AutomaticPicker
            selected={automatic}
            onPick={(choice) => {
              dismiss();
              setAutomatic(choice);
            }}
          />
        ) : null}
      </Sheet>

      <Sheet visible={flow.step === "account"} onClose={dismiss}>
        {flow.step === "account" ? (
          <AccountPicker
            accounts={flow.accounts}
            selected={flow.selected}
            body={ACCOUNT_PURPOSE_TEXT[flow.purpose]}
            onPick={(email) => void drive.continueWithAccount(flow.purpose, email)}
            onAdd={() => void drive.addAccount(flow.purpose, flow.selected)}
            onCancel={dismiss}
          />
        ) : null}
      </Sheet>

      <Sheet visible={flow.step === "pick"} onClose={dismiss}>
        {flow.step === "pick" ? (
          <SnapshotPicker
            listing={flow.listing}
            accountEmail={flow.session.accountEmail ?? ""}
            onChangeAccount={() => void drive.chooseAccount("restore", flow.session.accountEmail)}
            onCancel={dismiss}
            onPick={(snapshot) =>
              void drive.pickSnapshot({ session: flow.session, listing: flow.listing, snapshot })
            }
          />
        ) : null}
      </Sheet>

      <Sheet visible={flow.step === "unlock"} onClose={close} keyboardBehavior="dock">
        {flow.step === "unlock" ? (
          <UnlockForm
            onStartNew={flow.snapshot ? undefined : () => drive.confirmStartNew(flow.session)}
            onCancel={close}
            onSubmit={(secret) => drive.unlock(flow, secret)}
          />
        ) : null}
      </Sheet>
    </>
  );
}
