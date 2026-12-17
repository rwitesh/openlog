import {
  assertBackupCounts,
  assertBackupManifest,
  assertBackupMediaReferences,
  assertBackupTimelineData,
  BACKUP_LIMITS,
} from "../backup/utils/index.ts";
import type { BackupManifest, BackupTimelineData } from "../backup/utils/types.ts";
import { mediaNameKey } from "../db/validation.ts";

/**
 * The storage format of a Drive backup. Every file lives in the hidden app folder:
 * - one header file (never encrypted) that tells how to read the other files,
 * - one file for each media file, uploaded once and named from its filename and SHA-256,
 * - one snapshot file for each backup run: the manifest, the timeline, and the media list.
 * Pure code only, so the tests can run it in Node with node:crypto.
 */

export const DRIVE_BACKUP_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
export const HEADER_OBJECT = "openlog-backup-header.json";
export const SNAPSHOT_PREFIX = "snapshot-";
export const MEDIA_PREFIX = "media-";
export const SNAPSHOTS_TO_KEEP = 3;

const HEADER_FORMAT = "openlog-drive-backup";
const SNAPSHOT_FORMAT = "openlog-drive-snapshot";
const FORMAT_VERSION = 1;

/** RFC 9106 second recommended option, reduced to one lane so devices with little memory finish. */
export const ARGON2ID_DEFAULTS = { memoryKiB: 64 * 1024, passes: 3, parallelism: 1 } as const;
// A header from Drive is untrusted. These bounds stop a changed header from exhausting memory.
const ARGON2ID_LIMITS = { minMemoryKiB: 19 * 1024, maxMemoryKiB: 256 * 1024, maxPasses: 10 };

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const SALT_BYTES = 16;
const RECOVERY_CODE_BYTES = 20;
const SEALED_MAGIC = [0x4f, 0x4c, 0x44, 0x42, FORMAT_VERSION] as const; // "OLDB" + version
export const SEALED_PREFIX_BYTES = SEALED_MAGIC.length + NONCE_BYTES;
export const SEALED_OVERHEAD_BYTES = SEALED_PREFIX_BYTES + TAG_BYTES;

/** The crypto that the backup needs. The app adapts react-native-quick-crypto and the tests adapt node:crypto. */
export interface BackupCrypto {
  randomBytes(size: number): Uint8Array;
  createSha256(): { update(chunk: Uint8Array): void; hex(): string };
  hmacSha256(input: { key: Uint8Array; data: Uint8Array }): Uint8Array;
  hkdfSha256(input: { key: Uint8Array; info: string; length: number }): Uint8Array;
  argon2id(input: {
    password: Uint8Array;
    salt: Uint8Array;
    memoryKiB: number;
    passes: number;
    parallelism: number;
    length: number;
  }): Promise<Uint8Array>;
  createAesGcmEncryptor(input: { key: Uint8Array; nonce: Uint8Array; aad: Uint8Array }): {
    update(chunk: Uint8Array): Uint8Array;
    final(): Uint8Array;
    tag(): Uint8Array;
  };
  /** final() must throw when the tag does not authenticate the data. */
  createAesGcmDecryptor(input: {
    key: Uint8Array;
    nonce: Uint8Array;
    aad: Uint8Array;
    tag: Uint8Array;
  }): { update(chunk: Uint8Array): Uint8Array; final(): Uint8Array };
}

export interface KdfParams {
  name: "argon2id";
  salt: string;
  memoryKiB: number;
  passes: number;
  parallelism: number;
}

export interface EncryptionHeader {
  cipher: "aes-256-gcm";
  kdf: KdfParams;
  /** The data key, sealed with the key from the password. */
  passwordKey: string;
  /** The data key, sealed with the key from the recovery code. */
  recoveryKey: string;
}

export interface DriveBackupHeader {
  format: typeof HEADER_FORMAT;
  version: number;
  /** Random. A changed id tells a device that another device replaced the backup. */
  backupId: string;
  createdAt: number;
  encryption: EncryptionHeader | null;
}

/** The keys that open one backup. Derived from the data key, so the password never stays on the device. */
export interface BackupKeys {
  fileKey: Uint8Array;
  nameKey: Uint8Array;
}

export class WrongBackupSecretError extends Error {
  constructor() {
    super("The password or recovery code is not correct.");
    this.name = "WrongBackupSecretError";
  }
}

export class BackupIntegrityError extends Error {
  constructor(message = "Choose another backup.", cause?: unknown) {
    super(message, { cause });
    this.name = "BackupIntegrityError";
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function utf8(text: string): Uint8Array {
  return encoder.encode(text);
}

export function fromUtf8(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += BASE64_ALPHABET[(n >> 18) & 63] + BASE64_ALPHABET[(n >> 12) & 63];
    out += i + 1 < bytes.length ? BASE64_ALPHABET[(n >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? BASE64_ALPHABET[n & 63] : "=";
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) {
    throw new BackupIntegrityError(
      "OpenLog can’t open this backup.",
      "The backup header is not valid."
    );
  }
  const clean = text.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let index = 0;
  for (const char of clean) {
    value = (value << 6) | BASE64_ALPHABET.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (value >> bits) & 0xff;
    }
  }
  return out;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

// Crockford base32 has no I, L, O or U, so a written code cannot be misread.
const RECOVERY_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function formatRecoveryCode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += RECOVERY_ALPHABET[(value >> bits) & 31];
    }
  }
  return out.match(/.{1,4}/g)?.join("-") ?? out;
}

/** Returns the code bytes, or null when the text is not a recovery code. */
export function parseRecoveryCode(text: string): Uint8Array | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  if (clean.length !== (RECOVERY_CODE_BYTES * 8) / 5) return null;
  const out = new Uint8Array(RECOVERY_CODE_BYTES);
  let bits = 0;
  let value = 0;
  let index = 0;
  for (const char of clean) {
    const digit = RECOVERY_ALPHABET.indexOf(char);
    if (digit < 0) return null;
    value = ((value << 5) | digit) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (value >> bits) & 0xff;
    }
  }
  return out;
}

function sealSmall(input: {
  crypto: BackupCrypto;
  key: Uint8Array;
  aad: string;
  plaintext: Uint8Array;
}): Uint8Array {
  const nonce = input.crypto.randomBytes(NONCE_BYTES);
  const encryptor = input.crypto.createAesGcmEncryptor({
    key: input.key,
    nonce,
    aad: utf8(input.aad),
  });
  const body = concatBytes([encryptor.update(input.plaintext), encryptor.final()]);
  return concatBytes([nonce, body, encryptor.tag()]);
}

function openSmall(input: {
  crypto: BackupCrypto;
  key: Uint8Array;
  aad: string;
  sealed: Uint8Array;
}): Uint8Array {
  const { sealed } = input;
  if (sealed.length < NONCE_BYTES + TAG_BYTES) throw new WrongBackupSecretError();
  const decryptor = input.crypto.createAesGcmDecryptor({
    key: input.key,
    nonce: sealed.subarray(0, NONCE_BYTES),
    aad: utf8(input.aad),
    tag: sealed.subarray(sealed.length - TAG_BYTES),
  });
  try {
    return concatBytes([
      decryptor.update(sealed.subarray(NONCE_BYTES, sealed.length - TAG_BYTES)),
      decryptor.final(),
    ]);
  } catch {
    throw new WrongBackupSecretError();
  }
}

const PASSWORD_KEY_AAD = "openlog-drive-backup:v1:data-key:password";
const RECOVERY_KEY_AAD = "openlog-drive-backup:v1:data-key:recovery";

function recoveryWrappingKey(crypto: BackupCrypto, code: Uint8Array): Uint8Array {
  // The code holds 160 random bits, so a fast KDF is enough for it.
  return crypto.hkdfSha256({ key: code, info: "openlog recovery key v1", length: KEY_BYTES });
}

async function passwordWrappingKey({
  crypto,
  password,
  kdf,
}: {
  crypto: BackupCrypto;
  password: string;
  kdf: KdfParams;
}): Promise<Uint8Array> {
  return crypto.argon2id({
    password: utf8(password.normalize("NFKC")),
    salt: fromBase64(kdf.salt),
    memoryKiB: kdf.memoryKiB,
    passes: kdf.passes,
    parallelism: kdf.parallelism,
    length: KEY_BYTES,
  });
}

export interface CreatedHeader {
  header: DriveBackupHeader;
  /** Null when the backup is not encrypted. */
  dataKey: Uint8Array | null;
  /** Shown to the person once. Null when the backup is not encrypted. */
  recoveryCode: string | null;
}

export async function createBackupHeader(input: {
  crypto: BackupCrypto;
  password: string | null;
  now: number;
}): Promise<CreatedHeader> {
  const { crypto, password, now } = input;
  const backupId = toHex(crypto.randomBytes(16));
  if (password === null) {
    return {
      header: {
        format: HEADER_FORMAT,
        version: FORMAT_VERSION,
        backupId,
        createdAt: now,
        encryption: null,
      },
      dataKey: null,
      recoveryCode: null,
    };
  }
  const kdf: KdfParams = {
    name: "argon2id",
    salt: toBase64(crypto.randomBytes(SALT_BYTES)),
    ...ARGON2ID_DEFAULTS,
  };
  const dataKey = crypto.randomBytes(KEY_BYTES);
  const recoveryBytes = crypto.randomBytes(RECOVERY_CODE_BYTES);
  const passwordKey = sealSmall({
    crypto,
    key: await passwordWrappingKey({ crypto, password, kdf }),
    aad: PASSWORD_KEY_AAD,
    plaintext: dataKey,
  });
  const recoveryKey = sealSmall({
    crypto,
    key: recoveryWrappingKey(crypto, recoveryBytes),
    aad: RECOVERY_KEY_AAD,
    plaintext: dataKey,
  });
  return {
    header: {
      format: HEADER_FORMAT,
      version: FORMAT_VERSION,
      backupId,
      createdAt: now,
      encryption: {
        cipher: "aes-256-gcm",
        kdf,
        passwordKey: toBase64(passwordKey),
        recoveryKey: toBase64(recoveryKey),
      },
    },
    dataKey,
    recoveryCode: formatRecoveryCode(recoveryBytes),
  };
}

/** Opens the data key with a password or a recovery code. Throws WrongBackupSecretError. */
export async function unlockDataKey(input: {
  crypto: BackupCrypto;
  encryption: EncryptionHeader;
  secret: string;
}): Promise<Uint8Array> {
  const { crypto, encryption, secret } = input;
  const recovery = parseRecoveryCode(secret);
  if (recovery) {
    try {
      return openSmall({
        crypto,
        key: recoveryWrappingKey(crypto, recovery),
        aad: RECOVERY_KEY_AAD,
        sealed: fromBase64(encryption.recoveryKey),
      });
    } catch {
      // A password can look like a recovery code. Try it as a password too.
    }
  }
  return openSmall({
    crypto,
    key: await passwordWrappingKey({ crypto, password: secret, kdf: encryption.kdf }),
    aad: PASSWORD_KEY_AAD,
    sealed: fromBase64(encryption.passwordKey),
  });
}

export function deriveBackupKeys(crypto: BackupCrypto, dataKey: Uint8Array): BackupKeys {
  return {
    fileKey: crypto.hkdfSha256({
      key: dataKey,
      info: "openlog drive file key v1",
      length: KEY_BYTES,
    }),
    nameKey: crypto.hkdfSha256({
      key: dataKey,
      info: "openlog drive name key v1",
      length: KEY_BYTES,
    }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBase64Of(value: unknown, bytes: number): value is string {
  if (typeof value !== "string") return false;
  try {
    return fromBase64(value).length === bytes;
  } catch {
    return false;
  }
}

export function parseBackupHeader(text: string): DriveBackupHeader {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupIntegrityError(
      "OpenLog can’t open this backup.",
      "The backup header is not valid."
    );
  }
  if (!isRecord(data) || data.format !== HEADER_FORMAT) {
    throw new BackupIntegrityError(
      "OpenLog can’t open this backup.",
      "The backup header is not valid."
    );
  }
  if (typeof data.version !== "number" || data.version > FORMAT_VERSION) {
    throw new BackupIntegrityError("Update OpenLog to open this backup.");
  }
  if (typeof data.backupId !== "string" || !/^[0-9a-f]{32}$/.test(data.backupId)) {
    throw new BackupIntegrityError(
      "OpenLog can’t open this backup.",
      "The backup header is not valid."
    );
  }
  if (typeof data.createdAt !== "number" || !Number.isFinite(data.createdAt)) {
    throw new BackupIntegrityError(
      "OpenLog can’t open this backup.",
      "The backup header is not valid."
    );
  }
  if (data.encryption === null) return data as unknown as DriveBackupHeader;

  const encryption = data.encryption;
  const kdf = isRecord(encryption) ? encryption.kdf : null;
  const sealedKeyBytes = NONCE_BYTES + KEY_BYTES + TAG_BYTES;
  const valid =
    isRecord(encryption) &&
    encryption.cipher === "aes-256-gcm" &&
    isRecord(kdf) &&
    kdf.name === "argon2id" &&
    isBase64Of(kdf.salt, SALT_BYTES) &&
    Number.isInteger(kdf.memoryKiB) &&
    (kdf.memoryKiB as number) >= ARGON2ID_LIMITS.minMemoryKiB &&
    (kdf.memoryKiB as number) <= ARGON2ID_LIMITS.maxMemoryKiB &&
    Number.isInteger(kdf.passes) &&
    (kdf.passes as number) >= 1 &&
    (kdf.passes as number) <= ARGON2ID_LIMITS.maxPasses &&
    kdf.parallelism === 1 &&
    isBase64Of(encryption.passwordKey, sealedKeyBytes) &&
    isBase64Of(encryption.recoveryKey, sealedKeyBytes);
  if (!valid)
    throw new BackupIntegrityError(
      "OpenLog can’t open this backup.",
      "The backup header is not valid."
    );
  return data as unknown as DriveBackupHeader;
}

/** The name of a media file on Drive. With encryption on, it shows nothing about the file. */
export function mediaObjectName(input: {
  crypto: BackupCrypto;
  keys: BackupKeys | null;
  name: string;
  sha256: string;
}): string {
  const key = input.keys?.nameKey ?? utf8("openlog drive name key v1 (plain)");
  const mac = input.crypto.hmacSha256({ key, data: utf8(`${input.name}\n${input.sha256}`) });
  return `${MEDIA_PREFIX}${toHex(mac.subarray(0, 20))}`;
}

export function snapshotObjectName(createdAt: number, suffix: string): string {
  return `${SNAPSHOT_PREFIX}${String(createdAt).padStart(15, "0")}-${suffix}`;
}

export function parseSnapshotCreatedAt(objectName: string): number | null {
  const match = /^snapshot-(\d{15})-[0-9a-f]+$/.exec(objectName);
  return match ? Number(match[1]) : null;
}

function sealedAad(objectName: string): Uint8Array {
  return concatBytes([Uint8Array.from(SEALED_MAGIC), utf8(objectName)]);
}

/**
 * Encrypts one Drive file as a stream: magic, version, nonce, ciphertext, tag. The object name
 * is authenticated data, so a file that was moved to another name does not open.
 */
export function createSealer(input: {
  crypto: BackupCrypto;
  keys: BackupKeys;
  objectName: string;
}) {
  const nonce = input.crypto.randomBytes(NONCE_BYTES);
  const encryptor = input.crypto.createAesGcmEncryptor({
    key: input.keys.fileKey,
    nonce,
    aad: sealedAad(input.objectName),
  });
  return {
    prefix: concatBytes([Uint8Array.from(SEALED_MAGIC), nonce]),
    update: (chunk: Uint8Array) => encryptor.update(chunk),
    /** The last ciphertext bytes, then the tag. */
    finish: () => concatBytes([encryptor.final(), encryptor.tag()]),
  };
}

/** Decrypts a sealed file as a stream. The caller reads the prefix and the tag first. */
export function createOpener(input: {
  crypto: BackupCrypto;
  keys: BackupKeys;
  objectName: string;
  prefix: Uint8Array;
  tag: Uint8Array;
}) {
  const { prefix } = input;
  if (
    prefix.length !== SEALED_PREFIX_BYTES ||
    SEALED_MAGIC.some((byte, index) => prefix[index] !== byte) ||
    input.tag.length !== TAG_BYTES
  ) {
    throw new BackupIntegrityError();
  }
  const decryptor = input.crypto.createAesGcmDecryptor({
    key: input.keys.fileKey,
    nonce: prefix.subarray(SEALED_MAGIC.length),
    aad: sealedAad(input.objectName),
    tag: input.tag,
  });
  return {
    update: (chunk: Uint8Array) => decryptor.update(chunk),
    finish: () => {
      try {
        return decryptor.final();
      } catch {
        throw new BackupIntegrityError();
      }
    },
  };
}

/** Seals or opens a whole small file in memory, such as a snapshot. */
export function sealBytes(input: {
  crypto: BackupCrypto;
  keys: BackupKeys;
  objectName: string;
  plaintext: Uint8Array;
}): Uint8Array {
  const sealer = createSealer(input);
  return concatBytes([sealer.prefix, sealer.update(input.plaintext), sealer.finish()]);
}

export function openBytes(input: {
  crypto: BackupCrypto;
  keys: BackupKeys;
  objectName: string;
  sealed: Uint8Array;
}): Uint8Array {
  const { sealed } = input;
  if (sealed.length < SEALED_OVERHEAD_BYTES) throw new BackupIntegrityError();
  const opener = createOpener({
    ...input,
    prefix: sealed.subarray(0, SEALED_PREFIX_BYTES),
    tag: sealed.subarray(sealed.length - TAG_BYTES),
  });
  return concatBytes([
    opener.update(sealed.subarray(SEALED_PREFIX_BYTES, sealed.length - TAG_BYTES)),
    opener.finish(),
  ]);
}

export interface SnapshotMedia {
  name: string;
  sha256: string;
  size: number;
  object: string;
}

export interface DriveSnapshot {
  format: typeof SNAPSHOT_FORMAT;
  version: number;
  manifest: BackupManifest;
  timeline: BackupTimelineData;
  media: SnapshotMedia[];
}

export function createSnapshot(input: {
  manifest: BackupManifest;
  timeline: BackupTimelineData;
  media: SnapshotMedia[];
}): DriveSnapshot {
  return { format: SNAPSHOT_FORMAT, version: FORMAT_VERSION, ...input };
}

/** Rejects a snapshot that the restore cannot apply safely. */
export function parseSnapshot(input: {
  crypto: BackupCrypto;
  keys: BackupKeys | null;
  text: string;
}): DriveSnapshot {
  let data: unknown;
  try {
    data = JSON.parse(input.text);
  } catch {
    throw new BackupIntegrityError();
  }
  if (!isRecord(data) || data.format !== SNAPSHOT_FORMAT || !Array.isArray(data.media)) {
    throw new BackupIntegrityError();
  }
  if (typeof data.version !== "number" || data.version > FORMAT_VERSION) {
    throw new BackupIntegrityError("Update OpenLog to open this backup.");
  }
  assertBackupManifest(data.manifest);
  assertBackupTimelineData(data.timeline);
  if (data.media.length > BACKUP_LIMITS.media) throw new BackupIntegrityError();

  const names = new Set<string>();
  const keys = new Set<string>();
  let totalBytes = 0;
  for (const item of data.media as unknown[]) {
    if (
      !isRecord(item) ||
      typeof item.name !== "string" ||
      item.name.length === 0 ||
      /[/\\]/.test(item.name) ||
      item.name === "." ||
      item.name === ".." ||
      typeof item.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(item.sha256) ||
      !Number.isInteger(item.size) ||
      (item.size as number) < 0 ||
      (item.size as number) > BACKUP_LIMITS.memberBytes ||
      item.object !==
        mediaObjectName({
          crypto: input.crypto,
          keys: input.keys,
          name: item.name,
          sha256: item.sha256,
        })
    ) {
      throw new BackupIntegrityError();
    }
    const key = mediaNameKey(item.name);
    if (keys.has(key)) throw new BackupIntegrityError();
    keys.add(key);
    names.add(item.name);
    totalBytes += item.size as number;
  }
  if (totalBytes > BACKUP_LIMITS.uncompressedBytes) {
    throw new BackupIntegrityError("This backup is too large.");
  }
  assertBackupCounts({ manifest: data.manifest, timeline: data.timeline, mediaCount: names.size });
  assertBackupMediaReferences(data.timeline.entries, names);
  return data as unknown as DriveSnapshot;
}

export interface RemoteObject {
  id: string;
  name: string;
  /** RFC 3339 time from Drive. */
  createdTime?: string;
}

/**
 * Unreferenced media younger than this stays. Another device that writes to the same backup
 * can upload media before it uploads the snapshot that uses it.
 */
export const MEDIA_REMOVAL_GRACE_MS = 48 * 60 * 60 * 1000;

/** Media that a new snapshot needs and Drive does not hold yet. Each object is listed once. */
export function planMediaUploads(input: {
  media: readonly SnapshotMedia[];
  remote: readonly RemoteObject[];
}): SnapshotMedia[] {
  const present = new Set(input.remote.map((object) => object.name));
  const planned = new Set<string>();
  return input.media.filter((item) => {
    if (present.has(item.object) || planned.has(item.object)) return false;
    planned.add(item.object);
    return true;
  });
}

/**
 * The size on Drive of one snapshot and the media it uses. Other files can stay on Drive for a
 * while after no snapshot uses them, so the total of all files is not the size of a backup.
 */
export function snapshotBytes(input: {
  remote: readonly { name: string; size?: string }[];
  snapshotName: string;
  media: readonly SnapshotMedia[];
}): number {
  const sizes = new Map(input.remote.map((file) => [file.name, Number(file.size ?? 0)]));
  const names = new Set([input.snapshotName, ...input.media.map((item) => item.object)]);
  let bytes = 0;
  for (const name of names) bytes += sizes.get(name) ?? 0;
  return bytes;
}

function snapshotTime(object: RemoteObject): number {
  const created = object.createdTime ? Date.parse(object.createdTime) : Number.NaN;
  return Number.isNaN(created) ? (parseSnapshotCreatedAt(object.name) ?? 0) : created;
}

export interface RetentionPlan {
  keep: RemoteObject[];
  remove: RemoteObject[];
}

/**
 * Keeps the newest snapshots. Files with a snapshot prefix but a bad name are removed. The order
 * uses Drive's time, because a wrong phone clock could put a new snapshot behind the old ones.
 */
export function planSnapshotRetention(
  remote: readonly RemoteObject[],
  keepCount: number = SNAPSHOTS_TO_KEEP
): RetentionPlan {
  const snapshots = remote.filter((object) => object.name.startsWith(SNAPSHOT_PREFIX));
  const valid = snapshots
    .filter((object) => parseSnapshotCreatedAt(object.name) !== null)
    .sort(
      (a, b) =>
        snapshotTime(b) - snapshotTime(a) ||
        (a.name < b.name ? 1 : a.name > b.name ? -1 : a.id < b.id ? 1 : -1)
    );
  const keep = valid.slice(0, keepCount);
  const kept = new Set(keep);
  return { keep, remove: snapshots.filter((object) => !kept.has(object)) };
}

/**
 * Media files to delete: those no kept snapshot references, and extra copies of one name.
 * Call it only when the media list of every kept snapshot is known.
 */
export function planMediaRemoval(input: {
  remote: readonly RemoteObject[];
  referenced: ReadonlySet<string>;
  now: number;
}): RemoteObject[] {
  const seen = new Set<string>();
  const remove: RemoteObject[] = [];
  const media = input.remote
    .filter((object) => object.name.startsWith(MEDIA_PREFIX))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const object of media) {
    const duplicate = seen.has(object.name);
    seen.add(object.name);
    if (input.referenced.has(object.name) && !duplicate) continue;
    const created = object.createdTime ? Date.parse(object.createdTime) : Number.NaN;
    if (!duplicate && !(input.now - created >= MEDIA_REMOVAL_GRACE_MS)) continue;
    remove.push(object);
  }
  return remove;
}
