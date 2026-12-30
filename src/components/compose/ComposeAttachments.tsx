import Feather from "@expo/vector-icons/Feather";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { VoiceNotePlayer } from "@/components/audio";
import { AttachmentChip, ImageViewerModal, PhotoStrip, ScrollTrackRow } from "@/components/entry";
import { metrics, press, radius, space, useTheme } from "@/theme";
import type { Attachment } from "@/types/entry";

const PREVIEW_SIZE = 80;
const DETAIL_PHOTO_WIDTH = 280;

interface AttachmentsProps {
  imageUris: string[];
  onRemoveImage: (index: number) => void;
  audioUris?: string[];
  onRemoveAudio?: (index: number) => void;
  attachments?: Attachment[];
  onRemoveAttachment?: (index: number) => void;
  readOnly?: boolean;
}

export function ComposeAttachments({
  imageUris,
  onRemoveImage,
  audioUris = [],
  onRemoveAudio,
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
            <PhotoStrip
              images={imageUris}
              onOpen={openImage}
              photoWidth={DETAIL_PHOTO_WIDTH}
              edgeInset={space.xxl}
            />
          ) : (
            <ScrollTrackRow
              uris={imageUris}
              itemWidth={PREVIEW_SIZE}
              edgeInset={space.xxl}
              renderItem={({ uri, index }) => (
                <View>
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
              )}
            />
          )
        ) : null}

        {hasAudio ? (
          <View style={styles.audioList}>
            {audioUris.map((uri, index) => (
              <VoiceNotePlayer
                key={uri}
                uri={uri}
                actions={
                  readOnly || !onRemoveAudio ? undefined : (
                    <Pressable
                      onPress={() => onRemoveAudio(index)}
                      hitSlop={space.sm}
                      style={({ pressed }) => [styles.removeAudioBtn, pressed && press]}
                      accessibilityLabel="Remove voice note"
                      accessibilityRole="button"
                    >
                      <Feather name="x" size={metrics.iconSm} color={colors.textSecondary} />
                    </Pressable>
                  )
                }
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
  preview: {
    width: "100%",
    aspectRatio: 1,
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
  removeAudioBtn: {
    width: metrics.btnSm,
    height: metrics.btnSm,
    alignItems: "center",
    justifyContent: "center",
  },
  audioList: {
    gap: space.sm,
  },
  attachmentList: {
    gap: space.xs,
  },
});
