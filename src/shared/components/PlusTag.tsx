import Ionicons from "@expo/vector-icons/Ionicons";
import { type StyleProp, View, type ViewStyle } from "react-native";
import { metrics, useTheme } from "@/theme";

/** Shows the OpenLog+ diamond on a control that needs OpenLog+. */
export function PlusTag({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme().theme;
  return (
    <View style={style} accessible accessibilityRole="image" accessibilityLabel="OpenLog+">
      <Ionicons name="diamond-outline" size={metrics.iconXs} color={colors.marker} />
    </View>
  );
}
