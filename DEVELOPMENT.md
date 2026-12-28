# Developing OpenLog

OpenLog is an Expo app. It uses native modules, so it does not run in Expo Go. You install a development build, called OpenLog Dev, on an Android phone or emulator.

## Set up

1. Install Node.js, Android Studio, JDK 17, and the pnpm version in `package.json`. Make sure that `adb` is on your `PATH`.
2. Start an emulator, or connect a phone with USB debugging on.
3. Build and open the app:

   ```bash
   pnpm install
   cp .env.example .env
   pnpm android
   ```

## Work each day

```bash
pnpm adb:reverse   # only for a phone on USB
pnpm start
```

TypeScript changes show immediately. After a change to a native dependency, a config plugin, a permission, or `app.json`, run `pnpm android` again.

Before you commit, run the checks in [AGENTS.md](AGENTS.md#verification).

## Commands

| Command | Use it to |
| --- | --- |
| `pnpm android:device` | Build for one phone when several are connected |
| `pnpm android:release` | Install OpenLog Dev that runs without Metro (deletes and generates `android/` again) |
| `pnpm adb:logs` | Show the app logs |
| `pnpm lint:fix` | Correct lint and format problems |
| `npx expo install <package>` | Add a package that matches the Expo SDK |

`package.json` lists all commands.

## If something fails

| Problem | Fix |
| --- | --- |
| The app shows old code | `pnpm start:clear` |
| The native build is out of date | `pnpm android:clean` |
| `INSTALL_FAILED_VERSION_DOWNGRADE` | `android/` has an old version. Set `versionCode` and `versionName` in `android/app/build.gradle` to the values in `app.json` |
| Expo packages do not match the SDK | `pnpm expo:fix` |

## Dev app and store app

`EXPO_PUBLIC_APP_ENV` selects the app. Only `production` builds the store app. Any other value builds OpenLog Dev, which has its own package name and data, so both apps can be on one phone.

| Variable | Development | Production |
| --- | --- | --- |
| `EXPO_PUBLIC_APP_ENV` | `development` | `production` |
| `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` | Test Store key (`test_`) | Google Play key (`goog_`) |
| `EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN` | Project token, or empty to send nothing | Project token |
| `HOG_PERSONAL_API_KEY` | Not used | PostHog key that uploads source maps, only on EAS |

- Your `.env` holds the development values. The EAS profiles set their own.
- The app contains every `EXPO_PUBLIC_` value, so never put a secret there.
- `android/` is generated and is not in Git. After you change `EXPO_PUBLIC_APP_ENV` or `app.config.js`, generate it again: `pnpm exec expo prebuild --platform android --clean`. This deletes the folder first.

## Android backups

Android Auto Backup saves only shared preferences, without `SecureStore`. The database, `media/`, and `drafts/` never leave the phone. Before you change this, read the comment in `plugins/withAndroidBackupRules.js`.

To publish a version, see [RELEASE.md](RELEASE.md).
