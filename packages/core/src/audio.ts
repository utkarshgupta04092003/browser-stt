import { BrowserSTTError } from "./errors";
import { createResampler } from "./resample";
import type { AudioInput } from "./types";

export interface AudioLimits {
  maxFileBytes: number;
  maxDurationMs: number;
}

function isAudioBuffer(audio: AudioInput): audio is AudioBuffer {
  return (
    typeof (audio as Partial<AudioBuffer> | null)?.getChannelData === "function"
  );
}

async function decode(
  file: Blob | ArrayBuffer,
  targetRate: number,
): Promise<AudioBuffer> {
  if (typeof OfflineAudioContext === "undefined") {
    throw new BrowserSTTError(
      "unsupported-browser",
      "This browser cannot decode audio: OfflineAudioContext is missing.",
    );
  }
  try {
    const bytes =
      file instanceof Blob ? await file.arrayBuffer() : file.slice(0);
    return await new OfflineAudioContext(1, 1, targetRate).decodeAudioData(
      bytes,
    );
  } catch (error) {
    throw new BrowserSTTError(
      "unsupported-audio",
      "The audio could not be decoded.",
      { cause: error },
    );
  }
}

async function readChannels(
  audio: AudioInput,
  targetRate: number,
  maxFileBytes: number,
): Promise<{ channels: Float32Array[]; sampleRate: number }> {
  if (audio instanceof Blob || audio instanceof ArrayBuffer) {
    const byteLength = audio instanceof Blob ? audio.size : audio.byteLength;
    if (byteLength > maxFileBytes) {
      throw new BrowserSTTError(
        "invalid-argument",
        `The audio file exceeds the limit of ${maxFileBytes} bytes.`,
      );
    }
    return readChannels(
      await decode(audio, targetRate),
      targetRate,
      maxFileBytes,
    );
  }
  if (isAudioBuffer(audio)) {
    const channels = Array.from(
      { length: audio.numberOfChannels },
      (_, channel) => audio.getChannelData(channel),
    );
    return { channels, sampleRate: audio.sampleRate };
  }
  if (
    audio?.samples instanceof Float32Array &&
    Number.isInteger(audio.sampleRate) &&
    audio.sampleRate > 0
  ) {
    return { channels: [audio.samples], sampleRate: audio.sampleRate };
  }
  throw new BrowserSTTError(
    "invalid-argument",
    "Audio must be a Blob, an ArrayBuffer, an AudioBuffer, or Float32Array samples with a positive integer sampleRate.",
  );
}

function downMix(channels: Float32Array[], length: number): Float32Array {
  const mono = new Float32Array(length);
  for (let frame = 0; frame < length; frame++) {
    let sum = 0;
    for (const channel of channels) sum += channel[frame]!;
    mono[frame] = sum / channels.length;
  }
  return mono;
}

function resample(pcm: Float32Array, from: number, to: number): Float32Array {
  const resampler = createResampler(from, to);
  const head = resampler.push(pcm);
  const tail = resampler.flush();
  const output = new Float32Array(head.length + tail.length);
  output.set(head);
  output.set(tail, head.length);
  return output;
}

export async function prepareAudio(
  audio: AudioInput,
  targetRate: number,
  { maxFileBytes, maxDurationMs }: AudioLimits,
): Promise<{ pcm: Float32Array; durationMs: number }> {
  const { channels, sampleRate } = await readChannels(
    audio,
    targetRate,
    maxFileBytes,
  );
  const length = channels[0]?.length ?? 0;
  if (length === 0) {
    throw new BrowserSTTError("invalid-argument", "The audio has no samples.");
  }
  const durationMs = (length / sampleRate) * 1000;
  if (durationMs > maxDurationMs) {
    throw new BrowserSTTError(
      "invalid-argument",
      `The audio exceeds the limit of ${maxDurationMs} ms.`,
    );
  }
  const mono = downMix(channels, length);
  const pcm =
    sampleRate === targetRate ? mono : resample(mono, sampleRate, targetRate);
  return { pcm, durationMs };
}
