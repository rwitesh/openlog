import type { File } from "expo-file-system";
import { Inflate, strFromU8 } from "fflate";
import { BACKUP_LIMITS, BACKUP_YIELD_BYTES, validateArchivePath } from "../utils";
import { ARCHIVE_EXTENSION } from "../utils/types";

type ReadHandle = ReturnType<File["open"]>;

export interface ArchiveMember {
  name: string;
  compressed: boolean;
  /** Bytes in the archive. */
  storedBytes: number;
  /** Bytes after decompression. */
  size: number;
  crc: number;
  headerOffset: number;
}

const END_BYTES = 22;
const MAX_COMMENT_BYTES = 65_535;
const DIRECTORY_ENTRY_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
const CHUNK_BYTES = 256 * 1024;
// DEFLATE can expand about 1000 times, so a small input keeps one output chunk small.
const COMPRESSED_CHUNK_BYTES = 16 * 1024;

const invalidArchive = () => new Error(`Invalid file: Not a valid ${ARCHIVE_EXTENSION} archive.`);

function readAt(handle: ReadHandle, offset: number, length: number): DataView<ArrayBuffer> {
  handle.offset = offset;
  const bytes = handle.readBytes(length);
  if (bytes.length !== length) throw invalidArchive();
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

function updateCrc(crc: number, bytes: Uint8Array): number {
  let value = crc;
  for (let index = 0; index < bytes.length; index++) {
    value = CRC_TABLE[(value ^ bytes[index]) & 0xff] ^ (value >>> 8);
  }
  return value;
}

/**
 * Lists the members from the directory at the end of the ZIP. A forward scan for ZIP signatures is
 * not safe: media is stored as it is, so an attached ZIP or DOCX holds signatures of its own.
 */
export function readArchiveMembers(handle: ReadHandle): ArchiveMember[] {
  const archiveBytes = handle.size ?? 0;
  if (archiveBytes < END_BYTES) throw invalidArchive();
  const tailBytes = Math.min(archiveBytes, END_BYTES + MAX_COMMENT_BYTES);
  const tail = readAt(handle, archiveBytes - tailBytes, tailBytes);
  let end = tailBytes - END_BYTES;
  while (
    end >= 0 &&
    !(
      tail.getUint32(end, true) === 0x06054b50 &&
      end + END_BYTES + tail.getUint16(end + 20, true) === tailBytes
    )
  ) {
    end--;
  }
  if (end < 0) throw invalidArchive();

  const directoryBytes = tail.getUint32(end + 12, true);
  const directoryOffset = tail.getUint32(end + 16, true);
  if (
    directoryOffset + directoryBytes !== archiveBytes - tailBytes + end ||
    directoryBytes > BACKUP_LIMITS.directoryBytes
  ) {
    throw invalidArchive();
  }

  const directory = readAt(handle, directoryOffset, directoryBytes);
  const members: ArchiveMember[] = [];
  const paths = new Set<string>();
  let position = 0;
  while (position < directoryBytes) {
    if (
      position + DIRECTORY_ENTRY_BYTES > directoryBytes ||
      directory.getUint32(position, true) !== 0x02014b50
    ) {
      throw invalidArchive();
    }
    const flags = directory.getUint16(position + 8, true);
    const method = directory.getUint16(position + 10, true);
    const nameBytes = directory.getUint16(position + 28, true);
    const nameStart = position + DIRECTORY_ENTRY_BYTES;
    const next =
      nameStart +
      nameBytes +
      directory.getUint16(position + 30, true) +
      directory.getUint16(position + 32, true);
    const encrypted = (flags & 1) !== 0;
    if (next > directoryBytes || encrypted || (method !== 0 && method !== 8)) {
      throw invalidArchive();
    }
    const member: ArchiveMember = {
      name: strFromU8(
        new Uint8Array(directory.buffer, directory.byteOffset + nameStart, nameBytes)
      ),
      compressed: method === 8,
      crc: directory.getUint32(position + 16, true),
      storedBytes: directory.getUint32(position + 20, true),
      size: directory.getUint32(position + 24, true),
      headerOffset: directory.getUint32(position + 42, true),
    };
    if (
      member.headerOffset + LOCAL_HEADER_BYTES + member.storedBytes > directoryOffset ||
      (!member.compressed && member.storedBytes !== member.size)
    ) {
      throw invalidArchive();
    }
    validateArchivePath(member.name, paths);
    paths.add(member.name);
    members.push(member);
    position = next;
  }
  return members;
}

/** Streams one member to onChunk, and rejects it if its size or checksum is wrong. */
export async function readArchiveMember({
  handle,
  member,
  onChunk,
  onRead,
  signal,
}: {
  handle: ReadHandle;
  member: ArchiveMember;
  onChunk: (chunk: Uint8Array) => void;
  /** Gets the archive bytes of each read. */
  onRead?: (bytes: number) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const header = readAt(handle, member.headerOffset, LOCAL_HEADER_BYTES);
  if (header.getUint32(0, true) !== 0x04034b50) throw invalidArchive();
  handle.offset =
    member.headerOffset +
    LOCAL_HEADER_BYTES +
    header.getUint16(26, true) +
    header.getUint16(28, true);

  let size = 0;
  let crc = 0xffffffff;
  const write = (chunk: Uint8Array) => {
    size += chunk.length;
    if (size > member.size) throw invalidArchive();
    crc = updateCrc(crc, chunk);
    onChunk(chunk);
  };
  const inflate = member.compressed ? new Inflate(write) : null;

  let remaining = member.storedBytes;
  let sinceYield = 0;
  let written = 0;
  while (remaining > 0) {
    if (signal?.aborted) throw new Error("Import cancelled");
    const chunk = handle.readBytes(
      Math.min(inflate ? COMPRESSED_CHUNK_BYTES : CHUNK_BYTES, remaining)
    );
    if (chunk.length === 0) throw invalidArchive();
    remaining -= chunk.length;
    if (inflate) inflate.push(chunk, remaining === 0);
    else write(chunk);
    onRead?.(chunk.length);
    sinceYield += Math.max(chunk.length, size - written);
    written = size;
    if (sinceYield >= BACKUP_YIELD_BYTES) {
      sinceYield = 0;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  if (size !== member.size || (crc ^ 0xffffffff) >>> 0 !== member.crc) {
    throw new Error("Invalid backup file: a file in the backup is damaged.");
  }
}

/** Reads a whole JSON member into memory. */
export async function readArchiveText({
  maxBytes,
  ...input
}: Omit<Parameters<typeof readArchiveMember>[0], "onChunk"> & {
  maxBytes: number;
}): Promise<string> {
  if (input.member.size > maxBytes) {
    throw new Error(`Invalid backup file: ${input.member.name} is too large.`);
  }
  const bytes = new Uint8Array(input.member.size);
  let offset = 0;
  await readArchiveMember({
    ...input,
    onChunk: (chunk) => {
      bytes.set(chunk, offset);
      offset += chunk.length;
    },
  });
  return strFromU8(bytes);
}
