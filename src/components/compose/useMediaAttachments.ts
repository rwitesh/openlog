import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { useRecording } from "@/components/audio";
import { analytics } from "@/config/analytics";
import type { DraftSnapshot } from "@/services/drafts/snapshot";
import { deleteTemporaryMedia, downscaleImage, pickDocuments } from "@/services/media";
import { openPaywall } from "@/services/purchases/plusActions";
import { PLUS_ON_SALE } from "@/services/purchases/purchases";
import type { Attachment, Entry } from "@/types/entry";
import { reportError } from "@/utils/devLog";
import { FREE_ENTRY_ITEMS, PLUS_ENTRY_ITEMS } from "./types";

/** Says that the entry is full. `skipped` is the number of picked files that did not fit. */
function alertEntryFull({ plusActive, skipped = 0 }: { plusActive: boolean; skipped?: number }) {
  const title =
    skipped === 0
      ? "This entry is full"
      : skipped === 1
        ? "1 file was not added"
        : `${skipped} files were not added`;
  if (plusActive || !PLUS_ON_SALE) {
    const limit = plusActive ? PLUS_ENTRY_ITEMS : FREE_ENTRY_ITEMS;
    Alert.alert(title, `You can add up to ${limit} attachments to an entry.`);
    return;
  }
  Alert.alert(
    title,
    `The free plan allows ${FREE_ENTRY_ITEMS} attachments per entry. OpenLog+ allows ${PLUS_ENTRY_ITEMS}.`,
    [
      { text: "Not now", style: "cancel" },
      { text: "See OpenLog+", onPress: () => void openPaywall("entry_limit") },
    ]
  );
}

/**
 * Photos, voice notes, and kept documents attached to a compose draft, plus
 * the side effects that capture them (picker permissions, recorder lifecycle).
 * Isolated here so the screen's render loop stays free of media concerns.
 */
export function useMediaAttachments({
  existing,
  restored,
  plusActive,
}: {
  existing: Entry | undefined;
  /** An unsaved draft to resume; wins over the stored entry. */
  restored: DraftSnapshot | null;
  plusActive: boolean;
}) {
  const initial = restored ?? existing;
  const [images, setImages] = useState<string[]>(() => initial?.images ?? []);
  const [audios, setAudios] = useState<string[]>(() => initial?.audios ?? []);
  const [attachments, setAttachments] = useState<Attachment[]>(() => initial?.attachments ?? []);
  const [addingPhotos, setAddingPhotos] = useState(false);
  // Changes when the photos still being added are no longer wanted, so they are dropped.
  const photoBatchRef = useRef(0);
  useEffect(
    () => () => {
      photoBatchRef.current += 1;
    },
    []
  );

  const room =
    (plusActive ? PLUS_ENTRY_ITEMS : FREE_ENTRY_ITEMS) -
    (images.length + audios.length + attachments.length);

  const {
    isRecording,
    durationMs: recordingDurationMs,
    liveLevels: recordingLevels,
    recordedUri,
    toggle,
    cancel,
    clear,
  } = useRecording();

  // Commit a finished take into the attachments list so the next recording
  // starts from a clean slate.
  useEffect(() => {
    if (!recordedUri || isRecording) return;
    setAudios((prev) => (prev.includes(recordedUri) ? prev : [...prev, recordedUri]));
    clear();
  }, [recordedUri, isRecording, clear]);

  const pickImage = useCallback(async () => {
    if (room <= 0) {
      alertEntryFull({ plusActive });
      return;
    }

    // Set before the picker opens: Android closes it first and copies the photos after that.
    const batch = ++photoBatchRef.current;
    setAddingPhotos(true);
    // Files that do not end up in the entry: originals of smaller copies, and dropped photos.
    const unused = new Set<string>();
    try {
      const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!granted) return;

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: "images",
        // Full quality here — downscaleImage performs the only re-encode.
        quality: 1,
        allowsMultipleSelection: true,
        selectionLimit: room,
      });
      for (const asset of result.assets ?? []) unused.add(asset.uri);
      if (result.canceled || batch !== photoBatchRef.current) return;

      // One at a time: a full-size photo takes a lot of memory while it is resized.
      for (const asset of result.assets) {
        // Shrink before state so the preview and the durable copy share one small file.
        const uri = await downscaleImage(asset.uri, asset);
        unused.add(uri);
        if (batch !== photoBatchRef.current) return;
        setImages((prev) => [...prev, uri]);
        unused.delete(uri);
      }
      analytics.capture("photo_attached", { photo_count: result.assets.length });
    } catch (error) {
      reportError("compose:pickImage", error);
      if (batch === photoBatchRef.current) Alert.alert("Couldn’t add the photos", "Try again.");
    } finally {
      deleteTemporaryMedia(unused);
      if (batch === photoBatchRef.current) setAddingPhotos(false);
    }
  }, [room, plusActive]);

  const pickAttachments = useCallback(async () => {
    if (room <= 0) {
      alertEntryFull({ plusActive });
      return;
    }

    // The system file picker has no selection limit, so the extra files are dropped here.
    const picked = await pickDocuments();
    const added = picked.slice(0, room);
    deleteTemporaryMedia(picked.slice(room).map((file) => file.uri));
    if (added.length === 0) return;
    setAttachments((prev) => [...prev, ...added]);
    analytics.capture("file_attached", { file_count: added.length });
    if (picked.length > added.length) {
      alertEntryFull({ plusActive, skipped: picked.length - added.length });
    }
  }, [room, plusActive]);

  const toggleRecording = useCallback(async () => {
    if (!isRecording && room <= 0) {
      alertEntryFull({ plusActive });
      return;
    }
    await toggle();
  }, [isRecording, room, plusActive, toggle]);

  const removeImage = useCallback((index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const removeAudio = useCallback((index: number) => {
    setAudios((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const removeAttachment = useCallback((index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  }, []);

  /** Discard edits and show the media of `to`. */
  const reset = useCallback(
    (to: Entry | undefined) => {
      // Stop the mic and drop any in-progress or finished-but-unsaved take.
      void cancel();
      photoBatchRef.current += 1;
      setAddingPhotos(false);
      setImages(to?.images ?? []);
      setAudios(to?.audios ?? []);
      setAttachments(to?.attachments ?? []);
      clear();
    },
    [cancel, clear]
  );

  return {
    images,
    audios,
    attachments,
    addingPhotos,
    isRecording,
    recordingDurationMs,
    recordingLevels,
    pickImage,
    pickAttachments,
    removeImage,
    removeAudio,
    removeAttachment,
    toggleRecording,
    cancelRecording: cancel,
    reset,
  };
}
