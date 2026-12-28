import { File, FileMode, Paths } from "expo-file-system";
import {
  argon2,
  Buffer,
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
} from "react-native-quick-crypto";

import {
  type BackupCrypto,
  BackupIntegrityError,
  type BackupKeys,
  createOpener,
  createSealer,
  SEALED_OVERHEAD_BYTES,
  SEALED_PREFIX_BYTES,
} from "./format";

const bytes = (buffer: ArrayBuffer | Uint8Array): Uint8Array =>
  buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

/** Native OpenSSL through react-native-quick-crypto. The tests use the same shape over node:crypto. */
export const backupCrypto: BackupCrypto = {
  randomBytes: (size) => bytes(randomBytes(size)),
  createSha256: () => {
    const hash = createHash("sha256");
    return {
      update: (chunk) => {
        hash.update(chunk);
      },
      hex: () => hash.digest("hex"),
    };
  },
  hmacSha256: ({ key, data }) => bytes(createHmac("sha256", key).update(data).digest()),
  hkdfSha256: ({ key, info, length }) =>
    bytes(hkdfSync("sha256", key, Buffer.alloc(0), Buffer.from(info, "utf8"), length)),
  argon2id: (input) =>
    new Promise((resolve, reject) => {
      argon2(
        "argon2id",
        {
          message: input.password,
          nonce: input.salt,
          memory: input.memoryKiB,
          passes: input.passes,
          parallelism: input.parallelism,
          tagLength: input.length,
        },
        (error, result) => (error ? reject(error) : resolve(bytes(result)))
      );
    }),
  createAesGcmEncryptor: ({ key, nonce, aad }) => {
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(Buffer.from(aad));
    return {
      update: (chunk) => bytes(cipher.update(chunk)),
      final: () => bytes(cipher.final()),
      tag: () => bytes(cipher.getAuthTag()),
    };
  },
  createAesGcmDecryptor: ({ key, nonce, aad, tag }) => {
    const decipher = createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(Buffer.from(tag));
    return {
      update: (chunk) => bytes(decipher.update(chunk)),
      final: () => bytes(decipher.final()),
    };
  },
};

/** After each chunk, a zero timeout lets the UI render and a cancel land. */
const CHUNK_BYTES = 1024 * 1024;

/** Streams the file through SHA-256, or MD5 to compare it with the checksum that Drive stores. */
export async function hashFile(
  file: File,
  signal?: AbortSignal,
  algorithm: "sha256" | "md5" = "sha256"
): Promise<string> {
  const hash = createHash(algorithm);
  const handle = file.open(FileMode.ReadOnly);
  try {
    for (;;) {
      if (signal?.aborted) throw new Error("Cancelled");
      const chunk = handle.readBytes(CHUNK_BYTES);
      if (chunk.length === 0) break;
      hash.update(chunk);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    handle.close();
  }
  return hash.digest("hex");
}

/** Encrypts source into a new cache file and returns it. The caller deletes the result. */
export async function sealFile(input: {
  source: File;
  keys: BackupKeys;
  objectName: string;
  signal?: AbortSignal;
}): Promise<File> {
  const target = new File(
    Paths.cache,
    `drive-seal-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  target.create({ overwrite: true });
  const sealer = createSealer({
    crypto: backupCrypto,
    keys: input.keys,
    objectName: input.objectName,
  });
  const reader = input.source.open(FileMode.ReadOnly);
  const writer = target.open(FileMode.WriteOnly);
  let done = false;
  try {
    writer.writeBytes(sealer.prefix);
    for (;;) {
      if (input.signal?.aborted) throw new Error("Cancelled");
      const chunk = reader.readBytes(CHUNK_BYTES);
      if (chunk.length === 0) break;
      writer.writeBytes(sealer.update(chunk));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    writer.writeBytes(sealer.finish());
    done = true;
    return target;
  } finally {
    reader.close();
    writer.close();
    if (!done && target.exists) target.delete();
  }
}

/**
 * Decrypts a sealed file into target and returns the SHA-256 of the plaintext. The GCM tag is
 * checked at the end, so the caller must not use target before this function returns.
 */
export async function openSealedFile(input: {
  source: File;
  target: File;
  keys: BackupKeys | null;
  objectName: string;
  signal?: AbortSignal;
}): Promise<string> {
  const { source, target, keys } = input;
  const size = source.info().size ?? 0;
  const hash = backupCrypto.createSha256();
  target.create({ overwrite: true });
  const reader = source.open(FileMode.ReadOnly);
  const writer = target.open(FileMode.WriteOnly);
  try {
    let opener: { update(chunk: Uint8Array): Uint8Array; finish(): Uint8Array } | null = null;
    let remaining = size;
    if (keys) {
      if (size < SEALED_OVERHEAD_BYTES) throw new BackupIntegrityError();
      const prefix = reader.readBytes(SEALED_PREFIX_BYTES);
      reader.offset = size - (SEALED_OVERHEAD_BYTES - SEALED_PREFIX_BYTES);
      const tag = reader.readBytes(SEALED_OVERHEAD_BYTES - SEALED_PREFIX_BYTES);
      reader.offset = SEALED_PREFIX_BYTES;
      opener = createOpener({
        crypto: backupCrypto,
        keys,
        objectName: input.objectName,
        prefix,
        tag,
      });
      remaining = size - SEALED_OVERHEAD_BYTES;
    }
    const write = (bytes: Uint8Array) => {
      if (bytes.length === 0) return;
      hash.update(bytes);
      writer.writeBytes(bytes);
    };
    while (remaining > 0) {
      if (input.signal?.aborted) throw new Error("Cancelled");
      const chunk = reader.readBytes(Math.min(CHUNK_BYTES, remaining));
      if (chunk.length === 0) throw new BackupIntegrityError();
      remaining -= chunk.length;
      write(opener ? opener.update(chunk) : chunk);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (opener) write(opener.finish());
    return hash.hex();
  } finally {
    reader.close();
    writer.close();
  }
}
