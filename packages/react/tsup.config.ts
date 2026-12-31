import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: "esm",
  dts: true,
  target: "es2022",
  splitting: false,
  clean: true,
  banner: { js: '"use client";' },
});
