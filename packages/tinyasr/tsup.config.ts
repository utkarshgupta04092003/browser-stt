import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";

const WASM_SHA256 =
  "feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7";

const wasmHash = createHash("sha256")
  .update(readFileSync("assets/tinyasr.wasm"))
  .digest("hex");
if (wasmHash !== WASM_SHA256) {
  throw new Error(`assets/tinyasr.wasm has an unexpected SHA-256: ${wasmHash}`);
}

export default defineConfig({
  entry: ["src/index.ts", "src/worker.ts"],
  format: "esm",
  dts: { entry: "src/index.ts" },
  target: "es2022",
  splitting: false,
  clean: true,
  publicDir: "assets",
});
