import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTimelineEntries } from "@/modules/entry";
import { TimelineSearchLayer } from "@/modules/search";
import { AddEntryFab, FAB_CLEARANCE, TimelineFeed, TimelineHeader } from "@/modules/timeline";
import type { RootStackParamList } from "@/navigation/types";
import { requestNotificationPermission } from "@/services/notifications";
import { openPaywall } from "@/services/purchases/plusActions";
import { usePlusStatus } from "@/services/purchases/purchases";
import { CalendarPicker } from "@/shared/pickers";
import { startOfDay } from "@/shared/utils/dates";
import { useTheme } from "@/theme";

type Nav = NativeStackNavigationProp<RootStackParamList, "Timeline">;

// Let the timeline settle before the OS permission dialog interrupts.
const PERMISSION_PROMPT_DELAY_MS = 1200;

export function TimelineScreen({ navigation }: { navigation: Nav }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  const [dayPickerOpen, setDayPickerOpen] = useState(false);
  const [searchActive, setSearchActive] = useState(false);
  // Only people without OpenLog+ see the diamond. "unknown" also hides it, so it never flashes
  // for subscribers and builds without purchases never show it.
  const plusStatus = usePlusStatus();
  const showPlus = plusStatus === "inactive";

  const permissionAskedRef = useRef(false);

  // Focus, not mount: onboarding lands here via both goBack and replace.
  useFocusEffect(
    useCallback(() => {
      if (permissionAskedRef.current) return;
      permissionAskedRef.current = true;

      const timer = setTimeout(
        () => void requestNotificationPermission(),
        PERMISSION_PROMPT_DELAY_MS
      );
      return () => clearTimeout(timer);
    }, [])
  );

  // Newest-first feed; future entries load in full so they can fold above the Now line.
  const { entries, loadMore } = useTimelineEntries({ splitUpcoming: true });

  // Entries move under the Now line when the screen comes back, not while you read it.
  const [now, setNow] = useState(Date.now);
  useFocusEffect(useCallback(() => setNow(Date.now()), []));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setNow(Date.now());
    });
    return () => subscription.remove();
  }, []);

  const openDay = useCallback(
    (ts: number) => navigation.navigate("Day", { dayTs: startOfDay(ts) }),
    [navigation]
  );

  const closeSearch = useCallback(() => setSearchActive(false), []);

  const openEntryFromSearch = useCallback(
    (entryId: string) => {
      setSearchActive(false);
      navigation.navigate("Compose", { entryId, mode: "view" });
    },
    [navigation]
  );

  const openTagFromSearch = useCallback(
    (tagId: string) => {
      setSearchActive(false);
      navigation.push("Tag", { tagId });
    },
    [navigation]
  );

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <TimelineHeader
        hasPlus={plusStatus === "active"}
        onOpenPlus={showPlus ? () => void openPaywall("home") : undefined}
        onOpenSearch={() => setSearchActive(true)}
        onOpenCalendar={() => setDayPickerOpen(true)}
        onOpenSettings={() => navigation.navigate("Settings")}
      />

      <TimelineFeed
        entries={entries}
        showDates
        bottomInset={FAB_CLEARANCE + insets.bottom}
        emptyTitle="A quiet timeline"
        emptyBody="Tap + to write, or open the calendar."
        animateFirst
        now={now}
        onOpenDay={openDay}
        onEndReached={loadMore}
      />

      {!searchActive ? <AddEntryFab onPress={() => navigation.navigate("Compose")} /> : null}

      <CalendarPicker
        visible={dayPickerOpen}
        selectedDate={Date.now()}
        onSelectDate={openDay}
        onClose={() => setDayPickerOpen(false)}
      />

      {searchActive ? (
        <TimelineSearchLayer
          onClose={closeSearch}
          onOpenEntry={openEntryFromSearch}
          onOpenTag={openTagFromSearch}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
