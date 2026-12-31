import { prepareAudio } from "./audio";
import {
  cancelledError,
  BrowserSTTError,
  raceAbort,
  toBrowserSTTError,
} from "./errors";
import { createDeferred, runRecording } from "./recording";
import type {
  AudioInput,
  InitializeOptions,
  LoadProgress,
  BrowserSTT,
  BrowserSTTOptions,
  ProviderTranscript,
  Recording,
  RecordOptions,
  SpeechState,
  TranscribeOptions,
  TranscriptionResult,
} from "./types";

const DEFAULT_MAX_FILE_BYTES = 100 * 1024 * 1024;
const DEFAULT_MAX_DURATION_MS = 60 * 60 * 1000;

interface InitializeRun {
  controller: AbortController;
  callers: Set<(progress: LoadProgress) => void>;
  settled: Promise<void>;
}

function callUser<Args extends unknown[]>(
  callback: ((...args: Args) => void) | undefined,
  ...args: Args
) {
  try {
    callback?.(...args);
  } catch (error) {
    queueMicrotask(() => {
      throw error;
    });
  }
}

function isEngineDead(error: unknown): boolean {
  return (
    error instanceof BrowserSTTError &&
    error.code === "inference-failed" &&
    !error.recoverable
  );
}

export function createBrowserSTT({
  speech: provider,
  limits: {
    maxFileBytes = DEFAULT_MAX_FILE_BYTES,
    maxDurationMs = DEFAULT_MAX_DURATION_MS,
  } = {},
}: BrowserSTTOptions): BrowserSTT {
  const listeners = new Set<(state: SpeechState) => void>();
  const disposal = new AbortController();
  let state: SpeechState = "idle";
  let run: InitializeRun | undefined;
  let activeJob: Promise<unknown> | undefined;
  let disposing: Promise<void> | undefined;

  const setState = (next: SpeechState) => {
    if (state === next || state === "disposed") return;
    state = next;
    for (const listener of [...listeners]) callUser(listener, state);
  };

  const subscribe = (listener: (state: SpeechState) => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const startRun = (): InitializeRun => {
    const previous = run;
    const controller = new AbortController();
    const { signal } = controller;
    const callers: InitializeRun["callers"] = new Set();

    const onProgress = (progress: LoadProgress) => {
      if (signal.aborted || run !== current) return;
      setState(progress.phase);
      for (const caller of [...callers]) caller(progress);
    };
    const settle = (next: SpeechState) => {
      if (run === current) run = undefined;
      if (!signal.aborted) setState(next);
    };
    const load = async () => {
      await previous?.settled.catch(() => {});
      try {
        signal.throwIfAborted();
        await provider.initialize({ signal, onProgress });
        signal.throwIfAborted();
      } catch (error) {
        const failure = toBrowserSTTError(error, "wasm-init-failed", signal);
        settle("error");
        throw failure;
      }
      settle("ready");
    };

    const current: InitializeRun = { controller, callers, settled: load() };
    run = current;
    setState("initializing");
    return current;
  };

  const initialize = async ({
    onProgress,
    signal,
  }: InitializeOptions = {}): Promise<void> => {
    if (state === "disposed") {
      throw new BrowserSTTError("invalid-state", "This instance is disposed.");
    }
    if (["ready", "recording", "transcribing"].includes(state)) return;
    if (signal?.aborted) throw cancelledError(signal);

    const current = run && !run.controller.signal.aborted ? run : startRun();
    const caller = (progress: LoadProgress) => callUser(onProgress, progress);
    current.callers.add(caller);
    try {
      await raceAbort(current.settled, signal);
    } finally {
      current.callers.delete(caller);
      if (current.callers.size === 0 && run === current) {
        current.controller.abort(signal?.reason);
        setState("idle");
      }
    }
  };

  const prepareJob = (options: TranscribeOptions | RecordOptions) => {
    if (state !== "ready") {
      throw new BrowserSTTError(
        "invalid-state",
        `Speech must be ready, but it is ${state}.`,
      );
    }
    if (options.signal?.aborted) throw cancelledError(options.signal);
    const capabilities = provider.capabilities();
    const language = options.language ?? provider.defaultLanguage;
    if (!language || !capabilities.languages.includes(language)) {
      throw new BrowserSTTError(
        "invalid-argument",
        language
          ? `The language "${language}" is not supported.`
          : "A language is required.",
      );
    }
    return { language, capabilities };
  };

  const createJobSignal = (...signals: (AbortSignal | undefined)[]) => {
    if (!AbortSignal.any) {
      throw new BrowserSTTError(
        "unsupported-browser",
        "This browser lacks AbortSignal.any.",
      );
    }
    return AbortSignal.any([
      disposal.signal,
      ...signals.filter((signal) => signal !== undefined),
    ]);
  };

  const runJob = async <T>(
    jobState: SpeechState,
    signal: AbortSignal,
    work: () => Promise<T>,
  ): Promise<T> => {
    let nextState: SpeechState = "ready";
    setState(jobState);
    try {
      signal.throwIfAborted();
      const result = await work();
      signal.throwIfAborted();
      return result;
    } catch (error) {
      if (isEngineDead(error)) nextState = "error";
      throw toBrowserSTTError(error, "inference-failed", signal);
    } finally {
      setState(nextState);
    }
  };

  const toResult = (
    { text, segments, words }: ProviderTranscript,
    language: string,
    audioDurationMs: number,
    processingDurationMs: number,
  ): TranscriptionResult => ({
    text,
    language,
    audioDurationMs,
    processingDurationMs,
    provider: provider.id,
    model: provider.model,
    ...(segments && { segments }),
    ...(words && { words }),
  });

  const transcribe = async (
    audio: AudioInput,
    options: TranscribeOptions = {},
  ): Promise<TranscriptionResult> => {
    const startedAt = performance.now();
    const { language, capabilities } = prepareJob(options);
    const { onSegment } = options;
    const signal = createJobSignal(options.signal);

    const job = runJob("transcribing", signal, async () => {
      const { pcm, durationMs } = await raceAbort(
        prepareAudio(audio, capabilities.sampleRate, {
          maxFileBytes,
          maxDurationMs,
        }),
        signal,
      );
      const transcript = await provider.transcribe(pcm, {
        language,
        signal,
        onSegment: onSegment && ((words) => callUser(onSegment, words)),
      });
      return toResult(
        transcript,
        language,
        durationMs,
        performance.now() - startedAt,
      );
    });
    activeJob = job;
    return job;
  };

  const record = async (options: RecordOptions = {}): Promise<Recording> => {
    const { language, capabilities } = prepareJob(options);
    if (!capabilities.live) {
      throw new BrowserSTTError(
        "invalid-argument",
        "The provider does not support live recording.",
      );
    }
    if (
      options.maxDurationMs !== undefined &&
      !(Number.isFinite(options.maxDurationMs) && options.maxDurationMs > 0)
    ) {
      throw new BrowserSTTError(
        "invalid-argument",
        "maxDurationMs must be a positive, finite number.",
      );
    }

    const cancellation = new AbortController();
    const signal = createJobSignal(cancellation.signal, options.signal);
    const started = createDeferred<void>();
    const stopRequest = createDeferred<void>();

    const result = runJob("recording", signal, async () => {
      const outcome = await runRecording({
        provider,
        language,
        signal,
        maxDurationMs: options.maxDurationMs ?? maxDurationMs,
        stopRequest,
        onStarted: () => started.resolve(),
        onFinishing: () => setState("transcribing"),
        onEvent: (event) => callUser(options.onEvent, event),
        onLevel: (level) => callUser(options.onLevel, level),
      });
      return toResult(
        outcome.transcript,
        language,
        outcome.audioDurationMs,
        outcome.processingDurationMs,
      );
    });
    activeJob = result;
    result.catch(() => {});
    await Promise.race([started.promise, result]);

    return {
      result,
      stop: () => {
        stopRequest.resolve();
        return result;
      },
      cancel: async () => {
        cancellation.abort();
        await result.catch(() => {});
      },
    };
  };

  const tearDown = async () => {
    await Promise.allSettled([activeJob, run?.settled]);
    await provider.dispose();
    listeners.clear();
  };

  const dispose = (): Promise<void> => {
    if (disposing) return disposing;
    disposing = tearDown();
    setState("disposed");
    disposal.abort();
    run?.controller.abort();
    return disposing;
  };

  return {
    speech: {
      get state() {
        return state;
      },
      subscribe,
      capabilities: () => provider.capabilities(),
      initialize,
      transcribe,
      record,
    },
    dispose,
  };
}
