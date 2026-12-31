import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

const DIST = resolve(import.meta.dirname, "../dist");
const TEMPLATE = resolve(import.meta.dirname, "service-worker.js");

const requirements = {
  "app icon": ({ url }) => /^\/icon.*\.svg$/.test(url),
  "engine worker": ({ url, contents }) =>
    url.endsWith(".js") && contents.includes("tinyasr_session_new"),
  "engine wasm": ({ url }) => url.endsWith(".wasm"),
  "capture worklet": ({ url, contents }) =>
    url.endsWith(".js") && contents.includes("registerProcessor"),
};

const icons = (await readdir(DIST)).filter((name) =>
  /^icon.*\.svg$/.test(name),
);
const staticEntries = await readdir(join(DIST, "_next", "static"), {
  recursive: true,
  withFileTypes: true,
});
const staticFiles = staticEntries
  .filter((entry) => entry.isFile())
  .map((entry) =>
    relative(DIST, join(entry.parentPath, entry.name)).replaceAll(sep, "/"),
  )
  .sort();

const files = await Promise.all(
  ["index.html", ...icons, ...staticFiles].map(async (path) => ({
    url: path === "index.html" ? "/" : `/${path}`,
    contents: await readFile(join(DIST, path)),
  })),
);

for (const [name, matches] of Object.entries(requirements)) {
  if (!files.some(matches)) {
    throw new Error(`The build output has no ${name}.`);
  }
}

const hash = createHash("sha256");
for (const { url, contents } of files) hash.update(url).update(contents);
const version = hash.digest("hex");
const urls = JSON.stringify(files.map(({ url }) => url));

const template = await readFile(TEMPLATE, "utf8");
await writeFile(
  join(DIST, "sw.js"),
  template.replace("__VERSION__", version).replace('"__FILES__"', () => urls),
);
