// Moves the app to its next version and adds an empty changelog section to fill in.
// Usage: pnpm bump patch|minor|major
import { readFileSync, writeFileSync } from "node:fs";

const PARTS = ["major", "minor", "patch"];

function replaceOnce({ text, pattern, value, file }) {
  const matches = text.match(new RegExp(pattern.source, "g")) ?? [];
  if (matches.length !== 1)
    throw new Error(`Expected one ${pattern} in ${file}, found ${matches.length}`);
  return text.replace(pattern, value);
}

export function nextVersion({ version, part }) {
  const index = PARTS.indexOf(part);
  if (index === -1) throw new Error(`Use one of: ${PARTS.join(", ")}`);
  const numbers = version.split(".").map(Number);
  if (numbers.length !== 3 || numbers.some((n) => !Number.isInteger(n)))
    throw new Error(`Cannot read version ${version}`);
  return numbers.map((n, i) => (i < index ? n : i === index ? n + 1 : 0)).join(".");
}

export function bumpVersion({ app, pkg, changelog, part }) {
  const config = JSON.parse(app).expo;
  const version = config.version;
  if (JSON.parse(pkg).version !== version)
    throw new Error(`app.json ${version} and package.json ${JSON.parse(pkg).version} differ`);

  const next = nextVersion({ version, part });
  const buildNumber = Number(config.ios.buildNumber) + 1;
  const versionCode = config.android.versionCode + 1;
  if (changelog.includes(`<h2>${next}</h2>`))
    throw new Error(`webpage/changelog.html already has ${next}`);

  let nextApp = replaceOnce({
    text: app,
    pattern: /"version": "[^"]+"/,
    value: `"version": "${next}"`,
    file: "app.json",
  });
  nextApp = replaceOnce({
    text: nextApp,
    pattern: /"buildNumber": "\d+"/,
    value: `"buildNumber": "${buildNumber}"`,
    file: "app.json",
  });
  nextApp = replaceOnce({
    text: nextApp,
    pattern: /"versionCode": \d+/,
    value: `"versionCode": ${versionCode}`,
    file: "app.json",
  });
  const nextPkg = replaceOnce({
    text: pkg,
    pattern: /"version": "[^"]+"/,
    value: `"version": "${next}"`,
    file: "package.json",
  });
  // The empty list makes the Play Upload workflow fail until the section has items.
  const nextChangelog = replaceOnce({
    text: changelog,
    pattern: /<h1>Changelog<\/h1>\n/,
    value: `<h1>Changelog</h1>\n\n      <h2>${next}</h2>\n\n      <ul>\n      </ul>\n`,
    file: "webpage/changelog.html",
  });

  return {
    version: next,
    buildNumber,
    versionCode,
    app: nextApp,
    pkg: nextPkg,
    changelog: nextChangelog,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = { app: "app.json", pkg: "package.json", changelog: "webpage/changelog.html" };
  const read = (name) => readFileSync(new URL(`../${files[name]}`, import.meta.url), "utf8");
  const result = bumpVersion({
    app: read("app"),
    pkg: read("pkg"),
    changelog: read("changelog"),
    part: process.argv[2],
  });
  for (const name of Object.keys(files))
    writeFileSync(new URL(`../${files[name]}`, import.meta.url), result[name]);
  console.log(
    `${result.version} (versionCode ${result.versionCode}, buildNumber ${result.buildNumber})`
  );
  console.log(
    "Next: write the changelog items in webpage/changelog.html, then open a pull request."
  );
}
