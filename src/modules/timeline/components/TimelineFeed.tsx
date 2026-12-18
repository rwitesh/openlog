import Feather from "@expo/vector-icons/Feather";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { formatBadgeDate, isSameDay } from "@/shared/utils/dates";
import { press, radius, space, typography, useTheme } from "@/theme";
import type { TimelineItem } from "../types";
import { toTimelineItems } from "../utils/TimelineTransform";
import { TimelineRail } from "./TimelineRail";

interface TimelineProps {
  entries: Entry[];
  showDates?: boolean;
  paddingTop?: number;
  bottomInset: number;
  emptyTitle: string;
  emptyBody: string;
  animateFirst?: boolean;
  /** When set, entries after this time fold into an Upcoming bar above the present. */
  now?: number;
  /** The tag this feed is filtered to; rows leave it out because the header names it. */
  activeTagId?: string;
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
  now,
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
  const [upcomingOpen, setUpcomingOpen] = useState(false);

  // Entries are newest first, so every future entry comes before the first past one.
  const upcomingCount = useMemo(() => {
    if (now === undefined) return 0;
    const firstPast = entries.findIndex((entry) => entry.createdAt <= now);
    return firstPast === -1 ? entries.length : firstPast;
  }, [entries, now]);
  const nextUpcoming = upcomingCount > 0 ? entries[upcomingCount - 1] : undefined;
  const firstPastIndex = upcomingOpen ? upcomingCount : 0;

  const items = useMemo(
    () => toTimelineItems(upcomingOpen ? entries : entries.slice(upcomingCount), showDates),
    [entries, upcomingCount, upcomingOpen, showDates]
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

  if (!entries.length) {
    return (
      <View style={[styles.empty, { paddingTop, paddingBottom: bottomInset }]}>
        <ThemedText weight="semibold" style={[typography.emptyTitle, { color: colors.text }]}>
          {emptyTitle}
        </ThemedText>
        <ThemedText style={[typography.emptyBody, { color: colors.textSecondary }]}>
          {emptyBody}
        </ThemedText>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        ref={listRef}
        style={styles.list}
        data={items}
        keyExtractor={(item) => item.entry.id}
        ListHeaderComponent={
          nextUpcoming ? (
            <UpcomingBar
              count={upcomingCount}
              nextTs={nextUpcoming.createdAt}
              open={upcomingOpen}
              onToggle={() => setUpcomingOpen((open) => !open)}
            />
          ) : null
        }
        renderItem={({ item, index }) => (
          <View>
            {upcomingOpen && upcomingCount > 0 && index === firstPastIndex ? <NowTag /> : null}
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
                  index === firstPastIndex &&
                  isSameDay(item.entry.createdAt, Date.now())
                }
              />
            </TimelineRail>
          </View>
        )}
        contentContainerStyle={[styles.content, { paddingTop, paddingBottom: bottomInset }]}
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

function UpcomingBar({
  count,
  nextTs,
  open,
  onToggle,
}: {
  count: number;
  nextTs: number;
  open: boolean;
  onToggle: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onToggle}
      style={({ pressed }) => [
        styles.upcomingBar,
        { backgroundColor: colors.surfaceMuted, borderColor: colors.separator },
        pressed && press,
      ]}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${count} upcoming ${count === 1 ? "entry" : "entries"}`}
      accessibilityHint={open ? "Hides upcoming entries" : "Shows upcoming entries"}
    >
      <ThemedText weight="semibold" style={[styles.upcomingCount, { color: colors.textSecondary }]}>
        {count} upcoming
      </ThemedText>
      <ThemedText numberOfLines={1} style={[styles.upcomingNext, { color: colors.textTertiary }]}>
        {open ? null : `Next: ${formatBadgeDate(nextTs)}`}
      </ThemedText>
      <Feather name={open ? "chevron-up" : "chevron-down"} size={14} color={colors.textTertiary} />
    </Pressable>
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
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.xxxl,
    gap: space.xs + 2,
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
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginBottom: space.lg,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  upcomingCount: {
    fontSize: 13,
    lineHeight: 18,
  },
  upcomingNext: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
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
