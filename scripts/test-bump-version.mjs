import assert from "node:assert/strict";
import test from "node:test";
import { bumpVersion, nextVersion } from "./bump-version.mjs";

const app = `{
  "expo": {
    "version": "1.3.14",
    "ios": { "buildNumber": "20" },
    "android": { "versionCode": 20 }
  }
}
`;
const pkg = `{\n  "name": "openlog",\n  "version": "1.3.14"\n}\n`;
const changelog = `      <h1>Changelog</h1>\n\n      <h2>1.3.14</h2>\n`;

test("nextVersion", () => {
  assert.equal(nextVersion({ version: "1.3.14", part: "patch" }), "1.3.15");
  assert.equal(nextVersion({ version: "1.3.14", part: "minor" }), "1.4.0");
  assert.equal(nextVersion({ version: "1.3.14", part: "major" }), "2.0.0");
  assert.throws(() => nextVersion({ version: "1.3.14", part: "build" }));
});

test("bumpVersion updates every version field and adds an empty changelog section", () => {
  const result = bumpVersion({ app, pkg, changelog, part: "patch" });
  const expo = JSON.parse(result.app).expo;
  assert.equal(expo.version, "1.3.15");
  assert.equal(expo.ios.buildNumber, "21");
  assert.equal(expo.android.versionCode, 21);
  assert.equal(JSON.parse(result.pkg).version, "1.3.15");
  assert.match(
    result.changelog,
    /<h1>Changelog<\/h1>\n\n {6}<h2>1\.3\.15<\/h2>\n\n {6}<ul>\n {6}<\/ul>\n\n {6}<h2>1\.3\.14/
  );
});

test("bumpVersion refuses mismatched or repeated versions", () => {
  assert.throws(() =>
    bumpVersion({ app, pkg: pkg.replace("1.3.14", "1.3.13"), changelog, part: "patch" })
  );
  assert.throws(() =>
    bumpVersion({ app, pkg, changelog: changelog.replace("1.3.14", "1.3.15"), part: "patch" })
  );
});
