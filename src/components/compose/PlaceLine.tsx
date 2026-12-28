import Feather from "@expo/vector-icons/Feather";
import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { LocationDetail } from "@/components/entry/LocationDetail";
import { Sheet } from "@/components/ui/Sheet";
import { ThemedText } from "@/components/ui/ThemedText";
import { locationPlaceTitle } from "@/services/location/location";
import { metrics, press, space, typography, useTheme } from "@/theme";
import type { EntryLocation } from "@/types/entry";

interface PlaceLineProps {
  place: EntryLocation | null;
  onPress?: () => void;
  /** Hides the line when there is no place, and shows the place details on a tap. */
  readOnly?: boolean;
}

/** The entry's place, which shares a row with the tags under the date. */
export function PlaceLine({ place, onPress, readOnly = false }: PlaceLineProps) {
  const { colors } = useTheme().theme;
  const [detailsOpen, setDetailsOpen] = useState(false);

  if (readOnly && !place) return null;

  const label = place ? locationPlaceTitle(place) : "Add place";

  return (
    <>
      <Pressable
        onPress={readOnly ? () => setDetailsOpen(true) : onPress}
        hitSlop={{ top: space.sm, bottom: space.sm }}
        style={({ pressed }) => [styles.line, pressed && press]}
        accessibilityRole="button"
        accessibilityLabel={place ? `Place: ${label}` : label}
        accessibilityHint={place && !readOnly ? "Change or remove the place" : undefined}
      >
        <Feather name="map-pin" size={metrics.iconXs} color={colors.textSecondary} />
        <ThemedText
          weight="medium"
          numberOfLines={1}
          style={[typography.caption, styles.name, { color: colors.textSecondary }]}
        >
          {label}
        </ThemedText>
      </Pressable>

      {readOnly && place ? (
        <Sheet visible={detailsOpen} onClose={() => setDetailsOpen(false)}>
          <LocationDetail location={place} />
        </Sheet>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs + 2,
    maxWidth: "100%",
    paddingVertical: space.xs + 1,
    paddingRight: space.sm,
  },
  name: { flexShrink: 1 },
});
