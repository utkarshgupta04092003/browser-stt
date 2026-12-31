import { expect, vi } from "vitest";
import { tinyASR } from "../src/index";

export const HUB =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/";
export const VAD_KEY = `${HUB}silero_vad.onnx.gz`;
export const MODEL_URL = "https://models.test/custom.tzf.gz";
export const VAD_BYTES = 1936861;
export const VAD = new Uint8Array(VAD_BYTES).fill(1);
export const MODEL = new Uint8Array(3000).fill(2);
export const custom = { url: MODEL_URL, languages: ["en"] };

const VAD_SHA256 =
  "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13";

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

export function at<T>(items: T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`nothing at index ${index}`);
  return item;
}

export function settle() {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

export function rejectsWith(
  promise: Promise<unknown>,
  code: string,
  extra: object = {},
) {
  return expect(promise).rejects.toMatchObject({ code, ...extra });
}

export function word(text: string, start = 0) {
  return { text, start, end: start + 0.1 };
}

const realDigest = crypto.subtle.digest.bind(crypto.subtle);

export async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await realDigest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function pinVadHash() {
  const pinned = Uint8Array.from(VAD_SHA256.match(/../g) ?? [], (pair) =>
    parseInt(pair, 16),
  );
  vi.spyOn(crypto.subtle, "digest").mockImplementation(
    async (algorithm, data) => {
      const bytes = ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : new Uint8Array(data);
      return bytes.length === VAD_BYTES && bytes[0] === VAD[0]
        ? pinned.slice().buffer
        : realDigest(algorithm, data);
    },
  );
}

type CacheKey = string | URL | Request;

const keyOf = (key: CacheKey) =>
  typeof key === "string" ? key : "url" in key ? key.url : key.href;

function installCaches() {
  const stored = new Map<
    string,
    { bytes: Uint8Array<ArrayBuffer>; headers: [string, string][] }
  >();
  const cache = {
    match: vi.fn(async (key: CacheKey) => {
      const entry = stored.get(keyOf(key));
      return (
        entry && new Response(entry.bytes.slice(), { headers: entry.headers })
      );
    }),
    put: vi.fn(async (key: CacheKey, response: Response) => {
      stored.set(keyOf(key), {
        bytes: new Uint8Array(await response.arrayBuffer()),
        headers: [...response.headers],
      });
    }),
    delete: vi.fn(async (key: CacheKey) => stored.delete(keyOf(key))),
  };
  const caches = { open: vi.fn(async () => cache) };
  vi.stubGlobal("caches", caches);
  return { stored, cache, caches };
}

export function fileResponse(bytes: Uint8Array<ArrayBuffer>) {
  return new Response(bytes.slice(), {
    headers: { "content-length": String(bytes.length) },
  });
}

export function serveFiles(url: string) {
  if (url.endsWith("/silero_vad.onnx.gz")) return fileResponse(VAD);
  if (url === MODEL_URL) return fileResponse(MODEL);
  return new Response(null, { status: 404 });
}

function unlessAborted<T>(promise: Promise<T>, signal?: AbortSignal | null) {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) reject(signal.reason);
    signal?.addEventListener("abort", () => reject(signal.reason));
    promise.then(resolve, reject);
  });
}

function installFetch() {
  const respond = vi.fn(async (url: string) => serveFiles(url));
  const fetch = vi.fn((input: CacheKey, init?: RequestInit) =>
    unlessAborted(respond(keyOf(input)), init?.signal),
  );
  vi.stubGlobal("fetch", fetch);
  const requested = () => fetch.mock.calls.map(([input]) => keyOf(input));
  return { fetch, respond, requested };
}

type Reply = { result: unknown } | { rejected: string } | { crashed: string };
type Script = () => Reply | Promise<Reply>;

export function inTurn(...results: unknown[]): Script {
  return () => ({ result: results.length > 0 ? results.shift() : null });
}

function installWorker() {
  const replies: Record<string, Script> = {
    load: () => ({ result: null }),
    startFile: () => ({ result: null }),
    nextWords: () => ({ result: null }),
    startLive: () => ({ result: null }),
    pushLive: () => ({ result: [] }),
    finishLive: () => ({ result: [] }),
    endJob: () => ({ result: null }),
  };
  const workers: FakeWorker[] = [];

  class FakeWorker extends EventTarget {
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;
    onmessageerror: ((event: Event) => void) | null = null;
    messages: { method: string; args?: unknown }[] = [];
    terminated = false;
    turn = Promise.resolve();

    constructor() {
      super();
      workers.push(this);
    }

    postMessage(
      message: { method: string; args?: unknown },
      transfer?: Transferable[] | StructuredSerializeOptions,
    ) {
      const options = Array.isArray(transfer) ? { transfer } : transfer;
      const sent = structuredClone(message, options);
      this.messages.push(sent);
      this.turn = this.turn.then(async () => {
        const script = replies[sent.method];
        if (!script) throw new Error(`unknown method ${sent.method}`);
        const data = await script();
        if (this.terminated) return;
        const event = new MessageEvent("message", { data });
        this.onmessage?.(event);
        this.dispatchEvent(event);
      });
    }

    fail() {
      const event = Object.assign(new Event("error"), { message: "boom" });
      this.onerror?.(event);
      this.dispatchEvent(event);
    }

    terminate() {
      this.terminated = true;
    }
  }

  vi.stubGlobal("Worker", FakeWorker);

  const worker = () => at(workers, workers.length - 1);
  const methods = () => worker().messages.map(({ method }) => method);
  const posted = (method: string, times = 1) =>
    vi.waitFor(() =>
      expect(methods().filter((name) => name === method)).toHaveLength(times),
    );
  const hold = (method: string) => {
    const held: ReturnType<typeof deferred<Reply>>[] = [];
    replies[method] = () => {
      const reply = deferred<Reply>();
      held.push(reply);
      return reply.promise;
    };
    const release = async (index: number, reply: Reply) => {
      await vi.waitFor(() => at(held, index));
      at(held, index).resolve(reply);
    };
    return { release };
  };

  return { replies, workers, worker, methods, posted, hold };
}

export function installBrowser() {
  pinVadHash();
  return { ...installCaches(), ...installFetch(), ...installWorker() };
}

export async function readyProvider() {
  const browser = installBrowser();
  const provider = tinyASR({ model: custom });
  await provider.initialize({});
  return { ...browser, provider };
}
