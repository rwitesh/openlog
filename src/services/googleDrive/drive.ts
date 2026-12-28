import { requireOptionalNativeModule } from "expo";
import { File, FileMode, Paths, UploadTask, UploadType } from "expo-file-system";
import { Platform } from "react-native";

import { yieldToUi } from "@/services/backup/utils";
import { phoneSpaceProblem } from "@/shared/utils/device";
import { hashFile } from "./crypto";
import { BackupIntegrityError, DRIVE_BACKUP_SCOPE, WrongBackupSecretError } from "./format";

interface DriveAuthorizationModule {
  authorizeAsync(options: {
    scopes: string[];
    accountEmail: string | null;
    interactive: boolean;
  }): Promise<{ accessToken: string; grantedScopes: string[] }>;
  clearTokenAsync(token: string): Promise<void>;
  revokeAccessAsync(scopes: string[], accountEmail: string): Promise<void>;
  listAccountsAsync(): Promise<string[]>;
  chooseAccountAsync(selectedEmail: string | null): Promise<string>;
}

const nativeAuthorization =
  Platform.OS === "android"
    ? requireOptionalNativeModule<DriveAuthorizationModule>("DriveAuthorization")
    : null;

export type DriveBackupAvailability = "available" | "unsupported";

/** The one gate for Drive backup: Android builds that include the authorization module. */
export function getDriveBackupAvailability(): DriveBackupAvailability {
  return nativeAuthorization ? "available" : "unsupported";
}

/** A media file was deleted after the backup listed it. The next run backs up the new timeline. */
export function timelineChangedError(): DriveBackupError {
  return new DriveBackupError("server", "Try again.", "A media file went away during the backup.");
}

/**
 * A message that the Data & backup screen can show as it is, on one line: under 38 characters, and
 * only what the person can do. The cause is technical and goes only to error reports.
 */
export class DriveBackupError extends Error {
  readonly code: "auth" | "network" | "quota" | "space" | "server" | "cancelled" | "plus" | "busy";
  constructor(code: DriveBackupError["code"], message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "DriveBackupError";
    this.code = code;
  }
}

/** Only messages written for people are stored and shown. Others can hold file paths. */
export function driveErrorMessage(error: unknown, fallback: string): string {
  const known =
    error instanceof DriveBackupError ||
    error instanceof WrongBackupSecretError ||
    error instanceof BackupIntegrityError;
  return known ? error.message : fallback;
}

export function cancelledError(): DriveBackupError {
  return new DriveBackupError("cancelled", "The backup stopped.");
}

export interface DriveSession {
  /** Null until the first authorization tells which account the person chose. */
  accountEmail: string | null;
  /** False in background runs: a missing grant then fails instead of opening a screen. */
  interactive: boolean;
  signal?: AbortSignal;
  /** Runs before each request and throws when the request must not use the current network. */
  checkNetwork?: () => Promise<void>;
  token?: string;
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

async function accessToken(session: DriveSession): Promise<string> {
  if (session.token) return session.token;
  if (!nativeAuthorization) throw new DriveBackupError("auth", "Google Drive is not available.");
  try {
    const result = await nativeAuthorization.authorizeAsync({
      scopes: [DRIVE_BACKUP_SCOPE],
      accountEmail: session.accountEmail,
      interactive: session.interactive,
    });
    if (!result.grantedScopes.includes(DRIVE_BACKUP_SCOPE)) {
      throw new DriveBackupError("auth", "Allow access to Google Drive.");
    }
    session.token = result.accessToken;
    return result.accessToken;
  } catch (error) {
    if (error instanceof DriveBackupError) throw error;
    const code = errorCode(error);
    if (code === "ERR_AUTH_CANCELLED") throw cancelledError();
    if (code === "ERR_AUTH_REQUIRED") {
      throw new DriveBackupError("auth", "Allow access to Google Drive.", error);
    }
    throw new DriveBackupError("auth", "Something went wrong. Try again.", error);
  }
}

async function refreshToken(session: DriveSession): Promise<void> {
  const stale = session.token;
  session.token = undefined;
  if (stale) await nativeAuthorization?.clearTokenAsync(stale).catch(() => undefined);
}

/** Opens the Google screen and returns the email of the account that the person chose. */
export async function connectDriveAccount(session: DriveSession): Promise<string> {
  await accessToken(session);
  const response = await driveFetch(
    session,
    "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)"
  );
  const body = (await response.json()) as { user?: { emailAddress?: string } };
  const email = body.user?.emailAddress;
  if (!email) throw new DriveBackupError("auth", "Try again.", "Google returned no account.");
  session.accountEmail = email;
  return email;
}

/** Free bytes in the Google account, or null when it has no limit or Google does not say. */
export async function driveFreeBytes(session: DriveSession): Promise<number | null> {
  const response = await driveFetch(
    session,
    "https://www.googleapis.com/drive/v3/about?fields=storageQuota(limit,usage)"
  );
  const body = (await response.json()) as { storageQuota?: { limit?: string; usage?: string } };
  const free = Number(body.storageQuota?.limit) - Number(body.storageQuota?.usage);
  return Number.isNaN(free) ? null : Math.max(0, free);
}

export async function assertPhoneSpace(bytes: number): Promise<void> {
  const problem = await phoneSpaceProblem(bytes);
  if (problem) throw new DriveBackupError("space", problem);
}

export async function revokeDriveAccess(accountEmail: string): Promise<void> {
  await nativeAuthorization?.revokeAccessAsync([DRIVE_BACKUP_SCOPE], accountEmail);
}

/**
 * The Google accounts that the person already picked for OpenLog. Android hides the others until
 * the person picks them in {@link chooseDriveAccount}.
 */
export async function listDriveAccounts(): Promise<string[]> {
  try {
    return (await nativeAuthorization?.listAccountsAsync()) ?? [];
  } catch {
    return [];
  }
}

/** Opens the Android account chooser and returns the email of the chosen Google account. */
export async function chooseDriveAccount(selectedEmail: string | null): Promise<string> {
  if (!nativeAuthorization) throw new DriveBackupError("auth", "Google Drive is not available.");
  try {
    return await nativeAuthorization.chooseAccountAsync(selectedEmail);
  } catch (error) {
    if (errorCode(error) === "ERR_AUTH_CANCELLED") throw cancelledError();
    throw new DriveBackupError("auth", "Try again.", error);
  }
}

const MAX_ATTEMPTS = 6;

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

async function backoff(attempt: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw cancelledError();
  const delay = Math.min(32_000, 1000 * 2 ** attempt) + Math.random() * 1000;
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(cancelledError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delay);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Drive can also report a rate limit as 403, which has nothing to do with the account's access. */
async function isRateLimited(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  const text = await response
    .clone()
    .text()
    .catch(() => "");
  return /rateLimitExceeded/i.test(text);
}

async function errorForResponse(response: Response): Promise<DriveBackupError> {
  const rateLimited = await isRateLimited(response);
  const text = await response.text().catch(() => "");
  // Drive names the reason with a fixed word, so it holds nothing private.
  const reason = /"reason":\s*"(\w+)"/.exec(text)?.[1] ?? "no reason";
  const cause = `Drive HTTP ${response.status}: ${reason}`;
  if (response.status === 403 && /storageQuotaExceeded|quotaExceeded/.test(text)) {
    return new DriveBackupError("quota", "Your Google Drive is full.", cause);
  }
  if (rateLimited) {
    return new DriveBackupError("server", "Try again later.", cause);
  }
  if (response.status === 401 || response.status === 403) {
    return new DriveBackupError("auth", "Turn Drive backup off and on again.", cause);
  }
  return new DriveBackupError("server", "Try again later.", cause);
}

/** Retries network errors, rate limits and server errors with backoff. Gets a new token once on 401. */
async function withRetry<T>({
  session,
  run,
  isDone,
}: {
  session: DriveSession;
  run: (token: string) => Promise<T | Response>;
  isDone: (value: T | Response) => value is T;
}): Promise<T> {
  let refreshed = false;
  for (let attempt = 0; ; attempt++) {
    if (session.signal?.aborted) throw cancelledError();
    await session.checkNetwork?.();
    const token = await accessToken(session);
    let result: T | Response;
    try {
      result = await run(token);
    } catch (error) {
      if (session.signal?.aborted) throw cancelledError();
      // A bad response body does not get better with a retry.
      if (error instanceof DriveBackupError || error instanceof SyntaxError) throw error;
      if (attempt + 1 >= MAX_ATTEMPTS) {
        throw new DriveBackupError("network", "No internet connection.", error);
      }
      await backoff(attempt, session.signal);
      continue;
    }
    if (isDone(result)) return result;
    const response = result as Response;
    if (response.status === 401 && !refreshed) {
      refreshed = true;
      await refreshToken(session);
      continue;
    }
    const retryable = isRetryableStatus(response.status) || (await isRateLimited(response));
    if (retryable && attempt + 1 < MAX_ATTEMPTS) {
      await backoff(attempt, session.signal);
      continue;
    }
    throw await errorForResponse(response);
  }
}

function driveFetch(session: DriveSession, url: string, init: RequestInit = {}): Promise<Response> {
  return withRetry<Response>({
    session,
    run: (token) =>
      fetch(url, {
        ...init,
        signal: session.signal,
        headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` },
      }),
    isDone: (response): response is Response => (response as Response).ok,
  });
}

export interface DriveFile {
  id: string;
  name: string;
  size?: string;
  md5Checksum?: string;
  appProperties?: Record<string, string>;
  createdTime?: string;
}

const FILE_FIELDS = "id,name,size,md5Checksum,appProperties,createdTime";

export async function listAppFiles(session: DriveSession): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      spaces: "appDataFolder",
      pageSize: "1000",
      fields: `nextPageToken,files(${FILE_FIELDS})`,
    });
    if (pageToken) params.set("pageToken", pageToken);
    const response = await driveFetch(
      session,
      `https://www.googleapis.com/drive/v3/files?${params}`
    );
    const body = (await response.json()) as { files?: DriveFile[]; nextPageToken?: string };
    files.push(...(body.files ?? []));
    pageToken = body.nextPageToken;
  } while (pageToken);
  return files;
}

export async function deleteAppFile(session: DriveSession, fileId: string): Promise<void> {
  await withRetry<true>({
    session,
    run: async (token) => {
      const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
        method: "DELETE",
        signal: session.signal,
        headers: { Authorization: `Bearer ${token}` },
      });
      // A file that is already gone is the result that the caller wants.
      return response.ok || response.status === 404 ? true : response;
    },
    isDone: (value): value is true => value === true,
  });
}

/** Downloads a file and rejects it if its MD5 does not match the one that Drive stores. */
export async function downloadAppFile(input: {
  session: DriveSession;
  file: DriveFile;
  destination: File;
  maxBytes: number;
}): Promise<void> {
  const { session, file, destination } = input;
  if (Number(file.size ?? 0) > input.maxBytes) {
    throw new DriveBackupError(
      "server",
      "Choose another backup.",
      "A Drive file is over the size limit."
    );
  }
  await withRetry<true>({
    session,
    run: async (token) => {
      if (destination.exists) destination.delete();
      try {
        await File.downloadFileAsync(
          `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`,
          destination,
          { headers: { Authorization: `Bearer ${token}` }, signal: session.signal }
        );
        return true;
      } catch (error) {
        // The native download reports an HTTP failure only in its message.
        const status = /status: (\d{3})/.exec(String(error))?.[1];
        if (status) return new Response(null, { status: Number(status) });
        throw error;
      }
    },
    isDone: (value): value is true => value === true,
  });
  if (
    file.md5Checksum &&
    (await hashFile(destination, session.signal, "md5")) !== file.md5Checksum
  ) {
    destination.delete();
    throw new DriveBackupError("server", "Try again.", "Download MD5 mismatch.");
  }
}

// A multiple of 256 KiB, as the resumable upload protocol requires for each part but the last.
const RESUME_COPY_BYTES = 1024 * 1024;

/** Writes the bytes of source from offset to its end into a cache file, for a resumed upload. */
async function copyTail(source: File, offset: number, signal?: AbortSignal): Promise<File> {
  const tail = new File(Paths.cache, `drive-upload-${Date.now()}.part`);
  tail.create({ overwrite: true });
  const input = source.open(FileMode.ReadOnly);
  const output = tail.open(FileMode.WriteOnly);
  let done = false;
  try {
    input.offset = offset;
    for (;;) {
      if (signal?.aborted) throw cancelledError();
      const chunk = input.readBytes(RESUME_COPY_BYTES);
      if (chunk.length === 0) break;
      output.writeBytes(chunk);
      await yieldToUi();
    }
    done = true;
    return tail;
  } finally {
    input.close();
    output.close();
    if (!done && tail.exists) tail.delete();
  }
}

/** Asks Drive how much of a resumable upload it holds. Returns the file when it is complete. */
async function uploadStatus({
  session,
  sessionUrl,
  size,
}: {
  session: DriveSession;
  sessionUrl: string;
  size: number;
}): Promise<{ done: DriveFile } | { offset: number } | { expired: true }> {
  const response = await fetch(sessionUrl, {
    method: "PUT",
    signal: session.signal,
    headers: { "Content-Range": `bytes */${size}` },
    body: "",
  });
  if (response.status === 200 || response.status === 201) {
    return { done: (await response.json()) as DriveFile };
  }
  if (response.status === 308) {
    const range = response.headers.get("Range");
    const end = range ? Number(/bytes=0-(\d+)/.exec(range)?.[1] ?? -1) : -1;
    return { offset: end + 1 };
  }
  if (response.status === 404 || response.status === 410) return { expired: true };
  if (isRetryableStatus(response.status)) throw new Error(`Upload status ${response.status}`);
  throw await errorForResponse(response);
}

/**
 * Uploads a file with the resumable protocol. The native upload streams from disk. After an
 * interruption, the upload asks Drive for the received length and sends only the rest.
 */
export async function uploadAppFile(input: {
  session: DriveSession;
  source: File;
  name: string;
  appProperties?: Record<string, string>;
}): Promise<DriveFile> {
  const { session, source } = input;
  const size = source.info().size ?? 0;
  const localMd5 = await hashFile(source, session.signal, "md5");
  let sessionUrl: string | null = null;

  const startSession = () =>
    withRetry<string>({
      session,
      run: async (token) => {
        const response = await fetch(
          `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=${FILE_FIELDS}`,
          {
            method: "POST",
            signal: session.signal,
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json; charset=UTF-8",
              "X-Upload-Content-Type": "application/octet-stream",
              "X-Upload-Content-Length": String(size),
            },
            body: JSON.stringify({
              name: input.name,
              parents: ["appDataFolder"],
              appProperties: input.appProperties,
            }),
          }
        );
        const location = response.ok ? response.headers.get("Location") : null;
        return location ?? response;
      },
      isDone: (value): value is string => typeof value === "string",
    });

  const uploaded = await withRetry<DriveFile>({
    session,
    run: async () => {
      if (!source.exists) throw timelineChangedError();
      let offset = 0;
      if (sessionUrl) {
        const status = await uploadStatus({ session, sessionUrl, size });
        if ("done" in status) return status.done;
        if ("expired" in status) sessionUrl = null;
        else offset = status.offset;
      }
      // Only a resume copies the file. With no room for the copy, the upload starts again.
      if (offset > 0 && (await phoneSpaceProblem(size - offset))) {
        sessionUrl = null;
        offset = 0;
      }
      sessionUrl ??= await startSession();
      const body = offset > 0 ? await copyTail(source, offset, session.signal) : source;
      try {
        const task = new UploadTask(body, sessionUrl, {
          httpMethod: "PUT",
          uploadType: UploadType.BINARY_CONTENT,
          headers: {
            "Content-Type": "application/octet-stream",
            ...(offset > 0 ? { "Content-Range": `bytes ${offset}-${size - 1}/${size}` } : {}),
          },
          signal: session.signal,
        });
        const result = await task.uploadAsync();
        if (result.status === 200 || result.status === 201) {
          return JSON.parse(result.body) as DriveFile;
        }
        // The session keeps what Drive received. The next attempt asks for the offset.
        if (result.status === 308 || isRetryableStatus(result.status)) {
          throw new Error(`Upload stopped with status ${result.status}`);
        }
        return new Response(result.body, { status: result.status });
      } finally {
        if (body !== source && body.exists) body.delete();
      }
    },
    isDone: (value): value is DriveFile => !(value instanceof Response),
  });

  if (uploaded.md5Checksum && uploaded.md5Checksum !== localMd5) {
    await deleteAppFile(session, uploaded.id);
    throw new DriveBackupError("server", "Try again.", "Upload MD5 mismatch.");
  }
  return uploaded;
}
