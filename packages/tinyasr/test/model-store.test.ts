import { describe, expect, it, vi } from "vitest";
import { deleteModel, isModelCached, tinyASR } from "../src/index";
import type { SpeechProvider } from "@browser-stt/core";
import {
  at,
  custom,
  deferred,
  installBrowser,
  MODEL,
  MODEL_URL,
  readyProvider,
  rejectsWith,
  serveFiles,
  settle,
  sha256,
  VAD,
  VAD_BYTES,
  VAD_KEY,
} from "./fakes";

type Progress = Parameters<
  NonNullable<Parameters<SpeechProvider["initialize"]>[0]["onProgress"]>
>[0];

const create = () => tinyASR({ model: custom });

async function progressOfInitialize() {
  const events: Progress[] = [];
  await create().initialize({ onProgress: (event) => events.push(event) });
  return events;
}

function expectProgressOver(events: Progress[], total: number) {
  expect(events.at(-1)).toEqual({ phase: "initializing" });
  const downloading = events.flatMap((event) =>
    event.phase === "downloading" ? [event] : [],
  );
  const loaded = downloading.map((event) => event.loadedBytes);
  expect(loaded).toEqual([...loaded].sort((a, b) => a - b));
  for (const { totalBytes } of downloading) {
    if (totalBytes !== undefined) expect(totalBytes).toBe(total);
  }
  expect(downloading.at(-1)).toMatchObject({
    loadedBytes: total,
    totalBytes: total,
  });
}

describe("model cache", () => {
  it("stores the downloaded bytes and fetches nothing the next time", async () => {
    const { stored, fetch } = await readyProvider();

    expect([...stored.keys()].sort()).toEqual([VAD_KEY, MODEL_URL].sort());
    expect(stored.get(MODEL_URL)?.bytes).toEqual(MODEL);
    expect(stored.get(MODEL_URL)?.headers).toContainEqual([
      "x-sha256",
      await sha256(MODEL),
    ]);

    fetch.mockClear();
    await create().initialize({});

    expect(fetch).not.toHaveBeenCalled();
  });

  it("deletes a corrupt entry and downloads it again", async () => {
    const { stored, cache, fetch, requested } = await readyProvider();
    stored.get(MODEL_URL)!.bytes[0] = 9;
    fetch.mockClear();

    await create().initialize({});

    expect(cache.delete).toHaveBeenCalled();
    expect(requested()).toEqual([MODEL_URL]);
    expect(stored.get(MODEL_URL)?.bytes).toEqual(MODEL);
  });

  it.each([
    ["CacheStorage is missing", () => vi.stubGlobal("caches", undefined)],
    [
      "CacheStorage cannot be opened",
      () =>
        vi.stubGlobal("caches", {
          open: () => Promise.reject(new DOMException("no", "SecurityError")),
        }),
    ],
  ])("continues uncached when %s", async (_name, breakStorage) => {
    const { workers } = installBrowser();
    breakStorage();

    await create().initialize({});

    expect(workers).toHaveLength(1);
    await expect(isModelCached(custom)).resolves.toBe(false);
    await expect(deleteModel(custom)).resolves.toBeUndefined();
  });

  it("rejects insufficient-storage when the quota is exceeded", async () => {
    const { cache } = installBrowser();
    cache.put.mockRejectedValue(new DOMException("full", "QuotaExceededError"));

    await rejectsWith(create().initialize({}), "insufficient-storage");
  });

  it("reports and deletes the cached recognizer but keeps the VAD", async () => {
    const { stored } = installBrowser();
    await expect(isModelCached(custom)).resolves.toBe(false);
    await create().initialize({});
    await expect(isModelCached(custom)).resolves.toBe(true);

    await deleteModel(custom);

    await expect(isModelCached(custom)).resolves.toBe(false);
    expect([...stored.keys()]).toEqual([VAD_KEY]);
  });
});

describe("download", () => {
  it("rejects integrity-failed and stores nothing for the file", async () => {
    const { stored, methods, workers } = installBrowser();
    const model = { ...custom, sha256: "0".repeat(64) };

    await rejectsWith(tinyASR({ model }).initialize({}), "integrity-failed");

    expect(stored.has(MODEL_URL)).toBe(false);
    expect(workers.length > 0 ? methods() : []).not.toContain("load");
  });

  it.each([
    [
      "the connection drops",
      () => {
        let sent = false;
        return new Response(
          new ReadableStream({
            pull(controller) {
              if (sent) controller.error(new TypeError("network"));
              else controller.enqueue(MODEL.slice(0, 100));
              sent = true;
            },
          }),
        );
      },
    ],
    ["the server says no", () => new Response("no", { status: 500 })],
  ])("rejects download-failed when %s", async (_name, broken) => {
    const { stored, respond } = installBrowser();
    respond.mockImplementation(async (url) =>
      url === MODEL_URL ? broken() : serveFiles(url),
    );

    await rejectsWith(create().initialize({}), "download-failed");

    expect(stored.has(MODEL_URL)).toBe(false);
  });

  it("shares one fetch, which one caller's abort does not break", async () => {
    const { respond, fetch, requested } = installBrowser();
    const gate = deferred<void>();
    respond.mockImplementation(async (url) => {
      await gate.promise;
      return serveFiles(url);
    });
    const abort = new AbortController();

    const aborted = create().initialize({ signal: abort.signal });
    const other = create().initialize({});
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await settle();
    abort.abort();

    await rejectsWith(aborted, "cancelled");
    expect(at(fetch.mock.calls, 0)[1]?.signal?.aborted).toBe(false);
    gate.resolve();
    await other;
    expect(requested()).toEqual([VAD_KEY, MODEL_URL]);
  });

  it("aborts the fetch when its last caller leaves", async () => {
    const { respond, fetch, requested } = installBrowser();
    respond.mockImplementation(() => new Promise<Response>(() => {}));
    const abort = new AbortController();

    const aborted = create().initialize({ signal: abort.signal });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    abort.abort();

    await rejectsWith(aborted, "cancelled");
    expect(at(fetch.mock.calls, 0)[1]?.signal?.aborted).toBe(true);
    respond.mockImplementation(async (url) => serveFiles(url));
    await create().initialize({});
    expect(requested()).toEqual([VAD_KEY, VAD_KEY, MODEL_URL]);
  });

  it("reports bytes over all missing files with their total", async () => {
    installBrowser();

    expectProgressOver(await progressOfInitialize(), VAD_BYTES + MODEL.length);
  });

  it("leaves cached files out of the progress", async () => {
    const { stored } = installBrowser();
    stored.set(VAD_KEY, {
      bytes: VAD,
      headers: [["x-sha256", "unused"]],
    });

    expectProgressOver(await progressOfInitialize(), MODEL.length);
  });

  it.each(["https://mirror.test/models", "https://mirror.test/models/"])(
    "fetches from %s and caches under the canonical key",
    async (baseUrl) => {
      const { stored, requested } = installBrowser();

      await tinyASR({ model: custom, baseUrl }).initialize({});

      expect(requested()).toEqual([
        "https://mirror.test/models/silero_vad.onnx.gz",
        MODEL_URL,
      ]);
      expect(stored.has(VAD_KEY)).toBe(true);
    },
  );
});
