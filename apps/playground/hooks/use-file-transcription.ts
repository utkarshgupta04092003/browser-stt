import { joinWords } from "@browser-stt/core";
import type {
  BrowserSTT,
  BrowserSTTError,
  TranscriptionResult,
  Word,
} from "@browser-stt/core";
import { useEffect, useRef, useState } from "react";

interface View {
  text: string;
  running: boolean;
  result: TranscriptionResult | null;
  error: BrowserSTTError | null;
}

const initialView: View = {
  text: "",
  running: false,
  result: null,
  error: null,
};

export function useFileTranscription(ai: BrowserSTT, language: string) {
  const [view, setView] = useState(initialView);
  const controllerRef = useRef<AbortController | null>(null);

  const cancel = () => controllerRef.current?.abort();

  useEffect(() => () => controllerRef.current?.abort(), [ai]);

  const start = async (file: File) => {
    cancel();
    const controller = new AbortController();
    controllerRef.current = controller;
    const words: Word[] = [];
    const update = (change: Partial<View>) => {
      if (controllerRef.current !== controller) return;
      setView((current) => ({ ...current, ...change }));
    };

    setView({ ...initialView, running: true });
    try {
      const result = await ai.speech.transcribe(file, {
        language,
        signal: controller.signal,
        onSegment: (batch) => {
          words.push(...batch);
          update({ text: joinWords(words) });
        },
      });
      update({ running: false, text: result.text, result });
    } catch (reason) {
      const error = reason as BrowserSTTError;
      update({
        running: false,
        error: error.code === "cancelled" ? null : error,
      });
    }
  };

  const reset = () => {
    cancel();
    setView((current) => ({ ...current, text: "", error: null }));
  };

  return { ...view, start, cancel, reset };
}
