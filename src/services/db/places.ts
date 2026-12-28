import type { SQLiteDatabase } from "expo-sqlite";
import type { EntryLocation } from "@/types/entry";

const RECENT_PLACES_LIMIT = 20;

/** One row for each name. SQLite takes the coordinates from the row that holds MAX(created_at). */
export async function readRecentPlaces(
  db: Pick<SQLiteDatabase, "getAllAsync">
): Promise<EntryLocation[]> {
  const rows = await db.getAllAsync<Required<EntryLocation> & { newest_entry_at: number }>(
    `SELECT location AS name, latitude, longitude, MAX(created_at) AS newest_entry_at
       FROM entries
      WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND TRIM(location) <> ''
      GROUP BY location
      ORDER BY newest_entry_at DESC
      LIMIT ?`,
    RECENT_PLACES_LIMIT
  );
  return rows.map(({ name, latitude, longitude }) => ({ name, latitude, longitude }));
}
