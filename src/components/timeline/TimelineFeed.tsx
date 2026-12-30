import Feather from "@expo/vector-icons/Feather";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { EntryRow } from "@/components/entry";
import { ThemedText } from "@/components/ui/ThemedText";
import { press, radius, space, typography, useTheme } from "@/theme";
import type { Entry } from "@/types/entry";
import { addDays, isSameDay, startOfDay } from "@/utils/dates";
import { TimelineRail } from "./TimelineRail";
import { toTimelineItems } from "./TimelineTransform";
import type { TimelineItem } from "./types";
import { UpcomingBar } from "./UpcomingBar";
import { upcomingWithin } from "./upcoming";
import { useNow } from "./useNow";

interface TimelineProps {
  entries: Entry[];
  showDates?: boolean;
  paddingTop?: number;
  bottomInset: number;
  emptyTitle: string;
  emptyBody: string;
  animateFirst?: boolean;
  /** Moves future entries out of the feed into an Upcoming bar above it. */
  foldUpcoming?: boolean;
  /** Limits the bar to tomorrow through this many days. Later entries stay out of this feed. */
  upcomingDays?: number;
  /** Scrolls with the list above the entries, also when there are none. */
  header?: ReactElement;
  /** Holds back the empty state while the first page loads. */
  loading?: boolean;
  /** The tag this feed is filtered to; rows leave it out because the header names it. */
  activeTagId?: string;
  /** A month label opens the day of the entry below it, so its month shows with a day that has entries. */
  onOpenDay?: (dayTs: number) => void;
  onEndReached?: () => void;
}

const SCROLL_TOP_THRESHOLD = 400;

export function TimelineFeed({
  entries,
  showDates = false,
  paddingTop = 0,
  bottomInset,
  emptyTitle,
  emptyBody,
  animateFirst = false,
  foldUpcoming = false,
  upcomingDays,
  header,
  loading = false,
  activeTagId,
  onOpenDay,
  onEndReached,
}: TimelineProps) {
  const { theme } = useTheme();
  const { colors } = theme;

  const listRef = useRef<FlatList<TimelineItem>>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const showScrollTopRef = useRef(false);
  const anim = useRef(new Animated.Value(0)).current;
  const now = useNow();

  // Entries are newest first, so the days after today come before everything else.
  // Later today stays in the feed, because it is still today.
  const upcomingCount = useMemo(() => {
    if (!foldUpcoming) return 0;
    const tomorrow = addDays(startOfDay(now), 1);
    const firstPast = entries.findIndex((entry) => entry.createdAt < tomorrow);
    return firstPast === -1 ? entries.length : firstPast;
  }, [entries, now, foldUpcoming]);

  const barUpcoming = useMemo(() => {
    const upcoming = entries.slice(0, upcomingCount);
    return upcomingDays === undefined
      ? upcoming
      : upcomingWithin({ upcoming, now, days: upcomingDays });
  }, [entries, upcomingCount, upcomingDays, now]);
  const items = useMemo(
    () => toTimelineItems(entries.slice(upcomingCount), showDates),
    [entries, upcomingCount, showDates]
  );

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    const shouldShow = y > SCROLL_TOP_THRESHOLD;
    if (shouldShow !== showScrollTopRef.current) {
      showScrollTopRef.current = shouldShow;
      setShowScrollTop(shouldShow);
    }
  }, []);

  useEffect(() => {
    Animated.spring(anim, {
      toValue: showScrollTop ? 1 : 0,
      friction: 8,
      tension: 50,
      useNativeDriver: true,
    }).start();
  }, [showScrollTop, anim]);

  const scrollToTop = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  const emptyState = loading ? null : (
    <View style={styles.empty}>
      <ThemedText
        weight="semibold"
        style={[styles.emptyText, typography.emptyTitle, { color: colors.text }]}
      >
        {emptyTitle}
      </ThemedText>
      <ThemedText style={[styles.emptyText, typography.emptyBody, { color: colors.textSecondary }]}>
        {emptyBody}
      </ThemedText>
    </View>
  );

  return (
    <View style={styles.container}>
      <FlatList
        ref={listRef}
        style={styles.list}
        data={items}
        keyExtractor={(item) => item.entry.id}
        ListHeaderComponent={
          <>
            {header}
            {barUpcoming.length ? (
              <UpcomingBar
                entries={barUpcoming}
                now={now}
                title={upcomingDays === undefined ? "Upcoming" : `Next ${upcomingDays} days`}
              />
            ) : null}
          </>
        }
        ListEmptyComponent={emptyState}
        renderItem={({ item, index }) => (
          <View>
            {item.showMonth && item.monthLabel ? (
              <View style={styles.monthHeaderRow}>
                <Pressable
                  onPress={onOpenDay ? () => onOpenDay(item.dayTs) : undefined}
                  disabled={!onOpenDay}
                  hitSlop={space.sm}
                  style={({ pressed }) => [
                    styles.monthPill,
                    {
                      backgroundColor: colors.surfaceMuted,
                      borderColor: colors.separator,
                    },
                    pressed && press,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${item.monthLabel} in the calendar`}
                >
                  <ThemedText
                    weight="semibold"
                    style={[styles.monthLabel, { color: colors.textSecondary }]}
                  >
                    {item.monthLabel}
                  </ThemedText>
                </Pressable>
                <View style={[styles.monthLine, { backgroundColor: colors.separator }]} />
              </View>
            ) : null}
            <TimelineRail
              dayTs={item.dayTs}
              showDate={item.showDate}
              isFirst={index === 0}
              isLast={item.isLast}
              onMarkerPress={onOpenDay ? () => onOpenDay(item.dayTs) : undefined}
            >
              <EntryRow
                entry={item.entry}
                activeTagId={activeTagId}
                animate={animateFirst && index === 0 && isSameDay(item.entry.createdAt, Date.now())}
              />
            </TimelineRail>
          </View>
        )}
        contentContainerStyle={[
          styles.content,
          !items.length && styles.contentEmpty,
          { paddingTop, paddingBottom: bottomInset },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={handleScroll}
        scrollEventThrottle={32}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.7}
      />

      <Animated.View
        pointerEvents={showScrollTop ? "auto" : "none"}
        style={[
          styles.scrollTopWrap,
          {
            bottom: bottomInset + space.xs,
            opacity: anim,
            transform: [
              {
                translateY: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [12, 0],
                }),
              },
              {
                scale: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.92, 1],
                }),
              },
            ],
          },
        ]}
      >
        <Pressable
          onPress={scrollToTop}
          style={({ pressed }) => [
            styles.scrollTopBtn,
            {
              backgroundColor: colors.surface,
              borderColor: colors.line,
            },
            pressed && styles.scrollTopPressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Back to top"
        >
          <Feather name="arrow-up" size={13} color={colors.textSecondary} />
          <ThemedText
            weight="medium"
            style={[styles.scrollTopText, { color: colors.textSecondary }]}
          >
            Back to top
          </ThemedText>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  content: {
    paddingLeft: space.lg,
    paddingRight: space.xxl,
  },
  contentEmpty: {
    flexGrow: 1,
  },
  empty: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: space.xxxl,
    gap: space.xs + 2,
  },
  // Full-width centred text: Android clips shrink-wrapped centred text in a list.
  emptyText: {
    textAlign: "center",
  },
  scrollTopWrap: {
    position: "absolute",
    alignSelf: "center",
    zIndex: 20,
  },
  scrollTopBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingVertical: 7,
    paddingHorizontal: space.md,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  scrollTopPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.96 }],
  },
  scrollTopText: {
    fontSize: 12,
    letterSpacing: 0.2,
  },
  monthHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingBottom: space.sm,
  },
  monthPill: {
    paddingHorizontal: space.sm + 2,
    paddingVertical: 3,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  monthLabel: {
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
  monthLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    opacity: 0.6,
  },
});
