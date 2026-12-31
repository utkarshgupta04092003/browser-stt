import { beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserSTTError, createBrowserSTT } from "../src/index";
import type { Speech } from "../src/index";
import {
  FakeAudioBuffer,
  at,
  fakeProvider,
  flushMicrotasks,
  installBrowserAudio,
  readyAI,
  rejectsWith,
} from "./fakes";

const audio = () => ({
  samples: new Float32Array(16000).fill(0.5),
  sampleRate: 16000,
});

let browser: ReturnType<typeof installBrowserAudio>;

beforeEach(() => {
  browser = installBrowserAudio();
});

async function start(
  speech: Speech,
  transcriptions: ReturnType<typeof fakeProvider>["transcriptions"],
  ...args: Parameters<Speech["transcribe"]>
) {
  const index = transcriptions.length;
  const result = speech.transcribe(...args);
  result.catch(() => {});
  await vi.waitFor(() => expect(transcriptions.length).toBeGreaterThan(index));
  return { result, ...at(transcriptions, index) };
}

describe("speech.transcribe", () => {
  it("rejects with invalid-state before initialize and while busy", async () => {
    const idle = createBrowserSTT({ speech: fakeProvider().provider });
    const early = idle.speech.transcribe(audio());
    await rejectsWith(early, "invalid-state");
    await expect(early).rejects.toBeInstanceOf(BrowserSTTError);
    await rejectsWith(idle.speech.record(), "invalid-state");

    const { speech, transcriptions } = await readyAI();
    const running = await start(speech, transcriptions, audio());
    expect(speech.state).toBe("transcribing");
    await rejectsWith(speech.transcribe(audio()), "invalid-state");
    await rejectsWith(speech.record(), "invalid-state");

    running.done.resolve({ text: "done" });
    await running.result;
  });

  it("rejects transcribe and record with unsupported-browser without AbortSignal.any", async () => {
    const { speech } = await readyAI();
    const any = AbortSignal.any;
    Reflect.set(AbortSignal, "any", undefined);
    try {
      await rejectsWith(speech.transcribe(audio()), "unsupported-browser");
      expect(speech.state).toBe("ready");
      await rejectsWith(speech.record(), "unsupported-browser");
      expect(speech.state).toBe("ready");
    } finally {
      Reflect.set(AbortSignal, "any", any);
    }
  });

  it("hands the provider a private copy of the samples and returns a full result", async () => {
    const { speech, transcriptions } = await readyAI();
    const input = audio();

    const { result, pcm, options, done } = await start(
      speech,
      transcriptions,
      input,
      {
        language: "hi",
      },
    );
    expect(pcm).toEqual(input.samples);
    expect(pcm.buffer).not.toBe(input.samples.buffer);
    expect(options.language).toBe("hi");
    done.resolve({ text: "hello" });

    await expect(result).resolves.toMatchObject({
      text: "hello",
      language: "hi",
      audioDurationMs: 1000,
      processingDurationMs: expect.any(Number),
      provider: "fake",
      model: "fake-model",
    });
    expect(speech.state).toBe("ready");
  });

  it("averages the channels and resamples to the provider's rate", async () => {
    const { speech, transcriptions } = await readyAI();
    const input = new FakeAudioBuffer(
      [new Float32Array(4800).fill(0.8), new Float32Array(4800).fill(0.2)],
      48000,
    );

    const { result, pcm, done } = await start(
      speech,
      transcriptions,
      input as unknown as AudioBuffer,
    );
    done.resolve({ text: "" });
    await result;

    expect(pcm).toHaveLength(1600);
    expect(pcm[800]).toBeCloseTo(0.5, 2);
  });

  it.each([
    ["a Blob", () => new Blob([new Uint8Array(8)])],
    ["an ArrayBuffer", () => new ArrayBuffer(8)],
  ])(
    "decodes %s at the provider's rate and reports decode failure",
    async (_, file) => {
      const { speech, transcriptions } = await readyAI();

      const { result, pcm, done } = await start(speech, transcriptions, file());
      done.resolve({ text: "" });
      await result;
      expect(pcm).toHaveLength(1600);
      expect(browser.decode).toHaveBeenCalledWith(expect.anything(), 16000);

      browser.decode.mockRejectedValueOnce(
        new DOMException("bad", "EncodingError"),
      );
      await rejectsWith(speech.transcribe(file()), "unsupported-audio");
      expect(speech.state).toBe("ready");
    },
  );

  it("rejects bad input with invalid-argument without calling the provider", async () => {
    const { speech, provider } = await readyAI(
      {},
      { maxFileBytes: 4, maxDurationMs: 500 },
    );
    const short = { samples: new Float32Array(160), sampleRate: 16000 };
    const calls = [
      () => speech.transcribe(short, { language: "fr" }),
      () => speech.transcribe(audio()),
      () =>
        speech.transcribe({ samples: new Float32Array(0), sampleRate: 16000 }),
      () => speech.transcribe(new ArrayBuffer(5)),
      () => speech.transcribe(new Blob([new Uint8Array(5)])),
    ];
    for (const call of calls) {
      await rejectsWith(call(), "invalid-argument");
      expect(speech.state).toBe("ready");
    }
    expect(browser.decode).not.toHaveBeenCalled();

    const noDefault = await readyAI({ defaultLanguage: null });
    await rejectsWith(noDefault.speech.transcribe(audio()), "invalid-argument");

    expect(provider.transcribe).not.toHaveBeenCalled();
    expect(noDefault.provider.transcribe).not.toHaveBeenCalled();
  });

  it("waits for the provider to settle before rejecting a cancelled call", async () => {
    const { speech, transcriptions } = await readyAI();
    const controller = new AbortController();
    const { result, options, done } = await start(
      speech,
      transcriptions,
      audio(),
      {
        signal: controller.signal,
      },
    );
    const settled = vi.fn();
    result.then(settled, settled);

    controller.abort();
    await flushMicrotasks();
    expect(options.signal?.aborted).toBe(true);
    expect(settled).not.toHaveBeenCalled();

    done.resolve({ text: "too late" });
    await rejectsWith(result, "cancelled");
    expect(speech.state).toBe("ready");
  });

  it("wraps provider failures and passes BrowserSTTError through unchanged", async () => {
    const { speech, transcriptions } = await readyAI();
    const cause = new Error("boom");
    const unknown = await start(speech, transcriptions, audio());
    unknown.done.reject(cause);
    await expect(unknown.result).rejects.toMatchObject({
      code: "inference-failed",
      cause,
    });
    expect(speech.state).toBe("ready");

    const own = new BrowserSTTError("unsupported-audio", "own");
    const known = await start(speech, transcriptions, audio());
    known.done.reject(own);
    await expect(known.result).rejects.toBe(own);
    expect(speech.state).toBe("ready");
  });

  it("enters error on an unrecoverable failure until initialize succeeds again", async () => {
    const { speech, transcriptions, initializations } = await readyAI();
    const { result, done } = await start(speech, transcriptions, audio());
    done.reject(
      new BrowserSTTError("inference-failed", "dead", { recoverable: false }),
    );
    await rejectsWith(result, "inference-failed");
    expect(speech.state).toBe("error");

    const recovered = speech.initialize();
    await vi.waitFor(() => expect(initializations).toHaveLength(2));
    at(initializations, 1).done.resolve();
    await recovered;
    expect(speech.state).toBe("ready");
  });
});

describe("dispose", () => {
  it("cancels pending work, then disposes the provider exactly once", async () => {
    const { ai, speech, provider, transcriptions } = await readyAI();
    const { result, done } = await start(speech, transcriptions, audio());

    const disposed = ai.dispose();
    const disposedAgain = ai.dispose();
    expect(speech.state).toBe("disposed");
    await flushMicrotasks();
    expect(provider.dispose).not.toHaveBeenCalled();

    done.resolve({ text: "too late" });
    await rejectsWith(result, "cancelled");
    await disposed;
    await disposedAgain;
    await ai.dispose();

    expect(provider.dispose).toHaveBeenCalledTimes(1);
    expect(speech.state).toBe("disposed");
    await rejectsWith(speech.initialize(), "invalid-state");
    await rejectsWith(speech.transcribe(audio()), "invalid-state");
    await rejectsWith(speech.record(), "invalid-state");
  });
});
