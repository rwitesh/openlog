import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TimelineSearchLayer } from "@/components/search";
import { AddEntryFab, FAB_CLEARANCE, TimelineFeed, TimelineHeader } from "@/components/timeline";
import { HIDE_PLUS } from "@/config/plus";
import type { RootStackParamList } from "@/navigation/types";
import { useAppLocked } from "@/services/auth";
import { useTimelineEntries } from "@/services/entries/EntryStore";
import { remindAboutNotifications } from "@/services/notifications";
import { openPaywall } from "@/services/purchases/plusActions";
import { usePlusStatus } from "@/services/purchases/purchases";
import { useTheme } from "@/theme";
import { startOfDay } from "@/utils/dates";

type Nav = NativeStackNavigationProp<RootStackParamList, "Timeline">;

// Let the timeline settle before the notification reminder interrupts.
const REMINDER_DELAY_MS = 1200;

export function TimelineScreen({ navigation }: { navigation: Nav }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  const [searchActive, setSearchActive] = useState(false);
  // Only people without OpenLog+ see the diamond. "unknown" also hides it, so it never flashes
  // for subscribers and builds without purchases never show it.
  const plusStatus = usePlusStatus();
  const showPlus = !HIDE_PLUS && plusStatus === "inactive";

  const appLocked = useAppLocked();

  // An alert would show above the lock screen, so the reminder waits for the unlock.
  useFocusEffect(
    useCallback(() => {
      if (appLocked) return;
      const timer = setTimeout(() => void remindAboutNotifications(), REMINDER_DELAY_MS);
      return () => clearTimeout(timer);
    }, [appLocked])
  );

  // Newest-first feed; future entries load in full so Home can preview the nearest ones.
  const { entries, loadMore } = useTimelineEntries({ splitUpcoming: true });

  const openDay = useCallback(
    (ts: number) => navigation.navigate("Calendar", { dayTs: startOfDay(ts) }),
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
        onOpenCalendar={() => navigation.navigate("Calendar")}
        onOpenSettings={() => navigation.navigate("Settings")}
      />

      <TimelineFeed
        entries={entries}
        showDates
        bottomInset={FAB_CLEARANCE + insets.bottom}
        emptyTitle="A quiet timeline"
        emptyBody="Tap + to write, or open the calendar."
        animateFirst
        foldUpcoming
        upcomingDays={7}
        onOpenDay={openDay}
        onEndReached={loadMore}
      />

      {!searchActive ? <AddEntryFab onPress={() => navigation.navigate("Compose")} /> : null}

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
