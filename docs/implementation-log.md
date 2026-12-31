# Implementation log

## Decisions

- **The engine runs in a Web Worker.** Engine calls are synchronous, and single calls took over a second. A worker can also be terminated, which discards the engine together with its memory. See [why a worker](architecture.md#why-a-worker).
- **Core knows only a provider interface.** Other engines can be added without changing core. See [the provider boundary](architecture.md#the-provider-boundary).
- **The single-thread engine build is shipped.** It does not use `SharedArrayBuffer`, so the page needs no [cross-origin isolation](browser-support.md#cross-origin-isolation).
- **Built-in models are pinned to one revision.** The cache key contains the revision, so a new revision gets a new key. See [cache](model-management.md#cache).
- **Model files are hashed after the download and on every cached read.** A damaged cached file is downloaded again. See [integrity](model-management.md#integrity).
- **Audio files are decoded at the provider's sample rate.** They need no further resampling.
- **Audio passed by the app is copied, not transferred.** The input stays usable.
- **A worker that is silent for 2 minutes is terminated.** The limit is about 100 times the longest engine step measured on a laptop, to leave room for slow phones. Checks are counted rather than clock time, so waking from sleep adds at most one check. See [errors](architecture.md#errors).

## Problems and solutions

- **The engine has no cancel function.** The worker processes a file step by step and can drop the job between steps. See [cancellation](architecture.md#cancellation).
- **A browser can end a worker without an event, which left jobs pending forever.** The provider now checks for silence, as described above.
- **Vite 7's pre-bundling breaks the URLs of `worker.js` and `capture-worklet.js`.** The packages are excluded from pre-bundling there. Vite 8.4.6 does not have the problem. See [troubleshooting](troubleshooting.md#it-fails-on-the-vite-7-dev-server).
- **Vite production builds inlined `capture-worklet.js` as a `data:` URL, which `script-src 'self'` blocks.** Core now loads it with the query `?no-inline`.
- **A cached worker script fails in a Turbopack build.** A cached response loses the URL fragment that holds the worker's configuration. The playground's service worker returns a new response. See [troubleshooting](troubleshooting.md#a-turbopack-app-fails-behind-a-service-worker).
- **Some static servers send `.gz` files with `Content-Encoding: gzip`, so the hash check fails.** The files must be served without that header. See [self-hosting](model-management.md#self-hosting).
- **A missing `tinyasr.wasm` gave a `CompileError` that did not mention the file.** The worker now checks the HTTP status and names the file. An HTML fallback page with status 200 still gives the `CompileError`.
- **A missing `TransformStream` appeared as another error.** The provider now checks for it. Core also checks for `AbortSignal.any` before each job.
- **`VoiceInput` did not report that a new recording had cleared the transcript.** `onTranscript` now fires on every change, including to the empty text.

## Untested

- Firefox, Safari, Edge, mobile browsers, and Chrome on platforms other than Windows
- A physical microphone: the automated tests use Chrome's fake audio device
- The models `en-es-it-pt`, `fr-de` and `hi-mr-ur` on speech, and `en-ru-uk` on languages other than English
- Accuracy on a real test set, and on noise, silence or overlapping speech
- The accuracy of the timestamps: the test clip has no reference timestamps
- Files over 110 s, and long files that are not a repeated clip
- The 2-minute limit on a slow phone: it is derived from measurements on one laptop
- A real computer sleep during a job: it was only imitated, by suspending all Chrome processes for 150 seconds during a file job, which then finished normally
- The multi-thread and relaxed-SIMD engine builds
- Browsers without module worker support, which the SDK does not check for
