import type { Word } from "./types";

export function joinWords(words: Pick<Word, "text" | "join">[]): string {
  return words
    .map((word, index) => (index === 0 || word.join ? "" : " ") + word.text)
    .join("");
}
