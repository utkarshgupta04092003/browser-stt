import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveEvent, SpeechProvider, Word } from "@browser-stt/core";
import { tinyASR } from "../src/index";
import {
  custom,
  installBrowser,
  inTurn,
  MODEL_URL,
  readyProvider,
  rejectsWith,
  settle,
  VAD_KEY,
  word,
} from "./fakes";

type TranscribeOptions = Parameters<SpeechProvider["transcribe"]>[1];

const second = () => new Float32Array(16000);
const fatal = { recoverable: false };

const transcribe = (
  provider: SpeechProvider,
  options: Partial<TranscribeOptions> = {},
) => provider.transcribe(second(), { language: "en", ...options });

async function startLive(provider: SpeechProvider) {
  const events: LiveEvent[] = [];
  const onError = vi.fn();
  const session = await provider.startLive({
    language: "en",
    onEvent: (event) => events.push(event),
    onError,
  });
  const backlog = () =>
    events.flatMap((event) =>
      event.type === "backlog" ? [event.seconds] : [],
    );
  const heard = () => events.filter((event) => event.type !== "backlog");
  return { session, events, onError, backlog, heard };
}

describe("transcribe", () => {
  it("joins the words and reports each non-empty batch", async () => {
    const { provider, replies } = await readyProvider();
    const comma = { ...word(",", 2), join: true };
    replies.nextWords = inTurn([word("And"), word("so", 1)], [], [comma], null);
    const segments: Word[][] = [];

    const result = await transcribe(provider, {
      onSegment: (words) => segments.push(words),
    });

    expect(result).toEqual({
      text: "And so,",
      words: [word("And"), word("so", 1), comma],
    });
    expect(segments).toEqual([[word("And"), word("so", 1)], [comma]]);
  });

  it("rejects promptly on abort, ends the job and stays usable", async () => {
    const { provider, replies, posted, hold } = await readyProvider();
    const next = hold("nextWords");
    const abort = new AbortController();
    const running = transcribe(provider, { signal: abort.signal });
    await posted("nextWords");

    abort.abort();

    await rejectsWith(running, "cancelled");
    await posted("endJob");
    await next.release(0, { result: [word("stale")] });
    replies.nextWords = inTurn([word("again")], null);
    await expect(transcribe(provider)).resolves.toMatchObject({
      text: "again",
    });
  });
});

describe("live session", () => {
  it("maps engine events, tracks the backlog and finishes with the committed text", async () => {
    const { provider, methods, posted, hold } = await readyProvider();
    const push = hold("pushLive");
    const finish = hold("finishLive");
    const { session, onError, backlog, heard } = await startLive(provider);

    session.push(second());
    session.push(second());
    session.push(second());
    await posted("pushLive");
    expect(backlog()).toEqual([1, 2, 3]);

    const finishing = session.finish();
    session.push(second());
    await push.release(0, {
      result: [{ type: "partial", open: [word("A")], tail: [word("B")] }],
    });
    await push.release(1, {
      result: [
        { type: "commit", words: [word("A")] },
        { type: "replace", words: [word("ignored")] },
      ],
    });
    await push.release(2, { result: [{ type: "eou", at: 2.5, p: 0.9 }] });
    await finish.release(0, {
      result: [{ type: "commit", words: [word("B", 1)] }],
    });

    await expect(finishing).resolves.toEqual({
      text: "A B",
      words: [word("A"), word("B", 1)],
    });
    expect(heard()).toEqual([
      { type: "partial", words: [word("A"), word("B")] },
      { type: "commit", words: [word("A")] },
      { type: "endOfUtterance", at: 2.5, probability: 0.9 },
      { type: "commit", words: [word("B", 1)] },
    ]);
    expect(backlog()).toEqual([1, 2, 3, 2, 1, 0]);
    expect(onError).not.toHaveBeenCalled();

    await session.cancel();
    expect(methods().slice(methods().indexOf("startLive"))).toEqual([
      "startLive",
      "pushLive",
      "pushLive",
      "pushLive",
      "finishLive",
    ]);
  });

  it("cancels a pending finish and emits nothing afterwards", async () => {
    const { provider, posted, hold } = await readyProvider();
    const finish = hold("finishLive");
    const { session, events } = await startLive(provider);
    const finishing = session.finish();
    await posted("finishLive");

    let cancelled = false;
    const cancelling = session.cancel().then(() => {
      cancelled = true;
    });

    await rejectsWith(finishing, "cancelled");
    await posted("endJob");
    expect(cancelled).toBe(false);
    await finish.release(0, {
      result: [{ type: "commit", words: [word("late")] }],
    });
    await cancelling;
    await expect(session.cancel()).resolves.toBeUndefined();
    expect(events).toEqual([]);
  });
});

describe("crash", () => {
  type Browser = Awaited<ReturnType<typeof readyProvider>>;

  it.each([
    [
      "a crashed reply",
      async ({ replies }: Browser) => {
        replies.nextWords = () => ({ crashed: "unreachable" });
      },
      async () => {},
    ],
    [
      "a worker error event",
      async ({ hold }: Browser) => {
        hold("nextWords");
      },
      async ({ posted, worker }: Browser) => {
        await posted("nextWords");
        worker().fail();
      },
    ],
  ])(
    "from %s rejects until initialize makes a new worker",
    async (_name, arrange, crash) => {
      const browser = await readyProvider();
      const { provider, replies, workers } = browser;
      await arrange(browser);

      const running = transcribe(provider);
      const failed = rejectsWith(running, "inference-failed", fatal);
      await crash(browser);

      await failed;
      expect(workers[0]?.terminated).toBe(true);
      await rejectsWith(transcribe(provider), "inference-failed", fatal);

      replies.nextWords = inTurn([word("back")], null);
      await provider.initialize({});
      expect(workers).toHaveLength(2);
      await expect(transcribe(provider)).resolves.toMatchObject({
        text: "back",
      });
    },
  );

  it("in the middle of a live session calls onError once", async () => {
    const { provider, replies } = await readyProvider();
    replies.pushLive = () => ({ crashed: "unreachable" });
    const { session, onError } = await startLive(provider);

    session.push(second());
    session.push(second());
    session.push(second());

    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    await rejectsWith(session.finish(), "inference-failed", fatal);
    await expect(session.cancel()).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toMatchObject({
      code: "inference-failed",
      ...fatal,
    });
  });

  it("while finish is pending rejects finish instead of calling onError", async () => {
    const { provider, posted, worker, hold } = await readyProvider();
    hold("finishLive");
    const { session, onError } = await startLive(provider);
    const finishing = session.finish();
    const failed = rejectsWith(finishing, "inference-failed", fatal);
    await posted("finishLive");

    worker().fail();

    await failed;
    await rejectsWith(session.finish(), "inference-failed", fatal);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe("silent worker", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is terminated after 120 s and replaced on the next initialize", async () => {
    const { provider, replies, workers, posted, hold } = await readyProvider();
    hold("nextWords");
    const abort = new AbortController();
    const running = transcribe(provider, { signal: abort.signal });
    await posted("nextWords");
    abort.abort();
    await rejectsWith(running, "cancelled");

    vi.advanceTimersByTime(60_000);
    const failed = rejectsWith(transcribe(provider), "inference-failed", {
      ...fatal,
      message: "The engine worker stopped responding.",
    });
    vi.advanceTimersByTime(50_000);
    expect(workers[0]?.terminated).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(workers[0]?.terminated).toBe(true);
    await failed;

    replies.nextWords = inTurn([word("again")], null);
    await provider.initialize({});
    expect(workers).toHaveLength(2);
    await expect(transcribe(provider)).resolves.toMatchObject({
      text: "again",
    });
  });

  it("is not assumed while each message is answered within 120 s", async () => {
    const { provider, posted, hold } = await readyProvider();
    const push = hold("pushLive");
    const { session, onError } = await startLive(provider);
    session.push(second());
    session.push(second());
    const finishing = session.finish();

    await posted("pushLive");
    vi.advanceTimersByTime(110_000);
    await push.release(0, { result: [] });
    await posted("pushLive", 2);
    vi.advanceTimersByTime(110_000);
    await push.release(1, { result: [] });

    await expect(finishing).resolves.toEqual({ text: "", words: [] });
    expect(onError).not.toHaveBeenCalled();
  });

  it("lets a pending cancel of a live session settle after 120 s", async () => {
    const { provider, worker, posted, hold } = await readyProvider();
    hold("pushLive");
    const { session } = await startLive(provider);
    session.push(second());
    await posted("pushLive");

    const settled = vi.fn();
    const cancelling = session.cancel().then(settled);
    vi.advanceTimersByTime(110_000);
    await settle();
    expect(settled).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);

    await cancelling;
    expect(worker().terminated).toBe(true);
  });
});

describe("error mapping", () => {
  it("drops only the cached recognizer when load rejects it", async () => {
    const { replies, stored, worker } = installBrowser();
    replies.load = () => ({ rejected: "bad model" });
    const provider = tinyASR({ model: custom });

    await rejectsWith(provider.initialize({}), "integrity-failed");

    expect(stored.has(MODEL_URL)).toBe(false);
    expect(stored.has(VAD_KEY)).toBe(true);
    expect(worker().terminated).toBe(true);
  });

  it("recovers from a crash during load on the next initialize", async () => {
    const { replies } = installBrowser();
    replies.load = () => ({ crashed: "trap" });
    const provider = tinyASR({ model: custom });

    await rejectsWith(provider.initialize({}), "wasm-init-failed");

    replies.load = () => ({ result: null });
    await expect(provider.initialize({})).resolves.toBeUndefined();
  });

  it("keeps the worker when it rejects a file", async () => {
    const { provider, replies, workers } = await readyProvider();
    replies.startFile = () => ({ rejected: "no" });

    await rejectsWith(transcribe(provider), "inference-failed", {
      recoverable: true,
    });

    replies.startFile = () => ({ result: null });
    replies.nextWords = inTurn([word("back")], null);
    await expect(transcribe(provider)).resolves.toMatchObject({
      text: "back",
    });
    expect(workers).toHaveLength(1);
  });

  it.each(["DecompressionStream", "TransformStream"])(
    "names a missing %s before fetching",
    async (feature) => {
      const { requested } = installBrowser();
      vi.stubGlobal(feature, undefined);
      const provider = tinyASR({ model: custom });

      await rejectsWith(provider.initialize({}), "unsupported-browser", {
        message: expect.stringContaining(feature),
      });
      expect(requested()).toEqual([]);
    },
  );

  it("rejects transcribe before initialize", async () => {
    const provider = tinyASR({ model: custom });

    await rejectsWith(transcribe(provider), "invalid-state");
  });
});

describe("dispose", () => {
  it("rejects the pending call and terminates the worker", async () => {
    const { provider, posted, worker, hold } = await readyProvider();
    hold("nextWords");
    const running = transcribe(provider);
    const rejected = rejectsWith(running, "cancelled");
    await posted("nextWords");

    await provider.dispose();

    await rejected;
    expect(worker().terminated).toBe(true);
    await expect(provider.dispose()).resolves.toBeUndefined();
  });
});
