import { BrowserSTTError } from "@browser-stt/core";
import type { LoadProgress } from "@browser-stt/core";
import { raceAbort } from "./abort";

export interface ModelFile {
  url: string;
  cacheKey?: string;
  bytes?: number;
  sha256?: string;
}

type ByteListener = (loadedBytes: number, totalBytes?: number) => void;

interface Download {
  controller: AbortController;
  listeners: Set<ByteListener>;
  contents: Promise<ArrayBuffer>;
}

const CACHE_NAME = "browser-stt-tinyasr-v1";
const HASH_HEADER = "x-sha256";

const downloads = new Map<string, Download>();

function cacheKeyOf({ url, cacheKey }: ModelFile): string {
  const base = globalThis.document?.baseURI ?? globalThis.location?.href;
  return cacheKey ?? new URL(url, base).href;
}

async function hash(contents: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", contents);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function openCache(): Promise<Cache | undefined> {
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return undefined;
  }
}

async function readCached(file: ModelFile): Promise<ArrayBuffer | undefined> {
  const key = cacheKeyOf(file);
  try {
    const cache = await openCache();
    const response = await cache?.match(key);
    if (!response) return undefined;
    const contents = await response.arrayBuffer();
    const expected = file.sha256 ?? response.headers.get(HASH_HEADER);
    if ((await hash(contents)) === expected) return contents;
    await cache?.delete(key);
    return undefined;
  } catch {
    return undefined;
  }
}

async function store(key: string, contents: ArrayBuffer, sha256: string) {
  const cache = await openCache();
  try {
    await cache?.put(
      key,
      new Response(contents, { headers: { [HASH_HEADER]: sha256 } }),
    );
  } catch (error) {
    if ((error as Error).name === "QuotaExceededError") {
      throw new BrowserSTTError(
        "insufficient-storage",
        "There is not enough storage for the model.",
        { cause: error },
      );
    }
  }
}

async function fetchContents(
  { url, bytes }: ModelFile,
  signal: AbortSignal,
  onBytes: ByteListener,
): Promise<ArrayBuffer> {
  try {
    const response = await fetch(url, { signal, cache: "no-store" });
    if (!response.ok || !response.body) {
      throw new Error(`HTTP status ${response.status}`);
    }
    const contentLength = Number(response.headers.get("content-length"));
    const totalBytes = bytes ?? (contentLength || undefined);
    let loadedBytes = 0;
    const counter = new TransformStream<
      Uint8Array<ArrayBuffer>,
      Uint8Array<ArrayBuffer>
    >({
      transform(chunk, controller) {
        loadedBytes += chunk.byteLength;
        onBytes(loadedBytes, totalBytes);
        controller.enqueue(chunk);
      },
    });
    return await new Response(response.body.pipeThrough(counter)).arrayBuffer();
  } catch (error) {
    throw new BrowserSTTError(
      "download-failed",
      `Could not download ${url}: ${(error as Error).message}`,
      { cause: error },
    );
  }
}

async function fetchAndStore(
  file: ModelFile,
  signal: AbortSignal,
  onBytes: ByteListener,
): Promise<ArrayBuffer> {
  const contents = await fetchContents(file, signal, onBytes);
  const sha256 = await hash(contents);
  if (file.sha256 && file.sha256 !== sha256) {
    throw new BrowserSTTError(
      "integrity-failed",
      `${file.url} does not match its expected SHA-256.`,
    );
  }
  await store(cacheKeyOf(file), contents, sha256);
  return contents;
}

function startDownload(file: ModelFile): Download {
  const controller = new AbortController();
  const listeners = new Set<ByteListener>();
  const contents = fetchAndStore(file, controller.signal, (...progress) => {
    for (const listener of [...listeners]) listener(...progress);
  });
  return { controller, listeners, contents };
}

async function download(
  file: ModelFile,
  onBytes: ByteListener,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const id = `${cacheKeyOf(file)} ${file.sha256}`;
  const shared = downloads.get(id) ?? startDownload(file);
  downloads.set(id, shared);
  shared.listeners.add(onBytes);
  try {
    return await raceAbort(shared.contents, signal);
  } finally {
    shared.listeners.delete(onBytes);
    if (shared.listeners.size === 0) {
      shared.controller.abort();
      downloads.delete(id);
    }
  }
}

export async function loadFiles(
  files: [vad: ModelFile, recognizer: ModelFile],
  signal: AbortSignal,
  onProgress?: (progress: LoadProgress) => void,
): Promise<[vad: ArrayBuffer, recognizer: ArrayBuffer]> {
  const contents = await raceAbort(Promise.all(files.map(readCached)), signal);
  const missing = files.flatMap((file, index) =>
    contents[index]
      ? []
      : [{ file, index, loadedBytes: 0, totalBytes: file.bytes }],
  );

  const report = () => {
    let loadedBytes = 0;
    let expectedBytes = 0;
    for (const transfer of missing) {
      loadedBytes += transfer.loadedBytes;
      expectedBytes += transfer.totalBytes ?? NaN;
    }
    onProgress?.({
      phase: "downloading",
      loadedBytes,
      ...(!Number.isNaN(expectedBytes) && {
        totalBytes: Math.max(expectedBytes, loadedBytes),
      }),
    });
  };

  if (missing.length > 0) report();
  for (const transfer of missing) {
    contents[transfer.index] = await download(
      transfer.file,
      (loadedBytes, totalBytes) => {
        Object.assign(transfer, { loadedBytes, totalBytes });
        report();
      },
      signal,
    );
  }
  return contents as [ArrayBuffer, ArrayBuffer];
}

export async function areCached(files: ModelFile[]): Promise<boolean> {
  const cache = await openCache();
  const entries = await Promise.all(
    files.map(async (file) => cache?.match(cacheKeyOf(file))),
  );
  return entries.every(Boolean);
}

export async function deleteCached(file: ModelFile): Promise<void> {
  const cache = await openCache();
  await cache?.delete(cacheKeyOf(file));
}
