# Developing OpenLog

OpenLog uses Expo with an installed Android development build. Use that build for local work; Expo Go does not include the app’s native modules.

## Setup

Install Node.js, the pnpm version specified in `package.json`, Android Studio, and JDK 17. Start an Android emulator or connect a device with USB debugging enabled. Make sure that `adb` is on your `PATH`.

```bash
pnpm install
cp .env.example .env
pnpm android
```

The last command builds, installs, and launches the development app, then starts Metro. When several devices are connected, use `pnpm android:device` to select one.

`EXPO_PUBLIC_APP_ENV` selects the app. Only `production` builds the store app from `app.json`. Any other value, or none, builds OpenLog Dev: the store app's package with `.dev` added, so it installs beside the store app and keeps its own data. Your `.env` sets `development`, and the EAS profiles set their own value.

| Variable | `.env` and EAS `development` | EAS `production` |
| --- | --- | --- |
| `EXPO_PUBLIC_APP_ENV` | `development` | `production` |
| `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` | Test Store key (`test_`) | Google Play key (`goog_`) |
| `EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN` | Project token, or empty to send nothing | Project token |

The store app ignores a `test_` key. The `android` folder is generated. If you change `EXPO_PUBLIC_APP_ENV` or `app.config.js`, run `pnpm exec expo prebuild --platform android --clean` before the next local build. `pnpm android:release` does this for you. Values that start with `EXPO_PUBLIC_` are included in the app, so do not put secrets there.

## Daily work

Once the development app is installed:

```bash
pnpm start
```

For a USB-connected device, run `pnpm adb:reverse` first to connect port 8081 to Metro. JavaScript and TypeScript changes use Fast Refresh. After you change native dependencies, config plugins, permissions, `app.json`, or native code, rebuild with `pnpm android`.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm start` | Start Metro for the installed development client |
| `pnpm start:clear` | Restart Metro with a cleared cache |
| `pnpm android` | Build, install, and launch locally |
| `pnpm android:device` | Select a connected device, then build and launch |
| `pnpm android:clean` | Rebuild without native build caches |
| `pnpm android:metro` | Start Metro and open the installed app on Android |
| `pnpm android:release` | Build and install OpenLog Dev that runs without Metro (arm64) |
| `pnpm adb:devices` | List connected devices |
| `pnpm adb:reverse` | Connect device port 8081 to local Metro over USB |
| `pnpm adb:logs` | Show React Native and Expo logs |
| `pnpm expo:doctor` | Check Expo project health |
| `pnpm expo:fix` | Align dependencies with the installed Expo SDK |
| `pnpm lint:fix` | Apply automatic lint fixes |
| `pnpm format` | Format app source |
| `pnpm format:check` | Check app source formatting |
| `pnpm eas:dev` | Build an Android development APK with EAS |
| `pnpm eas:prod` | Build a production Android App Bundle with EAS |
| `pnpm bump patch` | Start the next release (`minor` or `major` also work) |

Use `start:clear` for stale Metro code and `android:clean` for stale native builds. For package changes, use `npx expo install` to match the project’s Expo SDK.

## Verification

```bash
pnpm test
pnpm typecheck
pnpm exec biome check src scripts
pnpm expo:doctor
```

Check UI changes in light and dark themes. Validate native behavior on an Android device or emulator. Report anything that you cannot test.

## Android backups

Android Auto Backup stays on, but it carries only shared preferences, without `SecureStore`. The database, `media/`, and `drafts/` never leave the device. `plugins/withAndroidBackupRules.js` owns these rules; read its comment before you change them.

## Releases

1. On a new branch, run `pnpm bump patch`. It sets the next version and build numbers, and adds an empty section to `webpage/changelog.html`.
2. Write the changelog items, then merge the pull request to `main`.
3. Push the tag for the new version, for example `git tag v1.3.15 && git push origin v1.3.15`. The Play Upload workflow builds the app and rolls it out to Play internal testing.
4. Update the app from Google Play and test it. Use a license tester account for purchases.
5. In Play Console, promote the release from internal testing to production. Users get it after Google's review.

If the internal build has a bug, fix it on `main` and start again at step 1 with a new version. For an OpenLog Dev APK without a local build, run Actions → Dev Build. [AGENTS.md](AGENTS.md#release) has the full rules.
