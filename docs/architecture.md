# Architecture

## Packages

- `@browser-stt/core` checks and decodes audio, captures the microphone, tracks state, runs one job at a time and turns every failure into a `BrowserSTTError`. It contains no model or engine.
- `@browser-stt/tinyasr` implements core's `SpeechProvider` interface. It selects, downloads, checks and caches model files, and runs the TinyASR engine in a Web Worker.
- `@browser-stt/react` wraps a core instance in a hook and a component. It does not depend on a provider.

## The provider boundary

Core hands a provider mono `Float32Array` samples at the rate the provider names in `capabilities().sampleRate`, which is 16,000 Hz for TinyASR. The provider returns text and words. It never sees files, the microphone or the app's callbacks.

The rules both sides follow are in the [provider contract](../packages/core/README.md#provider-contract). To write a provider, see [contributing](contributing.md#writing-another-provider).

## Data flow

```mermaid
flowchart TD
  blob["Blob or ArrayBuffer"] --> size["Check maxFileBytes"]
  size --> decode["Decode at the provider sample rate"]
  decode --> prepare["Check duration, mix to mono, resample if needed"]
  raw["AudioBuffer or samples"] --> prepare
  prepare --> transcribe["provider.transcribe()"]

  microphone["Microphone"] --> worklet["Capture worklet: mono batches"]
  worklet --> resample["Resample if needed"]
  resample --> push["session.push()"]

  transcribe --> engine["Engine worker"]
  push --> engine
  engine -->|"file words"| segment["onSegment"]
  engine -->|"live events"| event["onEvent"]
  engine --> result["TranscriptionResult"]
```

- **File**: the provider sends the samples to the worker once, then asks for words step by step. Each non-empty batch goes to `onSegment`.
- **Microphone**: an `AudioWorklet` mixes the input to mono and posts batches of 2,048 frames. Core reports the level of each batch, resamples it and pushes it to the live session. The provider sends one push at a time to the worker and reports audio that is waiting as `backlog` events.
- **Result**: on `stop()`, core collects the last samples, closes the microphone and asks the session to finish. The final text is built from the committed words.

Input buffers passed by the app are copied, not transferred.

## Model loading

```mermaid
flowchart TD
  init["initialize()"] --> features{"Required browser features?"}
  features -->|"missing"| unsupported["unsupported-browser"]
  features -->|"present"| cache{"Each file cached with the right hash?"}
  cache -->|"yes"| worker["Start the worker"]
  cache -->|"no"| download["Download the missing files, VAD first"]
  download -->|"request failed"| failed["download-failed"]
  download --> hash{"SHA-256 matches?"}
  hash -->|"no"| integrity["integrity-failed"]
  hash -->|"yes"| store["Store in CacheStorage"]
  store -->|"quota exceeded"| storage["insufficient-storage"]
  store --> worker
  worker --> load["Fetch the WebAssembly file, unzip and load the models"]
  load -->|"worker or WebAssembly failed"| wasm["wasm-init-failed"]
  load -->|"engine rejected the files"| rejected["integrity-failed, cached recognizer deleted"]
  load --> ready["ready"]
```

[Model management](model-management.md) covers cache keys, integrity, sharing and eviction.

## States

`speech.state` has one of these values:

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> initializing: initialize
  initializing --> downloading: files missing
  downloading --> initializing: files ready
  initializing --> ready: loaded
  initializing --> error: load failed
  downloading --> error: load failed
  initializing --> idle: all callers aborted
  downloading --> idle: all callers aborted
  error --> initializing: initialize
  ready --> transcribing: transcribe
  ready --> recording: record
  recording --> transcribing: stop
  transcribing --> ready: finished, failed or aborted
  recording --> ready: failed or aborted
  recording --> error: engine crashed
  transcribing --> error: engine crashed
```

`dispose()` moves any state to `disposed`, which is final. A job is accepted only in `ready`.

The React hook derives its own [status](../packages/react/README.md#status) from this state.

## Cancellation

The engine has no cancel function. The worker can stop only between engine calls, so a cancelled job ends when the current call returns.

- **`initialize()`**: concurrent callers share one load. An abort rejects that caller at once. When the last caller leaves, the download is aborted or the worker is terminated, and the state returns to `idle`.
- **`transcribe()`**: an abort rejects at once and the state returns to `ready`. The worker drops the job after its current step, and a new job waits for that.
- **`record()`**: an abort releases the microphone at once. Once the live session has been requested, the recording settles only after the worker has confirmed the end of the job.
- **`dispose()`**: aborts the load or the job, waits for it to settle, then disposes the provider, which terminates the worker.

If the worker no longer answers, the waits above end when the provider [terminates it](#errors), after about 2 minutes or longer in a background tab.

After an aborted job the state is `ready` even if the worker is dead. The next job then fails with `inference-failed`, the state becomes `error`, and `initialize()` starts a new worker. See [troubleshooting](troubleshooting.md#the-engine-stops-responding).

## Errors

The worker answers each call with one of three replies:

- **result**: the call succeeded.
- **rejected**: the engine refused its input. The worker stays usable. This becomes `integrity-failed` while loading and `inference-failed` afterwards.
- **crashed**: anything else that was thrown. The worker is terminated and all pending calls fail. This becomes `wasm-init-failed` while loading, and `inference-failed` with `recoverable: false` afterwards.

An `error` event of the worker counts as a crash. So does silence, because a browser can end a worker without an event:

- While a call is unanswered, the provider checks every 10 seconds. Every reply restarts the count, and the 12th silent check, after 2 minutes, is a crash.
- The longest measured engine step on a laptop is about 1.2 s ([measurements](../README.md#performance)), so the limit leaves a slow phone about 100 times that.
- Checks are counted rather than clock time, so waking from sleep adds at most one check.
- Queued live audio does not trigger it, because audio is sent one push at a time and each reply restarts the count.
- The model download is not covered. It has no timeout.

Core then applies one rule to every provider failure:

1. If the operation was aborted, the error is `cancelled`.
2. A `BrowserSTTError` passes through unchanged.
3. Anything else is wrapped, with the original as `cause`: `wasm-init-failed` from `initialize()`, `inference-failed` from a job.

A crash during a job sets the state to `error`, and `initialize()` starts a new worker. After any other job failure the state is `ready` again.

An exception thrown by an app callback does not affect the job. Core rethrows it separately, so it appears as an uncaught error.

The codes are listed in the [core README](../packages/core/README.md#errors).

## Why a worker

Engine calls are synchronous, and single calls took over a second in the [measurements](../README.md#performance). On the page's thread they would block input and rendering for that long.

A separate worker can also be terminated, which is how the SDK discards a crashed or disposed engine together with its memory.

Mixing and resampling run on the page's thread. Encoded files are decoded by the browser directly at the provider's sample rate, so they need no further resampling.
