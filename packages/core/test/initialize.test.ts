import { describe, expect, it, vi } from "vitest";
import { createBrowserSTT } from "../src/index";
import { at, fakeProvider, flushMicrotasks, rejectsWith } from "./fakes";

function setup() {
  const fake = fakeProvider();
  const { speech } = createBrowserSTT({ speech: fake.provider });
  const started = (count: number) =>
    vi.waitFor(() => expect(fake.initializations).toHaveLength(count));
  return { ...fake, speech, started };
}

describe("speech.initialize", () => {
  it("is initializing at once, follows the progress phases and ends ready", async () => {
    const { speech, initializations, started } = setup();
    const states: string[] = [];
    speech.subscribe((state) => states.push(state));
    const onProgress = vi.fn();
    expect(speech.state).toBe("idle");

    const initialized = speech.initialize({ onProgress });
    expect(speech.state).toBe("initializing");
    await started(1);
    const { options, done } = at(initializations, 0);
    const downloading = {
      phase: "downloading",
      loadedBytes: 1,
      totalBytes: 2,
    } as const;
    options.onProgress?.(downloading);
    expect(speech.state).toBe("downloading");
    options.onProgress?.({ phase: "initializing" });
    expect(speech.state).toBe("initializing");
    done.resolve();
    await initialized;

    expect(speech.state).toBe("ready");
    expect(states).toEqual([
      "initializing",
      "downloading",
      "initializing",
      "ready",
    ]);
    expect(onProgress).toHaveBeenCalledWith(downloading);
  });

  it("shares one provider run and lets one caller abort without affecting the others", async () => {
    const { speech, provider, initializations, started } = setup();
    const controller = new AbortController();
    const aborted = speech.initialize({ signal: controller.signal });
    const kept = speech.initialize();
    await started(1);

    controller.abort();
    await rejectsWith(aborted, "cancelled");
    expect(at(initializations, 0).options.signal?.aborted).toBe(false);

    at(initializations, 0).done.resolve();
    await kept;
    expect(speech.state).toBe("ready");
    expect(provider.initialize).toHaveBeenCalledTimes(1);
  });

  it("aborts the provider with the last waiter, and a new call reruns after it settles", async () => {
    const { speech, provider, initializations, started } = setup();
    const first = new AbortController();
    const second = new AbortController();
    const firstCall = speech.initialize({ signal: first.signal });
    const secondCall = speech.initialize({ signal: second.signal });
    await started(1);

    first.abort();
    second.abort();
    await rejectsWith(firstCall, "cancelled");
    await rejectsWith(secondCall, "cancelled");
    expect(at(initializations, 0).options.signal?.aborted).toBe(true);
    expect(speech.state).toBe("idle");

    const again = speech.initialize();
    await flushMicrotasks();
    expect(provider.initialize).toHaveBeenCalledTimes(1);
    at(initializations, 0).done.reject(
      new DOMException("aborted", "AbortError"),
    );
    await started(2);
    at(initializations, 1).done.resolve();
    await again;

    expect(speech.state).toBe("ready");
  });

  it("reports an unknown failure as wasm-init-failed and allows a retry", async () => {
    const { speech, initializations, started } = setup();
    const cause = new Error("boom");
    const failed = speech.initialize();
    await started(1);
    at(initializations, 0).done.reject(cause);

    await expect(failed).rejects.toMatchObject({
      code: "wasm-init-failed",
      cause,
    });
    expect(speech.state).toBe("error");

    const retried = speech.initialize();
    await started(2);
    at(initializations, 1).done.resolve();
    await retried;
    expect(speech.state).toBe("ready");
  });
});
