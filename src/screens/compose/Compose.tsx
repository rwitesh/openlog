import Feather from "@expo/vector-icons/Feather";
import { usePreventRemove } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, type TextInput, View } from "react-native";
import {
  ComposeAttachments,
  ComposeEditor,
  ComposeFooterBar,
  DateTimeBadges,
  insertAtSelection,
  isDraftWorthKeeping,
  MAX_ENTRY_LENGTH,
  PlaceLine,
  PlacePicker,
  TagPicker,
  type TextSelection,
  useComposeDraft,
  useDictation,
  useMediaAttachments,
  useVoiceTranscription,
} from "@/components/compose";
import { EntryDetailsModal, TagChip } from "@/components/entry";
import { CalendarPicker, TimePicker } from "@/components/pickers";
import { ScreenHeader, ThemedText } from "@/components/ui";
import { Layout, useKeepFocus } from "@/components/ui/Layout";
import { analytics } from "@/config/analytics";
import type { RootStackParamList } from "@/navigation/types";
import type { DraftSnapshot } from "@/services/drafts/snapshot";
import { loadDraft, NEW_ENTRY_DRAFT } from "@/services/drafts/store";
import { useEntry } from "@/services/entries/EntryStore";
import { usePlusStatus, usePlusVisible } from "@/services/purchases/purchases";
import { metrics, press, space, typography, useTheme } from "@/theme";
import type { Entry } from "@/types/entry";
import { withTimeOfDay } from "@/utils/dates";
import { reportError } from "@/utils/devLog";

/** Tags shown while writing. More would push the text down; the rest are in the tag sheet. */
const WRITING_TAG_LIMIT = 3;

type Props = NativeStackScreenProps<RootStackParamList, "Compose">;

/** The unsaved draft stored for `key`: `undefined` while reading, `null` when there is none. */
function useStoredDraft(key: string): DraftSnapshot | null | undefined {
  const [draft, setDraft] = useState<DraftSnapshot | null>();

  useEffect(() => {
    let active = true;
    loadDraft(key)
      .catch((error) => {
        reportError("compose:loadDraft", error);
        return null;
      })
      .then((stored) => {
        if (active) setDraft(stored);
      });
    return () => {
      active = false;
    };
  }, [key]);

  return draft;
}

export function ComposeScreen({ navigation, route }: Props) {
  const { colors } = useTheme().theme;
  const entryId = route.params?.entryId;
  const entry = useEntry(entryId);
  const storedDraft = useStoredDraft(entryId ?? NEW_ENTRY_DRAFT);

  // Editing an entry that no longer exists — leave.
  useEffect(() => {
    if (!entryId) return;
    if (entry === null) {
      // Entry was checked and doesn't exist
      const timer = setTimeout(() => {
        navigation.goBack();
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [entryId, entry, navigation]);

  if ((entryId && entry === undefined) || storedDraft === undefined) {
    return (
      <Layout.Screen style={[styles.screen, { backgroundColor: colors.background }]}>
        <ScreenHeader title={entryId ? "Entry" : "New entry"} onBack={() => navigation.goBack()} />
      </Layout.Screen>
    );
  }

  if (entryId && entry === null) {
    return (
      <Layout.Screen style={[styles.screen, { backgroundColor: colors.background }]}>
        <ScreenHeader title="Entry" onBack={() => navigation.goBack()} />
      </Layout.Screen>
    );
  }

  const composeKey =
    entry?.id ??
    ["new", route.params?.initialDate, route.params?.initialTagId]
      .filter((part) => part !== undefined)
      .join("-");

  return (
    <ComposeContent
      key={composeKey}
      navigation={navigation}
      route={route}
      existing={entry ?? undefined}
      // A draft that matches the entry, or holds nothing, is cleared by the first autosave.
      restored={
        storedDraft && isDraftWorthKeeping({ draft: storedDraft, entry: entry ?? undefined })
          ? storedDraft
          : null
      }
    />
  );
}

interface ComposeContentProps {
  navigation: Props["navigation"];
  route: Props["route"];
  existing?: Entry;
  restored: DraftSnapshot | null;
}

function ComposeContent({ navigation, route, existing, restored }: ComposeContentProps) {
  const { colors } = useTheme().theme;
  const entryId = existing?.id;
  // An unsaved edit reopens where it was left.
  const [mode, setMode] = useState<"view" | "edit">(
    restored ? "edit" : (route.params?.mode ?? (entryId ? "view" : "edit"))
  );
  const isReadOnly = Boolean(entryId && mode === "view");
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);

  const inputRef = useRef<TextInput>(null);
  const keepFocus = useKeepFocus(inputRef);

  const plusActive = usePlusStatus() === "active";
  const plusVisible = usePlusVisible();
  const media = useMediaAttachments({ existing, restored, plusActive });
  const draft = useComposeDraft({
    existing,
    restored,
    media,
    initialDate: route.params?.initialDate,
    initialTagId: route.params?.initialTagId,
  });
  const voice = useVoiceTranscription({
    onText: (text) =>
      draft.setText((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${text}` : text)),
    onModelMissing: () => navigation.navigate("SettingsTranscription"),
  });
  // The caret, kept so dictated words land where the person is writing.
  const selectionRef = useRef<TextSelection | null>(null);
  const [dictatedCaret, setDictatedCaret] = useState<{ at: number } | null>(null);
  const dictation = useDictation({
    plusActive,
    onText: (spoken) => {
      const result = insertAtSelection(draft.text, spoken, selectionRef.current, MAX_ENTRY_LENGTH);
      draft.setText(result.text);
      setDictatedCaret({ at: result.caret });
    },
    onModelMissing: () => navigation.navigate("SettingsTranscription"),
  });
  // Words that are still being written belong in the entry, so Save waits for them.
  const canSave = draft.canSave && dictation.phase === "idle" && voice.transcribing === null;
  const leaveEdit = () => {
    // Words that arrive later must not change the stored text.
    dictation.discard();
    voice.discard();
    setMode("view");
  };
  // Moves the caret after the dictated words once they are in the editor.
  useEffect(() => {
    if (!dictatedCaret) return;
    inputRef.current?.setSelection(dictatedCaret.at, dictatedCaret.at);
    selectionRef.current = { start: dictatedCaret.at, end: dictatedCaret.at };
  }, [dictatedCaret]);

  // Write before the screen animates away: a compose opened meanwhile reads the draft at once.
  useEffect(
    () => navigation.addListener("beforeRemove", draft.flushDraft),
    [navigation, draft.flushDraft]
  );

  // Leaving releases the recorder and stops adding photos, so unfinished media would be lost.
  usePreventRemove(media.isRecording || media.addingPhotos, ({ data }) => {
    const leave = () => navigation.dispatch(data.action);
    if (media.isRecording) {
      Alert.alert("Discard the recording?", "It is still running. If you leave now, you lose it.", [
        { text: "Keep recording", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: () => void media.cancelRecording().then(leave),
        },
      ]);
      return;
    }
    Alert.alert(
      "Leave now?",
      "Some photos are not in the entry yet. If you leave, you lose them.",
      [
        { text: "Stay", style: "cancel" },
        { text: "Leave", style: "destructive", onPress: leave },
      ]
    );
  });

  // Pre-focus the writing surface when entering compose or switching to edit mode
  useEffect(() => {
    if (!isReadOnly) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [isReadOnly]);

  const removeAudio = (index: number) => {
    if (voice.transcribing && voice.transcribing.uri === media.audios[index]) voice.discard();
    media.removeAudio(index);
  };

  const discardChanges = () => {
    draft.reset();
    media.reset(existing);
    leaveEdit();
  };

  const handleCancel = () => {
    if (
      !draft.hasChanges() &&
      !media.isRecording &&
      !media.addingPhotos &&
      dictation.phase === "idle"
    ) {
      discardChanges();
      return;
    }
    Alert.alert("Discard changes?", "The entry stays as you last saved it.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: discardChanges },
    ]);
  };

  const shownTags = isReadOnly ? draft.tags : draft.tags.slice(0, WRITING_TAG_LIMIT);
  const hiddenTagCount = draft.tags.length - shownTags.length;

  const title = isReadOnly ? "Entry" : existing ? "Edit entry" : "New entry";

  // Opened from this tag's timeline: returning shows it again without stacking a copy.
  const openTag = (tagId: string) => {
    const { routes, index } = navigation.getState();
    const previous = routes[index - 1];
    const params = previous?.params;
    if (previous?.name === "Tag" && params && "tagId" in params && params.tagId === tagId) {
      navigation.goBack();
    } else {
      navigation.push("Tag", { tagId });
    }
  };

  const headerRight = isReadOnly ? (
    <View style={styles.headerActions}>
      <Pressable
        onPress={() => setMode("edit")}
        hitSlop={space.md}
        style={({ pressed }) => pressed && press}
        accessibilityRole="button"
        accessibilityLabel="Edit"
      >
        <Feather name="edit-2" size={metrics.iconMd} color={colors.text} />
      </Pressable>
      <Pressable
        onPress={() => setDetailsOpen(true)}
        hitSlop={space.md}
        style={({ pressed }) => pressed && press}
        accessibilityRole="button"
        accessibilityLabel="Entry details"
      >
        <Feather name="more-vertical" size={metrics.iconMd} color={colors.textSecondary} />
      </Pressable>
    </View>
  ) : existing ? (
    <Pressable
      onPress={handleCancel}
      hitSlop={space.md}
      style={({ pressed }) => pressed && press}
      accessibilityRole="button"
      accessibilityLabel="Cancel"
    >
      <Feather name="x" size={metrics.iconLg} color={colors.textSecondary} />
    </Pressable>
  ) : undefined;

  const handleSave = async () => {
    const outcome = await draft.save();
    const entryProperties = {
      has_text: draft.text.trim().length > 0,
      image_count: media.images.length,
      audio_count: media.audios.length,
      file_count: media.attachments.length,
      has_location: Boolean(draft.place),
    };

    if (outcome === "created") {
      analytics.capture("entry_created", entryProperties);
      navigation.goBack();
    } else if (outcome === "updated") {
      analytics.capture("entry_updated", entryProperties);
      leaveEdit();
    }
  };

  return (
    <Layout.Screen style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScreenHeader title={title} onBack={() => navigation.goBack()} right={headerRight} />

      <DateTimeBadges
        when={draft.when}
        onOpenDate={isReadOnly ? undefined : () => setDatePickerOpen(true)}
        onOpenTime={isReadOnly ? undefined : () => setTimePickerOpen(true)}
        readOnly={isReadOnly}
      />

      {!isReadOnly || draft.place || draft.tags.length > 0 ? (
        <View style={styles.details}>
          <PlaceLine
            place={draft.place}
            onPress={isReadOnly ? undefined : () => setPlaceOpen(true)}
            readOnly={isReadOnly}
          />
          <View style={styles.tags}>
            {shownTags.map((tag) => (
              <TagChip
                key={tag.id}
                tag={tag}
                onPress={isReadOnly ? () => openTag(tag.id) : undefined}
                onRemove={
                  isReadOnly
                    ? undefined
                    : () => draft.setTags((tags) => tags.filter((item) => item.id !== tag.id))
                }
              />
            ))}
            {!isReadOnly ? (
              <Pressable
                onPress={() => setTagsOpen(true)}
                hitSlop={{ top: space.sm, bottom: space.sm, right: space.lg }}
                style={({ pressed }) => [styles.addTag, pressed && press]}
                accessibilityLabel={hiddenTagCount > 0 ? `${hiddenTagCount} more tags` : "Add tags"}
                accessibilityRole="button"
              >
                {hiddenTagCount > 0 ? (
                  <ThemedText
                    weight="medium"
                    style={[typography.caption, { color: colors.textSecondary }]}
                  >
                    {`+${hiddenTagCount}`}
                  </ThemedText>
                ) : draft.tags.length > 0 ? (
                  <Feather name="plus" size={metrics.iconSm} color={colors.textSecondary} />
                ) : (
                  <>
                    <Feather name="tag" size={metrics.iconXs} color={colors.textSecondary} />
                    <ThemedText
                      weight="medium"
                      style={[typography.caption, { color: colors.textSecondary }]}
                    >
                      Add tags
                    </ThemedText>
                  </>
                )}
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <Layout.Screen.Body>
        <Layout.Screen.Main>
          <ComposeEditor
            inputRef={inputRef}
            value={draft.text}
            onChangeText={draft.setText}
            onSelectionChange={(selection) => {
              selectionRef.current = selection;
            }}
            readOnly={isReadOnly}
          >
            {isReadOnly ? (
              <ComposeAttachments
                imageUris={media.images}
                onRemoveImage={media.removeImage}
                audioUris={media.audios}
                onRemoveAudio={media.removeAudio}
                attachments={media.attachments}
                onRemoveAttachment={media.removeAttachment}
                readOnly
              />
            ) : null}
          </ComposeEditor>
        </Layout.Screen.Main>

        {!isReadOnly ? (
          <Layout.Screen.Footer style={styles.footer}>
            <ScrollView
              style={styles.draftContent}
              keyboardShouldPersistTaps="handled"
              persistentScrollbar
            >
              <ComposeAttachments
                imageUris={media.images}
                onRemoveImage={media.removeImage}
                audioUris={media.audios}
                onRemoveAudio={removeAudio}
                onTranscribeAudio={plusVisible ? voice.transcribe : undefined}
                transcribeLocked={!plusActive}
                transcribing={voice.transcribing}
                attachments={media.attachments}
                onRemoveAttachment={media.removeAttachment}
                readOnly={false}
              />
            </ScrollView>
            <ComposeFooterBar
              addingPhotos={media.addingPhotos}
              isRecording={media.isRecording}
              canSave={canSave}
              recordingDurationMs={media.recordingDurationMs}
              recordingLevels={media.recordingLevels}
              dictation={dictation}
              showDictate={plusVisible}
              onPickImage={async () => {
                await media.pickImage();
                keepFocus();
              }}
              onPickAttachments={async () => {
                await media.pickAttachments();
                keepFocus();
              }}
              onToggleRecording={async () => {
                await media.toggleRecording();
                keepFocus();
              }}
              onSave={handleSave}
            />
          </Layout.Screen.Footer>
        ) : null}
      </Layout.Screen.Body>

      <CalendarPicker
        visible={datePickerOpen}
        selectedDate={draft.when}
        onSelectDate={(dayTs) => draft.setWhen((prev) => withTimeOfDay(dayTs, prev))}
        onClose={() => setDatePickerOpen(false)}
      />

      <TimePicker
        visible={timePickerOpen}
        value={draft.when}
        onChange={draft.setWhen}
        onClose={() => setTimePickerOpen(false)}
      />

      <PlacePicker
        visible={placeOpen}
        place={draft.place}
        onChange={draft.setPlace}
        onClose={() => {
          setPlaceOpen(false);
          keepFocus();
        }}
      />

      <TagPicker
        visible={tagsOpen}
        selected={draft.tags}
        onChange={draft.setTags}
        onClose={() => setTagsOpen(false)}
      />

      {existing ? (
        <EntryDetailsModal
          entry={existing}
          visible={detailsOpen}
          onClose={() => setDetailsOpen(false)}
          onEdit={() => setMode("edit")}
          onDeleted={() => navigation.goBack()}
        />
      ) : null}
    </Layout.Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  // Without this limit, many attachments push the text and Save off the screen.
  footer: {
    maxHeight: "60%",
  },
  draftContent: {
    flexGrow: 0,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  details: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: space.sm,
    rowGap: space.xs,
    marginHorizontal: space.xxl,
    marginBottom: space.md,
  },
  // One group, so the tags and their add button move to the next line together.
  tags: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.xs + 2,
    maxWidth: "100%",
  },
  addTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs + 2,
    paddingVertical: space.xs + 1,
  },
});
