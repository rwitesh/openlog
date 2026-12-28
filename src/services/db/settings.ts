import {
  ONBOARDING_COMPLETED_KEY,
  parseUserPreferences,
  USER_NAME_KEY,
  type UserPreferences,
} from "@/theme/preferences";
import { runDb } from "./database";

const UPSERT_SETTING = `INSERT INTO settings (key, value) VALUES (?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value`;

export async function setSetting(key: string, value: string): Promise<void> {
  await runDb(async (db) => {
    await db.runAsync(UPSERT_SETTING, key, value);
  });
}

export async function setSettingsBatch(entries: Record<string, string>): Promise<void> {
  const records = Object.entries(entries);
  if (records.length === 0) return;

  await runDb(async (db) => {
    await db.withTransactionAsync(async () => {
      for (const [key, value] of records) {
        await db.runAsync(UPSERT_SETTING, key, value);
      }
    });
  });
}

export async function getAllUserPreferences(): Promise<{
  userName: string | null;
  onboardingCompleted: boolean;
  preferences: UserPreferences;
}> {
  return runDb(async (db) => {
    const rows = await db.getAllAsync<{ key: string; value: string }>(
      `SELECT key, value FROM settings`
    );
    const map = new Map<string, string>();
    for (const r of rows) map.set(r.key, r.value);

    const userName = map.get(USER_NAME_KEY)?.trim() || null;
    const preferences = parseUserPreferences(map);

    return {
      userName,
      onboardingCompleted: map.get(ONBOARDING_COMPLETED_KEY) === "1",
      preferences,
    };
  });
}

export async function setUserName(name: string): Promise<void> {
  const trimmed = name.trim();
  await runDb(async (db) => {
    if (!trimmed) {
      await db.runAsync(`DELETE FROM settings WHERE key = ?`, USER_NAME_KEY);
      return;
    }

    await db.runAsync(UPSERT_SETTING, USER_NAME_KEY, trimmed);
  });
}
