import Feather from "@expo/vector-icons/Feather";
import type { ComponentProps } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Sheet } from "@/components/ui/Sheet";
import { ThemedText } from "@/components/ui/ThemedText";
import { analytics } from "@/config/analytics";
import { removeEntry } from "@/services/entries/EntryStore";
import { FONT_SIZE, metrics, press, radius, space, useTheme } from "@/theme";
import type { Entry } from "@/types/entry";
import { confirmDestructive } from "@/utils/confirm";
import { formatDateTime } from "@/utils/dates";
import { reportError } from "@/utils/devLog";
import { entryContentTypeLabel } from "./EntryLabels";
import { LocationDetail } from "./LocationDetail";

interface DetailsProps {
  entry: Entry;
  visible: boolean;
  onClose: () => void;
  onEdit: () => void;
  /** Runs after the entry is gone. */
  onDeleted?: () => void;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const { theme } = useTheme();

  return (
    <View style={styles.row}>
      <ThemedText style={[styles.label, { color: theme.colors.textSecondary }]}>{label}</ThemedText>
      <ThemedText style={[styles.value, { color: theme.colors.text }]}>{value}</ThemedText>
    </View>
  );
}

interface ActionIconProps {
  icon: ComponentProps<typeof Feather>["name"];
  label: string;
  onPress: () => void;
  color: string;
  backgroundColor: string;
}

function ActionIcon({ icon, label, onPress, color, backgroundColor }: ActionIconProps) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={space.sm}
      style={({ pressed }) => [styles.actionBtn, { backgroundColor }, pressed && press]}
      accessibilityLabel={label}
      accessibilityRole="button"
    >
      <Feather name={icon} size={metrics.iconMd} color={color} />
      <ThemedText style={[styles.actionLabel, { color }]}>{label}</ThemedText>
    </Pressable>
  );
}

export function EntryDetailsModal({ entry, visible, onClose, onEdit, onDeleted }: DetailsProps) {
  const { theme } = useTheme();
  const { colors } = theme;

  const deleteEntry = async () => {
    try {
      await removeEntry(entry.id);
    } catch (error) {
      reportError("entry:delete", error);
      Alert.alert("Could not delete", "Try again.");
      return;
    }
    analytics.capture("entry_deleted", {
      has_text: Boolean(entry.text?.trim()),
      image_count: entry.images.length,
      audio_count: entry.audios.length,
      file_count: entry.attachments.length,
      has_location: Boolean(entry.location),
    });
    onDeleted?.();
  };

  const confirmDelete = () =>
    confirmDestructive({
      title: "Delete this entry?",
      message: "This cannot be undone.",
      confirmLabel: "Delete",
      onConfirm: () => {
        onClose();
        void deleteEntry();
      },
    });

  const handleEdit = () => {
    onClose();
    onEdit();
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      <ThemedText weight="semibold" style={[styles.title, { color: colors.text }]}>
        Entry details
      </ThemedText>

      <View
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.separator }]}
      >
        <DetailRow label="Created" value={formatDateTime(entry.createdAt)} />
        <View style={[styles.divider, { backgroundColor: colors.separator }]} />
        <DetailRow label="Updated" value={formatDateTime(entry.updatedAt)} />
        <View style={[styles.divider, { backgroundColor: colors.separator }]} />
        <DetailRow label="Content" value={entryContentTypeLabel(entry)} />
        {entry.location ? (
          <>
            <View style={[styles.divider, { backgroundColor: colors.separator }]} />
            <LocationDetail location={entry.location} labeled />
          </>
        ) : null}
      </View>

      <View style={styles.actions}>
        <ActionIcon
          icon="edit-2"
          label="Edit"
          onPress={handleEdit}
          color={colors.text}
          backgroundColor={colors.surfaceMuted}
        />
        <ActionIcon
          icon="trash-2"
          label="Delete"
          onPress={confirmDelete}
          color={colors.destructive}
          backgroundColor={colors.surfaceMuted}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: FONT_SIZE.xl,
    marginBottom: space.md,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    marginBottom: space.lg,
  },
  row: {
    paddingVertical: space.sm,
  },
  label: {
    fontSize: FONT_SIZE.xs,
    marginBottom: 2,
    letterSpacing: 0.3,
  },
  value: {
    fontSize: FONT_SIZE.lg,
    lineHeight: 20,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "center",
    gap: space.lg,
    paddingTop: space.xs,
  },
  actionBtn: {
    alignItems: "center",
    justifyContent: "center",
    width: metrics.fabSize + space.sm,
    height: metrics.fabSize + space.sm,
    borderRadius: radius.md,
    gap: space.xs,
  },
  actionLabel: {
    fontSize: FONT_SIZE.xs,
  },
});
