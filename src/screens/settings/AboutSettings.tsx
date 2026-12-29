import { useState } from "react";
import {
  Alert,
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SettingsGroup, SettingsRow, SettingsScreenScroll } from "@/components/settings";
import { Sheet, SheetActions, SheetTitle } from "@/components/ui/Sheet";
import { ThemedText } from "@/components/ui/ThemedText";
import { HIDE_PLUS } from "@/config/plus";
import {
  redeemAccessCode,
  removeAccessCode,
  usePlusStatus,
  usesAccessCode,
} from "@/services/purchases/purchases";
import { FONT_SIZE, fontFamily, metrics, radius, space, typography, useTheme } from "@/theme";
import { APP_VERSION } from "@/utils/appInfo";
import { confirmDestructive } from "@/utils/confirm";
import { reportError } from "@/utils/devLog";
import {
  APP_NAME,
  CHANGELOG_URL,
  PRIVACY_POLICY_URL,
  TERMS_URL,
  WEBSITE_URL,
} from "@/utils/product";

/** About — app branding, version, website link, and legal documents. */
export function AboutSettingsScreen() {
  const { theme } = useTheme();
  const { colors } = theme;
  const plusStatus = usePlusStatus();
  const [codeOpen, setCodeOpen] = useState(false);

  const openAccessCode = async () => {
    try {
      if (plusStatus !== "active") setCodeOpen(true);
      else if (await usesAccessCode()) confirmRemoveCode();
    } catch (error) {
      reportError("purchases:accessCode", error);
    }
  };

  const openUrl = (url: string) => {
    Linking.openURL(url).catch(() => {});
  };

  return (
    <SettingsScreenScroll>
      <View style={styles.header}>
        <View
          style={[
            styles.iconWrap,
            { borderColor: colors.separator, backgroundColor: colors.surface },
          ]}
        >
          <Image
            source={require("../../../assets/icon.png")}
            style={styles.icon}
            resizeMode="cover"
          />
        </View>

        <ThemedText weight="semibold" style={[styles.appName, { color: colors.text }]}>
          {APP_NAME}
        </ThemedText>

        <ThemedText style={[styles.tagline, { color: colors.textSecondary }]}>
          Keep writing simple, your life on a timeline.
        </ThemedText>

        {APP_VERSION ? (
          <Pressable
            // Apple does not let an app unlock features with its own codes.
            onLongPress={
              Platform.OS === "android" && !HIDE_PLUS ? () => void openAccessCode() : undefined
            }
            hitSlop={space.sm}
            style={[
              styles.versionBadge,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.separator },
            ]}
          >
            <ThemedText
              weight="medium"
              style={[styles.versionText, { color: colors.textSecondary }]}
            >
              Version {APP_VERSION}
            </ThemedText>
          </Pressable>
        ) : null}
      </View>

      <SettingsGroup label="LINKS &amp; RESOURCES">
        <SettingsRow
          icon="globe"
          title="Website"
          subtitle="rwitesh.github.io/openlog"
          onPress={() => openUrl(WEBSITE_URL)}
        />

        <SettingsRow
          icon="clock"
          title="Changelog"
          subtitle="See what’s new in OpenLog"
          onPress={() => openUrl(CHANGELOG_URL)}
        />

        <SettingsRow
          icon="shield"
          title="Privacy Policy"
          subtitle="How your data is handled"
          onPress={() => openUrl(PRIVACY_POLICY_URL)}
        />

        <SettingsRow
          icon="file-text"
          title="Terms and Conditions"
          subtitle="Usage terms and guidelines"
          onPress={() => openUrl(TERMS_URL)}
        />
      </SettingsGroup>

      <Sheet visible={codeOpen} onClose={() => setCodeOpen(false)} keyboardBehavior="dock">
        <AccessCodeForm onClose={() => setCodeOpen(false)} />
      </Sheet>

      <View style={styles.footer}>
        <ThemedText style={[styles.footerText, { color: colors.textTertiary }]}>
          Keep writing simple · Your life on a timeline
        </ThemedText>
      </View>
    </SettingsScreenScroll>
  );
}

function confirmRemoveCode() {
  confirmDestructive({
    title: "Remove access code?",
    message:
      "OpenLog+ turns off on this phone. Your entries stay. You can use the code again later.",
    confirmLabel: "Remove",
    onConfirm: async () => {
      try {
        await removeAccessCode();
      } catch (error) {
        reportError("purchases:removeAccessCode", error);
        Alert.alert("Can’t remove the code", "Try again.");
      }
    },
  });
}

function AccessCodeForm({ onClose }: { onClose: () => void }) {
  const { theme } = useTheme();
  const { colors } = theme;
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy || !code.trim()) return;
    setBusy(true);
    try {
      const result = await redeemAccessCode(code);
      if (result === "unlocked") {
        onClose();
        Alert.alert("OpenLog+ is on", "You can use all OpenLog+ features.");
      } else if (result === "invalid") {
        Alert.alert("This code does not work", "Check the code, then try again.");
      } else {
        Alert.alert("OpenLog+ is not available", "This version of the app cannot use codes.");
      }
    } catch (error) {
      reportError("purchases:accessCode", error);
      Alert.alert("Can’t check the code", "Check your connection, then try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.sheet}>
      <SheetTitle title="Access code" body="If you have a code for OpenLog+, type it here." />
      <TextInput
        value={code}
        onChangeText={setCode}
        placeholder="Code"
        placeholderTextColor={colors.textSecondary}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        style={[
          styles.input,
          {
            color: colors.text,
            backgroundColor: colors.surfaceMuted,
            fontFamily: fontFamily("regular", theme.fontFamily),
          },
        ]}
        accessibilityLabel="Access code"
      />
      <SheetActions
        busy={busy}
        secondary={{ label: "Cancel", onPress: onClose }}
        primary={{ label: "Continue", onPress: () => void submit() }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    gap: space.md,
  },
  input: {
    minHeight: metrics.btnLg,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    fontSize: FONT_SIZE.lg,
  },
  header: {
    alignItems: "center",
    paddingVertical: space.xl,
    paddingHorizontal: space.lg,
    gap: space.xs,
  },
  iconWrap: {
    width: 88,
    height: 88,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    marginBottom: space.sm,
  },
  icon: {
    width: "100%",
    height: "100%",
  },
  appName: {
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: 0.3,
  },
  tagline: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    maxWidth: 280,
    marginTop: 2,
  },
  versionBadge: {
    marginTop: space.sm,
    paddingHorizontal: space.md - 2,
    paddingVertical: space.xs - 2,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  versionText: {
    fontSize: typography.caption.fontSize,
    lineHeight: 16,
  },
  footer: {
    alignItems: "center",
    marginTop: space.xxl,
    paddingHorizontal: space.lg,
  },
  footerText: {
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
});
