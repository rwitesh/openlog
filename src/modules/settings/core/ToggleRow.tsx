import type { ReactNode } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { ThemedText } from "@/shared/components/ThemedText";
import { space, typography, useTheme } from "@/theme";

interface ToggleRowProps {
  label: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (val: boolean) => void;
  disabled?: boolean;
  badge?: ReactNode;
}

export function ToggleRow({
  label,
  subtitle,
  value,
  onValueChange,
  disabled,
  badge,
}: ToggleRowProps) {
  const { theme } = useTheme();
  const { colors } = theme;

  return (
    <View style={styles.toggleRow}>
      <View style={styles.textWrap}>
        <ThemedText style={[typography.settingLabel, { color: colors.text }]}>{label}</ThemedText>
        {subtitle ? (
          <ThemedText style={[styles.subtitle, { color: colors.textSecondary }]}>
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {badge ? <View style={styles.badge}>{badge}</View> : null}
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityHint={subtitle}
        trackColor={{ false: colors.line, true: colors.marker }}
        thumbColor={colors.surface}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: space.sm,
  },
  textWrap: {
    flex: 1,
    paddingRight: space.md,
    gap: 2,
  },
  badge: {
    marginRight: space.sm,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
});
