import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { chromium } from "playwright-core";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const ROOT = resolve(import.meta.dirname, "..");
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
};

async function serve(request, response) {
  try {
    const { pathname } = new URL(request.url, "http://127.0.0.1");
    const path = join(ROOT, decodeURIComponent(pathname));
    if (!path.startsWith(ROOT + sep)) {
      response.writeHead(403).end();
      return;
    }
    const body = await readFile(path);
    const type = MIME_TYPES[extname(path)] ?? "application/octet-stream";
    response.writeHead(200, { "Content-Type": type }).end(body);
  } catch {
    response.writeHead(404).end();
  }
}

const server = createServer(serve).listen(0, "127.0.0.1");
await once(server, "listening");

let browser;
try {
  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage();
  page.on("console", message => {
    if (message.type() === "error") console.error("console error:", message.text());
  });
  page.on("pageerror", error => console.error("pageerror:", error));
  await page.goto(`http://127.0.0.1:${server.address().port}/spike/index.html`);
  const result = { browserVersion: browser.version(), ...await page.evaluate(() => window.runSpike()) };
  const json = JSON.stringify(result, null, 2);
  await writeFile(join(import.meta.dirname, "result.json"), `${json}\n`);
  console.log(json);
} finally {
  await browser?.close();
  server.close();
}
