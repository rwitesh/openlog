import { useEffect, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";

import { analytics } from "@/config/analytics";
import { SettingsGroup, SettingsScreenScroll } from "@/modules/settings";
import {
  authenticate,
  type EnrolledAuthLevel,
  getEnrolledAuthLevel,
  useBiometricLock,
} from "@/services/auth";
import { ThemedText } from "@/shared/components/ThemedText";
import { space, typography, useTheme } from "@/theme";

/** Privacy category screen: the biometric app lock. Backups live on the Data & backup screen. */
export function PrivacySettingsScreen() {
  const { theme } = useTheme();
  const { colors } = theme;
  const { enabled, setEnabled } = useBiometricLock();
  const [authLevel, setAuthLevel] = useState<EnrolledAuthLevel | null>(null);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    let active = true;

    getEnrolledAuthLevel().then((result) => {
      if (active) setAuthLevel(result);
    });

    return () => {
      active = false;
    };
  }, []);

  const caption = (() => {
    if (!authLevel) return "Checking device support";
    if (authLevel === "none") return "Set up biometrics or a device passcode to use the app lock.";
    if (authLevel === "passcode") return "Require your device passcode to open the app.";
    return "Require Face ID or fingerprint to open the app.";
  })();

  const handleToggle = async (value: boolean) => {
    if (!value) {
      setEnabled(false);
      analytics.capture("biometric_lock_disabled");
      return;
    }

    if (verifying || !authLevel || authLevel === "none") return;

    // Confirm with a live OS prompt (biometrics, or the device passcode on
    // passcode-only devices) before arming the lock.
    setVerifying(true);
    const confirmed = await authenticate("Enable app lock");
    setVerifying(false);

    if (confirmed) {
      setEnabled(true);
      analytics.capture("biometric_lock_enabled");
    }
  };

  return (
    <SettingsScreenScroll>
      <SettingsGroup label="SECURITY">
        <View style={styles.container}>
          <View style={styles.row}>
            <View style={styles.labelGroup}>
              <ThemedText style={[typography.settingLabel, { color: colors.text }]}>
                App Lock
              </ThemedText>
              <ThemedText style={[styles.caption, { color: colors.textSecondary }]}>
                {caption}
              </ThemedText>
            </View>
            <Switch
              value={enabled}
              onValueChange={(value) => void handleToggle(value)}
              disabled={!authLevel || authLevel === "none" || verifying}
              trackColor={{ false: colors.line, true: colors.marker }}
              thumbColor={colors.surface}
              accessibilityLabel="App lock setting"
            />
          </View>
        </View>
      </SettingsGroup>
    </SettingsScreenScroll>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: space.xs,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.lg,
    paddingVertical: space.sm,
  },
  labelGroup: {
    flex: 1,
    gap: 2,
  },
  caption: {
    fontSize: typography.caption.fontSize,
    lineHeight: 16,
  },
});
