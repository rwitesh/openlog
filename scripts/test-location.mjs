import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const phone = {
  position: { latitude: 26.7271, longitude: 88.3953 },
  address: { city: "Siliguri", region: "West Bengal", country: "India" },
};
globalThis.__phone = phone;
const reactNative = 'export const Platform = { OS: "android" };';

const expoLocation = `
const phone = globalThis.__phone;
export const Accuracy = { Balanced: 3 };
export const getForegroundPermissionsAsync = async () => ({ granted: !phone.denied, canAskAgain: true });
export const geocodeAsync = async () => phone.matches;
export const requestForegroundPermissionsAsync = getForegroundPermissionsAsync;
export const getCurrentPositionAsync = async () => ({ coords: phone.position });
export const getLastKnownPositionAsync = async () => null;
export const reverseGeocodeAsync = async () => [phone.address];
`;

const stubs = new Map([
  ["expo-location", expoLocation],
  ["react-native", reactNative],
]);
registerHooks({
  resolve: (specifier, context, nextResolve) =>
    stubs.has(specifier)
      ? {
          url: `data:text/javascript,${encodeURIComponent(stubs.get(specifier))}`,
          shortCircuit: true,
        }
      : nextResolve(specifier, context),
});

const { findCurrentPlace, searchPlace } = await import("../src/services/location/location.ts");

test("the current location follows the phone after it moves", async () => {
  assert.equal((await findCurrentPlace()).place.name, "Siliguri, West Bengal, India");

  phone.position = { latitude: 27.036, longitude: 88.2627 };
  phone.address = { city: "Darjeeling", region: "West Bengal", country: "India" };

  assert.deepEqual(await findCurrentPlace(), {
    status: "found",
    place: { latitude: 27.036, longitude: 88.2627, name: "Darjeeling, West Bengal, India" },
  });
});

test("a searched place keeps the typed name unless its address starts with it", async () => {
  phone.matches = [{ latitude: 27.036, longitude: 88.2627 }];

  const town = await searchPlace("darjeeling");
  assert.equal(town.place.name, "Darjeeling, West Bengal, India");

  const state = await searchPlace("West Bengal");
  assert.equal(state.place.name, "West Bengal");

  const cafe = await searchPlace("Glenary's");
  assert.equal(cafe.place.name, "Glenary's");
  assert.equal(cafe.address, "Darjeeling, West Bengal, India");
});

test("a search says when nothing matches or the permission is off", async () => {
  phone.matches = [];
  assert.deepEqual(await searchPlace("nowhere"), { status: "notFound" });

  phone.denied = true;
  assert.deepEqual(await searchPlace("Darjeeling"), { status: "denied" });
});
