import type { SpeechProvider } from "@browser-stt/core";
import { resolveModel } from "./catalogue";
import type { CustomModel, ModelId, TinyASROptions } from "./catalogue";
import { areCached, deleteCached } from "./model-store";
import { createProvider } from "./provider";

export { listModels } from "./catalogue";
export type {
  CustomModel,
  ModelId,
  ModelInfo,
  TinyASROptions,
} from "./catalogue";

export function tinyASR(options: TinyASROptions = {}): SpeechProvider {
  return createProvider(resolveModel(options));
}

export async function isModelCached(
  model: ModelId | CustomModel,
): Promise<boolean> {
  const { recognizer, vad } = resolveModel({ model });
  return areCached([recognizer, vad]);
}

export async function deleteModel(model: ModelId | CustomModel): Promise<void> {
  await deleteCached(resolveModel({ model }).recognizer);
}
