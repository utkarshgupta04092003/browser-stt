# Browser support

## Tested

Chrome 159 on Windows 11 desktop, with the single-thread engine build.

The automated tests cover file transcription, recording, caching and offline model loading. Recording is tested with Chrome's fake audio device playing a file, not with a physical microphone.

## Not tested

- Firefox, Safari and Edge
- Chrome on other platforms
- Mobile browsers

## Expected

A browser that has these features is expected to work. This is derived from the source, not from tests.

| Feature                               |    Files | Recording |
| :------------------------------------ | -------: | --------: |
| Secure context (HTTPS or localhost)   |      yes |       yes |
| WebAssembly SIMD                      |      yes |       yes |
| `Worker` with module scripts          |      yes |       yes |
| `DecompressionStream`                 |      yes |       yes |
| `TransformStream`                     |      yes |       yes |
| `crypto.subtle`                       |      yes |       yes |
| `AbortSignal.any`                     |      yes |       yes |
| `OfflineAudioContext`                 |      yes |        no |
| `navigator.mediaDevices.getUserMedia` |       no |       yes |
| `AudioContext` and `AudioWorkletNode` |       no |       yes |
| CacheStorage                          | optional |  optional |

- `OfflineAudioContext` decodes a `Blob` or an `ArrayBuffer`. An `AudioBuffer` or raw samples do not need it.
- Which audio formats can be decoded depends on the browser.
- Without CacheStorage the model is downloaded on every load.

A missing feature fails with `unsupported-browser`:

- `initialize()` checks WebAssembly SIMD, `Worker`, `DecompressionStream`, `TransformStream`, `crypto.subtle` and `AbortSignal.any`.
- `transcribe()` checks `AbortSignal.any`, and `OfflineAudioContext` when it has to decode.
- `record()` checks `AbortSignal.any`, `getUserMedia` and `AudioWorkletNode`.

Module worker support is used without a check, so its absence appears as another error.

## Secure context

Serve the page over HTTPS or from localhost. Elsewhere the browser does not expose `crypto.subtle`, the microphone or `AudioWorklet`, and `initialize()` already fails.

## Cross-origin isolation

Not needed. The shipped engine is the single-thread build, which does not use `SharedArrayBuffer`, so the page needs no `Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy` header.
