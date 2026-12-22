import Feather from "@expo/vector-icons/Feather";
import type { ComponentProps } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { formatAttachmentSize, openAttachment } from "@/services/media";
import { ThemedText } from "@/shared/components/ThemedText";
import type { Attachment } from "@/shared/types";
import { metrics, press, radius, space, useTheme } from "@/theme";

type IconName = ComponentProps<typeof Feather>["name"];

/** Maps an attachment's mime type or extension to a quiet glyph; never saturated color. */
function attachmentIcon(attachment: Attachment): IconName {
  const mime = attachment.mime?.toLowerCase() ?? "";
  const ext = attachment.name.toLowerCase().split(".").pop() ?? "";

  if (mime.startsWith("video/") || ["mp4", "mov", "avi", "mkv", "webm"].includes(ext))
    return "video";
  if (mime.startsWith("audio/") || ["mp3", "wav", "m4a", "aac", "flac"].includes(ext))
    return "music";
  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext))
    return "image";
  if (
    mime.includes("pdf") ||
    mime.includes("word") ||
    mime.includes("text") ||
    ["pdf", "doc", "docx", "txt", "md", "rtf"].includes(ext)
  )
    return "file-text";
  if (
    mime.includes("sheet") ||
    mime.includes("excel") ||
    mime.includes("csv") ||
    ["xls", "xlsx", "csv", "numbers"].includes(ext)
  )
    return "grid";
  if (
    mime.includes("zip") ||
    mime.includes("compressed") ||
    ["zip", "rar", "7z", "tar", "gz"].includes(ext)
  )
    return "archive";
  return "file";
}

interface AttachmentChipProps {
  attachment: Attachment;
  /** When provided, shows a trailing remove control; tapping the chip itself still opens the file. */
  onRemove?: () => void;
}

/** Quiet row chip for a kept document; tapping opens it in the system viewer. */
export function AttachmentChip({ attachment, onRemove }: AttachmentChipProps) {
  const { colors } = useTheme().theme;
  const size = formatAttachmentSize(attachment.size);
  // Kept apart from the name, so a long name never hides the file type.
  const extension = attachment.name.match(/.(\.[a-z0-9]{1,8})$/i)?.[1] ?? "";

  return (
    <View style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.separator }]}>
      <Pressable
        onPress={() => void openAttachment(attachment)}
        style={({ pressed }) => [styles.open, pressed && press]}
        accessibilityLabel={`Open file ${attachment.name}`}
        accessibilityRole="button"
      >
        <Feather
          name={attachmentIcon(attachment)}
          size={metrics.iconSm}
          color={colors.textTertiary}
        />
        <View style={styles.nameRow}>
          <ThemedText
            weight="medium"
            numberOfLines={1}
            style={[styles.name, styles.stem, { color: colors.textSecondary }]}
          >
            {attachment.name.slice(0, attachment.name.length - extension.length)}
          </ThemedText>
          <ThemedText weight="medium" style={[styles.name, { color: colors.textSecondary }]}>
            {extension}
          </ThemedText>
        </View>
        {size ? (
          <ThemedText style={[styles.size, { color: colors.textSecondary }]}>{size}</ThemedText>
        ) : null}
      </Pressable>
      {onRemove ? (
        <Pressable
          onPress={onRemove}
          style={({ pressed }) => [styles.removeBtn, pressed && press]}
          accessibilityLabel={`Remove ${attachment.name}`}
          accessibilityRole="button"
        >
          <Feather name="x" size={metrics.iconSm} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  open: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: metrics.btnLg,
    paddingHorizontal: space.sm + 2,
  },
  nameRow: {
    flexShrink: 1,
    flexDirection: "row",
  },
  stem: {
    flexShrink: 1,
  },
  name: {
    fontSize: 13,
    lineHeight: 18,
  },
  size: {
    fontSize: 12,
    lineHeight: 16,
  },
  removeBtn: {
    width: metrics.btnLg,
    alignItems: "center",
    justifyContent: "center",
  },
});
