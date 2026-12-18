import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useEntryDaysInMonth, useTimelineEntries } from "@/modules/entry";
import { AddEntryFab, FAB_CLEARANCE, TimelineFeed, useNow } from "@/modules/timeline";
import type { CalendarTab, RootStackParamList } from "@/navigation/types";
import { ScreenHeader, SegmentedRow, ThemedText } from "@/shared/components";
import { MonthCalendar } from "@/shared/pickers";
import { formatHeaderDate, isSameDay, startOfDay, startOfMonth } from "@/shared/utils/dates";
import { press, radius, space, typography, useTheme } from "@/theme";

type Props = NativeStackScreenProps<RootStackParamList, "Calendar">;

const TABS: { id: CalendarTab; label: string }[] = [
  { id: "calendar", label: "Calendar" },
  { id: "upcoming", label: "Upcoming" },
];

/** One day of the timeline under a month grid, or every future entry, soonest first. */
export function CalendarScreen({ route, navigation }: Props) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [tab, setTab] = useState<CalendarTab>(route.params?.tab ?? "calendar");
  const [dayTs, setDayTs] = useState(() => startOfDay(route.params?.dayTs ?? Date.now()));
  const [viewMonth, setViewMonth] = useState(() => startOfMonth(dayTs));
  const bottomInset = FAB_CLEARANCE + insets.bottom;

  const openDay = (ts: number) => {
    setDayTs(startOfDay(ts));
    setViewMonth(startOfMonth(ts));
    setTab("calendar");
  };

  const todayTs = Date.now();
  const awayFromToday =
    tab === "calendar" && (!isSameDay(dayTs, todayTs) || viewMonth !== startOfMonth(todayTs));

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <ScreenHeader
        title={tab === "calendar" ? formatHeaderDate(dayTs) : "Upcoming"}
        onBack={() => navigation.goBack()}
        right={
          awayFromToday ? (
            <Pressable
              onPress={() => openDay(Date.now())}
              hitSlop={space.sm}
              style={({ pressed }) => [styles.todayBtn, pressed && press]}
              accessibilityRole="button"
              accessibilityLabel="Go to today"
            >
              <ThemedText
                weight="medium"
                style={[typography.settingLabel, { color: colors.textSecondary }]}
              >
                Today
              </ThemedText>
            </Pressable>
          ) : undefined
        }
      />
      <View style={styles.tabs}>
        <SegmentedRow items={TABS} selected={tab} onSelect={setTab} />
      </View>

      {tab === "calendar" ? (
        <DayTab
          dayTs={dayTs}
          onSelectDay={setDayTs}
          viewMonth={viewMonth}
          onChangeMonth={setViewMonth}
          bottomInset={bottomInset}
        />
      ) : (
        <UpcomingTab onOpenDay={openDay} bottomInset={bottomInset} />
      )}

      {tab === "calendar" ? (
        <AddEntryFab onPress={() => navigation.navigate("Compose", { initialDate: dayTs })} />
      ) : null}
    </View>
  );
}

function DayTab({
  dayTs,
  onSelectDay,
  viewMonth,
  onChangeMonth,
  bottomInset,
}: {
  dayTs: number;
  onSelectDay: (dayTs: number) => void;
  viewMonth: number;
  onChangeMonth: (monthTs: number) => void;
  bottomInset: number;
}) {
  const entryDays = useEntryDaysInMonth(viewMonth);
  const { entries, isLoading, loadMore } = useTimelineEntries({ dayTs });
  const isToday = isSameDay(dayTs, Date.now());
  const { colors } = useTheme();

  return (
    <TimelineFeed
      // The previous day's rows must not linger while the new day loads.
      entries={isLoading ? [] : entries}
      loading={isLoading}
      header={
        <View
          style={[
            styles.calendar,
            { backgroundColor: colors.surface, borderColor: colors.separator },
          ]}
        >
          <MonthCalendar
            viewMonth={viewMonth}
            onChangeMonth={onChangeMonth}
            selectedDate={dayTs}
            onSelectDate={onSelectDay}
            entryDays={entryDays}
          />
        </View>
      }
      bottomInset={bottomInset}
      emptyTitle="A quiet day"
      emptyBody={isToday ? "Tap + to write." : "Tap + to add something for this day."}
      animateFirst={isToday}
      onEndReached={loadMore}
    />
  );
}

function UpcomingTab({
  onOpenDay,
  bottomInset,
}: {
  onOpenDay: (dayTs: number) => void;
  bottomInset: number;
}) {
  const now = useNow();
  const { entries, isLoading } = useTimelineEntries({ upcomingOnly: true });
  // Plans read forward in time, so this list runs soonest first.
  const soonestFirst = useMemo(
    () => entries.filter((entry) => entry.createdAt > now).reverse(),
    [entries, now]
  );

  return (
    <TimelineFeed
      entries={soonestFirst}
      loading={isLoading}
      showDates
      paddingTop={space.sm}
      bottomInset={bottomInset}
      emptyTitle="Nothing upcoming"
      emptyBody="Entries with a later date show up here."
      onOpenDay={onOpenDay}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  todayBtn: {
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  tabs: {
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
  },
  // A card sets the month apart from the day's entries below it. The feed pads its
  // right edge for the rail; the card wants even margins.
  calendar: {
    marginRight: space.lg - space.xxl,
    marginBottom: space.xl,
    padding: space.sm,
    paddingTop: space.md,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
