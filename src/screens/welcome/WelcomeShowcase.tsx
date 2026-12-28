import Feather from "@expo/vector-icons/Feather";
import { type ReactNode, useRef, useState } from "react";
import {
  Animated,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ThemedText } from "@/components/ui/ThemedText";
import { metrics, press, radius, space, typography, useTheme } from "@/theme";
import { CaptureSample, TimelineSample, VoiceSample } from "./WelcomeSamples";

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
});
