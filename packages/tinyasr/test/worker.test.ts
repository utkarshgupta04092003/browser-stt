import { expect, it, vi } from "vitest";
import type { Reply } from "../src/worker";

it("crashes the load with the name and status of a missing wasm file", async () => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  const post = vi.fn<(reply: Reply) => void>();
  vi.stubGlobal("postMessage", post);
  await import("../src/worker");
  const send = globalThis.onmessage as (event: MessageEvent) => void;

  send(
    new MessageEvent("message", {
      data: {
        method: "load",
        args: { recognizer: new ArrayBuffer(0), vad: new ArrayBuffer(0) },
      },
    }),
  );

  await vi.waitFor(() => expect(post).toHaveBeenCalled());
  const reply = post.mock.calls[0]?.[0];
  expect(reply).toEqual({ crashed: expect.stringContaining("tinyasr.wasm") });
  expect(reply).toEqual({
    crashed: expect.stringContaining("HTTP status 404"),
  });
});
