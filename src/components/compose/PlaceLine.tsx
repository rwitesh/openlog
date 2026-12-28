import Feather from "@expo/vector-icons/Feather";
import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { LocationDetail } from "@/components/entry/LocationDetail";
import { Sheet } from "@/components/ui/Sheet";
import { ThemedText } from "@/components/ui/ThemedText";
import { locationPlaceTitle } from "@/services/location/location";
import { metrics, press, space, typography, useTheme } from "@/theme";
import type { EntryLocation } from "@/types/entry";

import { chip } from "./ChipStyles";

interface PlaceLineProps {
  place: EntryLocation | null;
  onPress?: () => void;
  /** Hides the line when there is no place, and shows the place details on a tap. */
  readOnly?: boolean;
}

/** The entry's place, on its own line under the date. */
export function PlaceLine({ place, onPress, readOnly = false }: PlaceLineProps) {
  const { colors } = useTheme().theme;
  const [detailsOpen, setDetailsOpen] = useState(false);

  if (readOnly && !place) return null;

  const color = readOnly || !place ? colors.textSecondary : colors.text;
  const label = place ? locationPlaceTitle(place) : "Add place";

  return (
    <>
      <Pressable
        onPress={readOnly ? () => setDetailsOpen(true) : onPress}
        style={({ pressed }) => [chip.base, styles.line, pressed && press]}
        accessibilityRole="button"
        accessibilityLabel={place ? `Place: ${label}` : label}
        accessibilityHint={place && !readOnly ? "Change or remove the place" : undefined}
      >
        <Feather name="map-pin" size={metrics.iconSm} color={color} />
        <ThemedText
          weight="medium"
          numberOfLines={1}
          style={[typography.caption, styles.name, { color }]}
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
  // Lines up with the date above it, and sits close to it.
  line: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    marginTop: -space.sm,
    marginBottom: space.sm,
    paddingHorizontal: space.xxl,
  },
  name: { flexShrink: 1 },
});
