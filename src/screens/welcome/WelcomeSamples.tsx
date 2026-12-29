import Feather from "@expo/vector-icons/Feather";
import { type ReactNode, useEffect, useRef } from "react";
import { Animated, Image, StyleSheet, View } from "react-native";
import { Waveform } from "@/components/audio";
import { ComposeAttachments, DateTimeBadges, PlaceLine } from "@/components/compose";
import { EntryRow, TagChip } from "@/components/entry";
import { TimelineRail } from "@/components/timeline";
import { ThemedText } from "@/components/ui/ThemedText";
import { PLUS_ON_SALE } from "@/services/purchases/purchases";
import { metrics, radius, space, typography, useTheme } from "@/theme";
import type { Entry, Tag } from "@/types/entry";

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

export function CaptureSample() {
  const { colors, typography: themeType } = useTheme().theme;
  return (
    <SampleFrame>
      <DateTimeBadges when={at(8, 28, 22, 42)} readOnly />
      <View style={styles.composeDetails}>
        <PlaceLine place={SAMPLE_PLACE} readOnly />
        <TagChip tag={TAG_TRAVEL} />
      </View>
      <View style={styles.composeBody}>
        <View style={styles.composeLine}>
          <ThemedText style={[themeType.composerText, styles.shrink, { color: colors.text }]}>
            Rain on the window all evening.
          </ThemedText>
          <BlinkingCursor />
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
      {PLUS_ON_SALE ? (
        <View style={[styles.transcribeBtn, { borderColor: colors.separator }]}>
          <Feather name="type" size={metrics.iconXs} color={colors.textSecondary} />
          <ThemedText weight="medium" style={[styles.transcribeText, { color: colors.text }]}>
            Transcribe
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

export function VoiceSample() {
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

export function TimelineSample() {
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

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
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
  composeDetails: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.xxl,
    paddingBottom: space.md,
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
});
