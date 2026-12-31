# Model management

How `@browser-stt/tinyasr` downloads, checks, stores and removes model files.

## Source

Built-in files come from the Hugging Face repository `TelegramMessenger/TinyASR`, pinned to one revision:

```
https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/
```

A model needs its recognizer and the shared VAD file.

| File                 |      Bytes |                                                            SHA-256 |
| :------------------- | ---------: | -----------------------------------------------------------------: |
| `en-ru-uk.tzf.gz`    | 33,400,935 | `5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53` |
| `en-es-it-pt.tzf.gz` | 32,201,841 | `7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20` |
| `fr-de.tzf.gz`       | 32,274,593 | `bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226` |
| `hi-mr-ur.tzf.gz`    | 31,845,582 | `e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed` |
| `silero_vad.onnx.gz` |  1,936,861 | `4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13` |

## Cache

Files are stored in CacheStorage, in the cache `browser-stt-tinyasr-v1`, as downloaded (still gzipped).

The key of a built-in file is its Hugging Face URL, which contains the pinned revision, so a new revision gets a new key. The key does not depend on `baseUrl`. The key of a custom model is its absolute URL.

## Integrity

A download is hashed and compared with the expected SHA-256 before it is stored. A mismatch fails with `integrity-failed`.

Every cached read is hashed again. A built-in file, or a custom model with `sha256`, is compared with that value. A custom model without it is compared with the hash recorded when it was stored. On a mismatch or a read error the file is downloaded again.

## Interrupted downloads

A file is stored only after it has arrived in full and passed the check. An interrupted download stores nothing and starts again from the beginning next time. Files already stored are kept.

## Sharing

Callers in one page that need the same file share one download. Aborting one caller does not stop it for the others; it stops when the last caller leaves. Separate tabs do not share downloads.

## Eviction

The browser can evict stored files at any time when storage is under pressure. Safari also removes script-writable storage, CacheStorage included, of sites not used for 7 days. An evicted file is downloaded again.

The app may ask for `navigator.storage.persist()`. The SDK does not.

## Offline

Cached model files need no network. The page, `worker.js`, `tinyasr.wasm` and the scripts of `@browser-stt/core` are app assets and are not stored by the SDK. Full offline use needs the app's own service worker or HTTP cache.

## Storage unavailable or full

- Unavailable (no CacheStorage, it cannot be opened, or a write fails for a reason other than quota): the SDK continues uncached, and the model is downloaded again next time.
- Full (the write exceeds the quota): the load fails with `insufficient-storage`.

## Self-hosting

Set `baseUrl` to a directory that holds the files under these names. The VAD and the recognizers you use are enough.

- `en-ru-uk.tzf.gz`
- `en-es-it-pt.tzf.gz`
- `fr-de.tzf.gz`
- `hi-mr-ur.tzf.gz`
- `silero_vad.onnx.gz`

Serve the `.gz` files as they are, without `Content-Encoding: gzip`. With that header the browser unpacks the file and the hash check fails.

A cross-origin `baseUrl` needs CORS headers. The SHA-256 values above apply to self-hosted files too.

## Custom models

Serve custom models over HTTPS only.

Without `sha256` the download cannot be verified against a known value. A file replaced at the same URL is also not picked up while the old one is cached; delete the model first, or use a new URL.

## Deleting

`deleteModel(model)` removes that model's recognizer. The shared 1.9 MB VAD file stays.
