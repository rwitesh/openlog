import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const phone = {
  position: { latitude: 26.7271, longitude: 88.3953 },
  address: { city: "Siliguri", region: "West Bengal", country: "India" },
};
globalThis.__phone = phone;

const expoLocation = `
const phone = globalThis.__phone;
export const Accuracy = { Balanced: 3 };
export const getForegroundPermissionsAsync = async () => ({ status: "granted", canAskAgain: true });
export const requestForegroundPermissionsAsync = getForegroundPermissionsAsync;
export const getCurrentPositionAsync = async () => ({ coords: phone.position });
export const getLastKnownPositionAsync = async () => null;
export const reverseGeocodeAsync = async () => [phone.address];
`;

registerHooks({
  resolve: (specifier, context, nextResolve) =>
    specifier === "expo-location"
      ? { url: `data:text/javascript,${encodeURIComponent(expoLocation)}`, shortCircuit: true }
      : nextResolve(specifier, context),
});

const { fetchPlace } = await import("../src/services/location/location.ts");

test("the current location follows the phone after it moves", async () => {
  assert.equal((await fetchPlace({ prompt: true })).name, "Siliguri, West Bengal, India");

  phone.position = { latitude: 27.036, longitude: 88.2627 };
  phone.address = { city: "Darjeeling", region: "West Bengal", country: "India" };

  assert.deepEqual(await fetchPlace({ prompt: true }), {
    latitude: 27.036,
    longitude: 88.2627,
    name: "Darjeeling, West Bengal, India",
  });
});
