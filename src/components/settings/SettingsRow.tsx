import Feather from "@expo/vector-icons/Feather";
import Ionicons from "@expo/vector-icons/Ionicons";
import { LinearGradient } from "expo-linear-gradient";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/ui/ThemedText";
import { press, radius, space, useTheme } from "@/theme";

/** A Feather icon name, or an Ionicons icon that Feather lacks, such as the OpenLog+ diamond. */
export type SettingsRowIcon =
  | keyof typeof Feather.glyphMap
  | { ionicons: keyof typeof Ionicons.glyphMap };

function RowIcon({ icon, color }: { icon: SettingsRowIcon; color: string }) {
  if (typeof icon === "string") return <Feather name={icon} size={18} color={color} />;
  return <Ionicons name={icon.ionicons} size={18} color={color} />;
}

interface SettingsRowProps {
  icon: SettingsRowIcon;
  title: string;
  subtitle: string;
  /** Shows the subtitle in the error color, and all of it, so the advice is not cut off. */
  subtitleIsError?: boolean;
  /** The most lines the subtitle can use. 0 shows all of it. */
  subtitleLines?: number;
  badge?: ReactNode;
  onPress: () => void;
  onLongPress?: () => void;
  /** Hide the chevron for immediate actions (alerts, direct toggles). */
  showChevron?: boolean;
  accessibilityLabel?: string;
  /**
   * Fills the icon circle with a gradient of this colour and draws the icon in white, to set one
   * row apart, such as OpenLog+. Takes a #RRGGBB colour.
   */
  tint?: string;
}

/** Mixes a #RRGGBB colour with white. `amount` 0 keeps the colour, 1 gives white. */
function lighten(color: string, amount: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
  const channel = (start: number) => {
    const value = Number.parseInt(color.slice(start, start + 2), 16);
    return Math.round(value + (255 - value) * amount)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/**
 * The universal settings row: icon, title, current-value subtitle, optional
 * leading badge, chevron. Every editor on the Settings screen opens through
 * one of these.
 */
export function SettingsRow({
  icon,
  title,
  subtitle,
  subtitleIsError = false,
  subtitleLines = subtitleIsError ? 0 : 1,
  badge,
  onPress,
  showChevron = true,
  accessibilityLabel,
  tint,
  onLongPress,
}: SettingsRowProps) {
  const { theme } = useTheme();
  const { colors } = theme;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: colors.surfaceMuted,
          borderColor: colors.separator,
        },
        pressed && press,
      ]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || `${title}, ${subtitle}`}
    >
      <View style={styles.left}>
        {tint ? (
          <LinearGradient
            colors={[lighten(tint, 0.3), tint]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.iconWrap, styles.iconFilled]}
          >
            <RowIcon icon={icon} color="#FFFFFF" />
          </LinearGradient>
        ) : (
          <View
            style={[
              styles.iconWrap,
              { backgroundColor: colors.surface, borderColor: colors.separator },
            ]}
          >
            <RowIcon icon={icon} color={colors.text} />
          </View>
        )}

        <View style={styles.textWrap}>
          <ThemedText weight="semibold" style={[styles.title, { color: colors.text }]}>
            {title}
          </ThemedText>
          <ThemedText
            style={[
              styles.subtitle,
              { color: subtitleIsError ? colors.destructive : colors.textSecondary },
            ]}
            numberOfLines={subtitleLines}
          >
            {subtitle}
          </ThemedText>
        </View>
      </View>

      <View style={styles.right}>
        {badge}
        {showChevron ? (
          <Feather name="chevron-right" size={18} color={colors.textTertiary} />
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: space.md - 2,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    gap: space.md,
  },
  left: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md - 2,
    flex: 1,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  iconFilled: { borderWidth: 0 },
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
  right: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs + 3,
  },
});
