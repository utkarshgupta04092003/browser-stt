import {
  expect,
  test,
  type BrowserContext,
  type Page,
} from "../../apps/playground/playwright";
import { AUDIO_FILE, BASE_URL } from "./paths";

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);

const REFERENCE = words(
  "And so, my fellow Americans: ask not what your country can do for you--ask what you can do for your country.",
);

test.describe.serial("playground", () => {
  let context: BrowserContext;
  let page: Page;

  const status = () => page.getByTestId("status");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const region = (name: string) =>
    page.getByRole("region", { name, exact: true });

  const expectTranscript = () =>
    expect
      .poll(async () =>
        words(await region("Transcript").getByTestId("transcript").innerText()),
      )
      .toEqual(REFERENCE);

  const transcribeFile = async () => {
    await page.getByLabel("Choose audio file").setInputFiles(AUDIO_FILE);
    await expectTranscript();
  };

  const loadCachedModel = async () => {
    await button("Load model").click();
    await expect(status()).toHaveText("Ready");
  };

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({
      baseURL: BASE_URL,
      permissions: ["microphone", "clipboard-read", "clipboard-write"],
    });
    page = await context.newPage();
    await page.goto("/");
  });

  test.afterAll(async () => {
    await context.close();
  });

  test("transcribes a file and copies the text", async () => {
    await expect(status()).toHaveText("Model not downloaded");
    await button("Download model").click();
    await expect(
      page.getByRole("progressbar", { name: "Model download" }),
    ).toBeVisible();
    await expect(status()).toHaveText("Ready");

    await transcribeFile();

    await button("Copy").click();
    await expect
      .poll(async () =>
        words(await page.evaluate(() => navigator.clipboard.readText())),
      )
      .toEqual(REFERENCE);
    for (const term of ["Real-time factor", "File processing time"]) {
      await expect(
        region("Performance")
          .locator("dt", { hasText: term })
          .locator("xpath=following-sibling::dd[1]"),
      ).toHaveText(/\d/);
    }
  });

  test("transcribes the microphone", async () => {
    await button("Clear").click();
    await button("Start recording").click();
    await expect(status()).toHaveText("Recording");
    await page.waitForTimeout(13_500);
    await button("Stop recording").click();
    await expect(status()).toHaveText("Ready");

    await expectTranscript();
  });

  test("uses the cached model after a reload", async () => {
    await page.reload();
    await expect(status()).toHaveText("Model cached, not loaded");
    const hubRequests: string[] = [];
    context.on("request", (request) => {
      if (new URL(request.url()).hostname === "huggingface.co") {
        hubRequests.push(request.url());
      }
    });

    await loadCachedModel();

    expect(hubRequests).toEqual([]);
  });

  test("works after a full offline reload", async () => {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    try {
      await page.reload();
      await loadCachedModel();
      await transcribeFile();
    } finally {
      await context.setOffline(false);
    }
  });

  test("explains denied microphone permission", async ({ browser }) => {
    const pageSession = await context.newCDPSession(page);
    const { targetInfo } = await pageSession.send("Target.getTargetInfo");
    const browserSession = await browser.newBrowserCDPSession();
    await browserSession.send("Browser.setPermission", {
      permission: { name: "microphone" },
      setting: "denied",
      origin: BASE_URL,
      browserContextId: targetInfo.browserContextId,
    });

    await button("Start recording").click();

    await expect(region("Transcription").getByRole("alert")).toContainText(
      "Microphone",
    );
    await expect(status()).toHaveText("Ready");
  });
});
