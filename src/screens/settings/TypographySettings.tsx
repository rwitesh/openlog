import Feather from "@expo/vector-icons/Feather";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { LiveThemePreview, SettingsEditorScreen } from "@/components/settings";
import { ThemedText } from "@/components/ui/ThemedText";
import { FONTS, fontManager } from "@/services/fonts";
import {
  DEFAULT_FONT_FAMILY,
  type FontName,
  press,
  radius,
  space,
  usePreferences,
  useTheme,
} from "@/theme";
import { confirmDestructive } from "@/utils/confirm";
import { reportError } from "@/utils/devLog";

function fontDownloadFailedMessage(fontName: FontName): string {
  return `Unable to download "${fontName}". Check your internet connection and try again.`;
}

export function TypographySettingsScreen() {
  const { theme } = useTheme();
  const { colors } = theme;
  const { preferences, setAppearance } = usePreferences();
  const { appearance } = preferences;

  const selectedFont = appearance.fontFamily || DEFAULT_FONT_FAMILY;

  const [searchQuery, setSearchQuery] = useState("");
  const [loadingFont, setLoadingFont] = useState<string | null>(null);
  const [cacheVersion, setCacheVersion] = useState(0);

  const filteredFonts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return FONTS;
    return FONTS.filter((f) => f.toLowerCase().includes(q));
  }, [searchQuery]);

  const { downloadedFonts, availableFonts } = useMemo(() => {
    void cacheVersion;
    const downloaded: FontName[] = [];
    const available: FontName[] = [];

    for (const fontName of filteredFonts) {
      if (fontManager.isCached(fontName)) {
        downloaded.push(fontName);
      } else {
        available.push(fontName);
      }
    }

    return { downloadedFonts: downloaded, availableFonts: available };
  }, [filteredFonts, cacheVersion]);

  const handleSelect = useCallback(
    async (fontName: FontName) => {
      if (fontName === selectedFont) {
        return;
      }

      setLoadingFont(fontName);

      try {
        const result = await fontManager.load(fontName);
        if (result.success) {
          setAppearance({ fontFamily: fontName });
          setCacheVersion((v) => v + 1);
        } else {
          Alert.alert("Font Download Failed", fontDownloadFailedMessage(fontName));
        }
      } catch (error) {
        reportError("fonts:load", error);
        Alert.alert("Font Download Failed", fontDownloadFailedMessage(fontName));
      } finally {
        setLoadingFont(null);
      }
    },
    [selectedFont, setAppearance]
  );

  const handleDelete = useCallback(
    (fontName: FontName) => {
      confirmDestructive({
        title: "Delete Cached Font?",
        message: `Remove "${fontName}" from your device storage?`,
        confirmLabel: "Delete",
        onConfirm: async () => {
          await fontManager.remove(fontName);
          setCacheVersion((v) => v + 1);
          if (fontName === selectedFont) {
            setAppearance({ fontFamily: DEFAULT_FONT_FAMILY });
          }
        },
      });
    },
    [selectedFont, setAppearance]
  );

  return (
    <SettingsEditorScreen preview={<LiveThemePreview />} scrollable={false}>
      <View style={styles.container}>
        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.separator,
            },
          ]}
        >
          <Feather name="search" size={16} color={colors.textSecondary} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search fonts..."
            placeholderTextColor={colors.textTertiary}
            style={[styles.searchInput, { color: colors.text }]}
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
          />
          {searchQuery.length > 0 ? (
            <Pressable onPress={() => setSearchQuery("")} hitSlop={6}>
              <Feather name="x-circle" size={16} color={colors.textSecondary} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          style={styles.listScroll}
          contentContainerStyle={styles.listScrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {downloadedFonts.length > 0 ? (
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <ThemedText
                  weight="medium"
                  style={[styles.sectionTitle, { color: colors.textSecondary }]}
                >
                  DOWNLOADED
                </ThemedText>
                <ThemedText style={[styles.sectionCount, { color: colors.textTertiary }]}>
                  {downloadedFonts.length}
                </ThemedText>
              </View>

              <View style={styles.list}>
                {downloadedFonts.map((fontName) => (
                  <FontRow
                    key={fontName}
                    fontName={fontName}
                    isDownloaded={true}
                    isSelected={fontName === selectedFont}
                    isLoading={loadingFont === fontName}
                    disabled={loadingFont !== null}
                    onSelect={() => void handleSelect(fontName)}
                    onDelete={() => handleDelete(fontName)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {availableFonts.length > 0 ? (
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <ThemedText
                  weight="medium"
                  style={[styles.sectionTitle, { color: colors.textSecondary }]}
                >
                  AVAILABLE
                </ThemedText>
                <ThemedText style={[styles.sectionCount, { color: colors.textTertiary }]}>
                  {availableFonts.length}
                </ThemedText>
              </View>

              <View style={styles.list}>
                {availableFonts.map((fontName) => (
                  <FontRow
                    key={fontName}
                    fontName={fontName}
                    isDownloaded={false}
                    isSelected={fontName === selectedFont}
                    isLoading={loadingFont === fontName}
                    disabled={loadingFont !== null}
                    onSelect={() => void handleSelect(fontName)}
                    onDelete={() => handleDelete(fontName)}
                  />
                ))}
              </View>
              <ThemedText style={[styles.sectionNote, { color: colors.textSecondary }]}>
                Tap a font to download and use it.
              </ThemedText>
            </View>
          ) : null}

          {!downloadedFonts.length && !availableFonts.length ? (
            <View style={styles.emptyState}>
              <ThemedText style={[styles.emptyText, { color: colors.textSecondary }]}>
                No fonts matching &quot;{searchQuery}&quot;
              </ThemedText>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </SettingsEditorScreen>
  );
}

function FontRow({
  fontName,
  isDownloaded,
  isSelected,
  isLoading,
  disabled,
  onSelect,
  onDelete,
}: {
  fontName: FontName;
  isDownloaded: boolean;
  isSelected: boolean;
  isLoading: boolean;
  disabled: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  const { colors } = useTheme().theme;
  const isBundledDefault = fontName === DEFAULT_FONT_FAMILY;

  return (
    <Pressable
      onPress={onSelect}
      disabled={disabled}
      style={({ pressed }) => [
        styles.fontRow,
        {
          backgroundColor: isSelected ? colors.surface : colors.surfaceMuted,
          borderColor: isSelected ? colors.accent : colors.separator,
        },
        isSelected && styles.fontRowSelected,
        pressed && press,
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`${fontName}${isDownloaded ? ", downloaded" : ", tap to download"}`}
    >
      <View style={styles.fontRowLeft}>
        <ThemedText
          weight={isSelected ? "semibold" : "medium"}
          style={[styles.fontRowName, { color: colors.text }]}
        >
          {fontName}
        </ThemedText>
        {isBundledDefault ? (
          <View style={[styles.defaultPill, { borderColor: colors.separator }]}>
            <ThemedText style={[styles.defaultPillText, { color: colors.textSecondary }]}>
              Default
            </ThemedText>
          </View>
        ) : null}
      </View>

      <View style={styles.fontRowRight}>
        {isLoading ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : (
          <View style={styles.actionRow}>
            {isDownloaded && !isBundledDefault ? (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
                hitSlop={8}
                style={({ pressed }) => [styles.deleteButton, pressed && press]}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${fontName}`}
              >
                <Feather name="trash-2" size={14} color={colors.textTertiary} />
              </Pressable>
            ) : null}

            {!isDownloaded ? (
              <View style={styles.iconWrap}>
                <Feather name="download-cloud" size={15} color={colors.textTertiary} />
              </View>
            ) : null}

            {isSelected ? (
              <View style={[styles.checkBadge, { backgroundColor: colors.accent }]}>
                <Feather name="check" size={11} color={colors.background} />
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: space.md - 2,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    height: 42,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  sectionBlock: {
    gap: space.xs + 2,
  },
  listScroll: {
    flex: 1,
  },
  listScrollContent: {
    gap: space.md - 2,
    paddingBottom: space.md,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  sectionCount: {
    fontSize: 11,
  },
  sectionNote: {
    fontSize: 12,
    lineHeight: 16,
    paddingTop: space.xs,
  },
  list: {
    gap: 6,
  },
  fontRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: space.sm + 2,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  fontRowSelected: {
    borderWidth: 1.5,
  },
  fontRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    flex: 1,
  },
  fontRowName: {
    fontSize: 14,
    lineHeight: 18,
  },
  defaultPill: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  defaultPillText: {
    fontSize: 10,
    lineHeight: 12,
  },
  fontRowRight: {
    alignItems: "flex-end",
    justifyContent: "center",
    minWidth: 28,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs + 2,
  },
  deleteButton: {
    padding: 6,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  iconWrap: {
    padding: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  checkBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyState: {
    alignItems: "center",
    paddingVertical: space.xxl,
  },
  emptyText: {
    fontSize: 14,
  },
});
