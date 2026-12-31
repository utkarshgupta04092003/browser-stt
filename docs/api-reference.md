# API reference

Every public export of the three packages. Asynchronous functions report failures by rejecting, always with a `BrowserSTTError` unless stated otherwise.

- [`@browser-stt/core`](#browser-sttcore)
- [`@browser-stt/tinyasr`](#browser-stttinyasr)
- [`@browser-stt/react`](#browser-sttreact)

## @browser-stt/core

### createBrowserSTT

```text
function createBrowserSTT(options: BrowserSTTOptions): BrowserSTT

interface BrowserSTTOptions {
  speech: SpeechProvider;
  limits?: { maxFileBytes?: number; maxDurationMs?: number };
}

interface BrowserSTT {
  readonly speech: Speech;
  dispose(): Promise<void>;
}
```

Creates an instance in the state `idle`. It loads nothing.

- `limits`: see [limits](../packages/core/README.md#limits) for the meaning and defaults.
- `dispose()` may be called at any time and more than once. The state becomes `disposed` at once, and a running load or job rejects with `cancelled`. The promise resolves after that work has settled and the provider is disposed. A disposed instance cannot be used again.

### Speech

```text
interface Speech {
  readonly state: SpeechState;
  subscribe(listener: (state: SpeechState) => void): () => void;
  capabilities(): SpeechCapabilities;
  initialize(options?: InitializeOptions): Promise<void>;
  transcribe(audio: AudioInput, options?: TranscribeOptions): Promise<TranscriptionResult>;
  record(options?: RecordOptions): Promise<Recording>;
}

type SpeechState =
  | "idle" | "downloading" | "initializing" | "ready"
  | "recording" | "transcribing" | "error" | "disposed"
```

The transitions are in [architecture](architecture.md#states).

#### subscribe

Calls the listener on every state change, not with the current state. Returns a function that unsubscribes.

#### capabilities

Synchronous, and callable in any state. Returns what the provider supports.

#### initialize

```text
interface InitializeOptions {
  onProgress?: (progress: LoadProgress) => void;
  signal?: AbortSignal;
}

type LoadProgress =
  | { phase: "downloading"; loadedBytes: number; totalBytes?: number }
  | { phase: "initializing" }
```

- Resolves at once in `ready`, `recording` and `transcribing`.
- Concurrent calls share one load. An abort rejects only its own caller; the load stops when no caller is left.
- After a failure the state is `error`, and `initialize()` may be called again.
- Rejects with `invalid-state` after `dispose()`.
- `loadedBytes` and `totalBytes` cover all files of this load that are not cached. `totalBytes` is absent when a size is unknown. There is no `downloading` phase if everything is cached.

#### transcribe

```text
type AudioInput =
  | Blob
  | ArrayBuffer
  | AudioBuffer
  | { samples: Float32Array; sampleRate: number }

interface TranscribeOptions {
  language?: string;
  signal?: AbortSignal;
  onSegment?: (words: Word[]) => void;
}
```

- `Blob` and `ArrayBuffer` hold an encoded audio file in any format the browser can decode.
- `samples` is mono, and `sampleRate` a positive integer in Hz.
- The input is not modified and stays usable.
- `language` defaults to the provider's `defaultLanguage`.
- `onSegment` receives each new batch of words while the file is processed. Batches do not overlap.

It rejects with:

- `invalid-state` unless the state is `ready`
- `invalid-argument` for a missing or unsupported language, audio over a limit, or audio without samples
- `unsupported-audio` if the file cannot be decoded
- `unsupported-browser` if a [required feature](browser-support.md#expected) is missing
- `cancelled` after an abort

#### record

```text
interface RecordOptions {
  language?: string;
  signal?: AbortSignal;
  onEvent?: (event: LiveEvent) => void;
  onLevel?: (level: number) => void;
  maxDurationMs?: number;
}

interface Recording {
  readonly result: Promise<TranscriptionResult>;
  stop(): Promise<TranscriptionResult>;
  cancel(): Promise<void>;
}
```

- Asks for the microphone and resolves once capture is live. Earlier speech is not captured.
- `language` works as in `transcribe`.
- `signal` applies to the whole recording, not only to the start.
- `onLevel` receives the RMS level of each captured batch, where full scale is 1.
- `maxDurationMs` must be positive and finite. It defaults to `limits.maxDurationMs` and may exceed it. When it is reached, the recording stops as if `stop()` had been called.

It rejects as `transcribe` does for the state, the language and an abort. It also rejects with `invalid-argument` if the provider has no live support or `maxDurationMs` is invalid, `unsupported-browser` if a required feature is missing, and `microphone-denied` or `microphone-unavailable` if the microphone cannot be opened.

On the returned `Recording`:

- `stop()` ends the capture and returns `result`. It may be called more than once.
- `result` settles however the recording ends: by `stop()`, by the maximum duration, by a failure or by a cancellation. A failure after the start appears only here, and it raises no unhandled rejection if nobody handles it.
- `cancel()` discards the recording. `result` then rejects with `cancelled`. `cancel()` itself does not reject, and has no effect once `result` has settled.

### TranscriptionResult

```text
interface TranscriptionResult {
  text: string;
  language: string;
  audioDurationMs: number;
  processingDurationMs: number;
  provider: string;
  model: string;
  segments?: Segment[];
  words?: Word[];
}
```

- `language` is the language that was used, not a detected one.
- `processingDurationMs` runs from the call to the result for `transcribe`, including decoding, and from the stop to the result for `record`.
- `provider` and `model` are the provider's `id` and `model`.
- `segments` and `words` are present only if the provider returns them. TinyASR returns `words` and no `segments`.

### Word, Segment and ApproximateSeconds

```text
type ApproximateSeconds = number

interface Word {
  text: string;
  start: ApproximateSeconds;
  end: ApproximateSeconds;
  join?: boolean;
}

interface Segment {
  text: string;
  start: ApproximateSeconds;
  end: ApproximateSeconds;
}
```

Times are in seconds from the start of the audio. A word with `join: true` takes no space before it.

### LiveEvent

```text
type LiveEvent =
  | { type: "partial"; words: Word[] }
  | { type: "commit"; words: Word[] }
  | { type: "endOfUtterance"; at: ApproximateSeconds; probability: number }
  | { type: "backlog"; seconds: number }
```

- `partial`: the unconfirmed words after the committed ones. Each event replaces the previous one.
- `commit`: final words to append to those already committed.
- `endOfUtterance`: the engine's estimate, from 0 to 1, that a sentence ends at `at`.
- `backlog`: whole seconds of captured audio that the engine has not processed yet. Sent when the number changes, including back to 0.

### joinWords

```text
function joinWords(words: Pick<Word, "text" | "join">[]): string
```

Joins words with single spaces, except before a word with `join: true`. The first word never gets a leading space, so join all committed words together rather than concatenating the text of separate events.

### BrowserSTTError and BrowserSTTErrorCode

```text
class BrowserSTTError extends Error {
  readonly name: "BrowserSTTError";
  readonly code: BrowserSTTErrorCode;
  readonly recoverable: boolean;
  constructor(
    code: BrowserSTTErrorCode,
    message: string,
    options?: { cause?: unknown; recoverable?: boolean },
  );
}
```

`BrowserSTTErrorCode` is the union of the codes in the [core README](../packages/core/README.md#errors), which also defines `recoverable`. `cause` holds the original error, or the abort reason for `cancelled`, where there is one.

```ts
import { BrowserSTTError } from "@browser-stt/core";
import { ai } from "./ai";

try {
  await ai.speech.initialize();
} catch (error) {
  if (error instanceof BrowserSTTError && error.code === "download-failed") {
    console.log("Check your connection and try again.");
  } else {
    throw error;
  }
}
```

`./ai` is the module from the [quick start](../README.md#quick-start).

### SpeechProvider

```text
interface SpeechProvider {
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

interface SpeechCapabilities {
  languages: string[];
  live: boolean;
  wordTimestamps: boolean;
  sampleRate: number;
}

interface ProviderTranscript {
  text: string;
  segments?: Segment[];
  words?: Word[];
}

interface LiveSession {
  push(pcm: Float32Array): void;
  finish(): Promise<ProviderTranscript>;
  cancel(): Promise<void>;
}
```

These types are for provider authors. Core calls the methods; an app only passes the provider to `createBrowserSTT`. `sampleRate` is the rate in Hz of the mono samples that core delivers. The rules are in the [provider contract](../packages/core/README.md#provider-contract).

## @browser-stt/tinyasr

### tinyASR

```text
function tinyASR(options?: TinyASROptions): SpeechProvider

interface TinyASROptions {
  language?: string;
  model?: ModelId | CustomModel;
  baseUrl?: string;
}
```

Creates a provider. It throws `invalid-argument` synchronously for invalid options and touches no browser API. The [options](../packages/tinyasr/README.md#options) are in the provider README.

Use one provider per `createBrowserSTT` call. `dispose()` on the instance disposes the provider too.

### ModelId and CustomModel

```text
type ModelId = "en-ru-uk" | "en-es-it-pt" | "fr-de" | "hi-mr-ur"

interface CustomModel {
  url: string;
  languages: string[];
  sha256?: string;
}
```

See [models](../packages/tinyasr/README.md#models) and [custom models](../packages/tinyasr/README.md#custom-models). `sha256` is hexadecimal, in either case.

### listModels and ModelInfo

```text
function listModels(): ModelInfo[]

interface ModelInfo {
  id: ModelId;
  languages: string[];
  downloadBytes: number;
}
```

Synchronous, with no network or browser use. `downloadBytes` includes the shared VAD file.

### isModelCached and deleteModel

```text
function isModelCached(model: ModelId | CustomModel): Promise<boolean>
function deleteModel(model: ModelId | CustomModel): Promise<void>
```

Both work without an instance and may be called at any time. Both reject with `invalid-argument` for an unknown id or an incomplete custom model. `deleteModel` removes the stored file only; an engine that is already loaded keeps working.

What they check and remove is in [model helpers](../packages/tinyasr/README.md#model-helpers).

## @browser-stt/react

### useSpeechToText

```text
function useSpeechToText(ai: BrowserSTT, options?: SpeechToTextOptions): SpeechToText

interface SpeechToTextOptions {
  language?: string;
  onLevel?: (level: number) => void;
}

interface SpeechToText {
  transcript: string;
  partialTranscript: string;
  status: SpeechToTextStatus;
  progress: LoadProgress | null;
  error: BrowserSTTError | null;
  start: () => void;
  stop: () => void;
  reset: () => void;
  initialize: () => void;
}
```

- `start`, `stop`, `reset` and `initialize` return nothing and do not throw. Failures appear in `error`. They keep their identity while `ai` stays the same.
- `start()` does nothing while a recording of this hook is starting, running or being finished. It takes over a load begun by `initialize()`.
- `partialTranscript` carries its own leading space. Render it directly after `transcript`, with nothing in between.
- `progress` is the latest load progress, and `null` when this hook has no work under way.
- The options need not be memoised.

The rest is in the React README under [behaviour](../packages/react/README.md#behaviour) and [owning `ai`](../packages/react/README.md#owning-ai).

### SpeechToTextStatus

```text
type SpeechToTextStatus =
  | "idle" | "downloading" | "initializing" | "ready" | "starting"
  | "recording" | "transcribing" | "busy" | "disposed"
```

Each value is explained under [status](../packages/react/README.md#status).

### VoiceInput

```text
function VoiceInput(props: VoiceInputProps): JSX.Element

interface VoiceInputProps {
  ai: BrowserSTT;
  language?: string;
  onTranscript: (transcript: string) => void;
  className?: string;
}
```

Renders a start/stop button, a status line, a download progress bar and an error message. It does not show the transcript.

- `onTranscript` receives the full committed text each time it changes, including the empty text when a new recording starts. It is not called on mount.
- `className` goes on the wrapping `div`. The component has no styles of its own.
- The labels and messages are in English and cannot be changed. For anything else, use the hook.
