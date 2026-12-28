# OpenLog: Guide for Coding Agents

## Product

OpenLog is a local-first personal timeline. An entry can hold text, photos, recordings, files, or anything else, and every item belongs to one entry in time. Text is optional.

Do not present OpenLog as only a journal, task manager, social network, productivity suite, or file manager. Use neutral words: **entry**, **timeline**, **content**, **media**, **attachment**.

- Protect attention. The writing surface and the timeline come first. Dates, the rail, and the calendar stay quiet. Media and location appear only when needed.
- Keep one timeline. A grid, a search result, or a media view filters the same entries. It never creates a second data model.
- Keep the UI calm, warm, and low-contrast. Use the accent color only for primary actions and the time spine. Dark mode is Nocturne Warm (`#141312`), never cold blue.
- Do not add streaks, badges, vanity metrics, guilt prompts, decoration, or engagement mechanics.
- Analytics record coarse product events only. Never record entry text, attachment names, locations, media, or profile values.

## How to write code

Write code that the owner can read once and change later without help.

### Before you write

- Read the code that you change, its callers, and its tests. Follow the pattern that is there.
- Search `src/shared`, `src/theme`, and the feature for a helper before you write one.
- Fix the cause, not only the symptom.

### Functions

- Write simple code directly where you use it. A function must earn its name: it holds a rule, hides real steps, or replaces a block that is repeated.
- Do not wrap one clear line, even when it is repeated. The reader must open the wrapper to learn what it does.

  ```ts
  // Do not
  export const yieldToUi = () => new Promise((resolve) => setTimeout(resolve, 0));
  const getStatus = () => status;

  // Do: a rule with a number that nobody must copy
  export function hasPhoneMemory(gigabytes: number): boolean {
    return Device.totalMemory === null || Device.totalMemory >= gigabytes * 0.8e9;
  }
  ```

- When many callers repeat the same type checks, change the types, not the callers. Example: the Google Drive errors extend `KnownDriveError`, so one `instanceof` is enough.
- Use an object parameter when a function takes three or more values, or two of the same type.
- Return early. Do not nest conditions when a guard is clear.

### Where code goes

| Code | Place |
| --- | --- |
| Knows nothing about a feature (phone, format, date, confirm) | `src/shared/utils`, in the file for that topic |
| Color, spacing, type | `src/theme` |
| Belongs to one feature | That feature's folder |
| UI for one screen | Next to that screen |

- Ask what the code is about, not who calls it first. A battery check is about the phone, so it goes in `shared/utils/device.ts`, not in the voice model code.
- Move code to a shared place when a second feature needs it, or when it is clearly not about its feature. Do not make options for callers that do not exist.
- Keep code that changes together in one file. One clear 100–300 line file is better than many small ones.
- Extract a component only when two different screens use it.
- Create a file only for a reusable concept, a platform boundary, or a rule that you test on its own. Do not create one for a single small function. Do not add an `index.ts` that only exports other files.

### Names and types

- Name a thing for what it is or does: `phoneSpaceProblem`, `isBatteryLow`. Do not use `handleData`, `utils2`, or `helper`.
- Give one thing one name in the whole app. Infrastructure names describe the mechanism, not "journal".
- Keep types strict. Never use `any`. Do not use a cast to hide a type error.

### Comments

- Write a comment only for a reason, a limit, or a trade-off that the code does not show. Use one line when you can.

  ```ts
  // Do not: Check if the battery is low
  // Do: Before the paywall, so people know about the limit before they pay.
  ```

- When you change code, correct the comments near it.

### Messages for people

- Say what happened and what the person can do. Do not name a technical cause or alarm the person.
- Warn when the action can still work. Block only when it cannot work.

  | Do not | Do |
  | --- | --- |
  | OpenLog can close during transcription. | On this phone, it may be slow or not work properly. |
  | Error: ENOSPC | Free up 595 MB on this phone, then try again. |

### Data safety

- Keep the app local-first. When a change touches SQLite and files, commit the database first, then do destructive cleanup. Recovery after an interruption must be deterministic.
- In archive, import, and media code, validate untrusted input before you change data, limit resource use, and leave existing data recoverable if a step fails.

## How to review code

Review your own diff before you commit. Ask these questions in this order:

1. **Is it correct?** Think about a second tap, a stopped or half-finished task, a missing value, and a failed call.
2. **Can it be less?** Remove each function, option, comment, or file that the change works without.
3. **Is it in the right place?** Search for a copy of the same logic, and for old names and comments that are now wrong.
4. **Did behavior change?** A refactor must keep the same text, order, and errors.
5. **Is it proven?** Run the code. Compare estimates, such as memory use, with a measurement.

Report only a problem that you can explain with a real case. Give the file, the line, and the smallest fix. "No findings" is a good answer.

## Skills

No skills are in Git. Each machine installs them in `.agents/skills/`, with links in `.claude/skills/`. If a skill that you need is not there, read [docs/agent-skills.md](docs/agent-skills.md). That file gives the approved sources and the commands to list, install, and update skills. Never commit a skill.

## Writing

This project uses two writing skills. If they are not installed, install them from [docs/agent-skills.md](docs/agent-skills.md). Read the `SKILL.md` before you write, and follow it.

- `simple-english` (pragmatic mode): code comments, READMEs, `docs/`, error messages, UI body text, and agent instructions.
- `plain-english`: the website, store listings, onboarding screens, and the changelog.
- Never apply both to the same text. Change only text that breaks a rule. Do not change code, identifiers, quoted errors, or product names.

### Changelog

`webpage/changelog.html` holds the changelog. The newest `<h2>` section is also the Google Play "What's new" text:

```html
<h2>1.3.14</h2>

<ul>
  <li>
    <span class="changelog-tag changelog-improved">Improved</span> You can stop a backup or
    restore while it runs, and the app shows what it is doing.
  </li>
</ul>
```

- Write two or three items of one or two short sentences each.
- Start with what the reader gets: "You can stop a backup while it runs", not "Aligned the backup packages". If a reader cannot notice a change, put it in the commit message instead.
- Do not repeat an earlier item. Do not name files, functions, libraries, packages, or store mechanics.
- Use one tag class: `changelog-added`, `changelog-improved`, `changelog-changed`, `changelog-fixed`, or `changelog-removed`.
- Keep lines within 100 columns.
- Before you commit, run `node scripts/play-release-notes.mjs X.Y.Z out/` and read the output. Each item must fit Play's 500-character limit.

## Working with the owner

The owner works alone and gives agents most of the work. Follow these rules without being asked.

### Scope

- Do what the request asks. If you find other work, name it in one line. Do not do it.
- Keep a change small. Do not use a broad refactor to solve another problem. Keep public behavior unless the request changes it. When a contract changes, update types, storage, UI, and tests together.
- Solve the real case. Do not add checks, options, or abstractions for very rare cases. Example: a release check for a key that nobody writes in `eas.json` is over-hardening.
- Do not add a dependency when a local solution is clear. For Expo packages, use `npx expo install`.
- Suggest a change only when there is a real need. When the owner must choose, give one recommendation and the reason.

### Git and pull requests

- Start each change on a new branch from a freshly pulled `main`. Use one branch for each pull request.
- Sign every commit. Do not add AI attribution, such as `Co-Authored-By` lines or "Generated with" text.
- Commit message: one short title line, then at most three numbered points. Each point is one simple sentence that says what changed. Do not explain the cause, the code, or the tests.
- Pull request body: the same numbered points, then one or two lines on what you tested and did not test.

  ```text
  fix: show Google Drive errors

  1. Show a message when Google rejects the app.
  2. Require OpenLog+ to restore from Google Drive.
  3. Record Drive backup and restore events.
  ```

- Merge with a merge commit, and only when the owner asks. Never force-push `main`.
- Do not commit untracked files that you did not create. Example: `docs/openlog-plus-plan.md` stays local.

### Secrets and accounts

- Never print, log, or commit a key value. To identify a key, show only its prefix, for example `goog_` or `test_`.
- Do not ask the owner to paste keys, passwords, or service-account files into chat.
- The owner signs in, pays, and accepts terms. Ask before you change a console, store, or account setting, and before you delete data that cannot be restored.

### Builds

- `EXPO_PUBLIC_APP_ENV=production` is the only value that builds the store app. Every other build is OpenLog Dev. `DEVELOPMENT.md` explains the setup.
- Do not hardcode a package name in app code. A store build must never contain a RevenueCat `test_` key.
- Do not run destructive commands, such as `expo prebuild --clean`, in the main checkout. Use a scratch copy, or a script that the owner runs.

### The owner's phone

- Before you control a connected phone, make sure that no call is active and that the owner is not using it.
- Never unlock it, uninstall the app, or clear app data. Ask before you replace the timeline or change a system setting.
- Never complete a purchase. Open the paywall and stop.

### Reports

- Keep replies short and plain. Use a table to compare things.
- Say what you tested and how. Say clearly what you did not test. Do not claim device behavior that you did not run on a device or emulator.

## Release

[RELEASE.md](RELEASE.md) is the owner's step-by-step guide. `app.json` is the release ledger (`eas.json` sets `appVersionSource` to `local`). Never query the stores to pick version numbers.

1. On a new branch from `main`, run `pnpm bump patch` (or `minor`, `major`). It increments `version` in `app.json` and `package.json`, `ios.buildNumber`, and `android.versionCode`, and adds an empty `<h2>X.Y.Z</h2>` changelog section. Fill in the section.
2. Run the checks in [Verification](#verification) and `pnpm expo:doctor`.
3. After the change is merged to `main`, push a matching tag: `git tag vX.Y.Z && git push origin vX.Y.Z`. Push a tag only when the owner asks.
4. `.github/workflows/play-upload.yml` checks the tag, versions, package, and production RevenueCat key, runs the checks, builds on EAS, and rolls out `X.Y.Z (versionCode)` to Play internal testing. An empty changelog section fails the run.
5. The owner tests that build, then promotes it to production in Play Console.

- If the run fails before "Upload to Google Play", the versionCode is unused. Fix on `main`, then move the tag: `git tag -f vX.Y.Z && git push -f origin vX.Y.Z`.
- An uploaded build spends its versionCode. If it has a bug, do not move the tag: fix on `main`, run `pnpm bump patch` again, and push the new tag. Never decrement versions.
- `.github/workflows/dev-build.yml` (Actions → Dev Build) builds an OpenLog Dev APK on EAS. It never uploads to Google Play.
- No credentials live in the repo. GitHub holds `EXPO_TOKEN` and the Google Workload Identity Federation variables (project `rwiteshbera-personal`, limited to `main` and `v*` tags).
- For iOS or a manual Android build (`pnpm eas:prod`), commit the versions first. Then run `EXPO_PUBLIC_APP_ENV=production pnpm exec expo config --type public --json`, and state the resolved `version`, `ios.buildNumber`, and `android.versionCode` before you build.

## Verification

For source changes, run:

```bash
pnpm test
pnpm typecheck
pnpm exec biome check src scripts
```

- After dependency or Expo config changes, also run `pnpm expo:doctor`.
- For UI changes, check light and dark themes.
- For native file, permission, media, or interruption behavior, test on a device or emulator. If you cannot, say so.
