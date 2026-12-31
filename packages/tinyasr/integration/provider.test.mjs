import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { URL } from "node:url";
import { chromium } from "playwright-core";

const CHROME =
  process.env.CHROME_PATH ??
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const ROOT = resolve(import.meta.dirname, "../../..");
const PAGE = "/packages/tinyasr/integration/index.html";
const HUB =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/";
const RECOGNIZER = "en-ru-uk.tzf.gz";
const RECOGNIZER_SHA256 =
  "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53";
const TOTAL_BYTES = 35337796;
const REFERENCE =
  "And so, my fellow Americans: ask not what your country can do for you--ask what you can do for your country.";
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".flac": "audio/flac",
};

const words = (text) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);

async function serve(request, response) {
  const send = (body, type) =>
    response
      .writeHead(200, {
        "Content-Type": type,
        "Cache-Control": "max-age=31536000, immutable",
      })
      .end(body);
  try {
    const { pathname } = new URL(request.url, "http://127.0.0.1");
    if (pathname === `/corrupt/${RECOGNIZER}`) {
      send(Buffer.alloc(4096, 7), "application/octet-stream");
      return;
    }
    const path = join(ROOT, decodeURIComponent(pathname));
    if (!path.startsWith(ROOT + sep)) {
      response.writeHead(403).end();
      return;
    }
    send(
      await readFile(path),
      MIME_TYPES[extname(path)] ?? "application/octet-stream",
    );
  } catch {
    response.writeHead(404).end();
  }
}

function wav(samples, sampleRate) {
  const data = Buffer.from(Int16Array.from(samples).buffer);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

test("tinyasr in Chrome", { timeout: 600_000 }, async (t) => {
  const server = createServer(serve).listen(0, "127.0.0.1");
  await once(server, "listening");
  const directory = await mkdtemp(join(tmpdir(), "tinyasr-"));
  const microphoneFile = join(directory, "microphone.wav");
  let browser;

  try {
    browser = await chromium.launch({
      executablePath: CHROME,
      headless: true,
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${microphoneFile}%noloop`,
      ],
    });
    const context = await browser.newContext();
    const requests = [];
    context.on("request", (request) => requests.push(request.url()));
    const hubRequests = () =>
      requests.filter((url) => new URL(url).hostname === "huggingface.co");
    const page = await context.newPage();
    page.on("console", (message) => {
      if (message.type() === "error") t.diagnostic(message.text());
    });
    page.on("pageerror", (error) => t.diagnostic(String(error)));
    await page.goto(`http://127.0.0.1:${server.address().port}${PAGE}`);
    await page.waitForFunction(() => globalThis.harness, null, {
      timeout: 30_000,
    });
    const call = (method, ...args) =>
      page.evaluate(
        ([name, values]) => globalThis.harness[name](...values),
        [method, args],
      );
    const isModelCached = () =>
      page.evaluate(() => globalThis.tinyasr.isModelCached("en-ru-uk"));
    const transcribesClip = async (t) => {
      const file = await call("transcribe");
      t.diagnostic(`file ${file.ms.toFixed(0)} ms: ${file.text}`);
      assert.deepEqual(words(file.text), words(REFERENCE));
      return file;
    };

    const sampleRate = await page.evaluate(() => globalThis.harness.sampleRate);
    await writeFile(microphoneFile, wav(await call("wavSamples"), sampleRate));

    await t.test("first initialize downloads the model", async (t) => {
      assert.equal(await isModelCached(), false);

      const { progress, ms } = await call("initialize");

      t.diagnostic(`initialize cold ${ms.toFixed(0)} ms`);
      const last = progress
        .filter((event) => event.phase === "downloading")
        .at(-1);
      assert.equal(last.loadedBytes, TOTAL_BYTES);
      assert.equal(last.totalBytes, TOTAL_BYTES);
      assert.equal(await isModelCached(), true);
    });

    await t.test("transcribes a file", async (t) => {
      const file = await transcribesClip(t);

      assert.ok(file.words.length > 0);
      file.words.reduce((previous, word) => {
        assert.ok(word.start > previous, `start of ${word.text}`);
        assert.ok(word.end >= word.start, `end of ${word.text}`);
        return word.start;
      }, -1);
    });

    await t.test("records from the microphone", async (t) => {
      const live = await call("record", 13_500);

      t.diagnostic(`live: ${live.text}`);
      assert.deepEqual(words(live.text), words(REFERENCE));
      assert.ok(live.types.includes("partial"));
      assert.ok(live.types.includes("commit"));
    });

    await t.test("finishes a live session mid-speech", async (t) => {
      const live = await call("finishMidSpeech", 5);

      t.diagnostic(`finish mid-speech: ${live.text}`);
      assert.deepEqual(live.errors, []);
      assert.ok(live.backlog.length > 0);
      assert.deepEqual(
        words(live.text).slice(0, 5),
        words(REFERENCE).slice(0, 5),
      );
    });

    await t.test("cancels a long file and stays usable", async (t) => {
      const cancelled = await call("cancelLongFile", 10, 500);

      assert.equal(cancelled.code, "cancelled");
      t.diagnostic(`cancel latency ${cancelled.latencyMs.toFixed(1)} ms`);
      await transcribesClip(t);
    });

    await t.test("recovers when the worker dies silently", async (t) => {
      await call("startLongFile", 10);
      await sleep(500);
      const workers = page.workers();
      assert.equal(workers.length, 1);
      const closedAt = performance.now();
      workers[0].evaluate(() => globalThis.close()).catch(() => {});

      const outcome = await call("longFileOutcome");

      const elapsedMs = performance.now() - closedAt;
      t.diagnostic(`silent worker noticed after ${elapsedMs.toFixed(0)} ms`);
      assert.deepEqual(outcome, {
        code: "inference-failed",
        recoverable: false,
        state: "error",
      });
      assert.ok(elapsedMs >= 100_000);
      await call("reinitialize");
      await transcribesClip(t);
    });

    await t.test("initializes from the cache", async (t) => {
      await call("dispose");
      const before = hubRequests().length;

      const { ms } = await call("initialize");

      t.diagnostic(`initialize cached ${ms.toFixed(0)} ms`);
      assert.equal(hubRequests().length, before);
    });

    await t.test("works offline", async (t) => {
      await call("dispose");
      await context.setOffline(true);
      try {
        await call("initialize");
        await transcribesClip(t);
      } finally {
        await context.setOffline(false);
      }
    });

    await t.test("replaces a corrupted cached recognizer", async () => {
      await call("dispose");
      await call("corruptCached", HUB + RECOGNIZER);
      const before = hubRequests().length;

      await call("initialize");

      assert.deepEqual(hubRequests().slice(before), [HUB + RECOGNIZER]);
      assert.equal(
        await call("cachedSha256", HUB + RECOGNIZER),
        RECOGNIZER_SHA256,
      );
    });

    await t.test("deletes the model", async () => {
      await call("dispose");
      assert.equal(await isModelCached(), true);

      await page.evaluate(() => globalThis.tinyasr.deleteModel("en-ru-uk"));

      assert.equal(await isModelCached(), false);
    });

    await t.test("rejects a corrupted file from baseUrl", async () => {
      const code = await call("initializeFailure", { baseUrl: "/corrupt" });

      assert.equal(code, "integrity-failed");
      assert.ok(requests.some((url) => url.endsWith(`/corrupt/${RECOGNIZER}`)));
      assert.equal(await call("cachedSha256", HUB + RECOGNIZER), null);
      assert.equal(await isModelCached(), false);
    });
  } finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
