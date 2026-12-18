# Releasing OpenLog for Android

A release moves in one direction:

```
pnpm bump  →  pull request  →  tag  →  Play internal testing  →  you test  →  promote to production
```

A tag never goes to users. Only the promotion in Play Console does that.

## One-time setup

Do these steps once. Skip them if they are already done.

- **License tester:** Play Console → Settings → License testing. Add the Google account of your phone. Purchases from this account use a test card, so you pay nothing.
- **Internal tester:** Play Console → Test and release → Testing → Internal testing → Testers. Add the same account. Open the opt-in link on your phone once.

## Release steps

1. **Start the release.**

   ```bash
   git switch main && git pull
   git switch -c release/1.3.15
   pnpm bump patch
   ```

   The bump sets the next version and build numbers. It also adds an empty section for the new version to `webpage/changelog.html`. Use `minor` or `major` instead of `patch` for a larger change.

2. **Write the changelog.** In `webpage/changelog.html`, write two or three items in the new section. You can do this at any time before the tag. To see the Play "What's new" text, run:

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

6. **Test on your phone.** Play Store → OpenLog → Update. Open the paywall and buy with the test card. Make sure that OpenLog+ unlocks. To see the purchase, open RevenueCat → View sandbox data.

7. **Release to users.** Play Console → Test and release → Testing → Internal testing. On the new release, select **Promote release** → **Production**, then start the rollout. Google reviews it. This usually takes a few hours, but it can take a few days.

8. **Make sure that it is live.** Play Console → Publishing overview shows the review status.

## When something goes wrong

| Problem | What to do |
| --- | --- |
| Play Upload fails before the "Upload to Google Play" step, for example because the changelog is empty | Fix it on `main`. Then move the tag: `git tag -f v1.3.15 && git push -f origin v1.3.15` |
| You find a bug in the internal build | Do not move the tag. Fix it on `main`, and start again at step 1 with a new version |
| Play rejects the upload because the versionCode is used | Run `pnpm bump patch` again. A versionCode can be used only once |

## OpenLog Dev builds

To get a development APK without a local build: GitHub → Actions → Dev Build → Run workflow. The run summary has the download link. Install the APK on the phone. This build never goes to Google Play.
