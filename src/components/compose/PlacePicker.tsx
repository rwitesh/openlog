import Feather from "@expo/vector-icons/Feather";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Sheet, SheetActions, ThemedText } from "@/components/ui";
import { analytics } from "@/config/analytics";
import { getRecentPlaces } from "@/services/db/entries";
import {
  findCurrentPlace,
  formatLocationCoordinates,
  locationPlaceTitle,
  type PlaceLookup,
  searchPlace,
} from "@/services/location/location";
import { fontFamily, metrics, press, radius, space, typography, useTheme } from "@/theme";
import type { EntryLocation } from "@/types/entry";
import { reportError } from "@/utils/devLog";

const MAX_PLACE_NAME_LENGTH = 120;
/** A fixed list height keeps the search field still while results change. */
const LIST_SHARE = 0.36;

type LookupKind = "current" | "search";
type FoundPlace = Extract<PlaceLookup, { status: "found" }>;
type LookupProblem = Exclude<PlaceLookup["status"], "found">;

const PROBLEMS: Record<LookupKind, Record<LookupProblem, string>> = {
  current: {
    denied: "OpenLog cannot read your location. Allow location in the phone settings.",
    notFound: "Your location was not found. Try again.",
    failed: "Your location was not found. Make sure that location is on, then try again.",
  },
  search: {
    denied: "Search needs the location permission. Allow location in the phone settings.",
    notFound: "No place found. Add the city, or try a nearby place.",
    failed: "Search did not work. Check your connection, then try again.",
  },
};

interface PlaceRowProps {
  icon: ComponentProps<typeof Feather>["name"];
  title: string;
  detail?: string;
  busy?: boolean;
  onPress: () => void;
}

function PlaceRow({ icon, title, detail, busy = false, onPress }: PlaceRowProps) {
  const { colors } = useTheme().theme;
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [styles.row, pressed && press]}
      accessibilityRole="button"
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      accessibilityState={{ busy }}
    >
      <View style={styles.rowIcon}>
        {busy ? (
          <ActivityIndicator size="small" color={colors.textSecondary} />
        ) : (
          <Feather name={icon} size={metrics.iconSm} color={colors.textSecondary} />
        )}
      </View>
      <View style={styles.rowText}>
        <ThemedText numberOfLines={1} style={{ color: colors.text }}>
          {title}
        </ThemedText>
        {detail ? (
          <ThemedText
            numberOfLines={1}
            style={[typography.caption, { color: colors.textSecondary }]}
          >
            {detail}
          </ThemedText>
        ) : null}
      </View>
    </Pressable>
  );
}

interface ChoosePlaceProps {
  onChoose: (place: EntryLocation) => void;
  onChooseRecent: (place: EntryLocation) => void;
}

function ChoosePlace({ onChoose, onChooseRecent }: ChoosePlaceProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  const window = useWindowDimensions();
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<EntryLocation[]>([]);
  const [busy, setBusy] = useState<LookupKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<FoundPlace | null>(null);
  // Changes when the person types, starts another lookup, or closes the sheet, so a late answer
  // is ignored.
  const lookupId = useRef(0);

  useEffect(() => {
    getRecentPlaces()
      .then(setRecent)
      .catch((error) => reportError("places:recent", error));
    return () => {
      lookupId.current += 1;
    };
  }, []);

  const typed = query.trim();
  const matches = recent.filter((place) =>
    locationPlaceTitle(place).toLowerCase().includes(typed.toLowerCase())
  );

  const changeQuery = (text: string) => {
    lookupId.current += 1;
    setQuery(text);
    setBusy(null);
    setProblem(null);
    setResult(null);
  };

  const startLookup = async (kind: LookupKind, lookup: () => Promise<PlaceLookup>) => {
    const id = ++lookupId.current;
    setBusy(kind);
    setProblem(null);
    setResult(null);
    const answer = await lookup().catch((error): PlaceLookup => {
      reportError(`places:${kind}`, error);
      return { status: "failed" };
    });
    if (id !== lookupId.current) return null;
    setBusy(null);
    if (answer.status === "found") return answer;
    setProblem(PROBLEMS[kind][answer.status]);
    return null;
  };

  const chooseCurrentLocation = async () => {
    const found = await startLookup("current", findCurrentPlace);
    if (found) onChoose(found.place);
  };

  const search = async () => {
    if (!typed) return;
    setResult(await startLookup("search", () => searchPlace(typed)));
  };

  return (
    <>
      <View style={[styles.field, { backgroundColor: colors.surfaceMuted }]}>
        <Feather name="search" size={metrics.iconSm} color={colors.textSecondary} />
        <TextInput
          value={query}
          onChangeText={changeQuery}
          onSubmitEditing={() => void search()}
          placeholder="Search a place or address"
          placeholderTextColor={colors.textSecondary}
          maxLength={MAX_PLACE_NAME_LENGTH}
          returnKeyType="search"
          style={[
            styles.input,
            { color: colors.text, fontFamily: fontFamily("regular", theme.fontFamily) },
          ]}
          accessibilityLabel="Search a place or address"
        />
      </View>

      <ScrollView
        style={[styles.list, { height: window.height * LIST_SHARE }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {problem ? (
          <ThemedText
            style={[typography.caption, styles.problem, { color: colors.textSecondary }]}
            accessibilityLiveRegion="polite"
          >
            {problem}
          </ThemedText>
        ) : null}
        {result ? (
          <PlaceRow
            icon="map-pin"
            title={locationPlaceTitle(result.place)}
            detail={
              result.address && result.address !== result.place.name
                ? result.address
                : formatLocationCoordinates(result.place)
            }
            onPress={() => onChoose(result.place)}
          />
        ) : typed ? (
          <PlaceRow
            icon="search"
            title={`Search for “${typed}”`}
            busy={busy === "search"}
            onPress={() => void search()}
          />
        ) : (
          <PlaceRow
            icon="navigation"
            title="Use current location"
            busy={busy === "current"}
            onPress={() => void chooseCurrentLocation()}
          />
        )}
        {matches.length ? (
          <ThemedText
            weight="medium"
            style={[typography.caption, styles.heading, { color: colors.textSecondary }]}
          >
            Recent
          </ThemedText>
        ) : null}
        {matches.map((place) => (
          <PlaceRow
            key={place.name}
            icon="clock"
            title={locationPlaceTitle(place)}
            onPress={() => onChooseRecent(place)}
          />
        ))}
      </ScrollView>
    </>
  );
}

interface ChosenPlaceProps {
  place: EntryLocation;
  onRename: (name: string | undefined) => void;
  onChooseAnother: () => void;
  onRemove: () => void;
  onDone: () => void;
}

function ChosenPlace({ place, onRename, onChooseAnother, onRemove, onDone }: ChosenPlaceProps) {
  const { theme } = useTheme();
  const { colors } = theme;
  // Holds the raw text, so a space at the end stays while the person types the next word.
  const [name, setName] = useState(place.name ?? "");

  return (
    <>
      <View style={[styles.field, { backgroundColor: colors.surfaceMuted }]}>
        <Feather name="map-pin" size={metrics.iconSm} color={colors.textSecondary} />
        <TextInput
          value={name}
          onChangeText={(text) => {
            setName(text);
            onRename(text.trim() || undefined);
          }}
          placeholder="Name this place"
          placeholderTextColor={colors.textSecondary}
          maxLength={MAX_PLACE_NAME_LENGTH}
          returnKeyType="done"
          onSubmitEditing={onDone}
          style={[
            styles.input,
            { color: colors.text, fontFamily: fontFamily("regular", theme.fontFamily) },
          ]}
          accessibilityLabel="Place name"
        />
      </View>
      <ThemedText style={[typography.caption, styles.coords, { color: colors.textSecondary }]}>
        {formatLocationCoordinates(place)}
      </ThemedText>
      <PlaceRow icon="search" title="Choose another place" onPress={onChooseAnother} />
      <SheetActions
        secondary={{ label: "Remove", onPress: onRemove, destructive: true }}
        primary={{ label: "Done", onPress: onDone }}
      />
    </>
  );
}

interface PlacePickerProps {
  visible: boolean;
  place: EntryLocation | null;
  onChange: (place: EntryLocation | null) => void;
  onClose: () => void;
}

export function PlacePicker({ visible, place, onChange, onClose }: PlacePickerProps) {
  const { colors } = useTheme().theme;
  const [choosing, setChoosing] = useState(false);

  const close = () => {
    setChoosing(false);
    onClose();
  };

  const choose = (chosen: EntryLocation) => {
    analytics.capture("location_used");
    onChange(chosen);
    setChoosing(false);
  };

  const showChosen = place !== null && !choosing;

  return (
    <Sheet visible={visible} onClose={close} keyboardBehavior="dock">
      <ThemedText weight="semibold" style={[styles.title, { color: colors.text }]}>
        {showChosen ? "Place" : "Choose place"}
      </ThemedText>
      {showChosen ? (
        <ChosenPlace
          place={place}
          onRename={(name) => onChange({ ...place, name })}
          onChooseAnother={() => setChoosing(true)}
          onRemove={() => {
            onChange(null);
            close();
          }}
          onDone={close}
        />
      ) : (
        <ChoosePlace
          onChoose={choose}
          onChooseRecent={(recent) => {
            choose(recent);
            close();
          }}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17, lineHeight: 24, marginBottom: space.md },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: metrics.btnLg,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
  },
  // Android pads a text field by default, which moves its text out of line with the rows.
  input: { flex: 1, paddingHorizontal: 0, paddingVertical: space.sm, fontSize: 15 },
  list: { flexGrow: 0, flexShrink: 1, marginTop: space.sm },
  problem: { paddingHorizontal: space.md, paddingVertical: space.sm },
  heading: { paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.xs },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: metrics.btnLg,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  rowIcon: { width: metrics.iconSm, alignItems: "center" },
  rowText: { flex: 1 },
  coords: { paddingHorizontal: space.md, paddingVertical: space.sm },
});
