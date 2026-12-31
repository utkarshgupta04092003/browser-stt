import {
  createBrowserSTT,
  joinWords,
  BrowserSTTError,
} from "@browser-stt/core";
import { tinyASR } from "@browser-stt/tinyasr";

const ai = createBrowserSTT({ speech: tinyASR({ language: "en" }) });

function explain(error: unknown): string {
  if (!(error instanceof BrowserSTTError)) return String(error);
  switch (error.code) {
    case "microphone-denied":
      return "Allow microphone access in the browser's site settings.";
    case "download-failed":
      return "Check the connection and try again.";
    default:
      return error.message;
  }
}

export async function transcribeFile(file: File): Promise<string> {
  try {
    await ai.speech.initialize();
    const { text } = await ai.speech.transcribe(file);
    return text;
  } catch (error) {
    throw new Error(explain(error), { cause: error });
  }
}

export async function transcribeMicrophone(
  maxDurationMs: number,
): Promise<string> {
  try {
    await ai.speech.initialize();
    const recording = await ai.speech.record({
      maxDurationMs,
      onEvent: (event) => {
        if (event.type === "commit") console.log(joinWords(event.words));
      },
    });
    const { text } = await recording.result;
    return text;
  } catch (error) {
    throw new Error(explain(error), { cause: error });
  }
}
