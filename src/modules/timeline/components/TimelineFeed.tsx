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
import { EntryRow } from "@/modules/entry";
import { ThemedText } from "@/shared/components/ThemedText";
import type { Entry } from "@/shared/types";
import { isSameDay } from "@/shared/utils/dates";
import { press, radius, space, typography, useTheme } from "@/theme";
import { useNow } from "../hooks/useNow";
import type { TimelineItem } from "../types";
import { toTimelineItems } from "../utils/TimelineTransform";
import { upcomingPreview } from "../utils/upcoming";
import { TimelineRail } from "./TimelineRail";

interface TimelineProps {
  entries: Entry[];
  showDates?: boolean;
  paddingTop?: number;
  bottomInset: number;
  emptyTitle: string;
  emptyBody: string;
  animateFirst?: boolean;
  /** Shows only a few future entries above the present, under an Upcoming row. */
  foldUpcoming?: boolean;
  /** Where "See all" goes. Without it, the row expands every future entry in place. */
  onSeeAllUpcoming?: () => void;
  /** Scrolls with the list above the entries, also when there are none. */
  header?: ReactElement;
  /** Holds back the empty state while the first page loads. */
  loading?: boolean;
  /** The tag this feed is filtered to; rows leave it out because the header names it. */
  activeTagId?: string;
  onOpenDay?: (dayTs: number) => void;
  onEndReached?: () => void;
}

const SCROLL_TOP_THRESHOLD = 400;

type UpcomingAction = "See all" | "Show all" | "Show less";
const UPCOMING_ACTION_ICON = {
  "See all": "chevron-right",
  "Show all": "chevron-down",
  "Show less": "chevron-up",
} as const;

export function TimelineFeed({
  entries,
  showDates = false,
  paddingTop = 0,
  bottomInset,
  emptyTitle,
  emptyBody,
  animateFirst = false,
  foldUpcoming = false,
  onSeeAllUpcoming,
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
  const [upcomingOpen, setUpcomingOpen] = useState(false);

  // Entries are newest first, so every future entry comes before the first past one.
  const upcomingCount = useMemo(() => {
    if (!foldUpcoming) return 0;
    const firstPast = entries.findIndex((entry) => entry.createdAt <= now);
    return firstPast === -1 ? entries.length : firstPast;
  }, [entries, now, foldUpcoming]);

  useEffect(() => {
    if (upcomingCount === 0) setUpcomingOpen(false);
  }, [upcomingCount]);

  const shownUpcoming = useMemo(() => {
    const upcoming = entries.slice(0, upcomingCount);
    return upcomingOpen ? upcoming : upcomingPreview(upcoming, now);
  }, [entries, upcomingCount, upcomingOpen, now]);
  const nowIndex = upcomingCount > 0 ? shownUpcoming.length : -1;

  const items = useMemo(
    () => toTimelineItems([...shownUpcoming, ...entries.slice(upcomingCount)], showDates),
    [shownUpcoming, entries, upcomingCount, showDates]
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

  let upcomingAction: UpcomingAction | undefined;
  if (onSeeAllUpcoming) upcomingAction = "See all";
  else if (upcomingOpen) upcomingAction = "Show less";
  else if (shownUpcoming.length < upcomingCount) upcomingAction = "Show all";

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
            {upcomingCount > 0 ? (
              <UpcomingRow
                count={upcomingCount}
                action={upcomingAction}
                onPress={onSeeAllUpcoming ?? (() => setUpcomingOpen((open) => !open))}
              />
            ) : null}
          </>
        }
        ListEmptyComponent={emptyState}
        renderItem={({ item, index }) => (
          <View>
            {index === nowIndex ? <NowTag /> : null}
            {item.showMonth && item.monthLabel ? (
              <View style={styles.monthHeaderRow}>
                <View
                  style={[
                    styles.monthPill,
                    {
                      backgroundColor: colors.surfaceMuted,
                      borderColor: colors.separator,
                    },
                  ]}
                >
                  <ThemedText
                    weight="semibold"
                    style={[styles.monthLabel, { color: colors.textSecondary }]}
                  >
                    {item.monthLabel}
                  </ThemedText>
                </View>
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
                animate={
                  animateFirst &&
                  index === Math.max(nowIndex, 0) &&
                  isSameDay(item.entry.createdAt, Date.now())
                }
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

/** Heads the future entries; its action opens the rest of them. */
function UpcomingRow({
  count,
  action,
  onPress,
}: {
  count: number;
  action?: UpcomingAction;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.monthHeaderRow, styles.upcomingRow]}>
      <View
        style={[
          styles.monthPill,
          { backgroundColor: colors.surfaceMuted, borderColor: colors.separator },
        ]}
      >
        <ThemedText weight="semibold" style={[styles.monthLabel, { color: colors.textSecondary }]}>
          Upcoming
        </ThemedText>
      </View>
      <View style={[styles.monthLine, { backgroundColor: colors.separator }]} />
      {action ? (
        <Pressable
          onPress={onPress}
          hitSlop={space.sm}
          style={({ pressed }) => [styles.upcomingAction, pressed && press]}
          accessibilityRole="button"
          accessibilityLabel={
            action === "Show less"
              ? "Show fewer upcoming entries"
              : `${action} ${count} upcoming entries`
          }
        >
          <ThemedText weight="medium" style={[styles.monthLabel, { color: colors.textSecondary }]}>
            {action === "Show less" ? action : `${action} ${count}`}
          </ThemedText>
          <Feather name={UPCOMING_ACTION_ICON[action]} size={14} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Separates future from past entries while the Upcoming list is open. */
function NowTag() {
  const { colors } = useTheme();
  return (
    <View style={styles.nowRow}>
      <View style={[styles.nowTag, { backgroundColor: `${colors.accent}1F` }]}>
        <ThemedText weight="semibold" style={[styles.nowLabel, { color: colors.accent }]}>
          Now
        </ThemedText>
      </View>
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
  // Extra room keeps the Upcoming row from reading as one more month heading.
  upcomingRow: {
    paddingBottom: space.lg,
  },
  upcomingAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  nowRow: {
    flexDirection: "row",
    paddingBottom: space.sm,
  },
  nowTag: {
    paddingHorizontal: space.sm + 2,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  nowLabel: {
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
});
