import type { Attachment, EntryLocation, Tag } from "@/shared/types";

/** Cap on photos attached to a single entry. */
export const MAX_IMAGES = 10;

/** Cap on generic documents (PDFs, videos, spreadsheets, …) attached to a single entry. */
export const MAX_ATTACHMENTS = 10;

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
