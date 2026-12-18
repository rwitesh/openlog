import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTimelineEntries } from "@/modules/entry";
import { TimelineSearchLayer } from "@/modules/search";
import { AddEntryFab, FAB_CLEARANCE, TimelineFeed, TimelineHeader } from "@/modules/timeline";
import type { RootStackParamList } from "@/navigation/types";
import { requestNotificationPermission } from "@/services/notifications";
import { openPaywall } from "@/services/purchases/plusActions";
import { usePlusStatus } from "@/services/purchases/purchases";
import { startOfDay } from "@/shared/utils/dates";
import { useTheme } from "@/theme";

type Nav = NativeStackNavigationProp<RootStackParamList, "Timeline">;

// Let the timeline settle before the OS permission dialog interrupts.
const PERMISSION_PROMPT_DELAY_MS = 1200;

export function TimelineScreen({ navigation }: { navigation: Nav }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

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
        onSeeAllUpcoming={() => navigation.navigate("Calendar", { tab: "upcoming" })}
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
