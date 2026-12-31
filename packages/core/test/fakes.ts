import { expect, vi } from "vitest";
import { createBrowserSTT } from "../src/index";
import type { SpeechProvider } from "../src/index";

type InitializeOptions = Parameters<SpeechProvider["initialize"]>[0];
type TranscribeOptions = Parameters<SpeechProvider["transcribe"]>[1];
type LiveOptions = Parameters<SpeechProvider["startLive"]>[0];
type Output = Awaited<ReturnType<SpeechProvider["transcribe"]>>;
type Limits = Parameters<typeof createBrowserSTT>[0]["limits"];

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

export async function flushMicrotasks() {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
}

export function rejectsWith(promise: Promise<unknown>, code: string) {
  return expect(promise).rejects.toMatchObject({ code });
}

function fakeSession(options: LiveOptions) {
  const pushed: Float32Array[] = [];
  const finished = deferred<Output>();
  const samplesPushed = () =>
    pushed.reduce((total, pcm) => total + pcm.length, 0);
  const session = {
    options,
    pushed,
    finished,
    samplesPushed,
    samplesAtFinish: -1,
    push: vi.fn((pcm: Float32Array) => {
      pushed.push(pcm.slice());
    }),
    finish: vi.fn(() => {
      session.samplesAtFinish = samplesPushed();
      return finished.promise;
    }),
    cancel: vi.fn(async () => {}),
  };
  return session;
}

export function fakeProvider({
  live = true,
  defaultLanguage = "en" as string | null,
} = {}) {
  const initializations: {
    options: InitializeOptions;
    done: ReturnType<typeof deferred<void>>;
  }[] = [];
  const transcriptions: {
    pcm: Float32Array;
    options: TranscribeOptions;
    done: ReturnType<typeof deferred<Output>>;
  }[] = [];
  const sessions: ReturnType<typeof fakeSession>[] = [];
  const provider = {
    id: "fake",
    model: "fake-model",
    ...(defaultLanguage === null ? {} : { defaultLanguage }),
    initialize: vi.fn((options: InitializeOptions) => {
      const done = deferred<void>();
      initializations.push({ options, done });
      return done.promise;
    }),
    capabilities: () => ({
      languages: ["en", "hi"],
      live,
      wordTimestamps: false,
      sampleRate: 16000,
    }),
    transcribe: vi.fn((pcm: Float32Array, options: TranscribeOptions) => {
      const done = deferred<Output>();
      transcriptions.push({ pcm, options, done });
      return done.promise;
    }),
    startLive: vi.fn(async (options: LiveOptions) => {
      const session = fakeSession(options);
      sessions.push(session);
      return session;
    }),
    dispose: vi.fn(async () => {}),
  } satisfies SpeechProvider;
  return { provider, initializations, transcriptions, sessions };
}

export async function readyAI(
  options: Parameters<typeof fakeProvider>[0] = {},
  limits?: Limits,
) {
  const fake = fakeProvider(options);
  const ai = createBrowserSTT({
    speech: fake.provider,
    ...(limits ? { limits } : {}),
  });
  const initialized = ai.speech.initialize();
  await vi.waitFor(() => expect(fake.initializations).toHaveLength(1));
  at(fake.initializations, 0).done.resolve();
  await initialized;
  return { ...fake, ai, speech: ai.speech };
}

export class FakePort extends EventTarget {
  onmessage: ((event: MessageEvent) => void) | null = null;
  sent: unknown[] = [];
  onPost: (() => void) | undefined;

  postMessage(
    message: unknown,
    transfer?: Transferable[] | StructuredSerializeOptions,
  ) {
    const options = Array.isArray(transfer) ? { transfer } : transfer;
    this.sent.push(structuredClone(message, options));
    this.onPost?.();
  }

  emit(data: unknown) {
    const event = new MessageEvent("message", { data });
    this.onmessage?.(event);
    this.dispatchEvent(event);
  }

  start() {}
  close() {}
}

export class FakeTrack extends EventTarget {
  kind = "audio";
  readyState = "live";
  onended: ((event: Event) => void) | null = null;
  stop = vi.fn(() => {
    this.readyState = "ended";
  });

  end() {
    this.readyState = "ended";
    const event = new Event("ended");
    this.onended?.(event);
    this.dispatchEvent(event);
  }
}

export class FakeAudioBuffer {
  channels: Float32Array[];
  sampleRate: number;

  constructor(channels: Float32Array[], sampleRate: number) {
    this.channels = channels;
    this.sampleRate = sampleRate;
  }

  get numberOfChannels() {
    return this.channels.length;
  }

  get length() {
    return at(this.channels, 0).length;
  }

  get duration() {
    return this.length / this.sampleRate;
  }

  getChannelData(channel: number) {
    return at(this.channels, channel);
  }

  copyFromChannel(destination: Float32Array, channel: number, offset = 0) {
    destination.set(
      at(this.channels, channel).subarray(offset, offset + destination.length),
    );
  }
}

export function installBrowserAudio({ sampleRate = 48000 } = {}) {
  const tracks = [new FakeTrack(), new FakeTrack()];
  const stream = { getTracks: () => tracks, getAudioTracks: () => tracks };
  const getUserMedia = vi.fn((): Promise<typeof stream> =>
    Promise.resolve(stream),
  );
  const contexts: FakeContext[] = [];
  const nodes: FakeNode[] = [];
  const decode = vi.fn(
    async (_bytes: ArrayBuffer, rate: number) =>
      new FakeAudioBuffer([new Float32Array(1600)], rate),
  );

  class FakeContext {
    sampleRate = sampleRate;
    state = "running";
    destination = {};
    audioWorklet = { addModule: vi.fn(async () => {}) };
    createMediaStreamSource = vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));
    resume = vi.fn(async () => {});
    close = vi.fn(async () => {
      this.state = "closed";
    });

    constructor() {
      contexts.push(this);
    }
  }

  class FakeNode {
    port = new FakePort();
    onprocessorerror: unknown = null;
    connect = vi.fn();
    disconnect = vi.fn();

    constructor() {
      nodes.push(this);
    }
  }

  class FakeOfflineContext {
    sampleRate: number;

    constructor(_channels: number, _length: number, rate: number) {
      this.sampleRate = rate;
    }

    decodeAudioData(bytes: ArrayBuffer) {
      return decode(bytes, this.sampleRate);
    }
  }

  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("AudioWorkletNode", FakeNode);
  vi.stubGlobal("OfflineAudioContext", FakeOfflineContext);
  vi.stubGlobal("AudioBuffer", FakeAudioBuffer);

  const expectReleased = () =>
    vi.waitFor(() => {
      for (const track of tracks) expect(track.stop).toHaveBeenCalled();
      expect(at(contexts, 0).close).toHaveBeenCalled();
    });

  return {
    tracks,
    stream,
    getUserMedia,
    contexts,
    decode,
    port: () => at(nodes, nodes.length - 1).port,
    expectReleased,
  };
}
