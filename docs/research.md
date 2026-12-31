# TinyASR in the browser: feasibility findings

Sources used below:

- **measured**: `spike/result.json`, which holds run 1 only.
- **command output**: checks and runs 2 and 3, whose raw output is not kept in the repository.
- **header**: upstream `include/tinyasr.h` at the pinned commit.
- **upstream lib.rs**, **upstream build.sh**: `web/wasm/src/lib.rs` and `web/build.sh` at the pinned commit.
- **spike code**: what `spike/page.js`, `spike/worker.js` and `spike/run.mjs` do.

Header, lib.rs and build.sh statements are upstream claims. We did not test them unless a measured result is given next to them.

## Result

TinyASR ran in a Web Worker in headless Chrome 159.0.8154.113 and transcribed one 11 s English clip, both as a file and as a simulated live session (measured).

- File and live gave the same transcript (measured), and it was the same in all three runs (command output).
- It has the same 22 words in the same order as the reference in `tests/fixtures/README.md`. Punctuation and capitalisation differ.
- The single-thread build needed no cross-origin isolation and no `SharedArrayBuffer` (measured).

| Version | Text |
|:---|---:|
| TinyASR (measured) | And so my fellow Americans. Ask not what your country can do for you. Ask what you can do for your country. |
| Reference (fixtures README) | And so, my fellow Americans: ask not what your country can do for you--ask what you can do for your country. |

This is one clip on one machine. See [Untested](#untested).

## Reproduce

`spike/vendor/` is gitignored, so fetch the engine first. From the repository root:

```sh
curl --fail --location --create-dirs --output spike/vendor/github/web/tinyasr.wasm https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/web/tinyasr.wasm
```

In Windows PowerShell, use `curl.exe`. Compare the SHA-256 with the table below, then:

```sh
cd spike
pnpm install --ignore-workspace
node run.mjs
```

From the spike code:

- `run.mjs` expects Chrome at `C:\Program Files\Google\Chrome\Application\chrome.exe`.
- The page downloads both model files from Hugging Face on each run, so it needs network access.
- Each run overwrites `spike/result.json`.

## Pinned revisions and hashes

| Repository | Licence | Revision | Source |
|:---|---:|---:|---:|
| GitHub `dkaraush/tinyasr` | Apache-2.0 | `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` | command output |
| Hugging Face `TelegramMessenger/TinyASR` | Apache-2.0 | `0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239` | command output |

| File | SHA-256 | Source |
|:---|---:|---:|
| `en-ru-uk.tzf.gz` | `5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53` | measured, command output |
| `silero_vad.onnx.gz` | `4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13` | measured, command output |
| `tinyasr.wasm` | `feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7` | command output |

- Both model files are identical on GitHub and Hugging Face (command output). The browser computed the same hashes from its Hugging Face download (measured).
- The final Hugging Face responses carry `access-control-allow-origin: *` (command output). The page downloaded both files cross-origin (measured).

## Engine exports used

The spike calls these exports. Purposes come from the source named in each row.

| Export | Purpose | Source |
|:---|---:|---:|
| `memory` | Linear memory; exported, unshared, 18 initial pages, no declared maximum | command output |
| `tinyasr_alloc`, `tinyasr_dealloc` | 16-byte aligned buffers for audio, model bytes and strings | upstream lib.rs |
| `tinyasr_clock` | Clock function pointer to pass to `tinyasr_session_new` | upstream lib.rs |
| `tinyasr_version` | Version of the API and model files; returned 10 | header, measured |
| `tinyasr_load` | Loads recognizer and VAD from memory; NULL with a reason on failure | header |
| `tinyasr_free` | Frees the models | header |
| `tinyasr_chunk_ms` | Returned 320; the header does not explain the value | measured |
| `tinyasr_lang_count`, `tinyasr_lang` | Languages of the model; returned `en`, `ru`, `uk` | header, measured |
| `tinyasr_file_new` | Starts a file transcription in one language | header |
| `tinyasr_file_push` | Adds a chunk of audio | header |
| `tinyasr_file_next` | Returns a JSON array of words, or NULL when more audio is needed | header |
| `tinyasr_file_finish` | Marks the end of the audio; drain `tinyasr_file_next` afterwards | header |
| `tinyasr_file_position` | Decoded position in seconds | header |
| `tinyasr_file_free` | Frees the file object | header |
| `tinyasr_session_new` | Starts a live session in one language | header |
| `tinyasr_session_push` | Adds audio and returns a JSON array of events | header |
| `tinyasr_session_finish` | Ends the session and returns a JSON array of events | header |
| `tinyasr_session_free` | Frees the session | header |

- The only import is `env.now` (command output). It returns `performance.now()` in seconds (upstream lib.rs).
- Returned strings are UTF-8 JSON owned by the object and valid only until its next call (header).
- Each recognition takes exactly one language; there is no automatic detection (header). The spike passed `en`.
- The spike passed beam 0, which means the default of 4 (header), and `low_cpu` 0, which the header does not describe.

## File formats

| File | Compressed bytes | Uncompressed bytes | Source |
|:---|---:|---:|---:|
| `en-ru-uk.tzf.gz` | 33,400,935 | 38,257,705 | measured |
| `silero_vad.onnx.gz` | 1,936,861 | 2,204,103 | measured |
| `tinyasr.wasm` | not applicable | 885,977 | command output |

- `tinyasr_load` takes an uncompressed int4 `.tzf` recognizer and a Silero VAD v5 or v6 `.onnx` file (header). It copies both (header).
- The page unpacked both files with `DecompressionStream("gzip")` before loading (spike code), in 171 ms and 13 ms (measured).

## Audio input

- The engine takes mono 32-bit float samples at 16 kHz in the range [-1, 1] (header).
- The test clip is a FLAC file: 44,100 Hz, 2 channels, 11 s (measured).
- Chrome decoded it with `decodeAudioData`, and an `OfflineAudioContext` mixed and resampled it (spike code) to 176,000 samples (measured).

## File mode

- The spike pushes 80,000 samples (5 s) at a time, calls `tinyasr_file_next` until it returns NULL, then finishes and drains again (spike code).
- The 11 s clip ended at position 11 s with 22 words (measured).
- The 110 s input is the same clip repeated ten times (spike code). It ended at position 110 s with 1,079 characters of text (measured). That equals ten copies of the 11 s transcript joined by spaces; the text itself was not kept.
- File mode uses a sliding window of about 2-3 MiB, even for hour-long recordings (header, not tested).

## Live session events

The spike pushed the clip in 100 ms chunks (1,600 samples), paced in real time (spike code). This was not microphone input. All observations are from run 1 (measured).

Every word has the shape `{"text", "start", "end"}`, with times in seconds.

| Event | Observed shape | Count | First arrival | Audio pushed by then |
|:---|---:|---:|---:|---:|
| `partial` | `{"type", "open": [word], "tail": [word]}` | 19 | 102 ms | 0.1 s |
| `eou` | `{"type", "at", "p"}` | 6 | 2,764 ms | 2.5 s |
| `commit` | `{"type", "words": [word]}` | 3 | 3,100 ms | 2.7 s |
| `replace` | not observed | 0 | none | none |

- The first `partial` was empty. The first one with words arrived at 1,105 ms, with 0.9 s of audio pushed.
- `partial` words changed between events. For example, "oppression." became "American." and was committed as "Americans."
- One `commit` arrived at 2.7 s of audio and two at 11.0 s. All came from `tinyasr_session_push`; `tinyasr_session_finish` returned no events.
- The `eou` probabilities `p` were 0.887, 0.166, 0.251, 0.043, 0.05 and 0.744. Above 0.5 means the sentence ends (header).
- `commit` words are final and appended; each `partial` replaces the previous one (header).
- `replace` is sent at finish when a paragraph model is set (header). None was loaded.

## Timestamps

- File and live timestamps differ for the same words (measured).
- The largest start difference is 0.36 s, on the final "country.": 9.92 s in file mode, 10.28 s live (measured).
- The largest end difference is 0.24 s, on "you" in the last sentence: 9.28 s in file mode, 9.04 s live (measured).
- No reference timestamps exist for the clip, so accuracy of either mode is unknown.

## Performance

Machine: Windows 11, Intel Core i5-12450H (command output). Run 1 is measured; runs 2 and 3 are command output.

| Metric | Run 1 | Run 2 | Run 3 |
|:---|---:|---:|---:|
| Engine load | 159 ms | 148 ms | 146 ms |
| 11 s file, total | 1,601 ms | 1,505 ms | 1,480 ms |
| 110 s file, total | 14,775 ms | 14,990 ms | 14,667 ms |
| Longest `tinyasr_file_next`, 110 s file | 1,150 ms | 1,173 ms | 1,106 ms |
| Longest `tinyasr_session_push` | 777 ms | 908 ms | 728 ms |
| Largest live event lag | 1,334 ms | 1,359 ms | 1,170 ms |

Live event lag is the event time minus the end of the audio pushed so far.

Other run 1 values (measured):

| Metric | Value |
|:---|---:|
| Recognizer download | 4,287 ms |
| VAD download | 467 ms |
| WebAssembly instantiate | 8 ms |
| Longest `tinyasr_file_next`, 11 s file | 791 ms |
| `tinyasr_session_finish` | 104 ms |

- A call blocks its thread until it returns, so the spike runs the engine in a worker (spike code).
- The longest live push took longer than the 100 ms of audio it carried (measured).

## Memory

| Point | WebAssembly linear memory | Source |
|:---|---:|---:|
| After instantiate | 1,179,648 bytes | measured |
| After load | 94,240,768 bytes | measured |
| After every later step, including `tinyasr_free` | 94,240,768 bytes | measured |

This is the size of linear memory only. It is not JavaScript heap or process memory, and it does not show whether `tinyasr_free` made space reusable inside the engine.

## Cancellation

- The header lists no cancel function. The spike checks a flag between engine calls, then frees the file object (spike code). A running call is not interrupted.

| Metric | Run 1 | Run 2 | Run 3 |
|:---|---:|---:|---:|
| Cancel posted to acknowledged | 251 ms | 241 ms | 258 ms |

Run 1 is measured; runs 2 and 3 are command output.

- In run 1 the cancel was posted 505 ms into the 110 s file. It stopped at position 2.68 s with 27 characters of text (measured).
- The next 11 s file, on the same loaded models, gave the same text as the first (measured).

## SIMD and threads

- The single-thread build ran with `crossOriginIsolated` false and `SharedArrayBuffer` undefined (measured).
- `tinyasr.wasm` is built with SIMD128 (upstream build.sh), so it needs a browser that supports it. We did not test a browser without it.
- `tinyasr.wasm` has no `tinyasr_web_parallel_for` export (command output). That export exists only in the build with atomics, `tinyasr-mt.wasm` (upstream lib.rs).
- The threaded build uses shared memory imported from the page, 64 MiB at start and up to 1 GiB (upstream build.sh, not tested).
- Relaxed-SIMD builds give the same results (upstream build.sh, not tested).

## Untested

Input and accuracy:

- Microphone capture
- Languages other than English
- Noise, silence and overlapping speech
- Word error rate on a real test set; we used one famous clip, which may be in the training data
- Files over 110 s, and any long file that is not a repeated clip
- Live sessions over 11 s

Browsers and builds:

- Headed Chrome
- Firefox, Safari, Edge and mobile browsers
- Relaxed-SIMD and multi-thread (mt) builds
- Machines other than the one above

Engine features:

- tinypar (paragraphs) and tinylid (language detection)
- Context biasing
- `low_cpu`, and beam values other than the default
- Concurrent sessions

Lifecycle and failure:

- Cancelling a live session
- Invalid or corrupt model files
- Reload after free
- Whether `tinyasr_free` returns memory inside the engine
- Browser caching and offline use
