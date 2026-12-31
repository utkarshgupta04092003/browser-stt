import { BrowserSTTError, raceAbort, toBrowserSTTError } from "./errors";

const FLUSH_TIMEOUT_MS = 500;

export interface Microphone {
  sampleRate: number;
  stop(): Promise<void>;
  release(): void;
}

export interface MicrophoneOptions {
  signal: AbortSignal;
  onSamples: (samples: Float32Array) => void;
  onError: (error: BrowserSTTError) => void;
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

async function requestStream(signal: AbortSignal): Promise<MediaStream> {
  const request = navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1 },
  });
  try {
    return await raceAbort(request, signal);
  } catch (error) {
    request.then(stopTracks, () => {});
    const denied =
      error instanceof Error &&
      ["NotAllowedError", "SecurityError"].includes(error.name);
    throw toBrowserSTTError(
      error,
      denied ? "microphone-denied" : "microphone-unavailable",
      signal,
    );
  }
}

export async function openMicrophone({
  signal,
  onSamples,
  onError,
}: MicrophoneOptions): Promise<Microphone> {
  if (
    !globalThis.navigator?.mediaDevices?.getUserMedia ||
    typeof AudioWorkletNode === "undefined"
  ) {
    throw new BrowserSTTError(
      "unsupported-browser",
      "Recording needs microphone and AudioWorklet support, which browsers only expose on HTTPS pages or localhost.",
    );
  }

  const stream = await requestStream(signal);
  const cleanups = [() => stopTracks(stream)];
  const release = () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  };

  try {
    for (const track of stream.getTracks()) {
      track.addEventListener("ended", () =>
        onError(
          new BrowserSTTError(
            "microphone-unavailable",
            "The microphone was disconnected.",
          ),
        ),
      );
    }

    const context = new AudioContext();
    cleanups.push(() => {
      context.close().catch(() => {});
    });
    await raceAbort(
      context.audioWorklet.addModule(
        new URL("./capture-worklet.js?no-inline", import.meta.url),
      ),
      signal,
    );

    const node = new AudioWorkletNode(context, "browser-stt-capture");
    const source = context.createMediaStreamSource(stream);
    cleanups.push(() => {
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
    });

    let onFlushed = () => {};
    node.port.onmessage = ({
      data,
    }: MessageEvent<Float32Array | "flushed">) => {
      if (data === "flushed") onFlushed();
      else onSamples(data);
    };
    source.connect(node);
    node.connect(context.destination);
    await raceAbort(context.resume(), signal);

    const stop = async () => {
      await new Promise<void>((resolve) => {
        onFlushed = resolve;
        setTimeout(resolve, FLUSH_TIMEOUT_MS);
        node.port.postMessage("flush");
      });
      release();
    };

    return { sampleRate: context.sampleRate, stop, release };
  } catch (error) {
    release();
    throw toBrowserSTTError(error, "microphone-unavailable", signal);
  }
}
