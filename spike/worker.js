const SAMPLE_RATE = 16000;
const FILE_CHUNK = 80000;
const LIVE_CHUNK = 1600;
const ERROR_BYTES = 512;
const LANGUAGE = "en";
const DEFAULT_BEAM = 0;
const LOW_CPU = 0;
const CANCELLED = Symbol("cancelled");

const channel = new MessageChannel();
let engine;
let models = 0;
let cancelRequested = false;

function yieldToEventLoop() {
  return new Promise(resolve => {
    channel.port1.onmessage = resolve;
    channel.port2.postMessage(null);
  });
}

function sleepUntil(time) {
  return new Promise(resolve => setTimeout(resolve, Math.max(0, time - performance.now())));
}

function readString(pointer) {
  const bytes = new Uint8Array(engine.memory.buffer, pointer);
  return new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0)));
}

function withBuffer(size, use) {
  const pointer = engine.tinyasr_alloc(size);
  if (!pointer) throw new Error(`tinyasr_alloc(${size}) failed`);
  try {
    return use(pointer);
  } finally {
    engine.tinyasr_dealloc(pointer, size);
  }
}

function withBytes(data, use) {
  return withBuffer(data.byteLength, pointer => {
    const source = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    new Uint8Array(engine.memory.buffer, pointer, data.byteLength).set(source);
    return use(pointer);
  });
}

function create(make) {
  return withBuffer(ERROR_BYTES, error => {
    new Uint8Array(engine.memory.buffer)[error] = 0;
    const handle = make(error, ERROR_BYTES);
    if (!handle) throw new Error(readString(error) || "tinyasr returned NULL without an error text");
    return handle;
  });
}

function createForLanguage(make) {
  return withBytes(new TextEncoder().encode(`${LANGUAGE}\0`), language =>
    create((error, errorBytes) => make(language, error, errorBytes)));
}

function timed(longestMs, name, call) {
  const startedAt = performance.now();
  const value = call();
  longestMs[name] = Math.max(longestMs[name] ?? 0, performance.now() - startedAt);
  return value;
}

function longestCall(longestMs) {
  const [name, ms] = Object.entries(longestMs).sort((a, b) => b[1] - a[1])[0] ?? [];
  return { name, ms };
}

function joinWords(words) {
  return words.reduce(
    (text, word) => text + (text === "" || word.join === true ? "" : " ") + word.text,
    "",
  );
}

async function instantiate() {
  const startedAt = performance.now();
  const url = new URL("vendor/github/web/tinyasr.wasm", import.meta.url);
  const { instance } = await WebAssembly.instantiateStreaming(fetch(url), {
    env: { now: () => performance.now() / 1000 },
  });
  engine = instance.exports;
  return { ms: performance.now() - startedAt, version: engine.tinyasr_version() };
}

function load({ model, vad }) {
  const longestMs = {};
  models = withBytes(model, modelPointer => withBytes(vad, vadPointer =>
    create((error, errorBytes) => timed(longestMs, "load", () => engine.tinyasr_load(
      modelPointer, model.length, vadPointer, vad.length, error, errorBytes,
    )))));
  const languages = Array.from({ length: engine.tinyasr_lang_count(models) }, (_, index) =>
    readString(engine.tinyasr_lang(models, index)));
  return { ms: longestMs.load, chunkMs: engine.tinyasr_chunk_ms(models), languages };
}

async function transcribeFile(samples) {
  cancelRequested = false;
  const longestMs = {};
  const words = [];
  let cancelled = false;
  let positionSeconds;
  const startedAt = performance.now();
  const file = createForLanguage((language, error, errorBytes) =>
    engine.tinyasr_file_new(models, language, DEFAULT_BEAM, error, errorBytes));

  const takeTurn = async () => {
    await yieldToEventLoop();
    if (cancelRequested) throw CANCELLED;
  };
  const drain = async () => {
    while (true) {
      await takeTurn();
      const json = timed(longestMs, "next", () => engine.tinyasr_file_next(file));
      if (!json) return;
      words.push(...JSON.parse(readString(json)));
    }
  };

  try {
    for (let offset = 0; offset < samples.length; offset += FILE_CHUNK) {
      const chunk = samples.subarray(offset, offset + FILE_CHUNK);
      await takeTurn();
      withBytes(chunk, pointer =>
        timed(longestMs, "push", () => engine.tinyasr_file_push(file, pointer, chunk.length)));
      await drain();
    }
    await takeTurn();
    timed(longestMs, "finish", () => engine.tinyasr_file_finish(file));
    await drain();
  } catch (error) {
    if (error !== CANCELLED) throw error;
    cancelled = true;
  } finally {
    positionSeconds = engine.tinyasr_file_position(file);
    engine.tinyasr_file_free(file);
  }

  return {
    cancelled,
    totalMs: performance.now() - startedAt,
    positionSeconds,
    longestCall: longestCall(longestMs),
    longestMs,
    text: joinWords(words),
    words,
  };
}

function summarise(events) {
  const byType = {};
  let words = [];
  for (const { ms, audioSeconds, event } of events) {
    byType[event.type] ??= { count: 0, firstMs: ms, firstAudioSeconds: audioSeconds };
    byType[event.type].count++;
    if (event.type === "commit") words.push(...event.words);
    if (event.type === "replace") words = [...event.words];
  }
  return { byType, finalText: joinWords(words) };
}

async function transcribeLive(samples) {
  const longestMs = {};
  const events = [];
  const session = createForLanguage((language, error, errorBytes) => engine.tinyasr_session_new(
    models, language, engine.tinyasr_clock(), DEFAULT_BEAM, LOW_CPU, error, errorBytes,
  ));
  const startedAt = performance.now();
  const record = (json, audioSeconds, finish) => {
    const ms = performance.now() - startedAt;
    for (const event of JSON.parse(readString(json))) events.push({ ms, audioSeconds, finish, event });
  };

  try {
    for (let offset = 0; offset < samples.length; offset += LIVE_CHUNK) {
      const chunk = samples.subarray(offset, offset + LIVE_CHUNK);
      const audioSeconds = (offset + chunk.length) / SAMPLE_RATE;
      await sleepUntil(startedAt + audioSeconds * 1000);
      withBytes(chunk, pointer => record(
        timed(longestMs, "push", () => engine.tinyasr_session_push(session, pointer, chunk.length)),
        audioSeconds,
        false,
      ));
    }
    record(
      timed(longestMs, "finish", () => engine.tinyasr_session_finish(session)),
      samples.length / SAMPLE_RATE,
      true,
    );
  } finally {
    engine.tinyasr_session_free(session);
  }

  return {
    totalMs: performance.now() - startedAt,
    longestPushMs: longestMs.push,
    finishMs: longestMs.finish,
    ...summarise(events),
    events,
  };
}

function free() {
  const longestMs = {};
  timed(longestMs, "free", () => engine.tinyasr_free(models));
  models = 0;
  return { ms: longestMs.free };
}

const steps = { instantiate, load, transcribeFile, transcribeLive, free };

onmessage = async ({ data: { step, input } }) => {
  if (step === "cancel") {
    cancelRequested = true;
    return;
  }
  try {
    const result = await steps[step](input);
    postMessage({ result: { ...result, memoryBytes: engine.memory.buffer.byteLength } });
  } catch (error) {
    postMessage({ error: String(error?.stack ?? error) });
  }
};
