import Feather from "@expo/vector-icons/Feather";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  AttachmentChip,
  AudioPlayer,
  ImageViewerModal,
  PhotoStrip,
  ScrollTrackRow,
} from "@/modules/entry";
import type { Attachment } from "@/shared/types";
import { metrics, press, radius, space, useTheme } from "@/theme";
import { AudioDraftPreview } from "./AudioDraftPreview";

const PREVIEW_SIZE = 80;
/** Large enough to read as the entry's content, and narrow enough that the next photo shows. */
const DETAIL_PHOTO_WIDTH = 280;

interface AttachmentsProps {
  imageUris: string[];
  onRemoveImage: (index: number) => void;
  audioUris?: string[];
  onRemoveAudio?: (index: number) => void;
  onTranscribeAudio?: (uri: string) => void;
  transcribeLocked?: boolean;
  /** The voice note being transcribed, with the fraction done. */
  transcribing?: { uri: string; progress: number } | null;
  attachments?: Attachment[];
  onRemoveAttachment?: (index: number) => void;
  readOnly?: boolean;
}

export function ComposeAttachments({
  imageUris,
  onRemoveImage,
  audioUris = [],
  onRemoveAudio,
  onTranscribeAudio,
  transcribeLocked,
  transcribing,
  attachments = [],
  onRemoveAttachment,
  readOnly = false,
}: AttachmentsProps) {
  const { colors } = useTheme().theme;
  const [imageViewerOpen, setImageViewerOpen] = useState(false);
  const [imageViewerIndex, setImageViewerIndex] = useState(0);

  const hasImages = imageUris.length > 0;
  const hasAudio = audioUris.length > 0;
  const hasAttachments = attachments.length > 0;

  if (!hasImages && !hasAudio && !hasAttachments) return null;

  const openImage = (index: number) => {
    setImageViewerIndex(index);
    setImageViewerOpen(true);
  };

  return (
    <>
      <View style={[styles.wrap, readOnly && styles.readOnlyWrap]}>
        {hasImages ? (
          readOnly ? (
            imageUris.length === 1 ? (
              <Pressable
                onPress={() => openImage(0)}
                style={({ pressed }) => [
                  styles.singleImageWrap,
                  { borderColor: colors.separator },
                  pressed && press,
                ]}
                accessibilityRole="button"
              >
                <Image
                  source={{ uri: imageUris[0] }}
                  style={[styles.singleImage, { backgroundColor: colors.surfaceMuted }]}
                  contentFit="cover"
                  accessibilityLabel="Entry photo"
                />
              </Pressable>
            ) : (
              <PhotoStrip
                images={imageUris}
                onOpen={openImage}
                photoWidth={DETAIL_PHOTO_WIDTH}
                edgeInset={space.xxl}
              />
            )
          ) : (
            <ScrollTrackRow edgeInset={space.xxl}>
              {imageUris.map((uri, index) => (
                <View key={uri} style={styles.previewRow}>
                  <Image source={{ uri }} style={styles.preview} contentFit="cover" />
                  <Pressable
                    onPress={() => onRemoveImage(index)}
                    hitSlop={space.md}
                    style={({ pressed }) => [
                      styles.removeBadge,
                      { backgroundColor: colors.surface },
                      pressed && press,
                    ]}
                    accessibilityLabel={`Remove image ${index + 1} of ${imageUris.length}`}
                    accessibilityRole="button"
                  >
                    <Feather name="x" size={metrics.iconXs} color={colors.textSecondary} />
                  </Pressable>
                </View>
              ))}
            </ScrollTrackRow>
          )
        ) : null}

        {hasAudio ? (
          <View style={styles.audioList}>
            {audioUris.map((uri, index) =>
              readOnly ? (
                <AudioPlayer key={uri} uri={uri} />
              ) : (
                <AudioDraftPreview
                  key={uri}
                  uri={uri}
                  onRemove={onRemoveAudio ? () => onRemoveAudio(index) : undefined}
                  onTranscribe={onTranscribeAudio ? () => onTranscribeAudio(uri) : undefined}
                  transcribeLocked={transcribeLocked}
                  transcribeProgress={transcribing?.uri === uri ? transcribing.progress : undefined}
                />
              )
            )}
          </View>
        ) : null}

        {hasAttachments ? (
          <View style={styles.attachmentList}>
            {attachments.map((attachment, index) => (
              <AttachmentChip
                key={attachment.uri}
                attachment={attachment}
                onRemove={
                  readOnly || !onRemoveAttachment ? undefined : () => onRemoveAttachment(index)
                }
              />
            ))}
          </View>
        ) : null}
      </View>

      {hasImages ? (
        <ImageViewerModal
          uris={imageUris}
          initialIndex={imageViewerIndex}
          visible={imageViewerOpen}
          onClose={() => setImageViewerOpen(false)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: space.sm,
    marginTop: space.md,
    paddingHorizontal: space.xxl,
  },
  readOnlyWrap: {
    paddingBottom: space.xl,
    gap: space.md,
  },
  previewRow: {
    position: "relative",
  },
  preview: {
    width: PREVIEW_SIZE,
    height: PREVIEW_SIZE,
    borderRadius: radius.md,
  },
  removeBadge: {
    position: "absolute",
    top: space.xs,
    right: space.xs,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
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
  audioList: {
    gap: space.sm,
  },
  attachmentList: {
    gap: space.xs,
  },
});
