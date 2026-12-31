import { listModels } from "@browser-stt/tinyasr";

export const models = listModels();

export function findModel(language: string) {
  return models.find(({ languages }) => languages.includes(language))!;
}
