# Troubleshooting

Every failure is a `BrowserSTTError`. Start with its `code`, `message` and `cause`. The codes are explained in the [core README](../packages/core/README.md#errors). Text in angle brackets below varies.

- [Browser](#browser)
- [WebAssembly and worker](#webassembly-and-worker)
- [CORS](#cors)
- [Content Security Policy](#content-security-policy)
- [Model loading](#model-loading)

## Browser

### The page is not on HTTPS or localhost

- **Symptom**: `initialize()` fails with `unsupported-browser`, "This browser or page lacks crypto.subtle."
- **Cause**: browsers expose `crypto.subtle` only in a secure context. A LAN address such as `http://192.168.1.10` is not one.
- **Fix**: serve the page over HTTPS, or open it on localhost.

### A browser feature is missing

- **Symptom**: `unsupported-browser`, with one of these messages:
  - `This browser or page lacks <features>.`
  - "This browser lacks AbortSignal.any."
  - "This browser cannot decode audio: OfflineAudioContext is missing."
  - "Recording needs microphone and AudioWorklet support, which browsers only expose on HTTPS pages or localhost."
- **Cause**: the browser lacks a [required feature](browser-support.md#expected), or the page is not in a secure context.
- **Fix**: use a browser that has the feature.

### The microphone cannot be opened

- **Symptom**: `record()` fails with `microphone-denied` or `microphone-unavailable`, with the browser's own message.
- **Cause**: `microphone-denied` means that the user, the browser or the operating system refused access. `microphone-unavailable` means that there is no usable device, or that the capture worklet could not be loaded.
- **Fix**: allow the microphone in the site settings, or connect a device. If the device works elsewhere, check the [Vite 7 dev server](#it-fails-on-the-vite-7-dev-server) entry and the [CSP that core needs](../packages/core/README.md#bundlers-and-csp).

"The microphone was disconnected." means that the device went away during a recording.

### The audio file is refused

- **Symptom**: `unsupported-audio`, "The audio could not be decoded."
- **Cause**: the file is damaged, is not audio, or uses a format this browser cannot decode.
- **Fix**: convert the file to a format the browser supports, such as WAV.

## WebAssembly and worker

### It fails on the Vite 7 dev server

- **Symptom**: `initialize()` fails with `wasm-init-failed`, "The engine worker failed." If only core is pre-bundled, `record()` fails with `microphone-unavailable`.
- **Cause**: Vite 7's dependency pre-bundling moves the package code, so the URLs of `worker.js` and `capture-worklet.js` return 404. This was reproduced with Vite 7.3.1 and does not happen with 8.4.6.
- **Fix**: upgrade to Vite 8, or exclude the packages from pre-bundling, as shown in the [provider README](../packages/tinyasr/README.md#bundlers-and-csp).

### worker.js is missing

- **Symptom**: `wasm-init-failed`, "The engine worker failed."
- **Cause**: the request for `worker.js` returned a 404, or the HTML page that a single-page app server sends for unknown paths. The browser reports no details to the SDK.
- **Fix**: find the `worker.js` request in the network panel. It must return JavaScript with a JavaScript content type. Deploy the file, or correct the server's fallback rule.

### tinyasr.wasm is missing

- **Symptom**: `wasm-init-failed`, with one of these messages:
  - one that contains "Could not load tinyasr.wasm: HTTP status 404", or another status
  - a `CompileError` message from the browser. Chrome's message says that it expected the magic word `00 61 73 6d` and found other bytes, such as `3c 21`, which is `<!`.
- **Cause**: for the first message, the server did not return the file. For the second, it returned an HTML fallback page with status 200, which was compiled as WebAssembly.
- **Fix**: find the `tinyasr.wasm` request in the network panel and make the server return the file. Its content type does not matter.

If the request itself fails, for example offline, the code is the same and the message is a network error such as "TypeError: Failed to fetch".

### A Turbopack app fails behind a service worker

- **Symptom**: in a Next.js app built with Turbopack, `initialize()` fails with `wasm-init-failed` and a message containing `Missing worker bootstrap config`.
- **Cause**: the app's service worker returns a cached worker script directly. Turbopack's worker reads its configuration from the URL fragment, which a cached response loses.
- **Fix**: return `new Response(cached.body, cached)` instead of `cached`. The playground does this in [`service-worker.js`](../apps/playground/scripts/service-worker.js); see also its [README](../apps/playground/README.md#offline).

### The engine crashed

- **Symptom**: `inference-failed` with `recoverable: false`. The state is `error`.
- **Cause**: the engine or its worker failed during a job, for example because it ran out of memory, or the worker [stopped responding](#the-engine-stops-responding).
- **Fix**: call `initialize()` again. It starts a new worker and reads the model from the cache.

### The engine stops responding

- **Symptom**: `transcribe()` or `recording.stop()` stays pending for about 2 minutes, then fails with `inference-failed`, "The engine worker stopped responding." It takes longer in a background tab, where browsers slow timers.
- **Cause**: the browser ended the worker without an event, or one engine step took longer than that. The SDK terminates a worker that leaves a message unanswered for 2 minutes. A slow job is not affected as long as the worker keeps answering.
- **Fix**: call `initialize()` again, as after a crash.

If you cancel instead of waiting:

- **File**: an abort settles at once and the state returns to `ready`, even if the worker is dead. The next job then fails with `inference-failed` and the state becomes `error`. Call `initialize()` to start a new worker.
- **Recording**: the microphone is released at once, but `cancel()`, `result` and `dispose()` settle only when the worker is terminated, so within the same 2 minutes.

## CORS

### Self-hosted models on another origin

- **Symptom**: `download-failed`, `Could not download <url>: Failed to fetch`. The text after the colon is the browser's. The console shows a CORS error.
- **Cause**: `baseUrl` or a custom model's `url` is on another origin that does not allow the page to read the file.
- **Fix**: send `Access-Control-Allow-Origin` with the page's origin or `*` on the model files, and on any redirect that leads to them. Or serve the files from the page's origin.

## Content Security Policy

### The policy blocks the engine or the model

- **Symptom**: a CSP violation in the console, and one of these errors:
  - `wasm-init-failed`: `worker-src` blocks the worker, or `script-src` blocks WebAssembly
  - `download-failed`: `connect-src` blocks the model host
- **Cause**: the policy lacks a directive that the SDK needs.
- **Fix**: add the directives in the [provider README](../packages/tinyasr/README.md#bundlers-and-csp). A policy set by header must be sent with `worker.js` too.

## Model loading

### A download fails

- **Symptom**: `download-failed`, `Could not download <url>: <reason>`.
- **Cause**: "HTTP status 404" or another status means that the server answered, but not with the file. Any other reason is a network, CORS or CSP failure.
- **Fix**: for a status, check `baseUrl` and the [file names](model-management.md#self-hosting). Otherwise check the connection and the console, then call `initialize()` again.

### The load stalls

- **Symptom**: `initialize()` stays pending, and `onProgress` is no longer called.
- **Cause**: the connection stalled. The download has no timeout.
- **Fix**: abort when progress stops. This recovers fully: the state returns to `idle`, and the next `initialize()` starts again. Files that were already stored are kept.

```ts
import { ai } from "./ai";

const STALL_MS = 30_000;

export async function initializeUnlessStalled() {
  const controller = new AbortController();
  const startTimer = () => setTimeout(() => controller.abort(), STALL_MS);
  let timer = startTimer();
  try {
    await ai.speech.initialize({
      signal: controller.signal,
      onProgress: () => {
        clearTimeout(timer);
        timer = startTimer();
      },
    });
  } finally {
    clearTimeout(timer);
  }
}
```

`./ai` is the module from the [quick start](../README.md#quick-start). If other callers wait for the same load, it continues until they abort too.

A worker that stops responding after the download ends the load by itself: after about 2 minutes `initialize()` fails with `wasm-init-failed`, "The engine worker stopped responding." Call it again to start a new worker. The limit also covers the request for `tinyasr.wasm`, so a connection that needs longer than that for the file fails in the same way.

### integrity-failed

- **Symptom**: `integrity-failed`, with one of these messages:
  - `<url> does not match its expected SHA-256.`
  - `Could not unzip the model file: <error>`
  - a reason given by the engine
- **Cause**: for the last two messages, the file is not a model that the engine can load. For the first, the server sent different bytes:
  - The response has `Content-Encoding: gzip`, so the browser unpacked the file before the check. Some static servers, such as `sirv`, add this header to every name that ends in `.gz`.
  - The server returned an HTML page with status 200 instead of the file.
  - The file is from another model revision, or the `sha256` of a custom model is wrong.
- **Fix**: serve the files unchanged and without that header, as described under [self-hosting](model-management.md#self-hosting). A mismatched file is not cached, and a recognizer that the engine rejected is deleted from the cache, so you can call `initialize()` again.

### insufficient-storage

- **Symptom**: `insufficient-storage`, "There is not enough storage for the model."
- **Cause**: storing the file would exceed the browser's quota for the site.
- **Fix**: remove models you no longer use with [`deleteModel`](../packages/tinyasr/README.md#model-helpers), or ask the user to free disk space. Then call `initialize()` again.

### A cached model is downloaded again

- **Symptom**: `initialize()` reports the `downloading` phase for a model that was loaded before. Offline it fails with `download-failed`.
- **Cause**: the browser [evicted](model-management.md#eviction) the file, the stored copy no longer matched its hash, or the browser has no usable CacheStorage.
- **Fix**: none is needed online. To make eviction less likely, the app can call `navigator.storage.persist()`. Before going offline, check with [`isModelCached`](../packages/tinyasr/README.md#model-helpers).
