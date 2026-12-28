import * as Location from "expo-location";
import { Platform } from "react-native";

import type { EntryLocation } from "@/types/entry";

const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 1000;
const LAST_KNOWN_MAX_AGE_MS = 10 * 60 * 1000;
const LAST_KNOWN_MAX_ACCURACY_M = 2000;

export const LOCATION_UNAVAILABLE = "Not available";

/**
 * Normalizes geocoded address components into a single canonical format:
 * "Locality, Region, Country" with consecutive and empty deduplication.
 * e.g. "Siliguri, West Bengal, India", "Austin, Texas, United States"
 */
export function formatGeocodedAddress(
  address: Location.LocationGeocodedAddress
): string | undefined {
  const getField = (val: string | null | undefined) =>
    val && val.trim().length > 0 ? val.trim() : null;

  const city = getField(address.city);
  const district = getField(address.district);
  const subregion = getField(address.subregion);
  const street = getField(address.street);
  const name = getField(address.name);
  const region = getField(address.region);
  const country = getField(address.country);

  const locality = city || district || subregion || street || name;
  const parts = [locality, region, country].filter(Boolean) as string[];
  const unique = parts.filter((part, index) => part !== parts[index - 1]);

  if (!unique.length) return undefined;
  return unique.join(", ");
}

/**
 * Returns the canonical display name for an EntryLocation.
 * Used consistently across all surfaces: Timeline, View/Reader, Details modal, Memory, etc.
 */
export function locationPlaceTitle(location?: EntryLocation | null): string {
  if (!location) return LOCATION_UNAVAILABLE;
  if (location.name?.trim()) {
    return location.name.trim();
  }
  return "Location";
}

/** Canonical coordinate string representation. */
export function formatLocationCoordinates(location: EntryLocation): string {
  return `${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}`;
}

export function locationAccessibilityLabel(location: EntryLocation): string {
  return `${locationPlaceTitle(location)}, ${formatLocationCoordinates(location)}`;
}

async function reverseGeocode(latitude: number, longitude: number): Promise<string | undefined> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const places = await Location.reverseGeocodeAsync({ latitude, longitude });
      if (places && places.length > 0 && places[0]) {
        const formatted = formatGeocodedAddress(places[0]);
        if (formatted) return formatted;
      }
    } catch {
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      }
    }
  }
  return undefined;
}

async function coordsToPlace(latitude: number, longitude: number): Promise<EntryLocation> {
  const name = await reverseGeocode(latitude, longitude);
  return { latitude, longitude, name };
}

async function readPosition(): Promise<Location.LocationObject | null> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
    } catch {
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      }
    }
  }

  try {
    return await Location.getLastKnownPositionAsync({
      maxAge: LAST_KNOWN_MAX_AGE_MS,
      requiredAccuracy: LAST_KNOWN_MAX_ACCURACY_M,
    });
  } catch {
    return null;
  }
}

async function requestPermission(): Promise<boolean> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted || !current.canAskAgain) return current.granted;
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

export type PlaceLookup =
  | { status: "found"; place: EntryLocation; address?: string }
  | { status: "denied" | "notFound" | "failed" };

/** Reads the phone's position. Call it only when the person asks for the current location. */
export async function findCurrentPlace(): Promise<PlaceLookup> {
  if (!(await requestPermission())) return { status: "denied" };
  const position = await readPosition();
  if (!position) return { status: "failed" };
  const { latitude, longitude } = position.coords;
  return { status: "found", place: await coordsToPlace(latitude, longitude) };
}

/**
 * Finds the best match for a typed place or address. The phone's geocoder returns coordinates
 * without a name, so the place keeps the typed words unless its address already contains them.
 */
export async function searchPlace(query: string): Promise<PlaceLookup> {
  // Android refuses to search by name without the location permission.
  if (Platform.OS === "android" && !(await requestPermission())) return { status: "denied" };

  let match: Location.LocationGeocodedLocation | undefined;
  try {
    [match] = await Location.geocodeAsync(query);
  } catch {
    return { status: "failed" };
  }
  if (!match) return { status: "notFound" };

  const { latitude, longitude } = match;
  const address = await reverseGeocode(latitude, longitude);
  const name = address?.toLowerCase().includes(query.toLowerCase()) ? address : query;
  return { status: "found", place: { latitude, longitude, name }, address };
}
