// app.json stays the release ledger. With APP_VARIANT=development the build gets its own name and
// app ID, so it installs beside the store app and never touches that app's data.
const IS_DEV = process.env.APP_VARIANT === "development";

module.exports = ({ config }) => {
  if (!IS_DEV) return config;
  return {
    ...config,
    name: "OpenLog Dev",
    scheme: "openlog-dev",
    android: { ...config.android, package: "share.openlog.mobile.dev" },
    ios: { ...config.ios, bundleIdentifier: "share.openlog.mobile.dev" },
  };
};
