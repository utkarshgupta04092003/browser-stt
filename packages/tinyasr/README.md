# @browser-stt/tinyasr

Speech-to-text provider for `@browser-stt/core`. It runs TinyASR as WebAssembly in a Web Worker, with file and live transcription.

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

await ai.dispose();
```

`initialize` downloads the model if it is not cached. Calling `tinyASR()` touches no browser API, so it is safe during server rendering.

## Options

`tinyASR(options)` accepts:

- `language`: the language used when a call names none. It also picks the model when `model` is omitted.
- `model`: a built-in model id or a custom model. Default: the first built-in model that offers `language`, or English.
- `baseUrl`: where to load the built-in model files and the VAD from, instead of Hugging Face. It may be relative, such as `/models`. See [model management](https://github.com/utkarshgupta04092003/browser-stt/blob/main/docs/model-management.md).

## Models

| Model         |                    Languages | Download |
| :------------ | ---------------------------: | -------: |
| `en-ru-uk`    |                   en, ru, uk |  35.3 MB |
| `en-es-it-pt` |                   es, it, pt |  34.1 MB |
| `fr-de`       |                       fr, de |  34.2 MB |
| `hi-mr-ur`    | hi, hi-Deva, mr, mr-Deva, ur |  33.8 MB |

Download sizes include the 1.9 MB voice activity detection (VAD) file, which all models share.

## Custom models

```ts
import { tinyASR } from "@browser-stt/tinyasr";

const speech = tinyASR({
  language: "en",
  model: {
    url: "https://example.com/my-model.tzf.gz",
    languages: ["en"],
    sha256: "<SHA-256 of the file as served>",
  },
});
```

`url` and a non-empty `languages` are required. The file must be a recognizer that the shipped TinyASR engine can load. `sha256` is optional but recommended. `baseUrl` does not change `url`, but still applies to the VAD.

## Model helpers

```ts
import { deleteModel, isModelCached, listModels } from "@browser-stt/tinyasr";

const models = listModels();
const cached = await isModelCached("en-ru-uk");
await deleteModel("en-ru-uk");
```

- `listModels()` returns `id`, `languages` and `downloadBytes` for each built-in model.
- `isModelCached(model)` is `true` only if both the model and the VAD are in the cache. It checks presence, not content.
- `deleteModel(model)` removes the model and keeps the shared VAD.

`isModelCached` and `deleteModel` accept a built-in id or a custom model. Without CacheStorage they return `false` and do nothing.

## Languages

Each transcription or recording uses one language; there is no automatic detection. The default is the `language` option, or else `en` if the model offers it.

English is only in `en-ru-uk`. If you name a model without English and give no `language`, there is no default, so pass one on every call:

```ts
import { createBrowserSTT } from "@browser-stt/core";
import { tinyASR } from "@browser-stt/tinyasr";

const ai = createBrowserSTT({ speech: tinyASR({ model: "fr-de" }) });

await ai.speech.initialize();
await ai.speech.transcribe(file, { language: "fr" });
```

## Errors

Errors are `BrowserSTTError`, with the codes listed in the `@browser-stt/core` README. Specific to this provider:

- `invalid-argument`: `tinyASR()` throws it at once for an unknown model id, a language the model does not have, or a custom model without `url` or `languages`.
- `unsupported-browser`: WebAssembly SIMD, `Worker`, `DecompressionStream`, `TransformStream`, `crypto.subtle` or `AbortSignal.any` is missing. The message names it. `crypto.subtle` needs HTTPS or localhost.
- `download-failed`: a model file request failed.
- `integrity-failed`: a downloaded file did not match its SHA-256, or the engine rejected the model files. In the second case the cached model is deleted.
- `insufficient-storage`: the browser's storage quota is full.
- `wasm-init-failed`: the worker or the WebAssembly engine could not start, or the worker stopped responding for about 2 minutes while loading.
- `inference-failed`: the engine failed during transcription. With `recoverable: false` the engine has crashed, or its worker stopped responding for about 2 minutes, and `initialize()` must be called again.

## Bundlers and CSP

The worker and the WebAssembly file are loaded through `new URL(..., import.meta.url)`.

The Vite 8 dev server needs no configuration (checked with 8.4.6). The Vite 7 dev server needs both packages left out of pre-bundling (seen with 7.3.1):

```ts
export default {
  optimizeDeps: {
    exclude: ["@browser-stt/core", "@browser-stt/tinyasr"],
  },
};
```

The Content Security Policy needs:

- `worker-src 'self'`
- `script-src 'self' 'wasm-unsafe-eval'`
- `connect-src 'self' https://huggingface.co https://*.hf.co`, or `'self'` and the origin of your own `baseUrl`

A worker takes its policy from the response that serves its script, so if you set CSP by header, send it with `worker.js` too.

## Privacy

The only network use is model downloads plus the package's own worker and WebAssembly files. Audio never leaves the page.

## Integration tests

Run these from a checkout of the repository. They need built packages, an installed Chrome and network access.

```sh
pnpm build
cd packages/tinyasr
pnpm test:integration
```

## Attribution

- [TinyASR](https://github.com/dkaraush/tinyasr), Apache-2.0, commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`. Its unmodified `web/tinyasr.wasm` is shipped in this package.
- The models were trained primarily on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) (ESPnet, CC BY 3.0).
- [Silero VAD](https://github.com/snakers4/silero-vad), MIT, downloaded at runtime.
