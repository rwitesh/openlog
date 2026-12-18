import Feather from "@expo/vector-icons/Feather";
import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/shared/components/ThemedText";
import { addMonths, calendarCells, formatMonthYear, isSameDay } from "@/shared/utils/dates";
import { FONT_SIZE, metrics, press, radius, space, useTheme } from "@/theme";
import type { ThemeColors } from "@/theme/tokens";

const WEEKDAYS = [
  { id: "sun", label: "S" },
  { id: "mon", label: "M" },
  { id: "tue", label: "T" },
  { id: "wed", label: "W" },
  { id: "thu", label: "T" },
  { id: "fri", label: "F" },
  { id: "sat", label: "S" },
] as const;
const CELL_GAP = space.sm;
const CELL_HEIGHT = 48;

interface MonthCalendarProps {
  /** Start of the month on screen. */
  viewMonth: number;
  onChangeMonth: (monthTs: number) => void;
  selectedDate: number;
  onSelectDate: (dayTs: number) => void;
  /** Start-of-day times that hold at least one entry; each gets a dot. */
  entryDays: Set<number>;
}

interface CalendarDayProps {
  dayTs: number;
  selected: boolean;
  today: boolean;
  hasEntry: boolean;
  colors: ThemeColors;
  onPress: () => void;
}

function CalendarDay({ dayTs, selected, today, hasEntry, colors, onPress }: CalendarDayProps) {
  const dayNumber = new Date(dayTs).getDate();

  return (
    <View style={styles.cellSlot}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.cell,
          selected && { backgroundColor: colors.marker },
          !selected && today && { borderColor: colors.marker, borderWidth: 1 },
          pressed && press,
        ]}
        accessibilityLabel={new Date(dayTs).toDateString()}
        accessibilityState={{ selected }}
      >
        <ThemedText style={[styles.dayNum, { color: selected ? "#FFFFFF" : colors.text }]}>
          {dayNumber}
        </ThemedText>

        {hasEntry ? (
          <View style={[styles.dot, { backgroundColor: selected ? "#FFFFFF" : colors.marker }]} />
        ) : null}
      </Pressable>
    </View>
  );
}

/** A month grid with entry dots. The caller owns the month and the selection. */
export function MonthCalendar({
  viewMonth,
  onChangeMonth,
  selectedDate,
  onSelectDate,
  entryDays,
}: MonthCalendarProps) {
  const { colors } = useTheme().theme;
  const cells = useMemo(() => calendarCells(viewMonth), [viewMonth]);
  const todayTs = Date.now();

  return (
    <View>
      <View style={styles.monthRow}>
        <Pressable
          onPress={() => onChangeMonth(addMonths(viewMonth, -1))}
          hitSlop={space.md}
          style={({ pressed }) => [styles.navBtn, pressed && press]}
          accessibilityLabel="Previous month"
        >
          <Feather name="chevron-left" size={metrics.iconMd} color={colors.textSecondary} />
        </Pressable>

        <ThemedText weight="semibold" style={[styles.monthLabel, { color: colors.text }]}>
          {formatMonthYear(viewMonth)}
        </ThemedText>

        <Pressable
          onPress={() => onChangeMonth(addMonths(viewMonth, 1))}
          hitSlop={space.md}
          style={({ pressed }) => [styles.navBtn, pressed && press]}
          accessibilityLabel="Next month"
        >
          <Feather name="chevron-right" size={metrics.iconMd} color={colors.textSecondary} />
        </Pressable>
      </View>

      <View style={styles.weekdayRow}>
        {WEEKDAYS.map(({ id, label }) => (
          <View key={id} style={styles.weekdaySlot}>
            <ThemedText style={[styles.weekday, { color: colors.textTertiary }]}>
              {label}
            </ThemedText>
          </View>
        ))}
      </View>

      <View style={styles.grid}>
        {cells.map((cell) => {
          if (cell.dayTs === null) {
            return <View key={cell.key} style={styles.cellSlot} />;
          }
          const dayTs = cell.dayTs;
          return (
            <CalendarDay
              key={cell.key}
              dayTs={dayTs}
              selected={isSameDay(dayTs, selectedDate)}
              today={isSameDay(dayTs, todayTs)}
              hasEntry={entryDays.has(dayTs)}
              colors={colors}
              onPress={() => onSelectDate(dayTs)}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  monthRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: space.md,
  },
  navBtn: {
    width: metrics.btnMd,
    height: metrics.btnMd,
    alignItems: "center",
    justifyContent: "center",
  },
  monthLabel: {
    fontSize: FONT_SIZE.xl,
    lineHeight: 22,
  },
  weekdayRow: {
    flexDirection: "row",
    marginBottom: space.sm,
  },
  weekday: {
    textAlign: "center",
    fontSize: FONT_SIZE.xs,
    lineHeight: 14,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  weekdaySlot: {
    width: `${100 / 7}%`,
  },
  // A fixed height keeps the grid compact on wide screens, where square cells grow tall.
  cellSlot: {
    width: `${100 / 7}%`,
    height: CELL_HEIGHT,
    padding: CELL_GAP / 2,
  },
  cell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
  },
  dayNum: {
    fontSize: FONT_SIZE.lg,
    lineHeight: 20,
  },
  dot: {
    position: "absolute",
    bottom: 4,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
});
