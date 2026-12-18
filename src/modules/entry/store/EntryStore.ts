import { useCallback, useEffect, useRef, useState } from "react";
import { databaseFileBytes } from "@/services/db/database";
import {
  createEntry,
  deleteAllEntries,
  deleteEntry,
  type EntryCursor,
  filterUnreferencedMedia,
  getEntryById,
  getEntryDaysForMonth,
  getPagedEntries,
  listStoredMedia,
  type NewEntryInput,
  type StoredMediaKind,
  type UpdateEntryInput,
  updateEntry,
} from "@/services/db/entries";
import { discardAllDrafts, discardDraft } from "@/services/drafts/store";
import {
  assertMediaPresent,
  deleteMediaFiles,
  deleteUnreferencedMedia,
  mediaFileBytes,
  releaseMediaCopies,
} from "@/services/media";
import type { Entry } from "@/shared/types";
import { addDays, startOfDay } from "@/shared/utils/dates";
import { reportError } from "@/shared/utils/devLog";
import { removedMedia } from "./mediaDiff";

export type EntryMutation =
  | { type: "add"; entry: Entry }
  | { type: "update"; entry: Entry }
  | { type: "delete"; id: string }
  | { type: "clear" }
  | { type: "reload" };

const mutationListeners = new Set<(mutation: EntryMutation) => void>();

function notifyMutation(mutation: EntryMutation) {
  mutationListeners.forEach((listener) => {
    listener(mutation);
  });
}

export function notifyStoreReload() {
  entryCache.clear();
  notifyMutation({ type: "reload" });
}

export function subscribeMutations(listener: (mutation: EntryMutation) => void) {
  mutationListeners.add(listener);
  return () => {
    mutationListeners.delete(listener);
  };
}

// In-memory single-entry cache for fast lookups
const entryCache = new Map<string, Entry>();

async function cleanupMedia(filenames: string[]): Promise<void> {
  if (!filenames.length) return;
  await deleteMediaFiles({ select: () => filterUnreferencedMedia(filenames) });
}

/** Deletes media files no entry references. */
export async function sweepUnreferencedMedia(): Promise<void> {
  await deleteUnreferencedMedia(async (filenames) => {
    // An empty timeline deletes nothing: after a lost, reset, or unreadable database these files
    // may be the only copy left. The cost is that files left by an interrupted "Delete all", or
    // by a save that failed while the timeline was empty, stay until an entry exists.
    const { entries } = await getPagedEntries({ limit: 1 });
    return entries.length > 0 ? filterUnreferencedMedia(filenames) : [];
  });
}

function inputMedia(input: NewEntryInput | UpdateEntryInput): string[] {
  return [
    ...(input.images ?? []),
    ...(input.audios ?? []),
    ...(input.attachments ?? []).map((attachment) => attachment.uri),
  ];
}

export async function addEntry(input: NewEntryInput): Promise<Entry> {
  const media = inputMedia(input);
  let entry: Entry;
  try {
    await assertMediaPresent(media);
    entry = await createEntry(input);
  } finally {
    releaseMediaCopies(media);
  }
  entryCache.set(entry.id, entry);
  notifyMutation({ type: "add", entry });
  return entry;
}

export async function patchEntry(id: string, input: UpdateEntryInput): Promise<Entry> {
  const media = inputMedia(input);
  let existing: Entry | null;
  let entry: Entry;
  try {
    existing = entryCache.get(id) ?? (await getEntryById(id));
    await assertMediaPresent(media);
    entry = await updateEntry(id, input);
  } finally {
    releaseMediaCopies(media);
  }
  entryCache.set(entry.id, entry);
  notifyMutation({ type: "update", entry });

  // File cleanup starts only after the row committed; failures there must not fail the save.
  if (existing) {
    void cleanupMedia(removedMedia(existing, input)).catch((error) =>
      reportError("entry:cleanupMedia", error)
    );
  }
  return entry;
}

export async function removeEntry(id: string): Promise<void> {
  const uris = await deleteEntry(id);
  await discardDraft(id).catch((error) => reportError("entry:discardDraft", error));
  await cleanupMedia(uris);
  entryCache.delete(id);
  notifyMutation({ type: "delete", id });
}

export async function removeImage(entryId: string, imageIndex: number): Promise<Entry | null> {
  const existing = entryCache.get(entryId) ?? (await getEntryById(entryId));
  if (!existing || imageIndex < 0 || imageIndex >= existing.images.length) return null;
  const nextImages = existing.images.filter((_, i) => i !== imageIndex);
  return patchEntry(entryId, { images: nextImages });
}

export async function removeAudio(entryId: string, audioIndex: number): Promise<Entry | null> {
  const existing = entryCache.get(entryId) ?? (await getEntryById(entryId));
  if (!existing || audioIndex < 0 || audioIndex >= existing.audios.length) return null;
  const nextAudios = existing.audios.filter((_, i) => i !== audioIndex);
  return patchEntry(entryId, { audios: nextAudios });
}

export async function clearAll(): Promise<void> {
  await deleteAllEntries();
  await discardAllDrafts().catch((error) => reportError("entry:discardDrafts", error));
  entryCache.clear();
  notifyMutation({ type: "clear" });
  // Checked against the database, so media a restore published after the clear is kept, and a
  // save still in flight keeps its copy.
  await deleteUnreferencedMedia(filterUnreferencedMedia);
}

/** Bytes that the timeline uses on this phone: the text in the database, and media by kind. */
export type TimelineStorage = Record<StoredMediaKind | "text", number>;

export async function measureTimelineStorage(): Promise<TimelineStorage> {
  const usage: TimelineStorage = {
    text: databaseFileBytes(),
    photo: 0,
    video: 0,
    audio: 0,
    file: 0,
  };
  // A file that two entries share counts once.
  const counted = new Set<string>();
  for (const { filename, kind } of await listStoredMedia()) {
    if (counted.has(filename)) continue;
    counted.add(filename);
    usage[kind] += mediaFileBytes(filename);
  }
  return usage;
}

export async function fetchEntry(id: string): Promise<Entry | null> {
  const cached = entryCache.get(id);
  if (cached) return cached;
  const fetched = await getEntryById(id);
  if (fetched) entryCache.set(fetched.id, fetched);
  return fetched;
}

interface TimelineFilter {
  dayTs?: number;
  tagId?: string;
  /** Lists only entries dated after the moment they are checked. */
  upcomingOnly?: boolean;
}

function matchesFilter(entry: Entry, { dayTs, tagId, upcomingOnly }: TimelineFilter): boolean {
  if (tagId !== undefined && !entry.tags.some((tag) => tag.id === tagId)) return false;
  if (upcomingOnly && entry.createdAt <= Date.now()) return false;
  if (dayTs !== undefined) {
    const start = startOfDay(dayTs);
    return entry.createdAt >= start && entry.createdAt < addDays(start, 1);
  }
  return true;
}

export interface UseTimelineEntriesOptions extends TimelineFilter {
  pageSize?: number;
  /** Loads every future-dated entry with the first page, so the feed can fold them away. */
  splitUpcoming?: boolean;
}

/** The database's timeline order: created_at DESC, id DESC. */
function newestFirst(a: Entry, b: Entry): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

// Future entries load at once, soonest first, so this cap drops only the farthest ones.
const UPCOMING_LIMIT = 1000;

async function loadUpcoming(filter: TimelineFilter, now: number): Promise<Entry[]> {
  const page = await getPagedEntries({
    after: now,
    oldestFirst: true,
    dayTs: filter.dayTs,
    tagId: filter.tagId,
    limit: UPCOMING_LIMIT,
  });
  return page.entries.reverse();
}

/**
 * Reactive paginated entry hook for the timeline, newest first.
 * Fetches page 1 on mount, pages on demand, and applies entry mutations in place.
 */
export function useTimelineEntries(options: UseTimelineEntriesOptions = {}) {
  const { dayTs, tagId, upcomingOnly = false, pageSize = 50, splitUpcoming = false } = options;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);

  const nextCursorRef = useRef<EntryCursor | undefined>(undefined);
  const isFetchingMoreRef = useRef(false);
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  // Bumped by every first-page load so an in-flight older page can't append onto the new list.
  const generationRef = useRef(0);

  const loadInitial = useCallback(async () => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    // A page requested from the previous list's cursor must not land on the new one.
    nextCursorRef.current = undefined;
    setIsLoading(true);
    try {
      const now = Date.now();
      const filter = { dayTs, tagId };
      const upcoming = splitUpcoming || upcomingOnly ? await loadUpcoming(filter, now) : [];
      const past = upcomingOnly
        ? undefined
        : await getPagedEntries({
            cursor: splitUpcoming ? now + 1 : undefined,
            ...filter,
            limit: pageSize,
          });
      if (generationRef.current !== generation) return;
      const loaded = [...upcoming, ...(past?.entries ?? [])];
      for (const item of loaded) {
        entryCache.set(item.id, item);
      }
      setEntries(loaded);
      setHasMore(past?.hasMore ?? false);
      nextCursorRef.current = past?.nextCursor;
    } catch (error) {
      reportError("timeline:load", error);
    } finally {
      if (generationRef.current === generation) setIsLoading(false);
    }
  }, [dayTs, tagId, upcomingOnly, pageSize, splitUpcoming]);

  const loadInitialRef = useRef(loadInitial);
  loadInitialRef.current = loadInitial;

  const loadMore = useCallback(async () => {
    if (!hasMore || isFetchingMoreRef.current || !nextCursorRef.current) {
      return;
    }
    isFetchingMoreRef.current = true;
    const generation = generationRef.current;

    try {
      const res = await getPagedEntries({
        cursor: nextCursorRef.current,
        dayTs,
        tagId,
        limit: pageSize,
      });
      if (generationRef.current !== generation) return;

      for (const item of res.entries) {
        entryCache.set(item.id, item);
      }

      // An entry added or redated since the last page may already be listed.
      setEntries((prev) => {
        const listedIds = new Set(prev.map((e) => e.id));
        const fresh = res.entries.filter((e) => !listedIds.has(e.id));
        return [...prev, ...fresh].sort(newestFirst);
      });
      setHasMore(res.hasMore);
      nextCursorRef.current = res.nextCursor;
    } catch (error) {
      reportError("timeline:loadMore", error);
    } finally {
      isFetchingMoreRef.current = false;
    }
  }, [hasMore, dayTs, tagId, pageSize]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  // Subscribe to real-time mutations
  useEffect(() => {
    const filter = { dayTs, tagId, upcomingOnly };

    // An entry that sorts past the last loaded row arrives with a later page instead.
    const belongsInLoaded = (entry: Entry) => {
      const last = entriesRef.current[entriesRef.current.length - 1];
      return !hasMoreRef.current || !last || newestFirst(entry, last) < 0;
    };

    const place = (entry: Entry) =>
      setEntries((prev) => [entry, ...prev.filter((e) => e.id !== entry.id)].sort(newestFirst));

    return subscribeMutations((mutation) => {
      if (mutation.type === "clear") {
        generationRef.current += 1;
        setEntries([]);
        setIsLoading(false);
        setHasMore(false);
        nextCursorRef.current = undefined;
        return;
      }

      if (mutation.type === "reload") {
        void loadInitialRef.current();
        return;
      }

      if (mutation.type === "delete") {
        setEntries((prev) => prev.filter((e) => e.id !== mutation.id));
        return;
      }

      const { entry } = mutation;
      const listed = entriesRef.current.some((e) => e.id === entry.id);
      if (!matchesFilter(entry, filter)) {
        if (listed) setEntries((prev) => prev.filter((e) => e.id !== entry.id));
        return;
      }
      // A new date can move the entry, possibly across the present.
      if (listed || belongsInLoaded(entry)) place(entry);
    });
  }, [dayTs, tagId, upcomingOnly]);

  return { entries, isLoading, loadMore };
}

/** Start-of-day times in a month that hold entries; refreshed whenever entries change. */
export function useEntryDaysInMonth(monthTs: number): Set<number> {
  const [days, setDays] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    let active = true;
    const load = () =>
      getEntryDaysForMonth(monthTs)
        .then((next) => {
          if (active) setDays(next);
        })
        .catch((error) => reportError("calendar:entryDays", error));
    void load();
    const unsubscribe = subscribeMutations(() => void load());
    return () => {
      active = false;
      unsubscribe();
    };
  }, [monthTs]);

  return days;
}

/** Hook to fetch and listen to a single entry's live state. */
export function useEntry(id?: string): Entry | null | undefined {
  const [entry, setEntry] = useState<Entry | null | undefined>(() =>
    id ? entryCache.get(id) : null
  );

  useEffect(() => {
    if (!id) {
      setEntry(null);
      return;
    }

    const cached = entryCache.get(id);
    if (cached) {
      setEntry(cached);
    }

    let active = true;
    let requestVersion = 0;
    const loadEntry = () => {
      const version = requestVersion + 1;
      requestVersion = version;
      void fetchEntry(id)
        .then((result) => {
          if (active && requestVersion === version) setEntry(result);
        })
        .catch(() => {
          if (active && requestVersion === version) setEntry(null);
        });
    };

    loadEntry();

    const unsubscribe = subscribeMutations((mutation) => {
      if (mutation.type === "clear" || (mutation.type === "delete" && mutation.id === id)) {
        requestVersion += 1;
        setEntry(null);
      } else if (mutation.type === "update" && mutation.entry.id === id) {
        requestVersion += 1;
        setEntry(mutation.entry);
      } else if (mutation.type === "reload") {
        loadEntry();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [id]);

  return entry;
}

/** The entry store actions, grouped in one object. */
export function useEntries() {
  return {
    addEntry,
    patchEntry,
    removeEntry,
    removeImage,
    removeAudio,
    clearAll,
    getEntry: fetchEntry,
  };
}
