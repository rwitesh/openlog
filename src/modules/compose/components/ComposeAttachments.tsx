import Feather from "@expo/vector-icons/Feather";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AttachmentChip, ImageViewerModal } from "@/modules/entry";
import type { Attachment } from "@/shared/types";
import { metrics, press, radius, space, useTheme } from "@/theme";
import { AudioDraftPreview } from "./AudioDraftPreview";

const PREVIEW_SIZE = 80;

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
              >
                <Image
                  source={{ uri: imageUris[0] }}
                  style={[styles.singleImage, { backgroundColor: colors.surfaceMuted }]}
                  contentFit="cover"
                  accessibilityLabel="Entry photo"
                />
              </Pressable>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.detailImageStrip}
                contentContainerStyle={styles.detailImageRow}
                keyboardShouldPersistTaps="handled"
              >
                {imageUris.map((uri, index) => (
                  <Pressable
                    key={uri}
                    onPress={() => openImage(index)}
                    style={({ pressed }) => [
                      styles.detailThumbnailWrap,
                      { borderColor: colors.separator },
                      pressed && press,
                    ]}
                  >
                    <Image
                      source={{ uri }}
                      style={[styles.detailThumbnail, { backgroundColor: colors.surfaceMuted }]}
                      contentFit="cover"
                      accessibilityLabel={`Image ${index + 1} of ${imageUris.length}`}
                    />
                  </Pressable>
                ))}
              </ScrollView>
            )
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.imageStrip}
              contentContainerStyle={styles.imageRow}
              keyboardShouldPersistTaps="handled"
            >
              {imageUris.map((uri, index) => (
                <View key={uri} style={styles.previewRow}>
                  <Image source={{ uri }} style={styles.preview} contentFit="cover" />
                  <Pressable
                    onPress={() => onRemoveImage(index)}
                    hitSlop={space.sm}
                    style={[styles.removeBadge, { backgroundColor: colors.surface }]}
                    accessibilityLabel="Remove image"
                  >
                    <Feather name="x" size={metrics.iconXs} color={colors.textSecondary} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          )
        ) : null}

        {hasAudio ? (
          <View style={styles.audioList}>
            {audioUris.map((uri, index) => (
              <AudioDraftPreview
                key={uri}
                uri={uri}
                onRemove={readOnly || !onRemoveAudio ? undefined : () => onRemoveAudio(index)}
                onTranscribe={
                  readOnly || !onTranscribeAudio ? undefined : () => onTranscribeAudio(uri)
                }
                transcribeLocked={transcribeLocked}
                transcribeProgress={transcribing?.uri === uri ? transcribing.progress : undefined}
              />
            ))}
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
  imageStrip: {
    height: PREVIEW_SIZE,
  },
  imageRow: {
    gap: space.sm,
    alignItems: "center",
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
    top: -6,
    right: -6,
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
  detailImageStrip: {
    width: "100%",
  },
  detailImageRow: {
    gap: space.sm,
    alignItems: "center",
  },
  detailThumbnailWrap: {
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  detailThumbnail: {
    width: 220,
    aspectRatio: 4 / 3,
    borderRadius: radius.md,
  },
  audioList: {
    gap: space.sm,
  },
  attachmentList: {
    gap: space.xs,
  },
});
