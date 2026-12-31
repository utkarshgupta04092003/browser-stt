import { describe, expect, it, vi } from "vitest";
import { FakePort, at } from "./fakes";

interface Processor {
  port: FakePort;
  process(inputs: Float32Array[][]): boolean;
}

describe("capture worklet", () => {
  it("posts averaged 2048-frame batches, then the partial batch and 'flushed' on request", async () => {
    const registerProcessor =
      vi.fn<(name: string, processor: new () => Processor) => void>();
    vi.stubGlobal("registerProcessor", registerProcessor);
    vi.stubGlobal(
      "AudioWorkletProcessor",
      class {
        port = new FakePort();
      },
    );
    vi.resetModules();
    await import("../src/capture-worklet");

    expect(registerProcessor).toHaveBeenCalledWith(
      "browser-stt-capture",
      expect.any(Function),
    );
    const [, CaptureProcessor] = at(registerProcessor.mock.calls, 0);
    const processor = new CaptureProcessor();
    const ramp = Float32Array.from({ length: 2048 + 128 }, (_, i) => i);
    const left = ramp.map((value) => value * 2);
    const right = new Float32Array(128);

    for (let offset = 0; offset < ramp.length; offset += 128) {
      expect(
        processor.process([[left.slice(offset, offset + 128), right]]),
      ).toBe(true);
    }
    expect(processor.port.sent).toEqual([ramp.slice(0, 2048)]);

    processor.port.emit("flush");

    expect(processor.port.sent).toEqual([
      ramp.slice(0, 2048),
      ramp.slice(2048),
      "flushed",
    ]);
  });
});
