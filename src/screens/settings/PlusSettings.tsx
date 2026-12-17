import { StyleSheet } from "react-native";
import { SettingsGroup, SettingsRow, SettingsScreenScroll } from "@/modules/settings";
import { openPaywall, restorePurchases } from "@/services/purchases/plusActions";
import { managePlus, usePlusStatus } from "@/services/purchases/purchases";
import { ThemedText } from "@/shared/components/ThemedText";
import { reportError } from "@/shared/utils/devLog";
import { space, typography, useTheme } from "@/theme";

/** OpenLog+ subscription: buy, manage or restore it. */
export function PlusSettingsScreen() {
  const { colors } = useTheme().theme;
  const hasPlus = usePlusStatus() === "active";

  return (
    <SettingsScreenScroll>
      <SettingsGroup>
        {hasPlus ? (
          <SettingsRow
            icon={{ ionicons: "diamond-outline" }}
            tint={colors.marker}
            title="OpenLog+ is active"
            subtitle="Manage your subscription"
            onPress={() => {
              managePlus().catch((error) => reportError("purchases:customerCenter", error));
            }}
          />
        ) : (
          <SettingsRow
            icon={{ ionicons: "diamond-outline" }}
            tint={colors.marker}
            title="Get OpenLog+"
            subtitle="Transcription and Google Drive backup"
            onPress={() => void openPaywall("plus_settings")}
          />
        )}
        <SettingsRow
          icon="rotate-ccw"
          title="Restore purchases"
          subtitle="Use OpenLog+ that you bought before"
          onPress={() => void restorePurchases()}
          showChevron={false}
        />
        <ThemedText style={[typography.caption, styles.caption, { color: colors.textSecondary }]}>
          Payments and cancellation go through Google Play.
        </ThemedText>
      </SettingsGroup>
    </SettingsScreenScroll>
  );
}

const styles = StyleSheet.create({
  caption: { paddingHorizontal: space.xs },
});
