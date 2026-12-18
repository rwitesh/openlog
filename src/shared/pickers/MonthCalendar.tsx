import Feather from "@expo/vector-icons/Feather";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "@/shared/components/ThemedText";
import {
  addMonths,
  calendarCells,
  formatMonthYear,
  isSameDay,
  MONTHS_SHORT,
} from "@/shared/utils/dates";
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
const WEEKDAY_ROW_HEIGHT = 14 + space.sm;
// Twelve months in four rows fill the same height as the weekday row and six weeks.
const MONTH_CELL_HEIGHT = (WEEKDAY_ROW_HEIGHT + CELL_HEIGHT * 6) / 4;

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
        accessibilityRole="button"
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
  // Set while the month chooser shows; holds the year on screen.
  const [chooserYear, setChooserYear] = useState<number | null>(null);
  const viewDate = new Date(viewMonth);
  const today = new Date(todayTs);

  const step = (direction: -1 | 1) => {
    if (chooserYear === null) onChangeMonth(addMonths(viewMonth, direction));
    else setChooserYear(chooserYear + direction);
  };

  const pickMonth = (month: number) => {
    if (chooserYear === null) return;
    onChangeMonth(new Date(chooserYear, month, 1).getTime());
    setChooserYear(null);
  };

  return (
    <View>
      <View style={styles.monthRow}>
        <Pressable
          onPress={() => step(-1)}
          hitSlop={space.md}
          style={({ pressed }) => [styles.navBtn, pressed && press]}
          accessibilityRole="button"
          accessibilityLabel={chooserYear === null ? "Previous month" : "Previous year"}
        >
          <Feather name="chevron-left" size={metrics.iconMd} color={colors.textSecondary} />
        </Pressable>

        <Pressable
          onPress={() => setChooserYear(chooserYear === null ? viewDate.getFullYear() : null)}
          hitSlop={space.sm}
          style={({ pressed }) => [styles.titleBtn, pressed && press]}
          accessibilityRole="button"
          accessibilityLabel={
            chooserYear === null
              ? `${formatMonthYear(viewMonth)}, choose month and year`
              : "Back to days"
          }
        >
          <ThemedText weight="semibold" style={[styles.monthLabel, { color: colors.text }]}>
            {chooserYear === null ? formatMonthYear(viewMonth) : String(chooserYear)}
          </ThemedText>
          <Feather
            name={chooserYear === null ? "chevron-down" : "chevron-up"}
            size={metrics.iconSm}
            color={colors.textSecondary}
          />
        </Pressable>

        <Pressable
          onPress={() => step(1)}
          hitSlop={space.md}
          style={({ pressed }) => [styles.navBtn, pressed && press]}
          accessibilityRole="button"
          accessibilityLabel={chooserYear === null ? "Next month" : "Next year"}
        >
          <Feather name="chevron-right" size={metrics.iconMd} color={colors.textSecondary} />
        </Pressable>
      </View>

      {chooserYear === null ? (
        <>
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
        </>
      ) : (
        <View style={styles.grid}>
          {MONTHS_SHORT.map((label, month) => {
            const shown = chooserYear === viewDate.getFullYear() && month === viewDate.getMonth();
            const current = chooserYear === today.getFullYear() && month === today.getMonth();
            return (
              <View key={label} style={styles.monthSlot}>
                <Pressable
                  onPress={() => pickMonth(month)}
                  style={({ pressed }) => [
                    styles.cell,
                    styles.monthCell,
                    shown && { backgroundColor: colors.marker },
                    !shown && current && { borderColor: colors.marker, borderWidth: 1 },
                    pressed && press,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={formatMonthYear(new Date(chooserYear, month, 1).getTime())}
                  accessibilityState={{ selected: shown }}
                >
                  <ThemedText
                    weight={shown ? "semibold" : "regular"}
                    style={[styles.dayNum, { color: shown ? "#FFFFFF" : colors.text }]}
                  >
                    {label}
                  </ThemedText>
                </Pressable>
              </View>
            );
          })}
        </View>
      )}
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
  titleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  monthLabel: {
    fontSize: FONT_SIZE.xl,
    lineHeight: 22,
  },
  weekdayRow: {
    flexDirection: "row",
    height: WEEKDAY_ROW_HEIGHT,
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
  monthSlot: {
    width: `${100 / 3}%`,
    height: MONTH_CELL_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  // A pill the size of a day cell, so a chosen month reads as light as a chosen day.
  monthCell: {
    flex: 0,
    width: "72%",
    height: CELL_HEIGHT - CELL_GAP,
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
