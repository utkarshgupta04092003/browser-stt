import { joinWords, BrowserSTTError } from "@browser-stt/core";
import type {
  LiveEvent,
  LiveSession,
  ProviderTranscript,
  SpeechProvider,
  Word,
} from "@browser-stt/core";
import { raceAbort } from "./abort";
import type { ResolvedModel } from "./catalogue";
import { startEngine } from "./engine";
import type { Engine } from "./engine";
import { deleteCached, loadFiles } from "./model-store";
import type { EngineEvent } from "./worker";

const SAMPLE_RATE = 16000;
const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8,
  0, 65, 0, 253, 15, 253, 98, 11,
]);

function requireBrowserFeatures() {
  const features = {
    "WebAssembly SIMD": globalThis.WebAssembly?.validate(SIMD_PROBE),
    Worker: globalThis.Worker,
    DecompressionStream: globalThis.DecompressionStream,
    TransformStream: globalThis.TransformStream,
    "crypto.subtle": globalThis.crypto?.subtle,
    "AbortSignal.any": globalThis.AbortSignal?.any,
  };
  const missing = Object.entries(features).flatMap(([name, feature]) =>
    feature ? [] : [name],
  );
  if (missing.length > 0) {
    throw new BrowserSTTError(
      "unsupported-browser",
      `This browser or page lacks ${missing.join(", ")}.`,
    );
  }
}

function toTranscript(words: Word[]): ProviderTranscript {
  return { text: joinWords(words), words };
}

async function startSession(
  engine: Engine,
  { language, onEvent, onError }: Parameters<SpeechProvider["startLive"]>[0],
): Promise<LiveSession> {
  await engine.call("startLive", { language });

  const cancellation = new AbortController();
  const { signal } = cancellation;
  const committed: Word[] = [];
  let queue = Promise.resolve();
  let waitingSamples = 0;
  let backlogSeconds = 0;
  let closed = false;
  let finished = false;
  let finishing: Promise<ProviderTranscript> | undefined;
  let cancelling: Promise<void> | undefined;

  const emit = (event: LiveEvent) => {
    if (!signal.aborted) onEvent(event);
  };

  const addWaitingSamples = (samples: number) => {
    waitingSamples += samples;
    const seconds = Math.floor(waitingSamples / SAMPLE_RATE);
    if (seconds === backlogSeconds) return;
    backlogSeconds = seconds;
    emit({ type: "backlog", seconds });
  };

  const handleEvents = (events: EngineEvent[]) => {
    for (const event of events) {
      if (event.type === "partial") {
        emit({ type: "partial", words: [...event.open, ...event.tail] });
      } else if (event.type === "commit") {
        committed.push(...event.words);
        emit({ type: "commit", words: event.words });
      } else if (event.type === "eou") {
        emit({ type: "endOfUtterance", at: event.at, probability: event.p });
      }
    }
  };

  const process = async (pcm: Float32Array) => {
    const samples = pcm.length;
    try {
      signal.throwIfAborted();
      handleEvents(
        await engine.call("pushLive", { pcm }, [pcm.buffer as ArrayBuffer]),
      );
      addWaitingSamples(-samples);
    } catch (error) {
      closed = true;
      if (!finishing && !signal.aborted) onError(error);
      throw error;
    }
  };

  const finishEngine = async () => {
    signal.throwIfAborted();
    handleEvents(await engine.call("finishLive"));
    finished = true;
    return toTranscript(committed);
  };

  return {
    push(pcm) {
      if (closed) return;
      queue = queue.then(() => process(pcm));
      queue.catch(() => {});
      addWaitingSamples(pcm.length);
    },
    finish() {
      closed = true;
      finishing ??= raceAbort(queue.then(finishEngine), signal);
      return finishing;
    },
    async cancel() {
      if (finished) return;
      closed = true;
      cancellation.abort();
      cancelling ??= engine.call("endJob").catch(() => {});
      await cancelling;
    },
  };
}

export function createProvider({
  name,
  languages,
  defaultLanguage,
  recognizer,
  vad,
}: ResolvedModel): SpeechProvider {
  let engine: Engine | undefined;
  let initialization: AbortController | undefined;

  const requireEngine = (): Engine => {
    if (!engine) {
      throw new BrowserSTTError(
        "invalid-state",
        "The provider is not initialized.",
      );
    }
    return engine;
  };

  return {
    id: "tinyasr",
    model: name,
    defaultLanguage,

    capabilities: () => ({
      languages: [...languages],
      live: true,
      wordTimestamps: true,
      sampleRate: SAMPLE_RATE,
    }),

    async initialize({ signal: callerSignal, onProgress }) {
      if (engine && !engine.failure) return;
      engine = undefined;
      requireBrowserFeatures();

      initialization = new AbortController();
      const signal = callerSignal
        ? AbortSignal.any([callerSignal, initialization.signal])
        : initialization.signal;
      const [vadContents, recognizerContents] = await loadFiles(
        [vad, recognizer],
        signal,
        onProgress,
      );
      onProgress?.({ phase: "initializing" });

      const loading = startEngine();
      try {
        await raceAbort(
          loading.call("load", {
            recognizer: recognizerContents,
            vad: vadContents,
          }),
          signal,
        );
      } catch (error) {
        const failure = error as BrowserSTTError;
        loading.terminate(failure);
        if (failure.code === "integrity-failed") {
          await deleteCached(recognizer).catch(() => {});
        }
        throw failure;
      }
      engine = loading;
    },

    async transcribe(pcm, { language, signal, onSegment }) {
      const running = requireEngine();
      const words: Word[] = [];
      try {
        await raceAbort(
          running.call("startFile", { pcm, language }, [
            pcm.buffer as ArrayBuffer,
          ]),
          signal,
        );
        let batch: Word[] | null;
        while ((batch = await raceAbort(running.call("nextWords"), signal))) {
          if (batch.length === 0) continue;
          words.push(...batch);
          onSegment?.(batch);
        }
      } catch (error) {
        running.call("endJob").catch(() => {});
        throw error;
      }
      return toTranscript(words);
    },

    startLive: async (options) => startSession(requireEngine(), options),

    async dispose() {
      initialization?.abort();
      engine?.terminate(
        new BrowserSTTError("cancelled", "The provider was disposed."),
      );
      engine = undefined;
    },
  };
}
