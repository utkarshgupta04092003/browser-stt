import { BrowserSTTError } from "@browser-stt/core";
import type { ModelFile } from "./model-store";

export type ModelId = "en-ru-uk" | "en-es-it-pt" | "fr-de" | "hi-mr-ur";

export interface CustomModel {
  url: string;
  languages: string[];
  sha256?: string;
}

export interface ModelInfo {
  id: ModelId;
  languages: string[];
  downloadBytes: number;
}

export interface TinyASROptions {
  language?: string;
  model?: ModelId | CustomModel;
  baseUrl?: string;
}

export interface ResolvedModel {
  name: string;
  languages: string[];
  defaultLanguage?: string;
  recognizer: ModelFile;
  vad: ModelFile;
}

interface CatalogueFile {
  name: string;
  bytes: number;
  sha256: string;
}

interface CatalogueModel {
  id: ModelId;
  languages: string[];
  file: CatalogueFile;
}

const BASE_URL =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/";

const VAD: CatalogueFile = {
  name: "silero_vad.onnx.gz",
  bytes: 1936861,
  sha256: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
};

const catalogue: CatalogueModel[] = [
  {
    id: "en-ru-uk",
    languages: ["en", "ru", "uk"],
    file: {
      name: "en-ru-uk.tzf.gz",
      bytes: 33400935,
      sha256:
        "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53",
    },
  },
  {
    id: "en-es-it-pt",
    languages: ["es", "it", "pt"],
    file: {
      name: "en-es-it-pt.tzf.gz",
      bytes: 32201841,
      sha256:
        "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20",
    },
  },
  {
    id: "fr-de",
    languages: ["fr", "de"],
    file: {
      name: "fr-de.tzf.gz",
      bytes: 32274593,
      sha256:
        "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226",
    },
  },
  {
    id: "hi-mr-ur",
    languages: ["hi", "hi-Deva", "mr", "mr-Deva", "ur"],
    file: {
      name: "hi-mr-ur.tzf.gz",
      bytes: 31845582,
      sha256:
        "e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed",
    },
  },
];

function invalidArgument(message: string): BrowserSTTError {
  return new BrowserSTTError("invalid-argument", message);
}

function locate(
  { name, bytes, sha256 }: CatalogueFile,
  baseUrl: string,
): ModelFile {
  return {
    url: baseUrl.replace(/\/?$/, "/") + name,
    cacheKey: BASE_URL + name,
    bytes,
    sha256,
  };
}

function resolveCustom({ url, languages, sha256 }: CustomModel) {
  if (!url || !languages?.length) {
    throw invalidArgument("A custom model needs a url and its languages.");
  }
  return {
    name: url,
    languages,
    recognizer: { url, sha256: sha256?.toLowerCase() },
  };
}

function resolveCatalogue(
  id: ModelId | undefined,
  language: string,
  baseUrl: string,
) {
  const model = catalogue.find((candidate) =>
    id === undefined
      ? candidate.languages.includes(language)
      : candidate.id === id,
  );
  if (!model) {
    throw invalidArgument(
      id === undefined
        ? `No model offers the language "${language}".`
        : `Unknown model "${id}".`,
    );
  }
  return {
    name: model.id,
    languages: model.languages,
    recognizer: locate(model.file, baseUrl),
  };
}

export function resolveModel({
  language,
  model,
  baseUrl = BASE_URL,
}: TinyASROptions): ResolvedModel {
  const resolved =
    typeof model === "object"
      ? resolveCustom(model)
      : resolveCatalogue(model, language ?? "en", baseUrl);
  const { name, languages } = resolved;
  if (language !== undefined && !languages.includes(language)) {
    throw invalidArgument(
      `The model "${name}" does not offer the language "${language}".`,
    );
  }
  return {
    ...resolved,
    defaultLanguage: language ?? languages.find((code) => code === "en"),
    vad: locate(VAD, baseUrl),
  };
}

export function listModels(): ModelInfo[] {
  return catalogue.map(({ id, languages, file }) => ({
    id,
    languages: [...languages],
    downloadBytes: file.bytes + VAD.bytes,
  }));
}
