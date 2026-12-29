import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { StyleSheet, View } from "react-native";
import { SettingsGroup, SettingsRow, SettingsScreenScroll } from "@/components/settings";
import type { RootStackParamList } from "@/navigation/types";
import { useBiometricLock } from "@/services/auth";
import { useProfile } from "@/services/profile/ProfileContext";
import { openPaywall } from "@/services/purchases/plusActions";
import {
  managePlus,
  type PlusStatus,
  usePlusStatus,
  usePlusVisible,
} from "@/services/purchases/purchases";
import { ACCENT_OPTIONS, type ThemeMode, usePreferences, useTheme } from "@/theme";
import { APP_VERSION } from "@/utils/appInfo";
import { reportError } from "@/utils/devLog";

type Props = NativeStackScreenProps<RootStackParamList, "Settings">;

const THEME_LABELS: Record<ThemeMode, string> = {
  light: "Light",
  dark: "Dark",
  system: "System",
};

const PLUS_SUBTITLES: Record<PlusStatus, string> = {
  active: "Active",
  inactive: "Inactive",
  unknown: "Transcription and Drive backup",
};

/**
 * Settings hub — deliberately short. One row per category; each pushes its
 * own screen (registered in App.tsx) so categories can grow without
 * lengthening this list. Category screens compose the section editors
 * from the building blocks in `components/settings`.
 */
export function SettingsScreen({ navigation }: Props) {
  const { theme, isDark } = useTheme();
  const { preferences } = usePreferences();
  const { name } = useProfile();
  const { enabled: biometricLock } = useBiometricLock();
  const plusStatus = usePlusStatus();
  const plusVisible = usePlusVisible();
  const { colors } = theme;

  const { appearance } = preferences;

  const accent = ACCENT_OPTIONS.find((a) => a.id === appearance.accent) ?? ACCENT_OPTIONS[0];
  const accentColor = isDark ? accent.colorDark : accent.colorLight;

  return (
    <SettingsScreenScroll>
      {plusVisible ? (
        <SettingsGroup>
          <SettingsRow
            icon={{ ionicons: "diamond-outline" }}
            title="OpenLog+"
            subtitle={PLUS_SUBTITLES[plusStatus]}
            tint={colors.marker}
            // The RevenueCat screens hold purchase, restore and cancellation, so OpenLog has none.
            onPress={() => {
              if (plusStatus === "active") {
                managePlus().catch((error) => reportError("purchases:customerCenter", error));
              } else void openPaywall("plus_settings");
            }}
          />
        </SettingsGroup>
      ) : null}

      <SettingsGroup>
        <SettingsRow
          icon="user"
          title="Profile"
          subtitle={name?.trim() || "Your local profile"}
          onPress={() => navigation.navigate("SettingsProfile")}
        />

        <SettingsRow
          icon="droplet"
          title="Appearance"
          subtitle={`${THEME_LABELS[appearance.mode]} · ${accent.label}`}
          badge={
            <View
              style={[
                styles.accentSwatch,
                { backgroundColor: accentColor, borderColor: colors.separator },
              ]}
            />
          }
          onPress={() => navigation.navigate("SettingsAppearance")}
        />

        <SettingsRow
          icon="eye"
          title="Accessibility"
          subtitle="Text size & animation level"
          onPress={() => navigation.navigate("SettingsAccessibility")}
        />

        {plusVisible ? (
          <SettingsRow
            icon="mic"
            title="Transcription"
            subtitle="Voice notes to text"
            onPress={() => navigation.navigate("SettingsTranscription")}
          />
        ) : null}

        <SettingsRow
          icon="lock"
          title="Privacy"
          subtitle={biometricLock ? "App lock on" : "App lock off"}
          onPress={() => navigation.navigate("SettingsPrivacy")}
        />

        <SettingsRow
          icon="hard-drive"
          title="Data & backup"
          subtitle={plusVisible ? "Drive, local backup, storage" : "Local backup, storage"}
          onPress={() => navigation.navigate("SettingsDataBackup")}
        />

        <SettingsRow
          icon="info"
          title="About"
          subtitle={APP_VERSION ? `Version ${APP_VERSION}` : "App info"}
          onPress={() => navigation.navigate("SettingsAbout")}
        />
      </SettingsGroup>
    </SettingsScreenScroll>
  );
}

const styles = StyleSheet.create({
  accentSwatch: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
