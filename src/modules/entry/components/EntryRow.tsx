import Feather from "@expo/vector-icons/Feather";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Image } from "expo-image";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  type NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  type TextLayoutEventData,
  View,
} from "react-native";
import { VoiceNotePlayer } from "@/modules/audio";
import type { RootStackParamList } from "@/navigation/types";
import { locationPlaceTitle } from "@/services/location/location";
import { MissingMediaError } from "@/services/media";
import { ThemedText } from "@/shared/components/ThemedText";
import type { Entry } from "@/shared/types";
import { formatTime } from "@/shared/utils/dates";
import { reportError } from "@/shared/utils/devLog";
import { press, radius, space, typography, useEntryPreferences, useTheme } from "@/theme";
import { useEntries } from "../store/EntryStore";
import { AttachmentChip } from "./AttachmentChip";
import { EntryDetailsModal } from "./EntryDetailsModal";
import { EntryMenuButton } from "./EntryMenuButton";
import { ImageViewerModal } from "./ImageViewerModal";
import { PhotoStrip } from "./PhotoStrip";
import { TagChipList } from "./TagChip";

/** Tags shown on a timeline row before the rest fold into "+N". */
const ROW_TAG_LIMIT = 4;
/** Recordings and files shown on a timeline row before the rest fold into "N more". */
const ROW_AUDIO_LIMIT = 2;
const ROW_FILE_LIMIT = 3;
/** Six preview lines never need more text, and a very long text slows down scrolling. */
const PREVIEW_LENGTH = 2000;

interface EntryRowProps {
  entry: Entry;
  animate?: boolean;
  /** The tag the surrounding timeline is filtered to; its header already names it. */
  activeTagId?: string;
}

function EntryRowBase({ entry, animate, activeTagId }: EntryRowProps) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { theme } = useTheme();
  const { removeEntry, removeImage } = useEntries();
  const { colors, motion } = theme;
  const opacity = useRef(new Animated.Value(animate && motion.level !== "reduced" ? 0 : 1)).current;
  const translateY = useRef(
    new Animated.Value(animate && motion.level !== "reduced" ? 10 : 0)
  ).current;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [imageViewerOpen, setImageViewerOpen] = useState(false);
  const [imageViewerIndex, setImageViewerIndex] = useState(0);

  useEffect(() => {
    if (!animate || motion.level === "reduced") {
      opacity.setValue(1);
      translateY.setValue(0);
      return;
    }
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: motion.slow,
        easing: motion.easeOut,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: motion.slow,
        easing: motion.easeOut,
        useNativeDriver: true,
      }),
    ]).start();
  }, [animate, opacity, translateY, motion]);

  const handleView = () => {
    navigation.navigate("Compose", { entryId: entry.id, mode: "view" });
  };

  const handleEdit = () => {
    navigation.navigate("Compose", { entryId: entry.id, mode: "edit" });
  };

  const handleDelete = () => {
    removeEntry(entry.id).catch((error) => {
      reportError("entry:delete", error);
      Alert.alert("Could not delete", "Try again.");
    });
  };

  const bodyText = entry.text?.trim() ? entry.text : undefined;
  const previewText = bodyText?.slice(0, PREVIEW_LENGTH);
  const images = entry.images ?? [];
  const audios = entry.audios ?? [];
  const attachments = entry.attachments ?? [];
  const hasImages = images.length > 0;
  const hasAudio = audios.length > 0;
  const hasAttachments = attachments.length > 0;
  const hasText = Boolean(bodyText);
  const rowTags = activeTagId ? entry.tags.filter((tag) => tag.id !== activeTagId) : entry.tags;
  const locationName = entry.location ? locationPlaceTitle(entry.location) : undefined;

  const [isTruncated, setIsTruncated] = useState(() => {
    if (!bodyText) return false;
    return bodyText.length > 300 || bodyText.split("\n").length > 6;
  });

  const handleTextLayout = useCallback(
    (e: NativeSyntheticEvent<TextLayoutEventData>) => {
      if (!bodyText) return;
      const lines = e.nativeEvent.lines;
      if (lines.length > 6) {
        setIsTruncated(true);
        return;
      }
      const renderedChars = lines.reduce((acc, l) => acc + l.text.length, 0);
      if (bodyText.trim().length > renderedChars + 2) {
        setIsTruncated(true);
      }
    },
    [bodyText]
  );

  const openImage = (index: number) => {
    setImageViewerIndex(index);
    setImageViewerOpen(true);
  };

  const handleDeleteImage = (index: number) => {
    removeImage(entry.id, index)
      .then((updated) => {
        if (!updated || updated.images.length === 0) {
          setImageViewerOpen(false);
        } else if (index >= updated.images.length) {
          setImageViewerIndex(updated.images.length - 1);
        }
      })
      .catch((error) => {
        reportError("entry:deleteImage", error);
        const message = error instanceof MissingMediaError ? error.message : "Try again.";
        Alert.alert("Could not delete", message);
      });
  };

  const { showTimestamp, showLocation, timelineDensity } = useEntryPreferences();
  const isCompact = timelineDensity === "compact";
  const showTime = showTimestamp;
  const showLoc = showLocation && Boolean(locationName);

  return (
    <>
      <Animated.View style={{ opacity, transform: [{ translateY }] }}>
        <View style={[styles.headerRow, isCompact && styles.headerRowCompact]}>
          <Pressable
            onPress={handleView}
            style={({ pressed }) => [styles.meta, pressed && press]}
            hitSlop={space.xs}
            accessibilityRole="button"
          >
            {showTime ? (
              <ThemedText
                weight="medium"
                style={[styles.metaText, { color: colors.textSecondary }]}
              >
                {formatTime(entry.createdAt)}
              </ThemedText>
            ) : null}
            {showTime && showLoc ? (
              <ThemedText style={[styles.metaDot, { color: colors.textTertiary }]}>·</ThemedText>
            ) : null}
            {showLoc ? (
              <View style={styles.locRow}>
                <Feather name="map-pin" size={10} color={colors.textTertiary} />
                <ThemedText
                  style={[styles.locationText, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {locationName}
                </ThemedText>
              </View>
            ) : null}
          </Pressable>
          <EntryMenuButton onPress={() => setDetailsOpen(true)} />
        </View>

        {hasText ? (
          <Pressable
            onPress={handleView}
            hitSlop={space.xs}
            style={({ pressed }) => pressed && press}
            accessibilityRole="button"
          >
            <ThemedText
              numberOfLines={6}
              ellipsizeMode="tail"
              onTextLayout={handleTextLayout}
              style={[theme.typography.entryText, { color: colors.text }]}
            >
              {previewText}
            </ThemedText>
            {isTruncated ? (
              <ThemedText
                weight="medium"
                style={[styles.moreLink, { color: colors.textSecondary }]}
              >
                Read more
              </ThemedText>
            ) : null}
          </Pressable>
        ) : null}

        <TagChipList
          tags={rowTags}
          max={ROW_TAG_LIMIT}
          onPressTag={(tag) => navigation.push("Tag", { tagId: tag.id })}
          onPressMore={handleView}
          style={{ marginTop: hasText ? space.sm : 0 }}
        />

        {hasImages ? (
          images.length === 1 ? (
            <Pressable
              onPress={() => openImage(0)}
              style={({ pressed }) => [
                styles.singleImageWrap,
                { borderColor: colors.separator },
                hasText
                  ? isCompact
                    ? styles.imageAfterTextCompact
                    : styles.imageAfterText
                  : undefined,
                pressed && press,
              ]}
              accessibilityRole="button"
            >
              <Image
                source={{ uri: images[0] }}
                style={[styles.singleImage, { backgroundColor: colors.surfaceMuted }]}
                contentFit="cover"
                transition={motion.normal}
                recyclingKey={`${entry.id}-0`}
                accessibilityLabel="Entry photo"
              />
            </Pressable>
          ) : (
            <PhotoStrip
              images={images}
              onOpen={openImage}
              style={
                hasText
                  ? isCompact
                    ? styles.imageAfterTextCompact
                    : styles.imageAfterText
                  : undefined
              }
            />
          )
        ) : null}

        {hasAudio ? (
          <View
            style={[
              styles.audioList,
              hasText || hasImages
                ? isCompact
                  ? styles.audioAfterContentCompact
                  : styles.audioAfterContent
                : undefined,
            ]}
          >
            {audios.slice(0, ROW_AUDIO_LIMIT).map((uri) => (
              <VoiceNotePlayer key={uri} uri={uri} />
            ))}
            <MoreLink
              count={audios.length - ROW_AUDIO_LIMIT}
              noun="recording"
              onPress={handleView}
            />
          </View>
        ) : null}

        {hasAttachments ? (
          <View
            style={[
              styles.attachmentList,
              hasText || hasImages || hasAudio
                ? isCompact
                  ? styles.attachmentAfterContentCompact
                  : styles.attachmentAfterContent
                : undefined,
            ]}
          >
            {attachments.slice(0, ROW_FILE_LIMIT).map((attachment) => (
              <AttachmentChip key={attachment.uri} attachment={attachment} />
            ))}
            <MoreLink
              count={attachments.length - ROW_FILE_LIMIT}
              noun="file"
              onPress={handleView}
            />
          </View>
        ) : null}
      </Animated.View>

      {hasImages ? (
        <ImageViewerModal
          uris={images}
          initialIndex={imageViewerIndex}
          visible={imageViewerOpen}
          onClose={() => setImageViewerOpen(false)}
          onDelete={handleDeleteImage}
        />
      ) : null}

      <EntryDetailsModal
        entry={entry}
        visible={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        onEdit={handleEdit}
        onDelete={handleDelete}
      />
    </>
  );
}

export const EntryRow = memo(EntryRowBase);

/** Opens the entry to show the items that its timeline row leaves out. */
function MoreLink({ count, noun, onPress }: { count: number; noun: string; onPress: () => void }) {
  const { colors } = useTheme().theme;
  if (count <= 0) return null;

  return (
    <Pressable
      onPress={onPress}
      hitSlop={space.sm}
      style={({ pressed }) => pressed && press}
      accessibilityRole="button"
    >
      <ThemedText weight="medium" style={[styles.moreLink, { color: colors.textSecondary }]}>
        {`${count} more ${noun}${count === 1 ? "" : "s"}`}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: space.xs + 2,
    minHeight: 28,
  },
  headerRowCompact: {
    marginBottom: 2,
    minHeight: 20,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: space.sm,
    gap: space.xs + 2,
  },
  metaText: {
    fontSize: typography.timestamp.fontSize,
    lineHeight: typography.timestamp.lineHeight,
    letterSpacing: typography.timestamp.letterSpacing,
  },
  metaDot: {
    fontSize: typography.timestamp.fontSize,
    lineHeight: typography.timestamp.lineHeight,
  },
  locRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    flexShrink: 1,
  },
  locationText: {
    fontSize: typography.timestamp.fontSize,
    lineHeight: typography.timestamp.lineHeight,
    letterSpacing: typography.timestamp.letterSpacing,
  },
  imageAfterText: {
    marginTop: space.md,
  },
  imageAfterTextCompact: {
    marginTop: space.xs + 2,
  },
  audioAfterContent: {
    marginTop: space.md,
  },
  audioAfterContentCompact: {
    marginTop: space.xs + 2,
  },
  audioList: {
    gap: space.sm,
  },
  attachmentAfterContent: {
    marginTop: space.md,
  },
  attachmentAfterContentCompact: {
    marginTop: space.xs + 2,
  },
  attachmentList: {
    gap: space.xs,
  },
  singleImageWrap: {
    width: "100%",
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  singleImage: {
    width: "100%",
    aspectRatio: 16 / 10,
    borderRadius: radius.md,
  },
  moreLink: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: space.xs,
  },
});
