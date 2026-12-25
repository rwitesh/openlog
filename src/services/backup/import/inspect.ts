import { File, FileMode } from "expo-file-system";
import { assertBackupManifest, BACKUP_LIMITS } from "../utils";
import {
  ARCHIVE_EXTENSION,
  type InspectBackupResult,
  MANIFEST_FILENAME,
  TIMELINE_DATA_FILENAME,
} from "../utils/types";
import { readArchiveMembers, readArchiveText } from "./archive";

/** Reads only the file list and manifest.json. Changes nothing on disk or in the database. */
export async function inspectBackupArchive(fileUri: string): Promise<InspectBackupResult> {
  const sourceFile = new File(fileUri);
  if (!sourceFile.exists) throw new Error("Selected backup file could not be found.");

  const handle = sourceFile.open(FileMode.ReadOnly);
  let text: string;
  try {
    const members = readArchiveMembers(handle);
    for (const name of [MANIFEST_FILENAME, TIMELINE_DATA_FILENAME]) {
      if (!members.some((member) => member.name === name)) {
        throw new Error(
          `Invalid file: Not a valid ${ARCHIVE_EXTENSION} archive (${name} missing).`
        );
      }
    }
    const manifest = members.find((member) => member.name === MANIFEST_FILENAME);
    if (!manifest) throw new Error("Invalid backup manifest: missing.");
    text = await readArchiveText({
      handle,
      member: manifest,
      maxBytes: BACKUP_LIMITS.manifestBytes,
    });
  } finally {
    handle.close();
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Invalid backup manifest: malformed JSON.");
  }
  assertBackupManifest(data);

  return {
    format: data.format,
    version: data.version,
    createdAt: data.createdAt,
    appVersion: data.appVersion,
    counts: {
      entry: data.counts.entry,
      tag: data.counts.tag,
      media: data.counts.media,
    },
    archiveBytes: sourceFile.info().size ?? 0,
  };
}
