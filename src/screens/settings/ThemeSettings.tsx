import Feather from "@expo/vector-icons/Feather";
import { Pressable, StyleSheet, View } from "react-native";
import { LiveThemePreview, SettingsEditorScreen } from "@/components/settings";
import { ThemedText } from "@/components/ui/ThemedText";
import {
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  press,
  radius,
  space,
  type ThemeMode,
  usePreferences,
  useTheme,
} from "@/theme";

const THEME_OPTIONS: { id: ThemeMode; title: string; subtitle: string }[] = [
  { id: "light", title: "Light", subtitle: "Washi Linen" },
  { id: "dark", title: "Dark", subtitle: "Nocturne Warm" },
  { id: "system", title: "System", subtitle: "Match Device" },
];

export function ThemeSettingsScreen() {
  const { theme, isDark } = useTheme();
  const { colors } = theme;
  const { preferences, setAppearance } = usePreferences();
  const currentMode = preferences.appearance.mode;

  return (
    <SettingsEditorScreen preview={<LiveThemePreview />}>
      <View style={styles.list}>
        {THEME_OPTIONS.map((opt) => {
          const isSelected = currentMode === opt.id;
          const dark = opt.id === "system" ? isDark : opt.id === "dark";
          const swatch = dark ? DEFAULT_DARK_THEME : DEFAULT_LIGHT_THEME;

          return (
            <Pressable
              key={opt.id}
              onPress={() => setAppearance({ mode: opt.id })}
              style={({ pressed }) => [
                styles.optionCard,
                {
                  backgroundColor: colors.surfaceMuted,
                  borderColor: isSelected ? colors.accent : colors.separator,
                },
                isSelected && styles.optionCardSelected,
                pressed && press,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${opt.title} theme`}
            >
              <View
                style={[
                  styles.swatchBox,
                  {
                    backgroundColor: swatch.background,
                    borderColor: colors.separator,
                  },
                ]}
              >
                <View
                  style={[
                    styles.miniCard,
                    {
                      backgroundColor: swatch.surface,
                      borderColor: colors.separator,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.miniLinePrimary,
                      {
                        backgroundColor: swatch.text,
                      },
                    ]}
                  />
                  <View
                    style={[
                      styles.miniLineSecondary,
                      {
                        backgroundColor: swatch.textSecondary,
                      },
                    ]}
                  />
                </View>
              </View>

              <View style={styles.textWrap}>
                <ThemedText weight="semibold" style={[styles.title, { color: colors.text }]}>
                  {opt.title}
                </ThemedText>
                <ThemedText style={[styles.subtitle, { color: colors.textSecondary }]}>
                  {opt.subtitle}
                </ThemedText>
              </View>

              <View
                style={[
                  styles.radioDot,
                  {
                    borderColor: isSelected ? colors.accent : colors.textTertiary,
                    backgroundColor: isSelected ? colors.accent : "transparent",
                  },
                ]}
              >
                {isSelected ? <Feather name="check" size={11} color={colors.background} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </SettingsEditorScreen>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: space.sm + 2,
    paddingBottom: space.xs,
  },
  optionCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    gap: space.md,
  },
  optionCardSelected: {
    borderWidth: 2,
  },
  swatchBox: {
    width: 52,
    height: 40,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 5,
    justifyContent: "center",
  },
  miniCard: {
    flex: 1,
    borderRadius: 3,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 3,
    gap: 3,
    justifyContent: "center",
  },
  miniLinePrimary: {
    height: 3,
    width: "75%",
    borderRadius: 1.5,
  },
  miniLineSecondary: {
    height: 2.5,
    width: "50%",
    borderRadius: 1.25,
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    lineHeight: 19,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  radioDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
