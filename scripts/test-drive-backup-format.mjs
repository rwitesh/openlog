import assert from "node:assert/strict";
import nodeCrypto from "node:crypto";
import test from "node:test";
import {
  BackupIntegrityError,
  createBackupHeader,
  createOpener,
  createSealer,
  createSnapshot,
  deriveBackupKeys,
  formatRecoveryCode,
  fromBase64,
  mediaObjectName,
  openBytes,
  parseBackupHeader,
  parseRecoveryCode,
  parseSnapshot,
  parseSnapshotCreatedAt,
  planMediaRemoval,
  planMediaUploads,
  planSnapshotRetention,
  SEALED_PREFIX_BYTES,
  sealBytes,
  snapshotBytes,
  snapshotObjectName,
  toBase64,
  unlockDataKey,
  utf8,
  WrongBackupSecretError,
} from "../src/services/googleDrive/format.ts";

/** The same adapter shape as the app's quick-crypto adapter, over node:crypto. */
const crypto = {
  randomBytes: (size) => new Uint8Array(nodeCrypto.randomBytes(size)),
  createSha256: () => {
    const hash = nodeCrypto.createHash("sha256");
    return { update: (chunk) => hash.update(chunk), hex: () => hash.digest("hex") };
  },
  hmacSha256: ({ key, data }) =>
    new Uint8Array(nodeCrypto.createHmac("sha256", key).update(data).digest()),
  hkdfSha256: ({ key, info, length }) =>
    new Uint8Array(nodeCrypto.hkdfSync("sha256", key, new Uint8Array(0), info, length)),
  argon2id: async ({ password, salt, memoryKiB, passes, parallelism, length }) =>
    new Uint8Array(
      nodeCrypto.argon2Sync("argon2id", {
        message: password,
        nonce: salt,
        memory: memoryKiB,
        passes,
        parallelism,
        tagLength: length,
      })
    ),
  createAesGcmEncryptor: ({ key, nonce, aad }) => {
    const cipher = nodeCrypto.createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(aad);
    return {
      update: (chunk) => new Uint8Array(cipher.update(chunk)),
      final: () => new Uint8Array(cipher.final()),
      tag: () => new Uint8Array(cipher.getAuthTag()),
    };
  },
  createAesGcmDecryptor: ({ key, nonce, aad, tag }) => {
    const decipher = nodeCrypto.createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return {
      update: (chunk) => new Uint8Array(decipher.update(chunk)),
      final: () => new Uint8Array(decipher.final()),
    };
  },
};

const sha256 = (bytes) => nodeCrypto.createHash("sha256").update(bytes).digest("hex");

test("base64 round-trips every length and rejects bad text", () => {
  for (let length = 0; length < 40; length++) {
    const bytes = new Uint8Array(nodeCrypto.randomBytes(length));
    const encoded = toBase64(bytes);
    assert.equal(encoded, Buffer.from(bytes).toString("base64"));
    assert.deepEqual(fromBase64(encoded), bytes);
  }
  assert.throws(() => fromBase64("not base64!"), BackupIntegrityError);
});

test("recovery codes round-trip and accept common misreadings", () => {
  const bytes = new Uint8Array(nodeCrypto.randomBytes(20));
  const code = formatRecoveryCode(bytes);
  assert.match(code, /^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
  assert.deepEqual(parseRecoveryCode(code), bytes);
  assert.deepEqual(parseRecoveryCode(code.toLowerCase().replaceAll("-", " ")), bytes);
  const misread = formatRecoveryCode(new Uint8Array(20)).replaceAll("0", "O");
  assert.deepEqual(parseRecoveryCode(misread), new Uint8Array(20));
  assert.equal(parseRecoveryCode("correct horse battery staple"), null);
});

test("an encrypted header opens with the password or the recovery code only", async () => {
  const { header, dataKey, recoveryCode } = await createBackupHeader({
    crypto,
    password: "garden-notes-2026",
    now: 1000,
  });
  const parsed = parseBackupHeader(JSON.stringify(header));
  assert.equal(parsed.encryption.kdf.name, "argon2id");
  assert.equal(parsed.encryption.kdf.memoryKiB, 65536);
  assert.doesNotMatch(JSON.stringify(header), /garden-notes/);

  const fromPassword = await unlockDataKey({
    crypto,
    encryption: parsed.encryption,
    secret: "garden-notes-2026",
  });
  assert.deepEqual(fromPassword, dataKey);
  const fromCode = await unlockDataKey({
    crypto,
    encryption: parsed.encryption,
    secret: recoveryCode,
  });
  assert.deepEqual(fromCode, dataKey);
  await assert.rejects(
    unlockDataKey({ crypto, encryption: parsed.encryption, secret: "garden-notes-2025" }),
    WrongBackupSecretError
  );
  const wrongCode = formatRecoveryCode(new Uint8Array(20));
  await assert.rejects(
    unlockDataKey({ crypto, encryption: parsed.encryption, secret: wrongCode }),
    WrongBackupSecretError
  );
});

test("a plain header has no keys", async () => {
  const { header, dataKey, recoveryCode } = await createBackupHeader({
    crypto,
    password: null,
    now: 5,
  });
  assert.equal(dataKey, null);
  assert.equal(recoveryCode, null);
  assert.equal(parseBackupHeader(JSON.stringify(header)).encryption, null);
});

test("the header parser rejects damaged or hostile headers", async () => {
  const { header } = await createBackupHeader({ crypto, password: "pw-long-enough", now: 1 });
  const bad = (change) => {
    const copy = structuredClone(header);
    change(copy);
    return JSON.stringify(copy);
  };
  assert.throws(() => parseBackupHeader("{"), BackupIntegrityError);
  assert.throws(() => parseBackupHeader(bad((h) => (h.format = "other"))), BackupIntegrityError);
  assert.throws(() => parseBackupHeader(bad((h) => (h.version = 2))), /Update OpenLog/);
  assert.throws(
    () => parseBackupHeader(bad((h) => (h.encryption.kdf.memoryKiB = 4 * 1024 * 1024))),
    BackupIntegrityError
  );
  assert.throws(
    () => parseBackupHeader(bad((h) => (h.encryption.kdf.passes = 1000))),
    BackupIntegrityError
  );
  assert.throws(
    () => parseBackupHeader(bad((h) => (h.encryption.passwordKey = "AAAA"))),
    BackupIntegrityError
  );
});

test("a sealed file round-trips in chunks and detects tampering", () => {
  const keys = deriveBackupKeys(crypto, new Uint8Array(nodeCrypto.randomBytes(32)));
  const plaintext = new Uint8Array(nodeCrypto.randomBytes(300_000));
  const objectName = "media-abc";

  const sealer = createSealer({ crypto, keys, objectName });
  const parts = [sealer.prefix];
  for (let offset = 0; offset < plaintext.length; offset += 65_536) {
    parts.push(sealer.update(plaintext.subarray(offset, offset + 65_536)));
  }
  parts.push(sealer.finish());
  const sealed = Buffer.concat(parts);
  assert.equal(sealed.length, plaintext.length + 33);

  const opener = createOpener({
    crypto,
    keys,
    objectName,
    prefix: sealed.subarray(0, SEALED_PREFIX_BYTES),
    tag: sealed.subarray(sealed.length - 16),
  });
  const body = sealed.subarray(SEALED_PREFIX_BYTES, sealed.length - 16);
  const opened = Buffer.concat([opener.update(body), opener.finish()]);
  assert.equal(sha256(opened), sha256(plaintext));

  const flipped = Buffer.from(sealed);
  flipped[1000] ^= 1;
  assert.throws(
    () => openBytes({ crypto, keys, objectName, sealed: flipped }),
    BackupIntegrityError
  );
  assert.throws(
    () => openBytes({ crypto, keys, objectName: "media-other", sealed }),
    BackupIntegrityError
  );
  const otherKeys = deriveBackupKeys(crypto, new Uint8Array(32));
  assert.throws(
    () => openBytes({ crypto, keys: otherKeys, objectName, sealed }),
    BackupIntegrityError
  );
  assert.throws(
    () => openBytes({ crypto, keys, objectName, sealed: sealed.subarray(0, 20) }),
    BackupIntegrityError
  );
});

test("sealBytes and openBytes round-trip a snapshot", () => {
  const keys = deriveBackupKeys(crypto, new Uint8Array(nodeCrypto.randomBytes(32)));
  const sealed = sealBytes({ crypto, keys, objectName: "snapshot-x", plaintext: utf8("{}") });
  const opened = openBytes({ crypto, keys, objectName: "snapshot-x", sealed });
  assert.equal(new TextDecoder().decode(opened), "{}");
});

test("media object names depend on the name, the hash, and the key", () => {
  const keys = deriveBackupKeys(crypto, new Uint8Array(nodeCrypto.randomBytes(32)));
  const hash = "a".repeat(64);
  const plain = mediaObjectName({ crypto, keys: null, name: "a.jpg", sha256: hash });
  assert.match(plain, /^media-[0-9a-f]{40}$/);
  assert.equal(plain, mediaObjectName({ crypto, keys: null, name: "a.jpg", sha256: hash }));
  assert.notEqual(plain, mediaObjectName({ crypto, keys: null, name: "b.jpg", sha256: hash }));
  assert.notEqual(
    plain,
    mediaObjectName({ crypto, keys: null, name: "a.jpg", sha256: "b".repeat(64) })
  );
  assert.notEqual(plain, mediaObjectName({ crypto, keys, name: "a.jpg", sha256: hash }));
  assert.doesNotMatch(mediaObjectName({ crypto, keys, name: "a.jpg", sha256: hash }), /jpg/);
});

function sampleSnapshot(keys) {
  const media = ["a.jpg", "b.m4a"].map((name) => {
    const hash = sha256(utf8(name));
    return {
      name,
      sha256: hash,
      size: 10,
      object: mediaObjectName({ crypto, keys, name, sha256: hash }),
    };
  });
  return createSnapshot({
    manifest: {
      format: "openlog-backup",
      version: 1,
      createdAt: 1,
      appVersion: "1.3.14",
      counts: { entry: 1, tag: 0, media: 2 },
    },
    timeline: {
      tags: [],
      entries: [{ id: "e1", createdAt: 1, updatedAt: 1, images: ["a.jpg"], audios: ["b.m4a"] }],
    },
    media,
  });
}

test("parseSnapshot accepts a valid snapshot and rejects unsafe ones", () => {
  const keys = deriveBackupKeys(crypto, new Uint8Array(nodeCrypto.randomBytes(32)));
  const snapshot = sampleSnapshot(keys);
  assert.equal(parseSnapshot({ crypto, keys, text: JSON.stringify(snapshot) }).media.length, 2);

  const bad = (change) => {
    const copy = structuredClone(snapshot);
    change(copy);
    return () => parseSnapshot({ crypto, keys, text: JSON.stringify(copy) });
  };
  assert.throws(
    bad((s) => (s.media[0].name = "../a.jpg")),
    BackupIntegrityError
  );
  assert.throws(
    bad((s) => (s.media[0].sha256 = "zz")),
    BackupIntegrityError
  );
  assert.throws(
    bad((s) => (s.media[0].object = "media-0")),
    BackupIntegrityError
  );
  assert.throws(
    bad((s) => s.media.push({ ...s.media[0] })),
    BackupIntegrityError
  );
  assert.throws(
    bad((s) => s.media.pop()),
    /count mismatch/
  );
  assert.throws(
    bad((s) => (s.timeline.entries[0].images = ["missing.jpg"])),
    /missing/
  );
  assert.throws(() => parseSnapshot({ crypto, keys: null, text: JSON.stringify(snapshot) }));
});

test("parseSnapshot accepts media of any size", () => {
  const snapshot = sampleSnapshot(null);
  snapshot.media[0].size = 20 * 1024 ** 3;
  const parse = () => parseSnapshot({ crypto, keys: null, text: JSON.stringify(snapshot) });
  assert.equal(parse().media[0].size, 20 * 1024 ** 3);
  snapshot.media[0].size = -1;
  assert.throws(parse, BackupIntegrityError);
});

test("only media that Drive does not hold is uploaded, and a changed hash uploads again", () => {
  const keys = null;
  const item = (name, hash) => ({
    name,
    sha256: hash,
    size: 1,
    object: mediaObjectName({ crypto, keys, name, sha256: hash }),
  });
  const a = item("a.jpg", "1".repeat(64));
  const b = item("b.jpg", "2".repeat(64));
  const changedA = item("a.jpg", "3".repeat(64));
  const remote = [{ id: "1", name: a.object }];

  assert.deepEqual(planMediaUploads({ media: [a, b], remote }), [b]);
  assert.deepEqual(planMediaUploads({ media: [changedA], remote }), [changedA]);
  assert.deepEqual(planMediaUploads({ media: [b, b], remote: [] }), [b]);
});

test("the size of a backup leaves out files that it does not use", () => {
  const media = ["photo", "photo", "voice"].map((name) => ({
    name,
    sha256: "1".repeat(64),
    size: 1,
    object: `media-${name}`,
  }));
  const remote = [
    { name: "header", size: "1" },
    { name: "snapshot-old", size: "20" },
    { name: "snapshot-new", size: "30" },
    { name: "media-photo", size: "400" },
    { name: "media-voice", size: "5000" },
    { name: "media-deleted-video", size: "600000" },
  ];

  assert.equal(snapshotBytes({ remote, snapshotName: "snapshot-new", media }), 5430);
  assert.equal(snapshotBytes({ remote, snapshotName: "snapshot-new", media: [] }), 30);
});

test("retention keeps the newest three snapshots", () => {
  const remote = [];
  for (let i = 1; i <= 10; i++) {
    remote.push({ id: `s${i}`, name: snapshotObjectName(i * 1000, "ab") });
  }
  remote.push({ id: "bad", name: "snapshot-garbage" });
  remote.push({ id: "m", name: "media-1" });
  const plan = planSnapshotRetention(remote);
  assert.deepEqual(
    plan.keep.map((o) => o.id),
    ["s10", "s9", "s8"]
  );
  assert.deepEqual(plan.remove.map((o) => o.id).sort(), [
    "bad",
    "s1",
    "s2",
    "s3",
    "s4",
    "s5",
    "s6",
    "s7",
  ]);
  assert.equal(parseSnapshotCreatedAt(snapshotObjectName(1234, "ff")), 1234);
  assert.equal(planSnapshotRetention(remote.slice(0, 3)).remove.length, 0);
});

test("media removal deletes old unreferenced files and extra copies only", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");
  const old = "2026-12-10T00:00:00Z";
  const recent = "2026-12-15T00:00:00Z";
  const remote = [
    { id: "1", name: "media-a", createdTime: old },
    { id: "2", name: "media-a", createdTime: recent },
    { id: "3", name: "media-b", createdTime: old },
    { id: "4", name: "media-c", createdTime: old },
    { id: "5", name: "snapshot-000000000000001-ab", createdTime: old },
    // Another device may still put these in a snapshot.
    { id: "6", name: "media-d", createdTime: recent },
    { id: "7", name: "media-e" },
  ];
  const removed = planMediaRemoval({ remote, referenced: new Set(["media-a", "media-c"]), now });
  assert.deepEqual(removed.map((o) => o.id).sort(), ["2", "3"]);
});
