import Feather from "@expo/vector-icons/Feather";
import { Pressable, StyleSheet, View } from "react-native";
import { SettingsRow } from "@/components/settings";
import { SheetActions, SheetTitle, ThemedText } from "@/components/ui";
import type { DriveFile } from "@/services/googleDrive/drive";
import { SNAPSHOTS_TO_KEEP } from "@/services/googleDrive/format";
import type { DriveBackupListing } from "@/services/googleDrive/restore";
import type { AutomaticBackup } from "@/services/googleDrive/state";
import { metrics, press, space, typography, useTheme } from "@/theme";
import { formatBackupDate } from "./backupRows";

export const AUTOMATIC_LABELS: Record<AutomaticBackup, string> = {
  daily: "Daily",
  weekly: "Weekly",
  off: "Off",
};

export function AutomaticPicker({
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
      <View>
        {options.map((option, index) => (
          <Pressable
            key={option}
            onPress={() => onPick(option)}
            style={({ pressed }) => [
              styles.listRow,
              { borderColor: colors.separator },
              index === options.length - 1 && styles.lastRow,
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
    </View>
  );
}

export function AccountPicker({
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
export function BackupFound({
  listing,
  accountEmail,
  onRestore,
  onBackUp,
  onCancel,
}: {
  listing: DriveBackupListing;
  accountEmail: string;
  onRestore: () => void;
  onBackUp: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={styles.sheet}>
      <SheetTitle
        title="Backup found"
        body={`${accountEmail} has a backup from ${formatBackupDate(listing.snapshots[0].createdAt)}.`}
      />
      {/* Restore comes first because it asks again before it changes anything. */}
      <SettingsRow
        icon="rotate-ccw"
        title="Restore"
        subtitle="Replaces the timeline on this phone. You choose the backup first."
        subtitleLines={0}
        onPress={onRestore}
      />
      <SettingsRow
        icon="cloud"
        title="Back up this phone"
        subtitle={`Starts now. New backups replace the old ones. OpenLog keeps the last ${SNAPSHOTS_TO_KEEP}.`}
        subtitleLines={0}
        showChevron={false}
        onPress={onBackUp}
      />
      <SheetActions secondary={{ label: "Cancel", onPress: onCancel }} />
    </View>
  );
}

export function SnapshotPicker({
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
      <View>
        {listing.snapshots.map(({ file, createdAt }, index) => (
          <Pressable
            key={file.id}
            onPress={() => onPick(file)}
            style={({ pressed }) => [
              styles.listRow,
              { borderColor: colors.separator },
              index === listing.snapshots.length - 1 && styles.lastRow,
              pressed && press,
            ]}
            accessibilityRole="button"
          >
            <ThemedText style={[typography.settingLabel, { color: colors.text }]}>
              {formatBackupDate(createdAt)}
            </ThemedText>
            <ThemedText style={[styles.caption, { color: colors.textSecondary }]}>
              {index === 0 ? "Latest" : ""}
            </ThemedText>
          </Pressable>
        ))}
      </View>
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

const styles = StyleSheet.create({
  caption: {
    fontSize: typography.caption.fontSize,
    lineHeight: 16,
  },
  sheet: {
    gap: space.md,
  },
  copyButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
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
