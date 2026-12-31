import type { Word } from "@browser-stt/core";

export type EngineEvent =
  | { type: "partial"; open: Word[]; tail: Word[] }
  | { type: "commit"; words: Word[] }
  | { type: "eou"; at: number; p: number };

export type Reply =
  { result: unknown } | { rejected: string } | { crashed: string };

export type Handlers = typeof handlers;

type Pointer = number;

interface TinyASR {
  memory: WebAssembly.Memory;
  tinyasr_alloc(size: number): Pointer;
  tinyasr_dealloc(pointer: Pointer, size: number): void;
  tinyasr_clock(): Pointer;
  tinyasr_load(
    recognizer: Pointer,
    recognizerBytes: number,
    vad: Pointer,
    vadBytes: number,
    reason: Pointer,
    reasonBytes: number,
  ): Pointer;
  tinyasr_file_new(
    models: Pointer,
    language: Pointer,
    beam: number,
    reason: Pointer,
    reasonBytes: number,
  ): Pointer;
  tinyasr_file_push(file: Pointer, pcm: Pointer, samples: number): void;
  tinyasr_file_next(file: Pointer): Pointer;
  tinyasr_file_finish(file: Pointer): void;
  tinyasr_file_free(file: Pointer): void;
  tinyasr_session_new(
    models: Pointer,
    language: Pointer,
    clock: Pointer,
    beam: number,
    lowCpu: number,
    reason: Pointer,
    reasonBytes: number,
  ): Pointer;
  tinyasr_session_push(
    session: Pointer,
    pcm: Pointer,
    samples: number,
  ): Pointer;
  tinyasr_session_finish(session: Pointer): Pointer;
  tinyasr_session_free(session: Pointer): void;
}

const FILE_CHUNK_SAMPLES = 80000;
const REASON_BYTES = 512;
const DEFAULT_BEAM = 0;
const LOW_CPU = 0;

class Rejection extends Error {}

let engine: TinyASR;
let models: Pointer = 0;
let file: Pointer = 0;
let fileBatches: Iterator<Word[], void> | undefined;
let session: Pointer = 0;

function readString(pointer: Pointer): string {
  const bytes = new Uint8Array(engine.memory.buffer, pointer);
  return new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0)));
}

function withBuffer<T>(size: number, use: (pointer: Pointer) => T): T {
  const pointer = engine.tinyasr_alloc(size);
  if (!pointer) throw new Error(`Could not allocate ${size} bytes.`);
  try {
    return use(pointer);
  } finally {
    engine.tinyasr_dealloc(pointer, size);
  }
}

function withBytes<T>(data: ArrayBufferView, use: (pointer: Pointer) => T): T {
  return withBuffer(Math.max(data.byteLength, 1), (pointer) => {
    new Uint8Array(engine.memory.buffer, pointer).set(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    );
    return use(pointer);
  });
}

function create(make: (reason: Pointer) => Pointer): Pointer {
  return withBuffer(REASON_BYTES, (reason) => {
    new Uint8Array(engine.memory.buffer)[reason] = 0;
    const handle = make(reason);
    if (!handle) {
      throw new Rejection(readString(reason) || "The engine gave no reason.");
    }
    return handle;
  });
}

function createForLanguage(
  code: string,
  make: (language: Pointer, reason: Pointer) => Pointer,
): Pointer {
  return withBytes(new TextEncoder().encode(`${code}\0`), (language) =>
    create((reason) => make(language, reason)),
  );
}

async function gunzip(contents: ArrayBuffer): Promise<Uint8Array> {
  const bytes = new Uint8Array(contents);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const unzipped = new Blob([contents])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  try {
    return new Uint8Array(await new Response(unzipped).arrayBuffer());
  } catch (error) {
    throw new Rejection(`Could not unzip the model file: ${error}`);
  }
}

function* drainFile(): Generator<Word[], void> {
  while (true) {
    const json = engine.tinyasr_file_next(file);
    yield json ? JSON.parse(readString(json)) : [];
    if (!json) return;
  }
}

function* transcribeFile(pcm: Float32Array): Generator<Word[], void> {
  for (let start = 0; start < pcm.length; start += FILE_CHUNK_SAMPLES) {
    const chunk = pcm.subarray(start, start + FILE_CHUNK_SAMPLES);
    withBytes(chunk, (pointer) =>
      engine.tinyasr_file_push(file, pointer, chunk.length),
    );
    yield [];
    yield* drainFile();
  }
  engine.tinyasr_file_finish(file);
  yield [];
  yield* drainFile();
}

function endJob(): void {
  engine.tinyasr_file_free(file);
  engine.tinyasr_session_free(session);
  file = 0;
  fileBatches = undefined;
  session = 0;
}

const handlers = {
  async load(files: { recognizer: ArrayBuffer; vad: ArrayBuffer }) {
    const wasm = await fetch(new URL("./tinyasr.wasm", import.meta.url));
    if (!wasm.ok) {
      throw new Error(
        `Could not load tinyasr.wasm: HTTP status ${wasm.status}`,
      );
    }
    const { instance } = await WebAssembly.instantiate(
      await wasm.arrayBuffer(),
      { env: { now: () => performance.now() / 1000 } },
    );
    engine = instance.exports as unknown as TinyASR;
    const recognizer = await gunzip(files.recognizer);
    const vad = await gunzip(files.vad);
    models = withBytes(recognizer, (recognizerPointer) =>
      withBytes(vad, (vadPointer) =>
        create((reason) =>
          engine.tinyasr_load(
            recognizerPointer,
            recognizer.length,
            vadPointer,
            vad.length,
            reason,
            REASON_BYTES,
          ),
        ),
      ),
    );
  },

  startFile({ pcm, language }: { pcm: Float32Array; language: string }) {
    endJob();
    file = createForLanguage(language, (code, reason) =>
      engine.tinyasr_file_new(models, code, DEFAULT_BEAM, reason, REASON_BYTES),
    );
    fileBatches = transcribeFile(pcm);
  },

  nextWords(): Word[] | null {
    const batch = fileBatches?.next();
    if (batch && !batch.done) return batch.value;
    endJob();
    return null;
  },

  startLive({ language }: { language: string }) {
    endJob();
    session = createForLanguage(language, (code, reason) =>
      engine.tinyasr_session_new(
        models,
        code,
        engine.tinyasr_clock(),
        DEFAULT_BEAM,
        LOW_CPU,
        reason,
        REASON_BYTES,
      ),
    );
  },

  pushLive({ pcm }: { pcm: Float32Array }): EngineEvent[] {
    const json = withBytes(pcm, (pointer) =>
      readString(engine.tinyasr_session_push(session, pointer, pcm.length)),
    );
    return JSON.parse(json);
  },

  finishLive(): EngineEvent[] {
    const json = readString(engine.tinyasr_session_finish(session));
    endJob();
    return JSON.parse(json);
  },

  endJob,
};

async function run(method: keyof Handlers, args: unknown): Promise<Reply> {
  try {
    const handler = handlers[method] as (args: unknown) => unknown;
    return { result: await handler(args) };
  } catch (error) {
    return error instanceof Rejection
      ? { rejected: error.message }
      : { crashed: String(error) };
  }
}

let queue = Promise.resolve();

globalThis.onmessage = ({
  data: { method, args },
}: MessageEvent<{ method: keyof Handlers; args: unknown }>) => {
  queue = queue.then(async () => postMessage(await run(method, args)));
};
