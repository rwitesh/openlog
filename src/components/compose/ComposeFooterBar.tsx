import Feather from "@expo/vector-icons/Feather";
import { Pressable, StyleSheet, View } from "react-native";
import { Toolbar } from "@/components/ui/Toolbar";
import { metrics, press, space, useTheme } from "@/theme";
import { LiveRecordingBar } from "./LiveRecordingBar";

interface FooterBarProps {
  addingPhotos: boolean;
  isRecording: boolean;
  canSave: boolean;
  recordingDurationMs: number;
  recordingLevels?: number[];
  onPickImage: () => void;
  onPickAttachments: () => void;
  onToggleRecording: () => void;
  onSave: () => void;
}

export function ComposeFooterBar({
  addingPhotos,
  isRecording,
  canSave,
  recordingDurationMs,
  recordingLevels,
  onPickImage,
  onPickAttachments,
  onToggleRecording,
  onSave,
}: FooterBarProps) {
  const { colors } = useTheme().theme;

  return (
    <Toolbar>
      {!isRecording ? (
        <>
          <Pressable
            onPress={onPickImage}
            disabled={addingPhotos}
            hitSlop={space.sm}
            style={({ pressed }) => [
              styles.toolBtn,
              addingPhotos && styles.toolBtnDisabled,
              pressed && press,
            ]}
            accessibilityLabel="Add photo"
            accessibilityRole="button"
          >
            <Feather
              name="image"
              size={metrics.iconMd}
              color={addingPhotos ? colors.textTertiary : colors.textSecondary}
            />
          </Pressable>

          <Pressable
            onPress={onPickAttachments}
            disabled={addingPhotos}
            hitSlop={space.sm}
            style={({ pressed }) => [
              styles.toolBtn,
              addingPhotos && styles.toolBtnDisabled,
              pressed && press,
            ]}
            accessibilityLabel="Attach file"
            accessibilityRole="button"
          >
            <Feather
              name="paperclip"
              size={metrics.iconMd}
              color={addingPhotos ? colors.textTertiary : colors.textSecondary}
            />
          </Pressable>
        </>
      ) : null}

      <Pressable
        onPress={onToggleRecording}
        disabled={addingPhotos}
        hitSlop={space.sm}
        style={({ pressed }) => [
          styles.toolBtn,
          isRecording && { backgroundColor: colors.destructive },
          addingPhotos && styles.toolBtnDisabled,
          pressed && press,
        ]}
        accessibilityLabel={isRecording ? "Stop recording" : "Record audio"}
        accessibilityRole="button"
      >
        <Feather
          name={isRecording ? "square" : "mic"}
          size={metrics.iconMd}
          color={isRecording ? colors.background : colors.textSecondary}
        />
      </Pressable>

      <View style={styles.strip}>
        {isRecording ? (
          <LiveRecordingBar durationMs={recordingDurationMs} levels={recordingLevels ?? []} />
        ) : null}
      </View>

      <Pressable
        onPress={onSave}
        disabled={!canSave}
        hitSlop={space.sm}
        style={({ pressed }) => [
          styles.toolBtn,
          canSave && { backgroundColor: colors.marker },
          pressed && canSave && press,
        ]}
        accessibilityLabel="Save entry"
        accessibilityRole="button"
      >
        <Feather
          name="arrow-up"
          size={metrics.iconMd + 2}
          color={canSave ? "#FFFFFF" : colors.textTertiary}
        />
      </Pressable>
    </Toolbar>
  );
}

const BUTTON_SIZE = 40;

const styles = StyleSheet.create({
  toolBtn: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  toolBtnDisabled: {
    opacity: 0.45,
  },
  strip: {
    flex: 1,
  },
});
