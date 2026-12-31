declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

declare function registerProcessor(
  name: string,
  processor: new () => AudioWorkletProcessor,
): void;

const BATCH_FRAMES = 2048;

class CaptureProcessor extends AudioWorkletProcessor {
  #batch = new Float32Array(BATCH_FRAMES);
  #length = 0;

  constructor() {
    super();
    this.port.onmessage = () => {
      if (this.#length > 0) this.#postBatch();
      this.port.postMessage("flushed");
    };
  }

  process([channels = []]: Float32Array[][]): boolean {
    const frames = channels[0]?.length ?? 0;
    for (let frame = 0; frame < frames; frame++) {
      let sum = 0;
      for (const channel of channels) sum += channel[frame]!;
      this.#batch[this.#length++] = sum / channels.length;
      if (this.#length === BATCH_FRAMES) this.#postBatch();
    }
    return true;
  }

  #postBatch() {
    const samples = this.#batch.slice(0, this.#length);
    this.#length = 0;
    this.port.postMessage(samples, [samples.buffer]);
  }
}

registerProcessor("browser-stt-capture", CaptureProcessor);

export {};
