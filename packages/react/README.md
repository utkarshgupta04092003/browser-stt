# @browser-stt/react

React bindings for `@browser-stt/core`: a speech-to-text hook and a small voice input component. The provider must support live recording.

## Installation

```sh
npm install @browser-stt/core @browser-stt/tinyasr @browser-stt/react
```

## Usage

Create `ai` once, at module scope of a client module, `ai.ts`:

```ts
"use client";

import { createBrowserSTT } from "@browser-stt/core";
import { tinyASR } from "@browser-stt/tinyasr";

export const ai = createBrowserSTT({ speech: tinyASR() });
```

With the hook:

```tsx
import { useSpeechToText } from "@browser-stt/react";
import { ai } from "./ai";

export function Dictation() {
  const { transcript, partialTranscript, status, error, start, stop } =
    useSpeechToText(ai, { language: "en" });

  return (
    <div>
      <button onClick={start}>Start</button>
      <button onClick={stop}>Stop</button>
      <p>{status}</p>
      <p>
        {transcript}
        <em>{partialTranscript}</em>
      </p>
      {error && <p role="alert">{error.message}</p>}
    </div>
  );
}
```

With the component:

```tsx
import { VoiceInput } from "@browser-stt/react";
import { ai } from "./ai";

export function Search() {
  return (
    <VoiceInput
      ai={ai}
      language="en"
      onTranscript={(transcript) => console.log(transcript)}
    />
  );
}
```

`onTranscript` receives the full text so far, not a delta. It is called each time the text changes, including with the empty text when a new recording starts, but not on mount.

## Owning `ai`

- The app creates and disposes `ai`. The hook never disposes it.
- Share one `ai`. The engine takes about 94 MB of memory.
- Do not dispose `ai` in an effect cleanup of the component that keeps using it. Strict Mode runs that cleanup on mount.

## Behaviour

- Nothing downloads or prompts until `start()` or `initialize()`.
- `start()` loads the model if needed, then records. `initialize()` only loads the model.
- `stop()` finishes the recording. While the model is loading or the microphone is starting, it cancels instead.
- `reset()` cancels and clears everything.
- Unmounting cancels what this hook started, including `initialize()`. For a preload that outlives the component, call `ai.speech.initialize()` directly.
- A `language` change applies to the next recording. A new `ai` cancels the current work.
- `transcript` is the committed text. It grows while recording, becomes the final text at the end, and is cleared by the next `start()`. After a failure it keeps what was committed.
- `partialTranscript` is the unconfirmed text after `transcript`. It includes any leading space it needs, so render it directly after `transcript`. It is replaced as recognition continues.
- `onLevel` receives the microphone level (RMS, 0 to 1) and causes no render.
- `error` is a `BrowserSTTError`. Cancelling is not an error.

## Status

| Status         |                                                                           Meaning |
| :------------- | --------------------------------------------------------------------------------: |
| `idle`         | nothing under way, and the model is not loaded or is being loaded by someone else |
| `downloading`  |                                                          the model is downloading |
| `initializing` |                                                            the engine is starting |
| `ready`        |                                                                   ready to record |
| `starting`     |                       waiting for the microphone, including the permission prompt |
| `recording`    |                                                                         recording |
| `transcribing` |                                             finishing the transcript after a stop |
| `busy`         |                            the engine is in use by something other than this hook |
| `disposed`     |                                                                 `ai` was disposed |
