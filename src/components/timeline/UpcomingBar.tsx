import Feather from "@expo/vector-icons/Feather";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, LayoutAnimation, Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/ui/ThemedText";
import type { RootStackParamList } from "@/navigation/types";
import { press, radius, space, useTheme } from "@/theme";
import type { Entry } from "@/types/entry";
import { formatSoonWhen } from "@/utils/dates";
import { entrySummary } from "./upcoming";

// Calm enough to read each entry; only the soonest few take turns.
const UPCOMING_ROTATE_MS = 4000;
const UPCOMING_ROTATE_COUNT = 3;

/**
 * Closed, it names the next entry, taking turns with the few after it. Open, it lists every
 * entry it holds, soonest first. Entries arrive newest first, as in the feed.
 */
export function UpcomingBar({
  entries,
  now,
  title,
}: {
  entries: Entry[];
  now: number;
  title: string;
}) {
  const { colors, motion } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [open, setOpen] = useState(false);
  const soonestFirst = useMemo(() => [...entries].reverse(), [entries]);
  const [turn, setTurn] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;
  const turns = Math.min(soonestFirst.length, UPCOMING_ROTATE_COUNT);
  const rotates = !open && turns > 1 && motion.level !== "reduced";

  useEffect(() => {
    setTurn(0);
    fade.setValue(1);
    if (!rotates) return;
    const timer = setInterval(() => {
      Animated.timing(fade, { toValue: 0, duration: motion.fast, useNativeDriver: true }).start(
        ({ finished }) => {
          if (!finished) return;
          setTurn((current) => current + 1);
          Animated.timing(fade, {
            toValue: 1,
            duration: motion.normal,
            useNativeDriver: true,
          }).start();
        }
      );
    }, UPCOMING_ROTATE_MS);
    return () => {
      clearInterval(timer);
      fade.stopAnimation();
    };
  }, [rotates, fade, motion.fast, motion.normal]);

  const toggle = () => {
    if (motion.level !== "reduced")
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen((current) => !current);
  };

  const next = soonestFirst[0];
  const shown = soonestFirst[turn % Math.max(turns, 1)] ?? next;

  return (
    <View style={[styles.bar, { backgroundColor: colors.surface, borderColor: colors.separator }]}>
      <Pressable
        onPress={toggle}
        style={({ pressed }) => [styles.toggle, pressed && press]}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${title}, ${entries.length}. Next: ${formatSoonWhen(next.createdAt, now)}, ${entrySummary(next)}`}
        accessibilityHint={open ? "Hides the list" : "Lists these entries"}
      >
        <View style={styles.head}>
          <ThemedText weight="semibold" style={[styles.label, { color: colors.textSecondary }]}>
            {title} · {entries.length}
          </ThemedText>
          <Feather
            name={open ? "chevron-up" : "chevron-down"}
            size={16}
            color={colors.textSecondary}
          />
        </View>
        {open ? null : (
          <Animated.View
            style={[
              styles.line,
              {
                opacity: fade,
                transform: [
                  { translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) },
                ],
              },
            ]}
          >
            <UpcomingLineText entry={shown} now={now} />
          </Animated.View>
        )}
      </Pressable>

      {open
        ? soonestFirst.map((entry) => (
            <Pressable
              key={entry.id}
              onPress={() => navigation.navigate("Compose", { entryId: entry.id, mode: "view" })}
              style={({ pressed }) => [styles.line, styles.row, pressed && press]}
              accessibilityRole="button"
            >
              <UpcomingLineText entry={entry} now={now} />
            </Pressable>
          ))
        : null}
    </View>
  );
}

function UpcomingLineText({ entry, now }: { entry: Entry; now: number }) {
  const { colors } = useTheme();
  return (
    <>
      <ThemedText weight="semibold" style={[styles.when, { color: colors.marker }]}>
        {formatSoonWhen(entry.createdAt, now)}
      </ThemedText>
      <ThemedText numberOfLines={1} style={[styles.text, { color: colors.text }]}>
        {entrySummary(entry)}
      </ThemedText>
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    marginBottom: space.lg,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  toggle: {
    gap: space.xs,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
  line: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: space.sm,
  },
  row: {
    paddingTop: space.sm + 2,
  },
  when: {
    fontSize: 13,
    lineHeight: 18,
  },
  text: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
  },
});
