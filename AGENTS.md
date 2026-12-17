# OpenLog — Project Guide for Coding Agents

## Product boundary

OpenLog is a local-first personal timeline. People can keep notes, journals, plans, tasks, goals, hobbies, photos, recordings, files, and anything else they choose. Every artifact belongs to one chronological entry; text is optional.

Do not describe, name, or design OpenLog as only a journal, task manager, social network, productivity suite, or file manager. Use neutral terms such as **entry**, **timeline**, **content**, **media**, and **attachment** unless the feature requires a narrower term.

## Product principles

- Protect attention. The writing surface and timeline are essential; dates, rail, and calendar navigation are quiet; media and location stay progressive.
- Keep one timeline and many retrieval lenses. A grid, search result, or media view filters the same entries; it never creates a parallel data model.
- Prefer calm, warm, low-contrast UI. Reserve the mood accent for primary actions and the temporal spine. Dark mode is Nocturne Warm (`#141312`), never cold blue.
- Do not add streaks, badges, vanity metrics, guilt prompts, wallpaper-like decoration, or engagement mechanics.
- Treat private content as private. Analytics may record coarse product events, never entry text, attachment names, locations, media, or profile values.

## Engineering rules

- Read the relevant code and follow its established contract before editing. Fix the cause, not only the symptom.
- Keep code that changes together together. Prefer one coherent 100–300 line module over several tiny forwarding files.
- Create a file only when it owns a distinct reusable concept, platform boundary, or independently testable domain rule. Do not create barrels, wrappers, one-function helpers, or test-only production layers.
- Colocate single-use UI. Extract a component only when it serves at least two distinct surfaces.
- Use explicit object-shaped contracts rather than positional argument chains. Keep types strict; never use `any`.
- Name domain concepts accurately and neutrally. Infrastructure names must describe the mechanism or transaction, not imply that all user content is a journal.
- Write comments only for an invariant, intentional trade-off, or non-obvious constraint. Do not narrate obvious code or add decorative banners.
- Preserve local-first behavior. For mutations spanning SQLite and files, commit the database state before destructive cleanup and make recovery deterministic after interruption.
- Make archive, import, and media code defensive: validate untrusted input before mutation, bound resource use, and leave the existing data recoverable on failure.

## Writing standards

The repository includes two writing skills in `.agents/skills/` (linked into `.claude/skills/`). Use them for all text that you write or change: code comments, documentation, UI text, error messages, the website, and the changelog.

- For technical text, use `simple-english` in pragmatic mode. Technical text includes code comments, READMEs, `docs/`, error messages, UI body text such as alerts and settings descriptions, and agent instructions.
- For text with a voice, use `plain-english`. This includes the website, store listings, onboarding screens, and the changelog.
- Never apply both skills to the same text.
- Before you write, read the `SKILL.md` of the skill. Follow its rules, not your own preferences.
- Change only the text that breaks a rule. Do not rewrite correct text for style.
- Do not change code, identifiers, error text quoted from logs or tools, or product names to obey a writing rule.

### Changelog and store notes

`webpage/changelog.html` holds the changelog. The newest `<h2>` section is also the Google Play "What's new" text. Give each version section this shape:

```html
<h2>1.3.14</h2>

<ul>
  <li>
    <span class="changelog-tag changelog-improved">Improved</span> You can stop a backup or
    restore while it runs, and the app shows what it is doing.
  </li>
</ul>
```

- Write two or three items. Make each item one or two short sentences.
- Start each item with the result for the reader. Do not start with the work that produced it. Write "You can stop a backup while it runs", not "Aligned the backup packages".
- Describe what a person sees, does, or gets. If a reader cannot notice the change, do not list it. Put it in the commit message.
- Do not repeat an item that an earlier version lists.
- Do not name files, functions, libraries, packages, plugins, or store mechanics.
- Use one of these tag classes: `changelog-added`, `changelog-improved`, `changelog-changed`, `changelog-fixed`, `changelog-removed`. The class must exist in `webpage/style.css`.
- Keep lines within 100 columns. The file is HTML, not Markdown.
- Before you commit, run `node scripts/play-release-notes.mjs X.Y.Z out/`. Read the output. Each whole item must stay in Play's 500-character limit.

## Change discipline

- Keep a feature change small and cohesive. Do not use a broad refactor to solve an unrelated problem.
- Preserve public behavior unless the request explicitly changes it. When a contract changes, update types, persistence, UI, and tests together.
- When a clear local solution exists, do not add dependencies or new architecture. For Expo packages, use `npx expo install` so versions match the SDK.
- Do not claim a device-only behavior was verified without running it on a device or emulator.

## Working with the owner

The owner works alone and prompts agents for most work. Follow these rules without being asked.

### Scope

- Do what the request asks. If you find other work, name it in one line. Do not do it.
- Solve the real case. Do not add checks, options, or abstractions for very rare cases. Example: a release check for a key that nobody writes in `eas.json` is over-hardening.
- Do not make suggestions only to have something to say. Suggest a change only when there is a real need.
- If a choice is the owner's to make, give one recommendation and the reason. Do not list every option.

### Git and pull requests

- Start each change on a new branch from a freshly pulled `main`. Use one branch for each pull request.
- Sign every commit. SSH signing is set up in the repository.
- Do not add AI attribution, such as `Co-Authored-By` lines or "Generated with" text, to commits or pull requests.
- Write short commit messages and pull request bodies: what changed, and what was tested.
- Merge with a merge commit, and only when the owner asks. Do not rebase-merge. Do not force-push `main`.
- Do not commit untracked files that you did not create. Example: `docs/openlog-plus-plan.md` stays local.

### Secrets and accounts

- Never print, log, or commit key values. To check a key, show only its prefix, for example `goog_` or `test_`.
- Do not ask the owner to paste keys, passwords, or service-account files into chat.
- The owner signs in, pays, and accepts terms. Do not do these steps.
- Ask before you change a cloud console, store, or account setting, and before you delete data that you cannot restore.

### Builds and environments

- `EXPO_PUBLIC_APP_ENV=production` is the only value that builds the store app. Every other build is OpenLog Dev. Do not hardcode either package name in app code. `DEVELOPMENT.md` explains the setup.
- A store build must never contain a RevenueCat `test_` key.
- Do not run destructive commands, such as `expo prebuild --clean`, in the main checkout. Use a scratch copy, or a script that the owner runs.

### Testing on the owner's phone

- Before you control a connected phone, make sure that no call is active and that the owner is not using it.
- Never unlock the phone, uninstall the app, or clear app data. Ask before you replace the timeline or change a system setting.
- Never complete a purchase. Open the paywall and stop.

### Reports to the owner

- Keep replies short and in plain words. Use a table when you compare things.
- Say what you tested and how. Say clearly what you did not test.
- Keep code comments to one line when you can. Write a comment only for the reasons in [Engineering rules](#engineering-rules).

## Release

This project uses local EAS app versions (`eas.json` sets `appVersionSource` to `local`). Treat the committed `app.json` as the release ledger; never query the stores to choose identifiers. Public versions and native upload identifiers are separate values.

### Preparing a release

- In one change: increment `expo.version` in `app.json` and `version` in `package.json` together, increment `expo.ios.buildNumber` and `expo.android.versionCode` by 1, and add a `<h2>X.Y.Z</h2>` section to `webpage/changelog.html`.
- That changelog section is also the Google Play "What's new" text. Follow [Changelog and store notes](#changelog-and-store-notes) for its shape and wording. `scripts/play-release-notes.mjs` converts it and keeps whole items within Play's 500-character limit.
- Run `pnpm expo:doctor` alongside the usual checks and resolve any mismatch before release.

### Publishing Android

`.github/workflows/release-android.yml` publishes to Google Play. After the release change is merged to `main`, pushing a matching tag (`git tag vX.Y.Z && git push origin vX.Y.Z`) runs it. The workflow checks that the tag, `app.json`, and `package.json` agree, runs Expo doctor, tests, typecheck, and Biome, builds the app bundle on EAS, and submits it to the production track for review as release `X.Y.Z (versionCode)`.

- Pushing a release tag submits to production review. Agents push one only when the user asks for it.
- If the run fails before the "Upload to Google Play" step, nothing reached Play and the versionCode is unused: fix on `main`, then move the tag with `git tag -f vX.Y.Z && git push -f origin vX.Y.Z`.
- Once a build is uploaded, its versionCode is spent. Any further store-bound build of the same public version needs `buildNumber` and `versionCode` incremented again first. Never decrement either value.
- A manual run (Actions → Release Android → Run workflow) must start from `main` and defaults to an internal-track draft; it still spends a versionCode.
- Credentials never live in the repo. GitHub holds the `EXPO_TOKEN` secret and the `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_PLAY_SERVICE_ACCOUNT` variables; Google access uses keyless Workload Identity Federation in the `rwiteshbera-personal` project, limited to this repository's `main` branch and `v*` tags.

### Manual EAS builds

iOS and any manual production build still go through EAS directly (`pnpm eas:prod` for Android). Commit the version values first. Immediately before you build, run `pnpm exec expo config --type public --json`. Before you trigger the build, state the resolved `version`, `ios.buildNumber`, and `android.versionCode`.

## Verification

Run the checks that cover the change; for ordinary source changes, run all of these:

```bash
pnpm test
pnpm typecheck
pnpm exec biome check src scripts
```

After dependency or Expo config changes, also run `pnpm expo:doctor`. For UI changes, also inspect both light and dark themes. If a relevant Android/iOS target is available, test native filesystem, permissions, media, or interruption behavior on it. If you cannot run that test, state this clearly.

<!-- entire-agent:begin -->
Read .entire/agent-guide.md for this repository's workflow, source inspection, and verification guidance.
@.entire/agent-guide.md
<!-- entire-agent:end -->
