# OpenLog: Guide for Coding Agents

This file holds the rules for every task. Read another document only when the task needs it:

| Before you | Read |
| --- | --- |
| Build, run, or debug the app | [DEVELOPMENT.md](DEVELOPMENT.md) |
| Release, change a version, or edit the changelog | [RELEASE.md](RELEASE.md) |
| Change the database schema | [the migration guide](src/services/db/migrations/README.md) |
| Install or update a skill | [docs/agent-skills.md](docs/agent-skills.md) |

## Product

OpenLog is a local-first personal timeline. An entry can hold text, photos, recordings, files, or anything else, and every item belongs to one entry in time. Text is optional.

Do not present OpenLog as only a journal, task manager, social network, productivity suite, or file manager. Use neutral words: **entry**, **timeline**, **content**, **media**, **attachment**.

- Protect attention. The writing surface and the timeline come first. Dates, the rail, and the calendar stay quiet. Media and location appear only when needed.
- Keep one timeline. A grid, a search result, or a media view filters the same entries. It never creates a second data model.
- Keep the UI calm, warm, and low-contrast. Use the accent color only for primary actions and the time spine. Dark mode is Nocturne Warm (`#141312`), never cold blue.
- Do not add streaks, badges, vanity metrics, guilt prompts, decoration, or engagement mechanics.
- Analytics record coarse product events only. Never record entry text, attachment names, locations, media, or profile values.

## How to write code

Write code that the owner can read once and change later without help. Read the callers and tests first, and follow the pattern that is there.

**Functions**

- Write simple code directly where you use it. Add a function only when it holds a rule, hides real steps, or replaces a repeated block. Do not wrap one clear line.

  ```ts
  // Do not: the reader must open it to learn what it does
  const getStatus = () => status;

  // Do: a rule that nobody must copy
  export function hasPhoneMemory(gigabytes: number): boolean {
    return Device.totalMemory === null || Device.totalMemory >= gigabytes * 0.8e9;
  }
  ```

- When many callers repeat the same type checks, change the types. Example: the Google Drive errors extend `KnownDriveError`, so one `instanceof` is enough.
- Use an object parameter, not a long argument list. Never use `any`.

**Where code goes**

| Code | Place |
| --- | --- |
| Is a full page | `src/screens` |
| Is a piece of UI for a feature | `src/components/<feature>`, with its hooks and helpers |
| Is basic UI for any feature (sheet, toolbar, text) | `src/components/ui`, or `src/components/pickers` for dates and times |
| Saves, loads, syncs, or applies a business rule | `src/services` |
| Is a React hook that belongs to no feature or service | `src/hooks` |
| Is a type that many folders use | `src/types` |
| Knows nothing about a feature (phone, format, date, confirm) | `src/utils`, in the file for that topic |
| Colors, spacing, typography | `src/theme` |

- Keep small UI for one screen next to that screen, until a second screen uses it.
- Services do not import from `components` or `screens`.
- Ask what the code is about, not who calls it first. A battery check is about the phone, not about voice models. Search these places before you write a helper.
- Give each file one job. Most files have 100–300 lines. Split a file when it has two jobs, not because it is long.
- Do not add a file for one small function. The exception is logic that has its own test.
- An `index.ts` that only exports other files belongs only at the top of a feature folder, such as `src/components/entry` or `src/services/fonts`.

**Names and comments**

- Name a thing for what it is or does: `isBatteryLow`, not `handleData`. Infrastructure names describe the mechanism, not "journal".
- Comment only a reason, a limit, or a trade-off that the code does not show. When you change code, correct the comments near it.

**Messages for people**

- Say what happened and what the person can do. Do not alarm them: "It may be slow on this phone", not "OpenLog can close".
- Warn when the action can still work. Block only when it cannot work.

**Data safety**

- Keep the app local-first: it must work without an account or a network.
- When a change touches SQLite and files, commit the database first, then delete files. Recovery after an interruption must be deterministic.
- In archive, import, and media code, validate untrusted input before you change data, limit resource use, and keep existing data recoverable if a step fails.

## How to review code

For a large review or a refactor, use the `clean-code` skill. If the skill and this file disagree, obey this file.

Review your own diff before you commit:

1. **Is it correct?** Think about a second tap, a half-finished task, a missing value, and a failed call.
2. **Can it be less?** Remove each function, option, comment, and file that the change works without.
3. **Is it in the right place?** Look for copies of the same logic, and for names and comments that are now wrong.
4. **Did behavior change?** A refactor keeps the same text, order, and errors. Put a bug fix in its own commit. If a script can test the bug, add a test that fails before the fix.
5. **Is it proven?** Run it. Measure instead of estimating.

Report only a problem with a real case. Give the file, the line, and the smallest fix. "No findings" is a good answer.

## Writing

Read the skill's `SKILL.md` before you write. Skills are not in Git, so never commit one.

- `simple-english` (pragmatic mode): code comments, documents, error messages, UI body text, and agent instructions.
- `plain-english`: the website, store listings, onboarding screens, and the changelog.
- Never apply both to the same text. Change only text that breaks a rule. Do not change code, identifiers, quoted errors, or product names.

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

- Merge with a merge commit. Merge, or push a tag, only when the owner asks. Never force-push `main`.
- Do not commit untracked files that you did not create. Example: `docs/openlog-plus-plan.md` stays local.

### Secrets and accounts

- Never print, log, or commit a key value. To identify a key, show only its prefix, for example `goog_` or `test_`.
- Do not ask the owner to paste keys, passwords, or service-account files into chat.
- The owner signs in, pays, and accepts terms. Ask before you change a console, store, or account setting, and before you delete data that cannot be restored.

### Builds

- `EXPO_PUBLIC_APP_ENV=production` is the only value that builds the store app. Every other build is OpenLog Dev.
- Do not hardcode a package name in app code. A store build must never contain a RevenueCat `test_` key.
- Do not run destructive commands, such as `expo prebuild --clean`, in the main checkout. Use a scratch copy, or a script that the owner runs.

### The owner's phone

- Before you control a connected phone, make sure that no call is active and that the owner is not using it.
- Never unlock it, uninstall the app, or clear app data. Ask before you replace the timeline or change a system setting.
- Never complete a purchase. Open the paywall and stop.

### Reports

- Keep replies short and plain. Use a table to compare things.
- Say what you tested and how. Say clearly what you did not test. Do not claim device behavior that you did not run on a device or emulator.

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
