# Contributing

## Setup

You need Node ^22.18.0 or >=24.11.0, and pnpm 10.

```sh
pnpm install
pnpm --filter "./packages/*" build
```

Build the packages before `typecheck` and `test`, and again after changing a package that another one uses. The packages resolve each other through `dist`.

## Layout

- `packages/core`: `@browser-stt/core`
- `packages/tinyasr`: `@browser-stt/tinyasr`, with the engine in `assets` and the real-model tests in `integration`
- `packages/react`: `@browser-stt/react`
- `apps/playground`: a Next.js app for trying the SDK
- `examples`: small apps that use the packages
- `tests/e2e`: browser tests of the playground
- `tests/fixtures`: the test clip and its reference transcript
- `spike`: the feasibility spike behind the [research notes](research.md)
- `docs`: documentation

[Architecture](architecture.md) explains how the packages work together.

## Commands

Run these from the repository root:

- `pnpm format`: format all files
- `pnpm format:check`: check the formatting
- `pnpm lint`: run ESLint
- `pnpm typecheck`: type-check every workspace project
- `pnpm test`: run the unit tests in `packages/*/test`
- `pnpm build`: build the packages, the playground and the examples
- `pnpm --filter playground dev`: start the playground

## Real-model tests

The unit tests use fakes. Two more suites run the real engine and model. Both need an installed Chrome and network access, and both need a build first.

The provider's integration tests:

```sh
pnpm --filter "@browser-stt/tinyasr" test:integration
```

Set `CHROME_PATH` if Chrome is not at `C:\Program Files\Google\Chrome\Application\chrome.exe`.

The playground's browser tests:

```sh
pnpm --filter playground test:e2e
```

They serve the built playground on port 4173 and use the Chrome that Playwright finds. They ignore `CHROME_PATH`.

In CI both suites run only when the workflow is triggered manually.

## CI

`.github/workflows/ci.yml` runs these steps in order:

1. Install
2. `format:check`
3. `lint`
4. Build the packages
5. `typecheck`
6. `test`
7. Build the examples
8. Build the playground

## Writing another provider

1. Create a package with `@browser-stt/core` as a peer dependency.
2. Implement `SpeechProvider`. The [provider contract](../packages/core/README.md#provider-contract) lists the rules, and the [API reference](api-reference.md#speechprovider) the types.
3. Name the languages, the sample rate and live support in `capabilities()`. Core resamples to that rate, and refuses to record if `live` is `false`.
4. Throw `BrowserSTTError` with a fitting code. Core wraps any other error in a general one.
5. Run a blocking engine in a worker.
6. Pass the provider to `createBrowserSTT({ speech })`.

This skeleton is complete but has no engine. It returns the number of samples it received as the text.

```ts
import type { SpeechProvider } from "@browser-stt/core";

export function sampleCounter(): SpeechProvider {
  const toTranscript = (samples: number) => ({ text: `${samples} samples` });

  return {
    id: "sample-counter",
    model: "none",
    defaultLanguage: "en",

    capabilities: () => ({
      languages: ["en"],
      live: true,
      wordTimestamps: false,
      sampleRate: 16000,
    }),

    async initialize({ signal, onProgress }) {
      signal?.throwIfAborted();
      onProgress?.({ phase: "initializing" });
    },

    async transcribe(pcm, { signal }) {
      signal?.throwIfAborted();
      return toTranscript(pcm.length);
    },

    async startLive() {
      let samples = 0;
      return {
        push(pcm) {
          samples += pcm.length;
        },
        finish: async () => toTranscript(samples),
        async cancel() {},
      };
    },

    async dispose() {},
  };
}
```

A real provider also reports download progress, sends `partial` and `commit` events through `onEvent`, and reports a failure in the middle of a live session through `onError`.

## Demo deployment

A push to `main` builds the playground and deploys it to [browser-stt.vercel.app](https://browser-stt.vercel.app). The build settings are in `vercel.json`.
