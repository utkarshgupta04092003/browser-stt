import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  at,
  deferred,
  installBrowserAudio,
  readyAI,
  rejectsWith,
} from "./fakes";

let browser: ReturnType<typeof installBrowserAudio>;

beforeEach(() => {
  browser = installBrowserAudio();
});

async function recording(
  options: { signal?: AbortSignal; maxDurationMs?: number } = {},
) {
  const context = await readyAI();
  const started = context.speech.record(options);
  expect(context.speech.state).toBe("recording");
  const handle = await started;
  handle.result.catch(() => {});
  return { ...context, handle, session: at(context.sessions, 0) };
}

describe("speech.record", () => {
  it("on stop, pushes the flushed audio and resampler tail before finishing", async () => {
    const { speech, handle, session } = await recording();
    browser.port().emit(new Float32Array(1000));

    const stopped = handle.stop();
    await vi.waitFor(() =>
      expect(browser.port().sent.length).toBeGreaterThan(0),
    );
    expect(speech.state).toBe("transcribing");
    expect(session.finish).not.toHaveBeenCalled();
    browser.port().emit(new Float32Array(500));
    browser.port().emit("flushed");
    await vi.waitFor(() => expect(session.finish).toHaveBeenCalled());
    expect(session.samplesAtFinish).toBe(500);
    session.finished.resolve({ text: "spoken" });

    await expect(stopped).resolves.toMatchObject({
      text: "spoken",
      language: "en",
    });
    await expect(handle.result).resolves.toMatchObject({ text: "spoken" });
    expect(speech.state).toBe("ready");
    await browser.expectReleased();
  });

  it("stops by itself on reaching maxDurationMs", async () => {
    const { speech, handle, session } = await recording({ maxDurationMs: 100 });
    session.finished.resolve({ text: "capped" });
    browser.port().onPost = () =>
      queueMicrotask(() => browser.port().emit("flushed"));

    browser.port().emit(new Float32Array(9600));

    await expect(handle.result).resolves.toMatchObject({ text: "capped" });
    expect(speech.state).toBe("ready");
    await browser.expectReleased();
  });

  it.each(["cancel", "signal", "dispose"] as const)(
    "ends as cancelled through %s",
    async (how) => {
      const controller = new AbortController();
      const { ai, speech, provider, handle, session } = await recording({
        signal: controller.signal,
      });

      if (how === "cancel") await handle.cancel();
      if (how === "signal") controller.abort();
      if (how === "dispose") await ai.dispose();

      await rejectsWith(handle.result, "cancelled");
      expect(session.cancel).toHaveBeenCalled();
      expect(session.finish).not.toHaveBeenCalled();
      await browser.expectReleased();
      await vi.waitFor(() =>
        expect(speech.state).toBe(how === "dispose" ? "disposed" : "ready"),
      );
      expect(provider.dispose).toHaveBeenCalledTimes(how === "dispose" ? 1 : 0);
    },
  );

  it("fails the recording when the live session reports an error", async () => {
    const { speech, handle, session } = await recording();
    const cause = new Error("boom");

    session.options.onError(cause);

    await expect(handle.result).rejects.toMatchObject({
      code: "inference-failed",
      cause,
    });
    expect(session.cancel).toHaveBeenCalled();
    expect(speech.state).toBe("ready");
    await browser.expectReleased();
  });

  it("fails with microphone-unavailable when a track ends", async () => {
    const { speech, handle, session } = await recording();

    at(browser.tracks, 0).end();

    await rejectsWith(handle.result, "microphone-unavailable");
    expect(session.cancel).toHaveBeenCalled();
    expect(speech.state).toBe("ready");
    await browser.expectReleased();
  });

  it("cancels while the session is still finishing", async () => {
    const { speech, handle, session } = await recording();

    handle.stop().catch(() => {});
    await vi.waitFor(() =>
      expect(browser.port().sent.length).toBeGreaterThan(0),
    );
    browser.port().emit("flushed");
    await vi.waitFor(() => expect(session.finish).toHaveBeenCalled());
    await handle.cancel();

    await rejectsWith(handle.result, "cancelled");
    expect(session.cancel).toHaveBeenCalled();
    expect(speech.state).toBe("ready");
  });

  it.each([
    ["NotAllowedError", "microphone-denied"],
    ["NotFoundError", "microphone-unavailable"],
  ])("maps %s to %s", async (name, code) => {
    const { speech } = await readyAI();
    browser.getUserMedia.mockRejectedValueOnce(new DOMException("no", name));

    await rejectsWith(speech.record(), code);
    expect(speech.state).toBe("ready");
  });

  it("reports unsupported-browser without mediaDevices", async () => {
    const { speech } = await readyAI();
    vi.stubGlobal("navigator", {});

    await rejectsWith(speech.record(), "unsupported-browser");
    expect(speech.state).toBe("ready");
  });

  it("rejects a provider without live support and a bad maxDurationMs", async () => {
    const offline = await readyAI({ live: false });
    await rejectsWith(offline.speech.record(), "invalid-argument");
    expect(offline.speech.state).toBe("ready");

    const { speech } = await readyAI();
    await rejectsWith(speech.record({ maxDurationMs: -1 }), "invalid-argument");
    expect(speech.state).toBe("ready");
    expect(browser.getUserMedia).not.toHaveBeenCalled();
  });

  it.each(["signal", "dispose"] as const)(
    "cancels through %s during the permission prompt and stops the late stream",
    async (how) => {
      const { ai, speech } = await readyAI();
      const permission = deferred<typeof browser.stream>();
      browser.getUserMedia.mockReturnValueOnce(permission.promise);
      const controller = new AbortController();
      const started = speech.record({ signal: controller.signal });
      started.catch(() => {});
      await vi.waitFor(() => expect(browser.getUserMedia).toHaveBeenCalled());

      const disposed = how === "dispose" ? ai.dispose() : undefined;
      if (how === "signal") controller.abort();

      await rejectsWith(started, "cancelled");
      permission.resolve(browser.stream);
      await vi.waitFor(() => {
        for (const track of browser.tracks)
          expect(track.stop).toHaveBeenCalled();
      });
      await disposed;
      expect(speech.state).toBe(how === "dispose" ? "disposed" : "ready");
    },
  );
});
