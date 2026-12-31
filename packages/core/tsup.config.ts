import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/capture-worklet.ts"],
  format: "esm",
  dts: { entry: "src/index.ts" },
  target: "es2022",
  splitting: false,
  clean: true,
});
