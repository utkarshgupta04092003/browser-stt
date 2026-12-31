const MODELS_URL = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/";
const CLIP_URL = new URL("../tests/fixtures/jfk.flac", import.meta.url);
const CLIP_SAMPLE_RATE = 44100;
const ENGINE_SAMPLE_RATE = 16000;
const LONG_REPEATS = 10;
const CANCEL_AFTER_MS = 500;

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} responded ${response.status}`);
  return response.arrayBuffer();
}

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

async function download(name) {
  const url = MODELS_URL + name;
  const downloadStartedAt = performance.now();
  const compressed = await fetchBytes(url);
  const downloadMs = performance.now() - downloadStartedAt;
  const hash = await sha256(compressed);
  const gunzipStartedAt = performance.now();
  const bytes = new Uint8Array(await gunzip(compressed));
  const gunzipMs = performance.now() - gunzipStartedAt;
  return {
    bytes,
    report: {
      url,
      sha256: hash,
      compressedBytes: compressed.byteLength,
      uncompressedBytes: bytes.byteLength,
      downloadMs,
      gunzipMs,
    },
  };
}

async function decodeClip() {
  const encoded = await fetchBytes(CLIP_URL);
  const decoded = await new OfflineAudioContext(1, 1, CLIP_SAMPLE_RATE).decodeAudioData(encoded);
  const resampler = new OfflineAudioContext(1, Math.ceil(decoded.duration * ENGINE_SAMPLE_RATE), ENGINE_SAMPLE_RATE);
  const source = resampler.createBufferSource();
  source.buffer = decoded;
  source.connect(resampler.destination);
  source.start();
  const samples = (await resampler.startRendering()).getChannelData(0).slice();
  return {
    samples,
    report: {
      sampleRate: decoded.sampleRate,
      channels: decoded.numberOfChannels,
      durationSeconds: decoded.duration,
      resampledSamples: samples.length,
    },
  };
}

function repeat(samples, times) {
  const repeated = new Float32Array(samples.length * times);
  for (let index = 0; index < times; index++) repeated.set(samples, index * samples.length);
  return repeated;
}

function startWorker() {
  const worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
  const run = (step, input, transfer = []) => new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.result));
    worker.onerror = event => reject(new Error(event.message || "worker.js failed to start"));
    worker.postMessage({ step, input }, transfer);
  });
  const cancel = () => worker.postMessage({ step: "cancel" });
  return { run, cancel, terminate: () => worker.terminate() };
}

function withTextLengthOnly({ words, text, ...numbers }) {
  return { ...numbers, textLength: text.length };
}

async function cancelMidway({ run, cancel }, samples) {
  const startedAt = performance.now();
  let cancelPostedAt;
  const timer = setTimeout(() => {
    cancelPostedAt = performance.now();
    cancel();
  }, CANCEL_AFTER_MS);
  const outcome = await run("transcribeFile", samples);
  const acknowledgedAt = performance.now();
  clearTimeout(timer);
  return {
    ...withTextLengthOnly(outcome),
    cancelPostedAfterMs: cancelPostedAt - startedAt,
    cancelToAcknowledgementMs: acknowledgedAt - cancelPostedAt,
  };
}

window.runSpike = async () => {
  const model = await download("en-ru-uk.tzf.gz");
  const vad = await download("silero_vad.onnx.gz");
  const clip = await decodeClip();
  const longClip = repeat(clip.samples, LONG_REPEATS);
  const worker = startWorker();
  try {
    const instantiate = await worker.run("instantiate");
    const load = await worker.run(
      "load",
      { model: model.bytes, vad: vad.bytes },
      [model.bytes.buffer, vad.bytes.buffer],
    );
    const file = await worker.run("transcribeFile", clip.samples);
    const live = await worker.run("transcribeLive", clip.samples);
    const longFile = withTextLengthOnly(await worker.run("transcribeFile", longClip));
    const cancelledFile = await cancelMidway(worker, longClip);
    const fileAfterCancel = await worker.run("transcribeFile", clip.samples);
    const free = await worker.run("free");
    return {
      userAgent: navigator.userAgent,
      crossOriginIsolated,
      sharedArrayBuffer: typeof SharedArrayBuffer,
      model: model.report,
      vad: vad.report,
      clip: clip.report,
      instantiate,
      load,
      file,
      live,
      longFile,
      cancelledFile,
      fileAfterCancel: { ...fileAfterCancel, textEqualsFirstRun: fileAfterCancel.text === file.text },
      free,
    };
  } finally {
    worker.terminate();
  }
};
