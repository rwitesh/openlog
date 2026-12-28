import Feather from "@expo/vector-icons/Feather";
import { Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/ui/ThemedText";
import { metrics, press, space, typography, useTheme } from "@/theme";
import { formatBadgeDate, formatTime } from "@/utils/dates";

import { chip } from "./ChipStyles";

interface DateTimeBadgesProps {
  when: number;
  onOpenDate?: () => void;
  onOpenTime?: () => void;
  readOnly?: boolean;
}

export function DateTimeBadges({
  when,
  onOpenDate,
  onOpenTime,
  readOnly = false,
}: DateTimeBadgesProps) {
  const { colors } = useTheme().theme;
  const color = readOnly ? colors.textSecondary : colors.text;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={readOnly ? undefined : onOpenDate}
        disabled={readOnly || !onOpenDate}
        style={({ pressed }) => [chip.base, !readOnly && pressed && press]}
        accessibilityLabel={readOnly ? "Entry date" : "Change entry date"}
        accessibilityRole={readOnly ? undefined : "button"}
      >
        <Feather name="calendar" size={metrics.iconSm} color={color} />
        <ThemedText weight="medium" style={[typography.caption, { color }]}>
          {formatBadgeDate(when)}
        </ThemedText>
      </Pressable>

      <Pressable
        onPress={readOnly ? undefined : onOpenTime}
        disabled={readOnly || !onOpenTime}
        style={({ pressed }) => [chip.base, !readOnly && pressed && press]}
        accessibilityLabel={readOnly ? "Entry time" : "Change entry time"}
        accessibilityRole={readOnly ? undefined : "button"}
      >
        <Feather name="clock" size={metrics.iconSm} color={color} />
        <ThemedText weight="medium" style={[typography.caption, { color }]}>
          {formatTime(when)}
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "nowrap",
    gap: space.sm,
    marginTop: space.sm,
    marginBottom: space.sm,
    // With the badge padding, the first icon lines up with the text below.
    marginHorizontal: space.md,
  },
});
