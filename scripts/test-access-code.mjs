import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = "goog_fake";
globalThis.__DEV__ = false;

const CODE = "openlog-aaaa-bbbb-cccc";
const ANONYMOUS = "$RCAnonymousID:1";
const info = (active) => ({ entitlements: { active: active ? { openlog_plus: {} } : {} } });

/** A RevenueCat double: `cached` and `server` say if OpenLog+ is active for the current ID. */
const store = {
  reset({ userId, cached, server }) {
    Object.assign(this, { userId, cached, server, events: [], errors: [], paywallUserId: null });
  },
  configure() {},
  addCustomerInfoUpdateListener() {},
  async getAppUserID() {
    return this.userId;
  },
  async invalidateCustomerInfoCache() {
    this.cached = null;
  },
  async getCustomerInfo() {
    if (this.cached === null) {
      if (this.server === "offline") throw new Error("offline");
      this.cached = this.server;
    }
    return info(this.cached);
  },
  async logIn(userId) {
    this.userId = userId;
    this.cached = this.server;
    return { customerInfo: info(this.server) };
  },
  async logOut() {
    if (this.userId === ANONYMOUS) throw new Error("logOut on an anonymous ID");
    this.userId = ANONYMOUS;
    this.cached = null;
    return this.getCustomerInfo();
  },
  async presentPaywallIfNeeded() {
    this.paywallUserId = this.userId;
  },
};
globalThis.__store = store;

const fakes = {
  "react-native": "export const Platform = { select: (options) => options.android };",
  "react-native-purchases": "export default globalThis.__store; export const LOG_LEVEL = {};",
  "react-native-purchases-ui": "export default globalThis.__store;",
  "@/config/analytics": `export const analytics = {
    capture: (...event) => globalThis.__store.events.push(event),
  };`,
  "@/shared/utils/appInfo": 'export const APPLICATION_ID = "share.openlog.mobile";',
  "@/shared/utils/devLog":
    "export const reportError = (...error) => globalThis.__store.errors.push(error);",
};
const hooks = `
const fakes = ${JSON.stringify(fakes)};
export async function resolve(specifier, context, next) {
  if (specifier in fakes) return { url: "fake:" + specifier, shortCircuit: true };
  return next(specifier, context);
}
export async function load(url, context, next) {
  if (url.startsWith("fake:")) return { format: "module", source: fakes[url.slice(5)], shortCircuit: true };
  return next(url, context);
}`;
register(`data:text/javascript,${encodeURIComponent(hooks)}`);

let launches = 0;
/** Loads the module again, as a new app process does. */
async function launch(state) {
  store.reset(state);
  launches += 1;
  return import(`../src/services/purchases/purchases.ts?launch=${launches}`);
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const paywall = { source: "settings", onRestoreFailed: () => undefined };

test("a revoked code returns to an anonymous ID at launch", async () => {
  const purchases = await launch({ userId: CODE, cached: false, server: false });
  purchases.configurePurchases();
  await settle();
  assert.equal(store.userId, ANONYMOUS);
});

test("a code that is revoked while the app runs does not reach the paywall", async () => {
  const purchases = await launch({ userId: CODE, cached: true, server: false });
  purchases.configurePurchases();
  await settle();
  assert.equal(store.userId, CODE);
  store.cached = false;
  await purchases.hasPlusAccess();
  await purchases.unlockPlus(paywall);
  assert.equal(store.paywallUserId, ANONYMOUS);
});

test("an old cache or no connection never logs out a customer who may have paid", async () => {
  for (const state of [
    { cached: true, server: "offline" },
    { cached: false, server: "offline" },
    { cached: false, server: true },
  ]) {
    const purchases = await launch({ userId: CODE, ...state });
    purchases.configurePurchases();
    await settle();
    assert.equal(store.userId, CODE);
  }
});

test("an ID that is not an access code is never logged out", async () => {
  const purchases = await launch({ userId: ANONYMOUS, cached: false, server: false });
  purchases.configurePurchases();
  await purchases.unlockPlus(paywall);
  assert.deepEqual(store.errors, []);
  assert.equal(store.paywallUserId, ANONYMOUS);
});

test("a person can remove a code, with or without a connection", async () => {
  for (const server of [false, "offline"]) {
    const purchases = await launch({ userId: CODE, cached: true, server });
    assert.equal(await purchases.hasPlusAccess(), true);
    await purchases.removeAccessCode();
    assert.equal(store.userId, ANONYMOUS);
  }
});

test("removing a code does nothing for a customer who paid", async () => {
  const purchases = await launch({ userId: ANONYMOUS, cached: true, server: true });
  assert.equal(await purchases.usesAccessCode(), false);
  await purchases.removeAccessCode();
  assert.equal(await purchases.hasPlusAccess(), true);
});

test("a redeemed code sends one event without the code", async () => {
  const purchases = await launch({ userId: ANONYMOUS, cached: false, server: true });
  assert.equal(await purchases.redeemAccessCode(CODE), "unlocked");
  assert.deepEqual(store.events, [["access_code_redeemed"]]);
});

test("a code without OpenLog+ is left again and sends no event", async () => {
  const purchases = await launch({ userId: ANONYMOUS, cached: false, server: false });
  assert.equal(await purchases.redeemAccessCode(CODE), "invalid");
  assert.equal(store.userId, ANONYMOUS);
  assert.deepEqual(store.events, []);
});
