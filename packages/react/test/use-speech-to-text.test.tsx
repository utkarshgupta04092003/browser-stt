// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBrowserSTT, type BrowserSTT } from "../../core/src/index";
import {
  at,
  deferred,
  fakeProvider,
  installBrowserAudio,
  readyAI,
} from "../../core/test/fakes";
import { useSpeechToText } from "../src/index";

let browser: ReturnType<typeof installBrowserAudio>;

beforeEach(() => {
  browser = installBrowserAudio();
});

afterEach(cleanup);

const mount = (ai: BrowserSTT) => renderHook(() => useSpeechToText(ai));

type Hook = ReturnType<typeof mount>["result"];

const reaches = (hook: Hook, status: string) =>
  vi.waitFor(() => expect(hook.current.status).toBe(status));

async function start(hook: Hook) {
  act(() => hook.current.start());
  await reaches(hook, "recording");
}

function answerFlush() {
  const port = browser.port();
  port.onPost = () => queueMicrotask(() => port.emit("flushed"));
}

const words = (...texts: string[]) =>
  texts.map((text) => ({ text, start: 0, end: 1 }));

function holdPermission() {
  const permission = deferred<typeof browser.stream>();
  browser.getUserMedia.mockReturnValueOnce(permission.promise);
  return () => permission.resolve(browser.stream);
}

const expectTracksStopped = () =>
  vi.waitFor(() => {
    for (const track of browser.tracks) expect(track.stop).toHaveBeenCalled();
  });

describe("useSpeechToText", () => {
  it("loads on the first start, records, and settles on stop", async () => {
    const { provider, initializations, sessions } = fakeProvider();
    const ai = createBrowserSTT({ speech: provider });
    const { result } = mount(ai);

    expect(result.current).toMatchObject({
      status: "idle",
      transcript: "",
      partialTranscript: "",
      progress: null,
      error: null,
    });
    expect(provider.initialize).not.toHaveBeenCalled();
    expect(browser.getUserMedia).not.toHaveBeenCalled();

    act(() => {
      result.current.start();
      result.current.start();
    });
    await vi.waitFor(() => expect(initializations).toHaveLength(1));
    const progress = {
      phase: "downloading",
      loadedBytes: 1,
      totalBytes: 2,
    } as const;
    act(() => at(initializations, 0).options.onProgress?.(progress));
    await reaches(result, "downloading");
    expect(result.current.progress).toEqual(progress);
    expect(browser.getUserMedia).not.toHaveBeenCalled();

    at(initializations, 0).done.resolve();
    await reaches(result, "recording");
    expect(provider.initialize).toHaveBeenCalledTimes(1);
    expect(browser.getUserMedia).toHaveBeenCalledTimes(1);

    const session = at(sessions, 0);
    act(() => {
      session.options.onEvent({
        type: "commit",
        words: words("hello", "there"),
      });
      session.options.onEvent({ type: "partial", words: words("gen") });
      session.options.onEvent({ type: "partial", words: words("general") });
    });
    await vi.waitFor(() =>
      expect(result.current).toMatchObject({
        transcript: "hello there",
        partialTranscript: " general",
      }),
    );
    act(() =>
      session.options.onEvent({ type: "commit", words: words("general") }),
    );
    await vi.waitFor(() =>
      expect(result.current).toMatchObject({
        transcript: "hello there general",
        partialTranscript: "",
      }),
    );

    answerFlush();
    session.finished.resolve({ text: "Hello there, general." });
    act(() => {
      result.current.stop();
      result.current.stop();
    });
    await vi.waitFor(() =>
      expect(result.current).toMatchObject({
        status: "ready",
        transcript: "Hello there, general.",
        error: null,
      }),
    );
    expect(session.finish).toHaveBeenCalledTimes(1);
  });

  it("puts no space before joined words, across commits and partials", async () => {
    const { ai, sessions } = await readyAI();
    const { result } = mount(ai);
    await start(result);
    const session = at(sessions, 0);
    const joined = (text: string) =>
      words(text).map((word) => ({ ...word, join: true }));

    act(() => session.options.onEvent({ type: "commit", words: words("你") }));
    act(() => session.options.onEvent({ type: "commit", words: joined("好") }));
    await vi.waitFor(() => expect(result.current.transcript).toBe("你好"));

    act(() =>
      session.options.onEvent({ type: "partial", words: joined("吗") }),
    );
    await vi.waitFor(() =>
      expect(result.current).toMatchObject({
        transcript: "你好",
        partialTranscript: "吗",
      }),
    );
    act(() => session.options.onEvent({ type: "partial", words: words("OK") }));
    await vi.waitFor(() =>
      expect(result.current).toMatchObject({
        transcript: "你好",
        partialTranscript: " OK",
      }),
    );
  });

  it("settles the transcript when the recording stops by itself", async () => {
    const { ai, sessions } = await readyAI({}, { maxDurationMs: 100 });
    const onLevel = vi.fn();
    const { result } = renderHook(() => useSpeechToText(ai, { onLevel }));
    await start(result);

    answerFlush();
    at(sessions, 0).finished.resolve({ text: "capped" });
    act(() => browser.port().emit(new Float32Array(9600).fill(0.5)));

    await vi.waitFor(() =>
      expect(result.current).toMatchObject({
        status: "ready",
        transcript: "capped",
        error: null,
      }),
    );
    expect(onLevel).toHaveBeenCalledWith(0.5);
  });

  it("keeps committed text on a mid-recording failure and clears the error on the next start", async () => {
    const { ai, sessions } = await readyAI();
    const { result } = mount(ai);
    await start(result);
    const session = at(sessions, 0);

    act(() => {
      session.options.onEvent({ type: "commit", words: words("kept") });
      session.options.onError(new Error("boom"));
    });
    await vi.waitFor(() =>
      expect(result.current.error?.code).toBe("inference-failed"),
    );
    await reaches(result, "ready");
    expect(result.current.transcript).toBe("kept");

    await start(result);
    expect(result.current.error).toBeNull();
  });

  it("releases a microphone granted after unmount and starts no session", async () => {
    const consoleError = vi.spyOn(console, "error");
    const { ai, provider } = await readyAI();
    const grant = holdPermission();
    const { result, unmount } = mount(ai);
    act(() => result.current.start());
    await vi.waitFor(() => expect(browser.getUserMedia).toHaveBeenCalled());

    unmount();
    grant();

    await expectTracksStopped();
    await vi.waitFor(() => expect(ai.speech.state).toBe("ready"));
    expect(provider.startLive).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("cancels only its own work when hooks share one ai", async () => {
    const { provider, initializations, sessions } = fakeProvider();
    const ai = createBrowserSTT({ speech: provider });
    const leaving = mount(ai);
    const staying = mount(ai);
    const bystander = mount(ai);
    act(() => {
      leaving.result.current.start();
      staying.result.current.start();
    });
    await vi.waitFor(() => expect(initializations).toHaveLength(1));

    leaving.unmount();
    at(initializations, 0).done.resolve();

    await reaches(staying.result, "recording");
    await reaches(bystander.result, "busy");
    expect(at(initializations, 0).options.signal?.aborted).toBe(false);
    expect(staying.result.current.error).toBeNull();
    expect(browser.getUserMedia).toHaveBeenCalledTimes(1);
    expect(sessions).toHaveLength(1);
  });

  it("joins the preload when start follows initialize", async () => {
    const { provider, initializations } = fakeProvider();
    const ai = createBrowserSTT({ speech: provider });
    const { result } = mount(ai);
    act(() => result.current.initialize());
    await vi.waitFor(() => expect(initializations).toHaveLength(1));

    act(() => result.current.start());
    at(initializations, 0).done.resolve();

    await reaches(result, "recording");
    expect(provider.initialize).toHaveBeenCalledTimes(1);
    expect(at(initializations, 0).options.signal?.aborted).toBe(false);
  });

  it("records once and ends normally in Strict Mode", async () => {
    const { ai, provider, sessions } = await readyAI();
    const { result } = renderHook(() => useSpeechToText(ai), {
      wrapper: StrictMode,
    });
    await start(result);
    expect(browser.getUserMedia).toHaveBeenCalledTimes(1);
    expect(provider.startLive).toHaveBeenCalledTimes(1);

    answerFlush();
    at(sessions, 0).finished.resolve({ text: "strict" });
    act(() => result.current.stop());

    await vi.waitFor(() =>
      expect(result.current).toMatchObject({
        status: "ready",
        transcript: "strict",
        error: null,
      }),
    );
  });

  it("cancels the old session when ai changes and starts on the new one", async () => {
    const first = await readyAI();
    const second = await readyAI();
    const { result, rerender } = renderHook((ai) => useSpeechToText(ai), {
      initialProps: first.ai,
    });
    await start(result);

    rerender(second.ai);

    await vi.waitFor(() =>
      expect(at(first.sessions, 0).cancel).toHaveBeenCalled(),
    );
    await reaches(result, "ready");
    expect(result.current.error).toBeNull();
    await start(result);
    expect(second.sessions).toHaveLength(1);
    expect(result.current.error).toBeNull();
  });

  it("records again when started right after a reset", async () => {
    const { ai, sessions } = await readyAI();
    const { result } = mount(ai);
    await start(result);
    const first = at(sessions, 0);
    const cancelled = deferred<void>();
    first.cancel.mockReturnValueOnce(cancelled.promise);
    act(() => first.options.onEvent({ type: "commit", words: words("old") }));
    await vi.waitFor(() => expect(result.current.transcript).toBe("old"));

    act(() => {
      result.current.reset();
      result.current.start();
    });
    await vi.waitFor(() => expect(first.cancel).toHaveBeenCalled());
    expect(result.current.status).toBe("starting");
    cancelled.resolve();

    await vi.waitFor(() => expect(sessions).toHaveLength(2));
    await reaches(result, "recording");
    expect(result.current.error).toBeNull();
    expect(result.current.transcript).toBe("");
  });

  it("cancels without an error when stopped during the permission prompt", async () => {
    const { ai, provider } = await readyAI();
    const grant = holdPermission();
    const { result } = mount(ai);
    act(() => result.current.start());
    await vi.waitFor(() => expect(browser.getUserMedia).toHaveBeenCalled());

    act(() => result.current.stop());
    await reaches(result, "ready");
    grant();

    await expectTracksStopped();
    expect(result.current.error).toBeNull();
    expect(provider.startLive).not.toHaveBeenCalled();
  });
});
