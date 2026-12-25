import type { Attachment, EntryLocation, Tag } from "@/shared/types";

/**
 * Caps on the photos, voice notes, and files of one entry, counted together. They apply only when
 * something is added: an entry that already holds more keeps everything.
 */
export const FREE_ENTRY_ITEMS = 5;
export const PLUS_ENTRY_ITEMS = 100;

/** Cap on the characters of an entry's text. */
export const MAX_ENTRY_LENGTH = 100_000;

export interface Draft {
  text?: string;
  images?: string[];
  audios?: string[];
  attachments?: Attachment[];
  tags?: Tag[];
  createdAt?: number;
  /** `null` clears an attached location when editing. */
  location?: EntryLocation | null;
}
