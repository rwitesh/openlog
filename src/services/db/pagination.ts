import { addDays, startOfDay } from "../../shared/utils/dates.ts";

export interface EntryCursor {
  createdAt: number;
  id: string;
}

export interface PagedEntriesOptions {
  cursor?: EntryCursor | number;
  /** Keeps only entries dated after this time. */
  after?: number;
  /** Soonest first, for a read that is not paged on (a cursor walks newest first). */
  oldestFirst?: boolean;
  dayTs?: number;
  /** Restricts the page to entries carrying this tag. */
  tagId?: string;
  limit?: number;
}

export interface PagedEntryQuery {
  query: string;
  params: (number | string)[];
  limit: number;
}

export function buildPagedEntryQuery(
  columns: string,
  options: PagedEntriesOptions = {}
): PagedEntryQuery {
  const { cursor, after, oldestFirst = false, dayTs, tagId, limit = 50 } = options;
  const conditions: string[] = [];
  const params: (number | string)[] = [];

  if (cursor !== undefined) {
    if (typeof cursor === "number") {
      conditions.push("created_at < ?");
      params.push(cursor);
    } else {
      conditions.push("(created_at, id) < (?, ?)");
      params.push(cursor.createdAt, cursor.id);
    }
  }

  if (after !== undefined) {
    conditions.push("created_at > ?");
    params.push(after);
  }

  if (dayTs !== undefined) {
    const start = startOfDay(dayTs);
    conditions.push("created_at >= ? AND created_at < ?");
    params.push(start, addDays(start, 1));
  }

  if (tagId !== undefined) {
    conditions.push("id IN (SELECT entry_id FROM entry_tags WHERE tag_id = ?)");
    params.push(tagId);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  return {
    query: `
      SELECT ${columns}
        FROM entries
       ${whereClause}
       ORDER BY ${oldestFirst ? "created_at ASC, id ASC" : "created_at DESC, id DESC"}
       LIMIT ?
    `,
    params,
    limit,
  };
}
