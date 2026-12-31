import { openMicrophone } from "./microphone";
import { createResampler } from "./resample";
import type { LiveEvent, ProviderTranscript, SpeechProvider } from "./types";

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

export function createDeferred<T>(): Deferred<T> {
  let resolve!: Deferred<T>["resolve"];
  let reject!: Deferred<T>["reject"];
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

export interface RecordingOptions {
  provider: SpeechProvider;
  language: string;
  signal: AbortSignal;
  maxDurationMs: number;
  stopRequest: Deferred<void>;
  onStarted: () => void;
  onFinishing: () => void;
  onEvent: (event: LiveEvent) => void;
  onLevel: (level: number) => void;
}

export interface RecordingOutcome {
  transcript: ProviderTranscript;
  audioDurationMs: number;
  processingDurationMs: number;
}

function rootMeanSquare(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

export async function runRecording({
  provider,
  language,
  signal,
  maxDurationMs,
  stopRequest,
  onStarted,
  onFinishing,
  onEvent,
  onLevel,
}: RecordingOptions): Promise<RecordingOutcome> {
  const interruption = createDeferred<never>();
  interruption.promise.catch(() => {});
  signal.addEventListener("abort", () => interruption.reject(signal.reason), {
    once: true,
  });
  const unlessInterrupted = <T>(promise: Promise<T>) =>
    Promise.race([interruption.promise, promise]);

  let receive: (samples: Float32Array) => void = () => {};
  const microphone = await openMicrophone({
    signal,
    onSamples: (samples) => receive(samples),
    onError: interruption.reject,
  });

  const startLive = async () =>
    provider.startLive({
      language,
      onEvent: (event) => {
        if (!signal.aborted) onEvent(event);
      },
      onError: interruption.reject,
    });
  const starting = startLive();

  try {
    const session = await unlessInterrupted(starting);
    const resampler = createResampler(
      microphone.sampleRate,
      provider.capabilities().sampleRate,
    );
    let capturedSamples = 0;
    const capturedMs = () => (capturedSamples / microphone.sampleRate) * 1000;
    const push = (pcm: Float32Array) => {
      if (pcm.length > 0) session.push(pcm);
    };

    receive = (samples) => {
      if (signal.aborted) return;
      onLevel(rootMeanSquare(samples));
      capturedSamples += samples.length;
      try {
        push(resampler.push(samples));
      } catch (error) {
        interruption.reject(error);
      }
      if (capturedMs() >= maxDurationMs) stopRequest.resolve();
    };
    onStarted();

    await unlessInterrupted(stopRequest.promise);
    onFinishing();
    const finishingAt = performance.now();
    await unlessInterrupted(microphone.stop());
    push(resampler.flush());
    const transcript = await unlessInterrupted(session.finish());
    return {
      transcript,
      audioDurationMs: capturedMs(),
      processingDurationMs: performance.now() - finishingAt,
    };
  } catch (error) {
    microphone.release();
    await starting.then((session) => session.cancel()).catch(() => {});
    throw error;
  }
}
