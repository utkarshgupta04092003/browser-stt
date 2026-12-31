import { describe, expect, it, vi } from "vitest";
import { listModels, tinyASR } from "../src/index";
import type { ModelId, TinyASROptions } from "../src/index";

const resolutions: [TinyASROptions, string, string | undefined][] = [
  [{}, "en-ru-uk", "en"],
  [{ language: "ru" }, "en-ru-uk", "ru"],
  [{ language: "es" }, "en-es-it-pt", "es"],
  [{ language: "de" }, "fr-de", "de"],
  [{ language: "hi-Deva" }, "hi-mr-ur", "hi-Deva"],
  [{ model: "en-ru-uk" }, "en-ru-uk", "en"],
  [{ model: "fr-de" }, "fr-de", undefined],
  [{ model: { url: "/m.gz", languages: ["de", "en"] } }, "/m.gz", "en"],
  [{ model: { url: "/m.gz", languages: ["de"] } }, "/m.gz", undefined],
];

const invalid: TinyASROptions[] = [
  { model: "nope" as ModelId },
  { language: "xx" },
  { model: "fr-de", language: "en" },
  { model: { url: "", languages: ["en"] } },
  { model: { url: "/m.gz", languages: [] } },
];

describe("model resolution", () => {
  it.each(resolutions)("resolves %j", (options, model, defaultLanguage) => {
    const provider = tinyASR(options);

    expect(provider.id).toBe("tinyasr");
    expect(provider.model).toBe(model);
    expect(provider.defaultLanguage).toBe(defaultLanguage);
  });

  it("describes the engine capabilities", () => {
    expect(tinyASR().capabilities()).toEqual({
      languages: ["en", "ru", "uk"],
      live: true,
      wordTimestamps: true,
      sampleRate: 16000,
    });
  });

  it.each(invalid)("throws invalid-argument for %j", (options) => {
    expect(() => tinyASR(options)).toThrow(
      expect.objectContaining({ code: "invalid-argument" }),
    );
  });

  it("can be created without browser globals", () => {
    for (const name of [
      "window",
      "document",
      "location",
      "navigator",
      "caches",
      "fetch",
      "Worker",
      "crypto",
      "DecompressionStream",
    ]) {
      vi.stubGlobal(name, undefined);
    }

    expect(() => tinyASR()).not.toThrow();
    expect(() =>
      tinyASR({ model: { url: "/m.gz", languages: ["en"] } }),
    ).not.toThrow();
  });

  it("lists the catalogue with recognizer plus VAD sizes", () => {
    expect(listModels()).toEqual([
      {
        id: "en-ru-uk",
        languages: ["en", "ru", "uk"],
        downloadBytes: 35337796,
      },
      {
        id: "en-es-it-pt",
        languages: ["es", "it", "pt"],
        downloadBytes: 34138702,
      },
      { id: "fr-de", languages: ["fr", "de"], downloadBytes: 34211454 },
      {
        id: "hi-mr-ur",
        languages: ["hi", "hi-Deva", "mr", "mr-Deva", "ur"],
        downloadBytes: 33782443,
      },
    ]);
  });
});
