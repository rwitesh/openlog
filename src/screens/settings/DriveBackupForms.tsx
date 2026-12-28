import Feather from "@expo/vector-icons/Feather";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Switch, TextInput, View } from "react-native";
import { SheetActions, SheetTitle, ThemedText } from "@/components/ui";
import { driveErrorMessage, WrongBackupSecretError } from "@/services/googleDrive/format";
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
import { reportError } from "@/utils/devLog";
import { isCancelled } from "./driveBackupActions";

const MIN_PASSWORD_LENGTH = 8;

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

export function SetupForm({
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
    if (busy) return;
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
        driveErrorMessage(error, "Check your connection, then try again.")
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

export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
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

export function UnlockForm({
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
      Alert.alert("Can’t open the backup", driveErrorMessage(error));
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
  sheet: {
    gap: space.md,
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
});
