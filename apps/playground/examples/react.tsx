import { createBrowserSTT } from "@browser-stt/core";
import { tinyASR } from "@browser-stt/tinyasr";
import { useSpeechToText } from "@browser-stt/react";

const ai = createBrowserSTT({ speech: tinyASR({ language: "en" }) });

export function Dictation() {
  const { transcript, partialTranscript, status, error, start, stop } =
    useSpeechToText(ai, { language: "en" });

  return (
    <div>
      <button type="button" onClick={start}>
        Start
      </button>
      <button type="button" onClick={stop}>
        Stop
      </button>
      <p role="status">{status}</p>
      <p>
        {transcript}
        <em>{partialTranscript}</em>
      </p>
      {error && <p role="alert">{error.message}</p>}
    </div>
  );
}
