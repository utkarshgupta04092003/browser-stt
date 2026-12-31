import { defineConfig } from "../../apps/playground/playwright";
import { APP_DIR, BASE_URL, MICROPHONE_FILE } from "./paths";

export default defineConfig({
  testDir: ".",
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 60_000 },
  reporter: "list",
  outputDir: "../../apps/playground/.next/test-results",
  globalSetup: "./global-setup.ts",
  use: {
    baseURL: BASE_URL,
    channel: "chrome",
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${MICROPHONE_FILE}%noloop`,
      ],
    },
  },
  webServer: {
    command: "pnpm start",
    cwd: APP_DIR,
    url: BASE_URL,
    reuseExistingServer: false,
  },
});
