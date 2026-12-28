# Releasing OpenLog for Android

A release moves in one direction:

```
pnpm bump  →  pull request  →  tag  →  Play internal testing  →  you test  →  promote to production
```

A tag never goes to users. Only the promotion in Play Console does that.

## One-time setup

Play Console → Test and release → Testing → Internal testing → Testers. Add the Google account of your phone, then open the opt-in link on the phone once. Skip this if it is already done.

PostHog → Settings → Personal API keys. Create a key with the "Source map upload" preset. Then add it at expo.dev → openlog → Environment variables, with the name `HOG_PERSONAL_API_KEY`, the environment `production`, and the visibility Secret. The production build uploads its source maps with this key, so that PostHog errors show the real file and line. Without the key, the build fails.

## Release steps

1. **Start the release.**

   ```bash
   git switch main && git pull
   git switch -c release/1.3.15
   pnpm bump patch
   ```

   The bump sets the next version and build numbers. It also adds an empty section for the new version to `webpage/changelog.html`. Use `minor` or `major` instead of `patch` for a larger change.

2. **Write the changelog.** Fill in the new section in `webpage/changelog.html`, as [Changelog](#changelog) explains. Put comment marks around the section, so that the website does not show it before the release. To see the Play "What's new" text, run:

   ```bash
   node scripts/play-release-notes.mjs 1.3.15 /tmp/play-notes
   ```

3. **Commit, open a pull request, and merge it.** GitHub → Actions → Check runs the tests on the pull request.

4. **Push the tag.**

   ```bash
   git switch main && git pull
   git tag v1.3.15 && git push origin v1.3.15
   ```

5. **Wait for the upload.** GitHub → Actions → Play Upload. The run checks the versions and the changelog, builds on EAS, and uploads to Play internal testing. It takes about 20 to 30 minutes.

6. **Test on your phone.** Play Store → OpenLog → Update. Use the app and make sure that it works.

7. **Release to users.** Play Console → Test and release → Testing → Internal testing. On the new release, select **Promote release** → **Production**, then start the rollout. Replace the "What's new" text if it does not match the changelog. Google reviews it. This usually takes a few hours, but it can take a few days.

8. **Make sure that it is live.** Play Console → Publishing overview shows the review status. When the version is live, remove the comment marks around its section in `webpage/changelog.html`.

## When something goes wrong

| Problem | What to do |
| --- | --- |
| Play Upload fails before the "Upload to Google Play" step, for example because the changelog is empty | Fix it on `main`. Then move the tag: `git tag -f v1.3.15 && git push -f origin v1.3.15` |
| You find a bug in the internal build | Do not move the tag. Fix it on `main`, and start again at step 1 with a new version |
| Play rejects the upload because the versionCode is used | Run `pnpm bump patch` again. A versionCode can be used only once |

## Changelog

The newest section is also the Google Play "What's new" text. Use the `plain-english` skill.

```html
<!-- Not public yet. When Google Play production has this version, remove the comment marks.
<h2>1.3.15</h2>

<ul>
  <li>
    <span class="changelog-tag changelog-improved">Improved</span> You can stop a backup or
    restore while it runs, and the app shows what it is doing.
  </li>
</ul>
-->
```

- Write two or three items of one or two short sentences each.
- Start with what the reader gets: "You can stop a backup while it runs", not "Aligned the backup packages". Leave out a change that a reader cannot notice.
- Do not repeat an earlier item. Do not name files, functions, libraries, or store mechanics.
- Use one tag class: `changelog-added`, `changelog-improved`, `changelog-changed`, `changelog-fixed`, or `changelog-removed`.
- Keep lines within 100 columns. Google Play shows at most 500 characters in total.

## OpenLog Dev builds

To get a development APK without a local build: GitHub → Actions → Dev Build → Run workflow. The run summary has the download link. Install the APK on the phone. This build never goes to Google Play.

## Rules for agents

- Push a tag only when the owner asks. The owner does steps 6 to 8.
- Take version numbers only from `app.json`. Never query the stores, and never decrease a version.
- Before the pull request, run the checks in [AGENTS.md](AGENTS.md#verification) and `pnpm expo:doctor`.
- Keep credentials out of the repository. GitHub holds `EXPO_TOKEN` and the Google Workload Identity Federation variables.
- For iOS or a manual Android build (`pnpm eas:prod`), commit the versions first. Then run `EXPO_PUBLIC_APP_ENV=production pnpm exec expo config --type public --json`, and tell the owner the `version`, `ios.buildNumber`, and `android.versionCode` before you build.
