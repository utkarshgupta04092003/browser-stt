# Browser STT

Open-source speech-to-text that runs in the browser. It transcribes audio files and live microphone input on the user's device. The audio is not sent to a server.

- `@browser-stt/core`: audio, microphone, state and errors
- `@browser-stt/tinyasr`: the TinyASR engine as WebAssembly, and its model files
- `@browser-stt/react`: a hook and a voice input component

## The problem it solves

A hosted speech API needs a backend or a key, a network connection, and the user's audio. Running a model in the browser avoids that, but the app then has to download, verify and cache the model, run the engine off the page's thread, decode and resample audio, capture the microphone, and handle cancellation and failures. This SDK does that work behind a small API.

## Features

- File transcription from a `Blob`, an `ArrayBuffer`, an `AudioBuffer` or raw samples
- Live microphone transcription with partial and committed words
- Approximate word timestamps
- Model download with progress, SHA-256 checks and caching
- Self-hosted and custom models
- Cancellation with `AbortSignal`
- One error type with a code for every failure
- A provider interface for other engines

## Installation

The packages are not on npm yet. Once version 0.1.0 is released:

```sh
npm install @browser-stt/core @browser-stt/tinyasr
npm install @browser-stt/react # React apps only
```

To work from this repository, use Node ^22.18.0 or >=24.11.0 and pnpm 10:

```sh
pnpm install
pnpm --filter "./packages/*" build
```

Then start an example:

```sh
pnpm --filter example-vanilla-typescript dev
```

or

```sh
pnpm --filter example-react dev
```

## Quick start

Create one instance in `ai.ts`. The other samples import it from there.

```ts
import { createBrowserSTT } from "@browser-stt/core";
import { tinyASR } from "@browser-stt/tinyasr";

export const ai = createBrowserSTT({ speech: tinyASR() });
```

### File

`file` is a `File`, for example from an `<input type="file">`. The first `initialize()` downloads the model.

```ts
import { ai } from "./ai";

await ai.speech.initialize({
  onProgress: (progress) => console.log(progress),
});

const { text } = await ai.speech.transcribe(file);
console.log(text);
```

### Microphone

Call `start` and `stop` from buttons.

```ts
import { joinWords } from "@browser-stt/core";
import type { Recording } from "@browser-stt/core";
import { ai } from "./ai";

let recording: Recording | undefined;

export async function start() {
  await ai.speech.initialize();
  recording = await ai.speech.record({
    onEvent: (event) => {
      if (event.type === "partial" || event.type === "commit") {
        console.log(event.type, joinWords(event.words));
      }
    },
  });
  console.log("Speak now");
}

export async function stop() {
  const result = await recording?.stop();
  console.log(result?.text);
}
```

If you use Vite 7, or a Content Security Policy, first read [troubleshooting](docs/troubleshooting.md).

## Architecture

```mermaid
flowchart LR
  app["Your app"] --> core["@browser-stt/core"]
  app --> react["@browser-stt/react"]
  react --> core
  core --> provider["@browser-stt/tinyasr"]
  provider --> worker["Web Worker with TinyASR WebAssembly"]
```

Core knows only the provider interface, not the engine. See [architecture](docs/architecture.md).

## Models

The built-in models, their languages and download sizes are in the [provider README](packages/tinyasr/README.md#models). The default model is `en-ru-uk`, with English as the language. Downloads, caching and self-hosting are in [model management](docs/model-management.md).

## Browser requirements

The page must be served over HTTPS or from localhost, and the browser needs WebAssembly SIMD. Cross-origin isolation is not needed. See [browser support](docs/browser-support.md) for the full list and for what has been tested.

## Offline behaviour

Once a model is cached, loading it needs no network. The page, the scripts, `worker.js` and `tinyasr.wasm` are app assets that the SDK does not cache. See [offline](docs/model-management.md#offline).

## React

```tsx
import { VoiceInput } from "@browser-stt/react";
import { ai } from "./ai";

export function Dictation() {
  return <VoiceInput ai={ai} onTranscript={(text) => console.log(text)} />;
}
```

For your own interface, use the `useSpeechToText` hook. See the [React README](packages/react/README.md).

## Performance

These numbers come from a feasibility spike that called the engine directly, not through these packages.

- Machine: Windows 11, Intel Core i5-12450H
- Browser: headless Chrome 159.0.8154.113
- Engine: single-thread build, model `en-ru-uk` at the pinned Hugging Face revision
- Input: one 11 s English clip; the 110 s input is that clip repeated ten times
- Live input: the 11 s clip, pushed in 100 ms chunks in real time

| Metric                          |   Range over 3 runs |
| :------------------------------ | ------------------: |
| Engine load                     |       146 to 159 ms |
| 11 s file                       |   1,480 to 1,601 ms |
| 110 s file                      | 14,667 to 14,990 ms |
| Longest engine step, 110 s file |   1,106 to 1,173 ms |
| Longest 100 ms live push        |       728 to 908 ms |
| Largest live event lag          |   1,170 to 1,359 ms |

Engine load excludes the download. Live event lag is the time of an event minus the end of the audio pushed so far.

WebAssembly linear memory was 94,240,768 bytes after the model loaded, recorded in one run. That excludes the JavaScript heap and the rest of the process.

The method and the raw values are in the [research notes](docs/research.md).

## Known limitations

- Verified only in Chrome on Windows, with the single-thread build.
- Only English was checked on speech. The other three models were loaded but never checked on speech.
- One transcription or recording runs at a time.
- The engine cannot be interrupted inside a step. Aborting a file transcription returns at once, but the next job may wait for that step. Cancelling a recording releases the microphone at once and settles after the step.
- Timestamps are approximate. File and live mode differed by up to 0.36 s on the test clip.
- There is no language detection. Each job uses one language.
- There is no timeout if a download [stalls](docs/troubleshooting.md#the-load-stalls). An `AbortSignal` recovers it.
- If the browser silently kills the worker, the SDK notices only after about 2 minutes, or longer in a background tab. See [troubleshooting](docs/troubleshooting.md#the-engine-stops-responding).
- The browser may evict cached models. They are then downloaded again.
- About 430 ms of audio before `record()` resolves is not captured. Prompt the user to speak only after it resolves.
- A full page reload while offline needs the app's own service worker.
- An audio file is decoded fully into memory before its duration can be checked. `maxFileBytes` is checked before decoding.

## Documentation

- [Architecture](docs/architecture.md): packages, data flow, states, cancellation and errors
- [API reference](docs/api-reference.md): every public export
- [Model management](docs/model-management.md): download, cache, self-hosting and custom models
- [Browser support](docs/browser-support.md): tested browsers and required features
- [Troubleshooting](docs/troubleshooting.md): symptoms, causes and fixes
- [Contributing](docs/contributing.md): setup, commands, tests and writing a provider
- [Research notes](docs/research.md): the feasibility spike and its measurements
- [Implementation log](docs/implementation-log.md): key decisions, problems solved and what remains untested
- Package READMEs: [core](packages/core/README.md), [tinyasr](packages/tinyasr/README.md), [react](packages/react/README.md)

## Examples

- [`examples/vanilla-typescript`](examples/vanilla-typescript): file and microphone, with core and the provider
- [`examples/react`](examples/react): `VoiceInput` and the hook

## Contributing

See [contributing](docs/contributing.md).

## Licence and attribution

Browser STT is licensed under [Apache-2.0](LICENSE). It ships the TinyASR engine and downloads the TinyASR models and Silero VAD at runtime. Their licences and sources are in the [third party notices](THIRD_PARTY_NOTICES.md).
