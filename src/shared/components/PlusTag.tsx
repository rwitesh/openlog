import { type StyleProp, StyleSheet, type TextStyle } from "react-native";
import { BASE_FONT_SIZE, useTheme } from "@/theme";
import { ThemedText } from "./ThemedText";

/** Marks a control that needs OpenLog+. */
export function PlusTag({ style }: { style?: StyleProp<TextStyle> }) {
  const { colors } = useTheme().theme;
  return (
    <ThemedText weight="medium" style={[styles.tag, { color: colors.marker }, style]}>
      PLUS
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  tag: { fontSize: BASE_FONT_SIZE.xxs, lineHeight: 14, letterSpacing: 0.6 },
});
