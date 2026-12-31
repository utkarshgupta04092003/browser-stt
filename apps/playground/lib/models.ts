import { listModels } from "@browser-stt/tinyasr";

export const models = listModels();
export const languageNames = new Intl.DisplayNames("en", { type: "language" });

export function findModel(language: string) {
  return models.find(({ languages }) => languages.includes(language))!;
}
