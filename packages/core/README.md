# @browser-stt/core

Speech-to-text that runs in the browser. Core handles audio, the microphone, state and errors; a provider supplies the model.

## Installation

```sh
npm install @browser-stt/core @browser-stt/tinyasr
```

## Usage

`file` is a `File`, for example from an `<input type="file">`.

```ts
import { createBrowserSTT } from "@browser-stt/core";
import { tinyASR } from "@browser-stt/tinyasr";

const ai = createBrowserSTT({ speech: tinyASR() });

await ai.speech.initialize({ onProgress: console.log });

const { text } = await ai.speech.transcribe(file);

const recording = await ai.speech.record({
  onEvent: (event) => console.log(event),
  onLevel: (level) => console.log(level),
});
const result = await recording.stop();

await ai.dispose();
```

`transcribe` accepts a `Blob`, an `ArrayBuffer`, an `AudioBuffer`, or `{ samples, sampleRate }`.

- `speech.state` is `"recording"` from the `record()` call, so it includes the microphone permission prompt. The promise resolves once capture is live.
- Word and segment timestamps are approximate.
- One transcription or recording runs at a time.

## Limits

`createBrowserSTT({ speech, limits })` accepts:

- `maxFileBytes`: largest `Blob` or `ArrayBuffer`. Default 100 MiB.
- `maxDurationMs`: longest audio, and the default length at which a recording stops by itself. Default 1 hour.

## Errors

Every failure is a `BrowserSTTError` with a `code` and a `recoverable` flag. `recoverable` means a later identical call can succeed. It defaults to `false` for `unsupported-browser`, `unsupported-audio` and `invalid-argument`, and to `true` for the rest.

- `unsupported-browser`: a required browser feature is missing, or the page is not served over HTTPS.
- `microphone-denied`: microphone permission was refused.
- `microphone-unavailable`: no usable microphone, or it was disconnected.
- `download-failed`: a model file could not be downloaded.
- `integrity-failed`: a model file did not match its expected content.
- `insufficient-storage`: there is not enough storage for the model.
- `wasm-init-failed`: the engine could not start.
- `unsupported-audio`: the audio could not be decoded.
- `inference-failed`: the model failed. With `recoverable: false` the state becomes `"error"` and `initialize()` must be called again.
- `invalid-state`: the call is not allowed in the current state.
- `cancelled`: the operation was aborted, cancelled or disposed.
- `invalid-argument`: an option or the audio input is invalid or over a limit.

## Bundlers and CSP

The microphone worklet is loaded through `new URL("./capture-worklet.js?no-inline", import.meta.url)`. The query stops Vite from inlining the file as a `data:` URL, which `script-src 'self'` would block. The page's Content Security Policy must allow same-origin scripts.

The Vite 8 dev server needs no configuration (checked with 8.4.6). The Vite 7 dev server needs the package left out of pre-bundling (seen with 7.3.1):

```ts
export default {
  optimizeDeps: { exclude: ["@browser-stt/core"] },
};
```

## Provider contract

A provider implements `SpeechProvider`:

- `capabilities()` is synchronous and callable at any time.
- The pcm given to `transcribe()` and `push()` is owned by the provider, which may transfer it.
- After an abort, `initialize()` and `transcribe()` reject promptly, and `initialize()` can be called again.
- `session.cancel()` is safe at any time, including while `finish()` is pending or after a failure.
- A word with `join: true` takes no space before it; every other word after the first takes one, including across events. `joinWords(words)` applies this rule, and `ProviderTranscript.text` should follow it too.
- Core makes no overlapping calls.
- `dispose()` may be called in any state, after pending work has settled.
- A failure in the middle of a live session goes to `onError` once.
- An `inference-failed` error with `recoverable: false` means the engine must be initialized again.
