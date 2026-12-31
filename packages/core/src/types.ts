export type ApproximateSeconds = number;

export interface Word {
  text: string;
  start: ApproximateSeconds;
  end: ApproximateSeconds;
  join?: boolean;
}

export interface Segment {
  text: string;
  start: ApproximateSeconds;
  end: ApproximateSeconds;
}

export type LoadProgress =
  | { phase: "downloading"; loadedBytes: number; totalBytes?: number }
  | { phase: "initializing" };

export interface ProviderTranscript {
  text: string;
  segments?: Segment[];
  words?: Word[];
}

export type LiveEvent =
  | { type: "partial"; words: Word[] }
  | { type: "commit"; words: Word[] }
  | { type: "endOfUtterance"; at: ApproximateSeconds; probability: number }
  | { type: "backlog"; seconds: number };

export interface LiveSession {
  push(pcm: Float32Array): void;
  finish(): Promise<ProviderTranscript>;
  cancel(): Promise<void>;
}

export interface SpeechCapabilities {
  languages: string[];
  live: boolean;
  wordTimestamps: boolean;
  sampleRate: number;
}

export interface SpeechProvider {
  readonly id: string;
  readonly model: string;
  readonly defaultLanguage?: string;
  initialize(options: {
    signal?: AbortSignal;
    onProgress?: (progress: LoadProgress) => void;
  }): Promise<void>;
  capabilities(): SpeechCapabilities;
  transcribe(
    pcm: Float32Array,
    options: {
      language: string;
      signal?: AbortSignal;
      onSegment?: (words: Word[]) => void;
    },
  ): Promise<ProviderTranscript>;
  startLive(options: {
    language: string;
    onEvent: (event: LiveEvent) => void;
    onError: (error: unknown) => void;
  }): Promise<LiveSession>;
  dispose(): Promise<void>;
}

export type SpeechState =
  | "idle"
  | "downloading"
  | "initializing"
  | "ready"
  | "recording"
  | "transcribing"
  | "error"
  | "disposed";

export type AudioInput =
  | Blob
  | ArrayBuffer
  | AudioBuffer
  | { samples: Float32Array; sampleRate: number };

export interface TranscriptionResult {
  text: string;
  language: string;
  audioDurationMs: number;
  processingDurationMs: number;
  provider: string;
  model: string;
  segments?: Segment[];
  words?: Word[];
}

export interface InitializeOptions {
  onProgress?: (progress: LoadProgress) => void;
  signal?: AbortSignal;
}

export interface TranscribeOptions {
  language?: string;
  signal?: AbortSignal;
  onSegment?: (words: Word[]) => void;
}

export interface RecordOptions {
  language?: string;
  signal?: AbortSignal;
  onEvent?: (event: LiveEvent) => void;
  onLevel?: (level: number) => void;
  maxDurationMs?: number;
}

export interface Recording {
  readonly result: Promise<TranscriptionResult>;
  stop(): Promise<TranscriptionResult>;
  cancel(): Promise<void>;
}

export interface Speech {
  readonly state: SpeechState;
  subscribe(listener: (state: SpeechState) => void): () => void;
  capabilities(): SpeechCapabilities;
  initialize(options?: InitializeOptions): Promise<void>;
  transcribe(
    audio: AudioInput,
    options?: TranscribeOptions,
  ): Promise<TranscriptionResult>;
  record(options?: RecordOptions): Promise<Recording>;
}

export interface BrowserSTT {
  readonly speech: Speech;
  dispose(): Promise<void>;
}

export interface BrowserSTTOptions {
  speech: SpeechProvider;
  limits?: { maxFileBytes?: number; maxDurationMs?: number };
}
