/** The tabs of the Calendar screen. */
export type CalendarTab = "calendar" | "upcoming";

export type RootStackParamList = {
  Welcome: undefined;
  Timeline: undefined;
  /** Opens on `tab`, or on the Calendar tab at `dayTs` (default: today). */
  Calendar: { tab?: CalendarTab; dayTs?: number } | undefined;
  Tag: { tagId: string };
  Compose:
    | { entryId?: string; mode?: "view" | "edit"; initialDate?: number; initialTagId?: string }
    | undefined;
  Settings: undefined;
  /* Settings categories — one pushed screen each, kept flat so the hub stays short. */
  SettingsProfile: undefined;
  SettingsAppearance: undefined;
  SettingsAccessibility: undefined;
  SettingsPrivacy: undefined;
  SettingsTranscription: undefined;
  SettingsDataBackup: undefined;
  SettingsAbout: undefined;
  /* Appearance editors — pushed screens so each concern gets full room. */
  SettingsTheme: undefined;
  SettingsAccent: undefined;
  SettingsTypography: undefined;
  SettingsTimeline: undefined;
};
