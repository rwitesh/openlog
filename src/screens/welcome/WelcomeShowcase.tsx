import Feather from "@expo/vector-icons/Feather";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  Animated,
  Image,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Waveform } from "@/components/audio";
import { ComposeAttachments, DateTimeBadges } from "@/components/compose";
import { EntryRow, TagChip } from "@/components/entry";
import { TimelineRail } from "@/components/timeline";
import { ThemedText } from "@/components/ui/ThemedText";
import { metrics, press, radius, space, typography, useTheme } from "@/theme";
import type { Entry, Tag } from "@/types/entry";

const SHOWCASE_SLIDES = [
  {
    key: "capture",
    title: "Capture life as it happens",
    subtitle: "Text, photos, voice notes, files. Whatever is on your mind.",
  },
  {
    key: "voice",
    title: "Say it out loud",
    subtitle: "Record a voice note when typing feels slow.",
  },
  {
    key: "timeline",
    title: "An unbroken timeline",
    subtitle: "Everything on one thread, kept on your phone. Back it up anytime.",
  },
] as const;

type SlideKey = (typeof SHOWCASE_SLIDES)[number]["key"];

// Local clock times, so the samples read the same in every time zone.
const at = (month: number, day: number, hour: number, minute: number) =>
  new Date(2026, month - 1, day, hour, minute).getTime();

// Bundled CC0 photos (Unsplash, via Wikimedia Commons). The URIs go through the same image
// components that show real entry photos.
const RAIN_PHOTO = Image.resolveAssetSource(require("../../../assets/welcome/rain-window.jpg")).uri;
const COFFEE_PHOTO = Image.resolveAssetSource(require("../../../assets/welcome/coffee.jpg")).uri;

const SAMPLE_PLACE = { latitude: 35.0116, longitude: 135.7681, name: "Kyoto" };
const TAG_TRAVEL: Tag = { id: "sample-travel", name: "Travel", colorId: "sage" };

const TIMELINE_SAMPLES: Entry[] = [
  {
    id: "sample-coffee",
    createdAt: at(8, 28, 8, 40),
    updatedAt: at(8, 28, 8, 40),
    text: "Morning coffee on the balcony. The street is still quiet.",
    images: [COFFEE_PHOTO],
    audios: [],
    attachments: [],
    tags: [],
    location: SAMPLE_PLACE,
  },
  {
    id: "sample-tickets",
    createdAt: at(8, 14, 21, 30),
    updatedAt: at(8, 14, 21, 30),
    text: "Train tickets for the trip.",
    images: [],
    audios: [],
    attachments: [
      { uri: "sample-tickets.pdf", name: "Tickets.pdf", mime: "application/pdf", size: 184_000 },
    ],
    tags: [],
  },
];

/** Shows a sample of real app UI; it takes no touches and stays out of the screen reader. */
function SampleFrame({ children, inset = false }: { children: ReactNode; inset?: boolean }) {
  const { colors } = useTheme().theme;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.sampleFrame,
        inset && styles.sampleFrameInset,
        { backgroundColor: colors.surface, borderColor: colors.separator },
      ]}
    >
      {children}
    </View>
  );
}

function BlinkingCursor() {
  const { colors, motion } = useTheme().theme;
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (motion.level === "reduced") return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0, duration: 480, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 480, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [opacity, motion.level]);

  return <Animated.View style={[styles.cursor, { backgroundColor: colors.accent, opacity }]} />;
}

function CaptureSample() {
  const { colors, typography: themeType } = useTheme().theme;
  return (
    <SampleFrame>
      <DateTimeBadges when={at(8, 28, 22, 42)} location={SAMPLE_PLACE} readOnly />
      <View style={styles.composeBody}>
        <View style={styles.composeLine}>
          <ThemedText style={[themeType.composerText, styles.shrink, { color: colors.text }]}>
            Rain on the window all evening.
          </ThemedText>
          <BlinkingCursor />
        </View>
        <View style={styles.chipRow}>
          <TagChip tag={TAG_TRAVEL} />
        </View>
      </View>
      <View style={styles.composeMedia}>
        <ComposeAttachments imageUris={[RAIN_PHOTO]} onRemoveImage={() => {}} />
      </View>
    </SampleFrame>
  );
}

/** The shape of two spoken sentences with a pause between them. */
const SAMPLE_LEVELS = [
  0.1, 0.3, 0.5, 0.7, 0.8, 0.6, 0.65, 0.9, 0.7, 0.5, 0.4, 0.6, 0.75, 1, 0.85, 0.6, 0.45, 0.35, 0.2,
  0.1, 0.1, 0.1, 0.1, 0.1, 0.25, 0.45, 0.7, 0.85, 0.65, 0.8, 0.95, 0.7, 0.5, 0.6, 0.7, 0.9, 0.75,
  0.55, 0.65, 0.8, 0.6, 0.4, 0.5, 0.35, 0.2, 0.15, 0.1, 0.1,
];

// Copies the layout of VoiceNotePlayer: that component opens a native audio player, and the
// welcome screen has no recording for it to load.
function VoiceNoteSample() {
  const { colors } = useTheme().theme;
  return (
    <View
      style={[
        styles.voiceNote,
        { backgroundColor: colors.surfaceMuted, borderColor: colors.separator },
      ]}
    >
      <View style={[styles.voicePlay, { backgroundColor: colors.marker }]}>
        <Feather name="play" size={metrics.iconSm} color="#FFFFFF" />
      </View>
      <View style={styles.voiceWave}>
        <Waveform levels={SAMPLE_LEVELS} />
        <ThemedText style={[typography.caption, { color: colors.textSecondary }]}>0:42</ThemedText>
      </View>
      <View style={[styles.transcribeBtn, { borderColor: colors.separator }]}>
        <Feather name="type" size={metrics.iconXs} color={colors.textSecondary} />
        <ThemedText weight="medium" style={[styles.transcribeText, { color: colors.text }]}>
          Transcribe
        </ThemedText>
      </View>
    </View>
  );
}

function VoiceSample() {
  const { colors, typography: themeType } = useTheme().theme;
  return (
    <SampleFrame>
      <DateTimeBadges when={at(8, 28, 19, 10)} readOnly />
      <View style={styles.composeBody}>
        <ThemedText style={[themeType.composerText, { color: colors.text }]}>
          Walked home along the river. The lanterns were just coming on.
        </ThemedText>
        <VoiceNoteSample />
      </View>
    </SampleFrame>
  );
}

function TimelineSample() {
  return (
    <SampleFrame inset>
      {TIMELINE_SAMPLES.map((entry, index) => (
        <TimelineRail
          key={entry.id}
          dayTs={entry.createdAt}
          showDate
          isFirst={false}
          isLast={index === TIMELINE_SAMPLES.length - 1}
        >
          <EntryRow entry={entry} />
        </TimelineRail>
      ))}
    </SampleFrame>
  );
}

const SLIDE_SAMPLES: Record<SlideKey, () => ReactNode> = {
  capture: CaptureSample,
  voice: VoiceSample,
  timeline: TimelineSample,
};

interface WelcomeShowcaseProps {
  onFinish: () => void;
}

export function WelcomeShowcase({ onFinish }: WelcomeShowcaseProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const scrollRef = useRef<ScrollView>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const [activeSlide, setActiveSlide] = useState(0);
  const isLastSlide = activeSlide === SHOWCASE_SLIDES.length - 1;

  const handleSlideScroll = Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
    useNativeDriver: false,
  });

  const handleMomentumScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nextIndex = Math.round(e.nativeEvent.contentOffset.x / width);
    setActiveSlide(nextIndex);
  };

  const handleNextPress = () => {
    if (!isLastSlide) {
      const next = activeSlide + 1;
      scrollRef.current?.scrollTo({ x: next * width, animated: true });
      setActiveSlide(next);
    } else {
      onFinish();
    }
  };

  const handleBackPress = () => {
    if (activeSlide > 0) {
      const prev = activeSlide - 1;
      scrollRef.current?.scrollTo({ x: prev * width, animated: true });
      setActiveSlide(prev);
    }
  };

  return (
    <View
      style={[
        styles.flex,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top + space.md,
          paddingBottom: insets.bottom + space.xl,
        },
      ]}
    >
      <View style={styles.showcaseTopBar}>
        <ThemedText weight="semibold" style={[styles.showcaseBrand, { color: colors.text }]}>
          OpenLog
        </ThemedText>
        <Pressable
          onPress={onFinish}
          disabled={isLastSlide}
          hitSlop={space.md}
          style={({ pressed }) => [
            styles.skipTopBtn,
            // Hidden, not removed, on the last slide: "Get started" does the same, and the bar keeps its height.
            isLastSlide && styles.hidden,
            pressed && press,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Skip intro"
        >
          <ThemedText style={[typography.settingLabel, { color: colors.textSecondary }]}>
            Skip
          </ThemedText>
        </Pressable>
      </View>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        bounces={false}
        scrollEventThrottle={16}
        onScroll={handleSlideScroll}
        onMomentumScrollEnd={handleMomentumScrollEnd}
        style={styles.showcaseScroll}
      >
        {SHOWCASE_SLIDES.map((slide) => {
          const Sample = SLIDE_SAMPLES[slide.key];
          return (
            <View key={slide.key} style={[styles.slidePage, { width }]}>
              <View style={styles.slideContent}>
                <View style={styles.sampleSlot}>
                  <Sample />
                </View>

                <View style={styles.slideTextBlock}>
                  <ThemedText
                    weight="semibold"
                    style={[typography.headerGreeting, styles.slideTitle, { color: colors.text }]}
                  >
                    {slide.title}
                  </ThemedText>
                  <ThemedText
                    style={[
                      typography.headerSubtitle,
                      styles.slideSubtitle,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {slide.subtitle}
                  </ThemedText>
                </View>
              </View>
            </View>
          );
        })}
      </ScrollView>

      <View style={styles.showcaseBottomBar}>
        <View style={styles.bottomNavRow}>
          {activeSlide > 0 ? (
            <Pressable
              onPress={handleBackPress}
              hitSlop={space.md}
              style={({ pressed }) => [
                styles.navBackBtn,
                { borderColor: colors.separator, backgroundColor: colors.surfaceMuted },
                pressed && press,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Previous slide"
            >
              <Feather name="arrow-left" size={18} color={colors.text} />
            </Pressable>
          ) : (
            <View style={styles.navBackPlaceholder} />
          )}

          <View style={styles.dotsRow} pointerEvents="none">
            {SHOWCASE_SLIDES.map((slide, idx) => {
              const dotWidth = scrollX.interpolate({
                inputRange: [(idx - 1) * width, idx * width, (idx + 1) * width],
                outputRange: [6, 20, 6],
                extrapolate: "clamp",
              });
              const dotOpacity = scrollX.interpolate({
                inputRange: [(idx - 1) * width, idx * width, (idx + 1) * width],
                outputRange: [0.3, 1, 0.3],
                extrapolate: "clamp",
              });
              return (
                <Animated.View
                  key={slide.key}
                  style={[
                    styles.dot,
                    {
                      width: dotWidth,
                      opacity: dotOpacity,
                      backgroundColor: colors.text,
                    },
                  ]}
                />
              );
            })}
          </View>

          <Pressable
            onPress={handleNextPress}
            hitSlop={space.sm}
            style={({ pressed }) => [
              styles.navForwardBtn,
              isLastSlide && styles.navGetStartedBtn,
              { backgroundColor: colors.accent },
              pressed && press,
            ]}
            accessibilityRole="button"
            accessibilityLabel={isLastSlide ? "Get started" : "Next slide"}
          >
            <ThemedText weight="medium" style={[typography.settingLabel, { color: "#FFFFFF" }]}>
              {isLastSlide ? "Get started" : "Next"}
            </ThemedText>
            <Feather name={isLastSlide ? "check" : "arrow-right"} size={15} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  hidden: { opacity: 0 },
  showcaseTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.xxl,
    marginBottom: space.sm,
  },
  showcaseBrand: {
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  skipTopBtn: {
    paddingVertical: space.xs,
    paddingHorizontal: space.sm,
  },
  showcaseScroll: {
    flex: 1,
  },
  slidePage: {
    flex: 1,
    paddingHorizontal: space.xxl,
    justifyContent: "center",
  },
  // The text sits at one height on every slide; each sample centres in the space above it.
  slideContent: {
    flex: 1,
    gap: space.xxl,
    paddingTop: space.lg,
    paddingBottom: space.xxxl,
  },
  sampleSlot: {
    flex: 1,
    justifyContent: "center",
    minHeight: 0,
  },
  slideTextBlock: {
    gap: space.sm,
  },
  // Two lines are kept for every subtitle, so a one-line one doesn't move the title.
  slideSubtitle: {
    minHeight: 48,
  },
  slideTitle: {
    fontSize: 26,
    lineHeight: 32,
  },
  showcaseBottomBar: {
    paddingHorizontal: space.xxl,
  },
  bottomNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: metrics.btnMd + 8,
  },
  navBackBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  navBackPlaceholder: {
    width: 44,
    height: 44,
  },
  navForwardBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
    height: 44,
    paddingHorizontal: space.lg,
    borderRadius: radius.lg,
  },
  navGetStartedBtn: {
    paddingHorizontal: space.xl,
  },
  // Centred on the screen, whatever the widths of the buttons beside it.
  dotsRow: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs + 2,
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
  sampleFrame: {
    width: "100%",
    flexShrink: 1,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    paddingVertical: space.sm,
  },
  // The same gutters as the Appearance preview, which also shows rows on a rail.
  sampleFrameInset: {
    paddingVertical: space.md,
    paddingLeft: space.md,
    paddingRight: space.lg,
  },
  // Matches the editor's side padding on the write screen.
  composeBody: {
    paddingHorizontal: space.xxl,
    paddingBottom: space.md,
    gap: space.md,
    alignItems: "flex-start",
  },
  // A horizontal ScrollView grows to fill its parent; this keeps the strip at its own height.
  composeMedia: {
    flexGrow: 0,
    marginTop: -space.md,
    paddingBottom: space.md,
  },
  composeLine: {
    flexDirection: "row",
    alignItems: "center",
  },
  chipRow: {
    flexDirection: "row",
  },
  cursor: {
    width: 2,
    height: 20,
    marginLeft: 2,
    borderRadius: 1,
  },
  voiceNote: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  voicePlay: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  voiceWave: {
    flex: 1,
    gap: space.xs,
    minWidth: 0,
  },
  transcribeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  transcribeText: { fontSize: 13, lineHeight: 18 },
  // SettingsGroup sets its own side margin for the settings screen; the frame already insets it.
});
