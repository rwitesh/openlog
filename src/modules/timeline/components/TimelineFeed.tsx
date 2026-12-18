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
import { formatSoonWhen, isSameDay } from "@/shared/utils/dates";
import { press, radius, space, typography, useTheme } from "@/theme";
import { useNow } from "../hooks/useNow";
import type { TimelineItem } from "../types";
import { toTimelineItems } from "../utils/TimelineTransform";
import { entrySummary, upcomingWithin } from "../utils/upcoming";
import { TimelineRail } from "./TimelineRail";

interface TimelineProps {
  entries: Entry[];
  showDates?: boolean;
  paddingTop?: number;
  bottomInset: number;
  emptyTitle: string;
  emptyBody: string;
  animateFirst?: boolean;
  /** Folds future entries into an Upcoming bar above the present; a tap opens them. */
  foldUpcoming?: boolean;
  /** Limits the bar to the next this-many days. Later entries stay out of this feed. */
  upcomingDays?: number;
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

// Calm enough to read each entry; only the soonest few take turns.
const UPCOMING_ROTATE_MS = 4000;
const UPCOMING_ROTATE_COUNT = 3;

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

  const barUpcoming = useMemo(() => {
    const upcoming = entries.slice(0, upcomingCount);
    return upcomingDays === undefined
      ? upcoming
      : upcomingWithin({ upcoming, now, days: upcomingDays });
  }, [entries, upcomingCount, upcomingDays, now]);
  const shownUpcoming = upcomingOpen ? barUpcoming : [];
  const nowIndex = shownUpcoming.length ? shownUpcoming.length : -1;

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
                open={upcomingOpen}
                onToggle={() => setUpcomingOpen((open) => !open)}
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

/**
 * Closed, it names the soonest entries one at a time; open, the entries show in the feed below.
 * Entries are newest first, as in the feed.
 */
function UpcomingBar({
  entries,
  now,
  title,
  open,
  onToggle,
}: {
  entries: Entry[];
  now: number;
  title: string;
  open: boolean;
  onToggle: () => void;
}) {
  const { colors, motion } = useTheme();
  const soonest = useMemo(() => entries.slice(-UPCOMING_ROTATE_COUNT).reverse(), [entries]);
  const [turn, setTurn] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;
  const rotates = !open && soonest.length > 1 && motion.level !== "reduced";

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

  const shown = soonest[turn % soonest.length] ?? soonest[0];
  const when = formatSoonWhen(shown.createdAt, now);
  const summary = entrySummary(shown);

  return (
    <Pressable
      onPress={onToggle}
      style={({ pressed }) => [
        styles.upcomingBar,
        { backgroundColor: colors.surface, borderColor: colors.separator },
        pressed && press,
      ]}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${title}, ${entries.length}. Next: ${formatSoonWhen(soonest[0].createdAt, now)}, ${entrySummary(soonest[0])}`}
      accessibilityHint={open ? "Hides these entries" : "Shows these entries"}
    >
      <View style={styles.upcomingHead}>
        <ThemedText weight="semibold" style={[styles.monthLabel, { color: colors.textSecondary }]}>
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
            styles.upcomingNext,
            {
              opacity: fade,
              transform: [
                { translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) },
              ],
            },
          ]}
        >
          <ThemedText weight="semibold" style={[styles.upcomingWhen, { color: colors.marker }]}>
            {when}
          </ThemedText>
          <ThemedText numberOfLines={1} style={[styles.upcomingText, { color: colors.text }]}>
            {summary}
          </ThemedText>
        </Animated.View>
      )}
    </Pressable>
  );
}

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
  upcomingBar: {
    marginBottom: space.lg,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    gap: space.xs,
  },
  upcomingHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  upcomingNext: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: space.sm,
  },
  upcomingWhen: {
    fontSize: 13,
    lineHeight: 18,
  },
  upcomingText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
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
