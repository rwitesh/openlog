import type { RefObject } from "react";
import { ScrollView, StyleSheet, TextInput } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { space, useTheme, useWritingPreferences } from "@/theme";
import { MAX_ENTRY_LENGTH } from "../types";
import type { TextSelection } from "../utils/insertText";

interface EditorProps {
  inputRef?: RefObject<TextInput | null>;
  value: string;
  onChangeText?: (text: string) => void;
  onSelectionChange?: (selection: TextSelection) => void;
  readOnly?: boolean;
  children?: React.ReactNode;
}

export function ComposeEditor({
  inputRef,
  value,
  onChangeText,
  onSelectionChange,
  readOnly = false,
  children,
}: EditorProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { editorTextSize } = useWritingPreferences();
  const { colors, typography } = theme;

  const editorStyle =
    editorTextSize === "large"
      ? {
          fontFamily: typography.composerText.fontFamily,
          fontSize: 20,
          lineHeight: 30,
          letterSpacing: 0.05,
        }
      : typography.composerText;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.scrollContent, readOnly && { paddingBottom: insets.bottom }]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator
    >
      {readOnly && !value.trim() ? null : (
        <TextInput
          key={readOnly ? "read" : "edit"}
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          onSelectionChange={
            onSelectionChange ? (e) => onSelectionChange(e.nativeEvent.selection) : undefined
          }
          placeholder={readOnly ? undefined : "Write something…"}
          placeholderTextColor={colors.textSecondary}
          multiline
          scrollEnabled={false}
          maxLength={readOnly ? undefined : MAX_ENTRY_LENGTH}
          editable={!readOnly}
          autoFocus={!readOnly}
          blurOnSubmit={false}
          textAlignVertical="top"
          style={[
            styles.input,
            !readOnly && styles.inputEditable,
            editorStyle,
            { color: colors.text },
          ]}
        />
      )}
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    minHeight: 0,
  },
  scrollContent: {
    flexGrow: 1,
  },
  inputEditable: {
    minHeight: 80,
  },
  input: {
    paddingTop: space.sm,
    paddingHorizontal: space.xxl,
  },
});
